import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  estimateForecastAutoCalibration,
  estimateLongTermConformalCalibration,
  type RealizedForecastObservation,
} from '../src/utils/auto-calibration.js';
import { evaluateCalibrationDrift } from '../src/utils/calibration-drift.js';
import { buildReportPlainDigest } from '../src/utils/report-plain-digest.js';
import {
  resolveReadOnlyFetchConcurrency,
  runWithControlledConcurrency,
  MAX_READ_ONLY_FETCH_CONCURRENCY,
} from '../src/utils/fetch-concurrency.js';
import { computeQuantScore, MIN_DECAYED_FACTOR_WEIGHT } from '../src/indicators/quant-score.js';
import {
  computeRollingFactorDecay,
  evaluateWalkForwardFactorDecay,
} from '../src/utils/factor-ic.js';
import type { AnalysisReportRow } from '../src/db/reports.js';
import type { GoldPricesRepo } from '../src/db/gold-prices.js';

const require = createRequire(import.meta.url);
const { loadDailyForecastDataset, loadMonthlyForecastDataset } = require('../web/forecast-data.cjs');
const { buildDailyGoldForecast } = require('../web/forecast-engine.cjs');
const { buildLongTermForecastBundle } = require('../web/forecast-longterm.cjs');
const { buildForecastScorecard, renderDriftBannerHtml } = require('../web/forecast-scorecard.cjs');

// Helper: build mock prices & reports for factor-ic decay tests
function makeMockPricesRepo(datePricePairs: Array<[string, number]>): GoldPricesRepo {
  const sorted = [...datePricePairs].sort((a, b) => a[0].localeCompare(b[0]));
  return {
    getByDate(d: string) {
      const hit = sorted.find(p => p[0] === d);
      return hit ? { date: hit[0], londonClose: hit[1] } : null;
    },
    getRange(from: string, to: string) {
      return sorted
        .filter(([d]) => d >= from && d <= to)
        .map(([date, londonClose]) => ({ date, londonClose }));
    },
    getAfter(date: string, limit: number) {
      return sorted
        .filter(([d]) => d > date)
        .slice(0, limit)
        .map(([d, londonClose]) => ({ date: d, londonClose }));
    },
    getAfterDate(date: string, limit: number) {
      return sorted
        .filter(([d]) => d > date)
        .slice(0, limit)
        .map(([d, londonClose]) => ({ date: d, londonClose }));
    },
  } as unknown as GoldPricesRepo;
}

describe('GoldRush v2.8 — V28-01 Regime-Specific Conformal Auto-Calibration', () => {
  it('enables 70/30 hierarchical regime calibration when same-regime samples >= 12', () => {
    const obs: RealizedForecastObservation[] = [];
    // 14 high_vol_crisis observations where actual errors are wide (+/- 5% vs +/- 2% band)
    for (let i = 0; i < 14; i++) {
      obs.push({
        date: `2026-01-${String(i + 1).padStart(2, '0')}`,
        p10: -2,
        p25: -1,
        p50: 0,
        p75: 1,
        p90: 2,
        actualPct: i % 2 === 0 ? 4.5 : -4.5,
        regimeTag: 'high_vol_crisis',
      });
    }
    // 14 balanced_neutral observations that fit tightly inside [-2, 2]
    for (let i = 0; i < 14; i++) {
      obs.push({
        date: `2026-02-${String(i + 1).padStart(2, '0')}`,
        p10: -2,
        p25: -1,
        p50: 0,
        p75: 1,
        p90: 2,
        actualPct: i % 2 === 0 ? 0.6 : -0.6,
        regimeTag: 'balanced_neutral',
      });
    }

    const crisisCal = estimateForecastAutoCalibration(obs, 5, {
      currentRegimeTag: 'high_vol_crisis',
      currentRegimeLabel: '高波避险',
    });
    const calmCal = estimateForecastAutoCalibration(obs, 5, {
      currentRegimeTag: 'balanced_neutral',
      currentRegimeLabel: '均衡震荡',
    });

    expect(crisisCal.regimeAware).toBe(true);
    expect(crisisCal.regimeSampleCount).toBe(14);
    expect(calmCal.regimeAware).toBe(true);
    expect(crisisCal.bandScale).toBeGreaterThan(calmCal.bandScale);
    expect(crisisCal.badge).toContain('高波避险体制纠偏');
  });

  it('smoothly falls back to global calibration when same-regime samples < 12', () => {
    const obs: RealizedForecastObservation[] = [];
    for (let i = 0; i < 15; i++) {
      obs.push({
        date: `2026-03-${String(i + 1).padStart(2, '0')}`,
        p10: -2,
        p25: -1,
        p50: 0,
        p75: 1,
        p90: 2,
        actualPct: i % 2 === 0 ? 1.0 : -1.0,
        regimeTag: i < 5 ? 'tightening_headwind' : 'balanced_neutral',
      });
    }

    const res = estimateForecastAutoCalibration(obs, 5, {
      currentRegimeTag: 'tightening_headwind',
      currentRegimeLabel: '紧缩逆风',
    });

    expect(res.regimeAware).toBe(false);
    expect(res.regimeSampleCount).toBe(5);
    expect(res.plainSummary).toContain('平滑回退至全局');
  });

  it('strict zero-look-ahead truncation invariance on daily forecast engine with regime-specific calibration', () => {
    const docsDir = path.resolve(process.cwd(), 'docs');
    const records = loadDailyForecastDataset(docsDir);
    if (records.length < 180) return;

    const cutoffIdx = records.length - 25;
    const targetDate = records[cutoffIdx].date;
    const fullFc = buildDailyGoldForecast(records, targetDate, []);
    const truncFc = buildDailyGoldForecast(records.slice(0, cutoffIdx + 1), targetDate, []);

    expect(fullFc.horizons[5].autoCalibration).toEqual(truncFc.horizons[5].autoCalibration);
    expect(fullFc.horizons[5].summary.endP50Pct).toBe(truncFc.horizons[5].summary.endP50Pct);
    expect(fullFc.horizons[5].summary.endP90Pct).toBe(truncFc.horizons[5].summary.endP90Pct);
    expect(fullFc.horizons[20].autoCalibration).toEqual(truncFc.horizons[20].autoCalibration);
  });
});

describe('GoldRush v2.8 — V28-02 Online Rolling Factor IC Weight Decay', () => {
  it('decays a factor to 0.5x only when 2 consecutive rolling windows both have IC <= 0', () => {
    const dates: Array<[string, number]> = [];
    const reports: AnalysisReportRow[] = [];

    // Generate 30 sequential dates; prices rise smoothly in wave pattern
    for (let i = 0; i < 40; i++) {
      const d = `2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`;
      // Alternating trend returns so 5d forward return has clear spread
      const price = 3000 + Math.sin(i * 0.45) * 180 + i * 2;
      dates.push([d, Math.round(price * 100) / 100]);
    }
    const pricesRepo = makeMockPricesRepo(dates);

    for (let i = 0; i < 24; i++) {
      const d = dates[i]![0];
      const nextP = dates[i + 5]![1];
      const curP = dates[i]![1];
      const fwdRet = ((nextP - curP) / curP) * 100;
      // goodFactor strongly positively correlated with fwdRet across both windows
      // badFactor strongly negatively correlated across both windows
      // noisyFactor negative in first window, positive in second window (must NOT decay!)
      const goodScore = Math.max(10, Math.min(90, Math.round(50 + fwdRet * 8)));
      const badScore = Math.max(10, Math.min(90, Math.round(50 - fwdRet * 8)));
      const noisyScore = i < 12
        ? Math.max(10, Math.min(90, Math.round(50 - fwdRet * 8)))
        : Math.max(10, Math.min(90, Math.round(50 + fwdRet * 8)));

      reports.push({
        id: i + 1,
        date: d,
        horizon: 'both',
        overallScore: 55,
        quantScore: 55,
        midTermScore: null,
        direction: 'neutral',
        createdAt: d,
        reportJson: JSON.stringify({
          overall: {
            quantFactors: {
              trend: { name: '金价趋势', normalizedScore: goodScore, weight: 0.14 },
              rsi: { name: 'RSI', normalizedScore: badScore, weight: 0.10 },
              macd: { name: 'MACD', normalizedScore: noisyScore, weight: 0.10 },
            },
          },
        }),
      });
    }

    const decay = computeRollingFactorDecay(reports, pricesRepo, {
      windowSize: 10,
      minWindowSample: 8,
    });

    expect(decay.decayedKeys).toContain('rsi');
    expect(decay.decayedKeys).not.toContain('trend');
    expect(decay.decayedKeys).not.toContain('macd');
    expect(decay.multipliers.rsi).toBe(0.5);
    expect(decay.multipliers.trend).toBe(1);
    expect(decay.multipliers.macd).toBe(1);

    const wf = evaluateWalkForwardFactorDecay(reports, pricesRepo, { minWindowSample: 6 });
    expect(wf.sampleCount).toBeGreaterThan(0);
  });

  it('applies weightMultipliers with floor weight and renormalizes effective weights to 1.0', () => {
    const closes = Array.from({ length: 40 }, (_, i) => 2800 + i * 10);
    const base = computeQuantScore({ closes });
    const decayed = computeQuantScore({
      closes,
      weightMultipliers: { bollinger: 0.1, trend: 0.5 },
    });

    expect(decayed.decayedFactors).toEqual(expect.arrayContaining(['bollinger', 'trend']));
    // bollinger default weight is 0.05 -> 0.05 * 0.25 (clamped) = 0.0125 -> floor MIN_DECAYED_FACTOR_WEIGHT (0.02)
    expect(decayed.factors.bollinger!.weight).toBeGreaterThanOrEqual(MIN_DECAYED_FACTOR_WEIGHT);
    expect(decayed.factors.trend!.weight).toBeLessThan(base.factors.trend!.weight);

    const effSum = Object.values(decayed.factors).reduce((s, f) => s + f.effectiveWeight, 0);
    expect(effSum).toBeCloseTo(1.0, 2);
  });
});

describe('GoldRush v2.8 — V28-03 Calibration Drift Alerting', () => {
  it('stays healthy when coverage >= 65% and no >= 4 consecutive misses', () => {
    const samples = Array.from({ length: 16 }, (_, i) => ({
      date: `2026-04-${String(i + 1).padStart(2, '0')}`,
      p10: -3,
      p50: 1.2,
      p90: 3,
      actualPct: i % 5 === 0 ? -0.8 : 1.1,
    }));
    const res = evaluateCalibrationDrift({ samples5d: samples });
    expect(res.level).toBe('healthy');
    expect(res.triggered).toBe(false);
    expect(renderDriftBannerHtml(res)).toBe('');
  });

  it('triggers drift alert when recent 30D coverage < 65% (n >= 10) or >= 4 consecutive directional misses', () => {
    const lowCovSamples = Array.from({ length: 12 }, (_, i) => ({
      date: `2026-05-${String(i + 1).padStart(2, '0')}`,
      p10: -1.0,
      p50: 0.8,
      p90: 1.0,
      // 8 out of 12 fall outside [-1, 1] -> coverage 33.3% < 65%, and last 4 all miss direction
      actualPct: i >= 8 ? -2.5 : (i < 4 ? 0.5 : 2.8),
    }));
    const res = evaluateCalibrationDrift({ samples5d: lowCovSamples });
    expect(res.triggered).toBe(true);
    expect(res.level).toBe('alert');
    expect(res.coverage5d30d).toBeLessThan(65);
    expect(res.consecMiss5d).toBeGreaterThanOrEqual(4);
    expect(res.webhookLines.length).toBeGreaterThan(0);

    const banner = renderDriftBannerHtml(res, '/forecast#fc-scorecard-panel');
    expect(banner).toContain('calibration-drift-banner');
    expect(banner).toContain('查看实盘校准');
  });

  it('attaches driftAlert to forecast scorecard', () => {
    const docsDir = path.resolve(process.cwd(), 'docs');
    const records = loadDailyForecastDataset(docsDir);
    if (records.length < 60) return;
    const sc = buildForecastScorecard(records, buildDailyGoldForecast, { lookbackTradingDays: 60 });
    expect(sc).toBeTruthy();
    expect(sc.driftAlert).toBeDefined();
    expect(['healthy', 'watch', 'alert']).toContain(sc.driftAlert.level);
  }, 15000);
});

describe('GoldRush v2.8 — V28-04 1Y / 2Y Long-Term Rolling Conformal Calibration', () => {
  it('computes non-overlapping effective periods and clamps bandScale within [0.85, 1.45]', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 24 }, (_, i) => ({
      date: `20${String(Math.floor(i / 2) + 10).padStart(2, '0')}-${i % 2 === 0 ? '01' : '07'}`,
      p10: -5,
      p25: -2,
      p50: 4,
      p75: 8,
      p90: 12,
      // Realized swings wider than [-5, 12]
      actualPct: i % 3 === 0 ? 22 : (i % 3 === 1 ? -14 : 6),
    }));
    const cal = estimateLongTermConformalCalibration(obs, 12, { stepMonths: 6 });
    expect(cal.applied).toBe(true);
    expect(cal.bandScale).toBeGreaterThan(1.05);
    expect(cal.bandScale).toBeLessThanOrEqual(1.45);
    expect(cal.effectiveIndependentPeriods).toBe(12);
    expect(cal.calibratedCoverage80Pct).toBeGreaterThanOrEqual(cal.rawCoverage80Pct ?? 0);
  });

  it('strict zero-look-ahead truncation invariance on 1Y & 2Y long-term engine (and leaves 5Y unscaled)', () => {
    const docsDir = path.resolve(process.cwd(), 'docs');
    const monthly = loadMonthlyForecastDataset(docsDir);
    if (monthly.length < 180) return;

    const cutoffIdx = monthly.length - 30;
    const asOfDate = monthly[cutoffIdx].date;
    const spotUsd = monthly[cutoffIdx].londonClose;
    const usdCny = monthly[cutoffIdx].usdCny || 7.25;
    const spotCny = (spotUsd * usdCny) / 31.1034768;

    const fullBundle = buildLongTermForecastBundle({
      monthlyRecords: monthly,
      asOfDate,
      spotUsd,
      spotCny,
      usdCny,
      dailyRec: null,
    });
    const truncBundle = buildLongTermForecastBundle({
      monthlyRecords: monthly.slice(0, cutoffIdx + 1),
      asOfDate,
      spotUsd,
      spotCny,
      usdCny,
      dailyRec: null,
    });

    expect(fullBundle.horizons['1y'].autoCalibration).toBeTruthy();
    expect(fullBundle.horizons['2y'].autoCalibration).toBeTruthy();
    expect(fullBundle.horizons['5y'].autoCalibration).toBeNull();

    // Zero look-ahead: mutating/truncating future months leaves 1Y & 2Y outputs bit-for-bit identical
    expect(fullBundle.horizons['1y'].autoCalibration).toEqual(truncBundle.horizons['1y'].autoCalibration);
    expect(fullBundle.horizons['1y'].summary.endP50Pct).toBe(truncBundle.horizons['1y'].summary.endP50Pct);
    expect(fullBundle.horizons['1y'].summary.endP90Pct).toBe(truncBundle.horizons['1y'].summary.endP90Pct);
    expect(fullBundle.horizons['2y'].autoCalibration).toEqual(truncBundle.horizons['2y'].autoCalibration);
    expect(fullBundle.horizons['2y'].summary.endP50Pct).toBe(truncBundle.horizons['2y'].summary.endP50Pct);
  });
});

describe('GoldRush v2.8 — V28-05 Deterministic 30-Second Plain Report Digest', () => {
  it('translates bullish report into 4 clear questions with 10,000 RMB position math', () => {
    const digest = buildReportPlainDigest({
      score: 68,
      quantScore: 65,
      dualConflict: false,
      gateLevel: 'green',
      posPct: 60,
      posMode: '偏积极',
      londonUsd: 3350,
      valuationPct: 62,
      trackStats: { llmHitPct: 64, llmSamples: 18, quantHitPct: 61, quantSamples: 18 },
    });

    expect(digest.fourQuestions).toHaveLength(4);
    expect(digest.fourQuestions[1].verdict).toContain('可以分批买入');
    expect(digest.fourQuestions[2].verdict).toContain('¥6,000');
    expect(digest.fourQuestions[3].verdict).toContain('64%');
    expect(digest.oneLineSummary).toContain('60%');
  });

  it('respects red data quality gate and dual-score conflict without contradicting official advice', () => {
    const redDigest = buildReportPlainDigest({
      score: 72,
      gateLevel: 'red',
      posPct: 30,
    });
    expect(redDigest.fourQuestions[1].verdict).toContain('暂停操作');
    expect(redDigest.fourQuestions[1].tone).toBe('danger');

    const conflictDigest = buildReportPlainDigest({
      score: 68,
      quantScore: 42,
      dualConflict: true,
      gateLevel: 'green',
      posPct: 45,
      driftLevel: 'alert',
    });
    expect(conflictDigest.fourQuestions[1].verdict).toContain('小额分批定投');
    expect(conflictDigest.fourQuestions[3].tone).toBe('danger');
  });
});

describe('GoldRush v2.8 — V28-06 Controlled Read-Only Fetch Concurrency', () => {
  it('defaults to strictly serial (1), caps at 2, and throttles to 1 when circuit breaker is open', () => {
    expect(MAX_READ_ONLY_FETCH_CONCURRENCY).toBe(2);
    expect(resolveReadOnlyFetchConcurrency(undefined, false)).toBe(1);
    expect(resolveReadOnlyFetchConcurrency('1', false)).toBe(1);
    expect(resolveReadOnlyFetchConcurrency('2', false)).toBe(2);
    expect(resolveReadOnlyFetchConcurrency('99', false)).toBe(2);
    expect(resolveReadOnlyFetchConcurrency('2', true)).toBe(1);
  });

  it('enforces max 1 in-flight by default and max 2 in-flight when explicitly enabled', async () => {
    let active = 0;
    let peakSerial = 0;
    const makeTask = (val: number) => async () => {
      active++;
      peakSerial = Math.max(peakSerial, active);
      await new Promise(r => setTimeout(r, 8));
      active--;
      return val * 2;
    };

    const serialOut = await runWithControlledConcurrency(
      [1, 2, 3, 4].map(makeTask),
      { envValue: undefined },
    );
    expect(serialOut).toEqual([2, 4, 6, 8]);
    expect(peakSerial).toBe(1);

    let peakDual = 0;
    const makeDualTask = (val: number) => async () => {
      active++;
      peakDual = Math.max(peakDual, active);
      await new Promise(r => setTimeout(r, 12));
      active--;
      return val * 3;
    };
    const dualOut = await runWithControlledConcurrency(
      [1, 2, 3, 4, 5].map(makeDualTask),
      { envValue: '10', hasOpenCircuit: () => false },
    );
    expect(dualOut).toEqual([3, 6, 9, 12, 15]);
    expect(peakDual).toBeLessThanOrEqual(2);
    expect(peakDual).toBe(2);
  });
});
