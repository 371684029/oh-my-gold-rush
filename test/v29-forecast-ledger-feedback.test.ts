import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  LEDGER_ENGINE_VERSION,
  addTradingDays,
  buildForecastSnapshotRecord,
  computeRevisionDiff,
  readSealedSnapshots,
  appendSealedSnapshot,
  buildTargetDateRevisionTrail,
  computeFourDimMetrics,
  evaluateSealedLedgerScorecard,
  type ForecastSnapshotRecord,
} from '../src/utils/forecast-ledger.js';
import {
  buildRollingBeforeAfterSeries,
  buildFeedbackLoopSummary,
  syncFeedbackLedgerFile,
  readFeedbackLedgerFile,
  type ReplayCalibrationPoint,
} from '../src/utils/feedback-ledger.js';
import type { QuantileForecastSample } from '../src/utils/prob-calibration.js';

const require = createRequire(import.meta.url);
const { loadDailyForecastDataset } = require('../web/forecast-data.cjs');
const { buildDailyGoldForecast, buildForecastAlignmentContext } = require('../web/forecast-engine.cjs');
const {
  buildForecastScorecard,
  renderForecastScorecardHtml,
  renderFeedbackLoopHtml,
} = require('../web/forecast-scorecard.cjs');

const tempDirs: string[] = [];
function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'goldrush-v29-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  }
});

function makeMockSnapshot(overrides: Partial<ForecastSnapshotRecord> & {
  asOfDate: string;
  p50?: number;
  rawP50?: number;
  p10?: number;
  p90?: number;
  biasShiftPct?: number;
  bandScale?: number;
  baselineBlendWeight?: number;
}): ForecastSnapshotRecord {
  const p50 = overrides.p50 ?? 1.2;
  const rawP50 = overrides.rawP50 ?? p50;
  const p10 = overrides.p10 ?? (p50 - 2.4);
  const p90 = overrides.p90 ?? (p50 + 2.4);
  const spotUsd = overrides.spotUsd ?? 3000;
  const spotCny = overrides.spotCny ?? 700;
  const target5 = addTradingDays(overrides.asOfDate, 5);
  const target20 = addTradingDays(overrides.asOfDate, 20);

  return {
    schemaVersion: 1,
    snapshotId: `${overrides.asOfDate}_${overrides.sealType || 'daily_close_seal'}_001`,
    asOfDate: overrides.asOfDate,
    sealedAt: overrides.sealedAt || `${overrides.asOfDate}T16:00:00.000Z`,
    sealType: overrides.sealType || 'daily_close_seal',
    engineVersion: LEDGER_ENGINE_VERSION,
    hasAiReport: overrides.hasAiReport ?? false,
    spotUsd,
    spotCny,
    usdCnyRate: 7.2,
    volPct: overrides.volPct !== undefined ? overrides.volPct : 1.0,
    regimeTag: overrides.regimeTag !== undefined ? overrides.regimeTag : 'balanced_neutral',
    regimeLabel: overrides.regimeLabel !== undefined ? overrides.regimeLabel : '均衡震荡体制',
    horizons: overrides.horizons || {
      '5': {
        horizonKey: '5',
        horizonDays: 5,
        targetDate: target5,
        raw: {
          endP10Pct: rawP50 - 2.4,
          endP25Pct: rawP50 - 1.1,
          endP50Pct: rawP50,
          endP75Pct: rawP50 + 1.1,
          endP90Pct: rawP50 + 2.4,
          endUsdP50: spotUsd * (1 + rawP50 / 100),
          endCnyP50: spotCny * (1 + rawP50 / 100),
          upEndProb: 60,
        },
        calibrated: {
          endP10Pct: p10,
          endP25Pct: p50 - 1.0,
          endP50Pct: p50,
          endP75Pct: p50 + 1.0,
          endP90Pct: p90,
          endUsdP50: spotUsd * (1 + p50 / 100),
          endCnyP50: spotCny * (1 + p50 / 100),
          upEndProb: 62,
        },
        baselineQuantiles: { p10: -2.5, p25: -1.0, p50: 0.2, p75: 1.2, p90: 2.8 },
        autoCalibration: {
          applied: true,
          biasShiftPct: overrides.biasShiftPct ?? 0,
          bandScale: overrides.bandScale ?? 1.0,
          lowerBandScale: overrides.bandScale ?? 1.0,
          upperBandScale: overrides.bandScale ?? 1.0,
          baselineBlendWeight: overrides.baselineBlendWeight ?? 0,
          regimeAware: true,
          regimeLabel: overrides.regimeLabel ?? '均衡震荡体制',
        },
        points: [1, 2, 3, 4, 5].map(step => {
          const frac = step / 5;
          const stepP50 = p50 * frac;
          return {
            h: step,
            date: addTradingDays(overrides.asOfDate, step),
            p10: p10 * frac,
            p25: (p50 - 1.0) * frac,
            p50: stepP50,
            p75: (p50 + 1.0) * frac,
            p90: p90 * frac,
            usd: {
              p10: spotUsd * (1 + (p10 * frac) / 100),
              p25: spotUsd * (1 + ((p50 - 1.0) * frac) / 100),
              p50: spotUsd * (1 + stepP50 / 100),
              p75: spotUsd * (1 + ((p50 + 1.0) * frac) / 100),
              p90: spotUsd * (1 + (p90 * frac) / 100),
            },
            cny: {
              p10: spotCny * (1 + (p10 * frac) / 100),
              p25: spotCny * (1 + ((p50 - 1.0) * frac) / 100),
              p50: spotCny * (1 + stepP50 / 100),
              p75: spotCny * (1 + ((p50 + 1.0) * frac) / 100),
              p90: spotCny * (1 + (p90 * frac) / 100),
            },
          };
        }),
      },
      '20': {
        horizonKey: '20',
        horizonDays: 20,
        targetDate: target20,
        raw: {
          endP10Pct: -4.0,
          endP25Pct: -1.5,
          endP50Pct: rawP50 * 2,
          endP75Pct: 3.5,
          endP90Pct: 6.5,
          endUsdP50: spotUsd * (1 + (rawP50 * 2) / 100),
          endCnyP50: spotCny * (1 + (rawP50 * 2) / 100),
          upEndProb: 64,
        },
        calibrated: {
          endP10Pct: -4.2,
          endP25Pct: -1.6,
          endP50Pct: p50 * 2,
          endP75Pct: 3.6,
          endP90Pct: 6.6,
          endUsdP50: spotUsd * (1 + (p50 * 2) / 100),
          endCnyP50: spotCny * (1 + (p50 * 2) / 100),
          upEndProb: 65,
        },
        baselineQuantiles: { p10: -4.5, p25: -1.8, p50: 0.6, p75: 3.2, p90: 6.0 },
        autoCalibration: null,
      },
    },
    revisionDiff: null,
    revisionReasons: [],
  };
}

describe('GoldRush v2.9 — Append-Only Sealed Ledger & Revision Attribution', () => {
  it('enforces strict Append-Only immutability for daily seals and filters noisy intraday revisions', () => {
    const dir = makeTempDir();
    const ledgerPath = path.join(dir, 'forecast-snapshots.jsonl');

    const day1 = makeMockSnapshot({ asOfDate: '2026-06-01', sealType: 'daily_close_seal', p50: 1.5, spotUsd: 3000 });
    const firstRes = appendSealedSnapshot(ledgerPath, day1);
    expect(firstRes.appended).toBe(true);

    // Duplicate (asOfDate, daily_close_seal) with mutated prediction MUST NOT overwrite
    const tampered = makeMockSnapshot({ asOfDate: '2026-06-01', sealType: 'daily_close_seal', p50: -4.5, spotUsd: 2900 });
    const dupRes = appendSealedSnapshot(ledgerPath, tampered);
    expect(dupRes.appended).toBe(false);
    expect(dupRes.snapshot.horizons['5'].calibrated.endP50Pct).toBe(1.5);

    // Minor intraday revision below threshold is skipped
    const minorIntra = makeMockSnapshot({ asOfDate: '2026-06-01', sealType: 'intraday_revision', p50: 1.6 });
    const minorRes = appendSealedSnapshot(ledgerPath, minorIntra);
    expect(minorRes.appended).toBe(false);

    // Significant intraday revision appends without altering earlier line
    const majorIntra = makeMockSnapshot({
      asOfDate: '2026-06-01',
      sealType: 'intraday_revision',
      sealedAt: '2026-06-01T18:30:00.000Z',
      p50: -0.6,
      spotUsd: 2920,
    });
    const majorRes = appendSealedSnapshot(ledgerPath, majorIntra);
    expect(majorRes.appended).toBe(true);
    expect(majorRes.snapshot.revisionDiff?.directionFlipped).toBe(true);
    expect(majorRes.snapshot.revisionDiff?.major).toBe(true);

    const all = readSealedSnapshots(ledgerPath);
    expect(all.length).toBe(2);
    expect(all[0].horizons['5'].calibrated.endP50Pct).toBe(1.5);
    expect(all[1].horizons['5'].calibrated.endP50Pct).toBe(-0.6);
  });

  it('detects all 5 zero-LLM deterministic revision attribution reasons', () => {
    const base = makeMockSnapshot({
      asOfDate: '2026-06-02',
      sealType: 'daily_close_seal',
      spotUsd: 3000,
      volPct: 1.0,
      regimeTag: 'balanced_neutral',
      regimeLabel: '均衡震荡',
      p50: 1.2,
      biasShiftPct: 0.0,
      bandScale: 1.0,
      hasAiReport: false,
    });

    // 1) price_jump
    const d1 = computeRevisionDiff(
      makeMockSnapshot({ asOfDate: '2026-06-03', spotUsd: 3075, p50: 2.2 }),
      base,
    );
    expect(d1?.reasons.some(r => r.code === 'price_jump')).toBe(true);

    // 2) vol_shift
    const d2 = computeRevisionDiff(
      makeMockSnapshot({ asOfDate: '2026-06-03', spotUsd: 3005, volPct: 1.45, p50: 1.0, p10: -3.2, p90: 5.2 }),
      base,
    );
    expect(d2?.reasons.some(r => r.code === 'vol_shift')).toBe(true);

    // 3) regime_switch
    const d3 = computeRevisionDiff(
      makeMockSnapshot({
        asOfDate: '2026-06-03',
        spotUsd: 3005,
        regimeTag: 'high_vol_crisis',
        regimeLabel: '高波动避险',
        p50: 0.4,
      }),
      base,
    );
    expect(d3?.reasons.some(r => r.code === 'regime_switch')).toBe(true);

    // 4) autocal_update
    const d4 = computeRevisionDiff(
      makeMockSnapshot({
        asOfDate: '2026-06-03',
        spotUsd: 3002,
        biasShiftPct: -0.45,
        bandScale: 1.25,
        p50: 0.7,
      }),
      base,
    );
    expect(d4?.reasons.some(r => r.code === 'autocal_update')).toBe(true);

    // 5) ai_report_update
    const d5 = computeRevisionDiff(
      makeMockSnapshot({
        asOfDate: '2026-06-03',
        sealType: 'daily_ai_seal',
        hasAiReport: true,
        spotUsd: 3002,
        p50: 0.8,
      }),
      base,
    );
    expect(d5?.reasons.some(r => r.code === 'ai_report_update')).toBe(true);
  });

  it('guarantees strict zero-look-ahead truncation invariance for buildTargetDateRevisionTrail', () => {
    const targetDate = '2026-06-08';
    const snaps = [
      makeMockSnapshot({ asOfDate: '2026-06-01', spotUsd: 3000, p50: 2.0 }), // h=5 -> 2026-06-08
      makeMockSnapshot({ asOfDate: '2026-06-02', spotUsd: 3015, p50: 1.5 }), // h=4 -> 2026-06-08
      makeMockSnapshot({ asOfDate: '2026-06-03', spotUsd: 3030, p50: 1.0 }), // h=3 -> 2026-06-08
      makeMockSnapshot({ asOfDate: '2026-06-04', spotUsd: 3050, p50: 0.5 }), // future relative to 2026-06-03
    ];

    const trailAtJun3Full = buildTargetDateRevisionTrail({
      targetDate,
      horizonKey: '5',
      maxAsOfDate: '2026-06-03',
      snapshots: snaps,
    });
    const trailAtJun3Truncated = buildTargetDateRevisionTrail({
      targetDate,
      horizonKey: '5',
      maxAsOfDate: '2026-06-03',
      snapshots: snaps.slice(0, 3),
    });

    expect(trailAtJun3Full.entries.length).toBe(3);
    expect(trailAtJun3Full).toEqual(trailAtJun3Truncated);

    // Check convergence calculation once actual close arrives
    const actualMap = new Map<string, { usd: number; cny: number | null }>([
      [targetDate, { usd: 3048, cny: 711 }],
    ]);
    const maturedTrail = buildTargetDateRevisionTrail({
      targetDate,
      horizonKey: '5',
      maxAsOfDate: '2026-06-05',
      snapshots: snaps,
      actualCloseByDate: actualMap,
    });
    expect(maturedTrail.actualCloseUsd).toBe(3048);
    expect(maturedTrail.converged).toBe(true);
  });
});

describe('GoldRush v2.9 — 4D Scorecard & Sealed Ledger Evaluation', () => {
  it('computes always-bullish excess win rate, revision improvement rate, and paper MaxDD', () => {
    const rawSamples: QuantileForecastSample[] = [
      { date: '2026-01-01', p10: -2, p25: -1, p50: 2.0, p75: 3, p90: 4, actualPct: 1.0 },
      { date: '2026-01-02', p10: -2, p25: -1, p50: 1.5, p75: 2.5, p90: 3.5, actualPct: -1.2 },
      { date: '2026-01-03', p10: -3, p25: -1.5, p50: -1.0, p75: 0.5, p90: 2.0, actualPct: -2.0 },
      { date: '2026-01-04', p10: -2, p25: -1, p50: 1.2, p75: 2.2, p90: 3.2, actualPct: 1.5 },
      { date: '2026-01-05', p10: -2, p25: -1, p50: -1.4, p75: 0.2, p90: 1.5, actualPct: -1.8 },
      { date: '2026-01-06', p10: -2, p25: -1, p50: 1.0, p75: 2.0, p90: 3.0, actualPct: 0.9 },
      { date: '2026-01-07', p10: -2, p25: -1, p50: -1.2, p75: 0.2, p90: 1.5, actualPct: -1.0 },
    ];
    // Calibrated samples closer to actualPct on 6 out of 7 days (includes an edge sample at p50=0.65% just above v3.1 SNR 0.12*5%=0.60%)
    const calSamples: QuantileForecastSample[] = rawSamples.map((r, i) => ({
      ...r,
      p50: i === 1 ? -0.8 : i === 5 ? 0.65 : Number((r.actualPct * 0.85).toFixed(2)),
    }));

    const metrics = computeFourDimMetrics(calSamples, rawSamples, 5);
    expect(metrics.alwaysBullish.totalDirectional).toBe(metrics.calibration.directionTotal);
    expect(metrics.alwaysBullish.modelHitRatePct).toBe(metrics.calibration.directionHitRatePct);
    expect(metrics.alwaysBullish.modelHitRatePct).toBe(100);
    expect(metrics.alwaysBullish.alwaysBullishHitRatePct).toBeCloseTo(42.9, 1);
    expect(metrics.alwaysBullish.excessHitRatePct).toBeCloseTo(
      (metrics.alwaysBullish.modelHitRatePct ?? 0) - (metrics.alwaysBullish.alwaysBullishHitRatePct ?? 0),
      1,
    );
    expect(metrics.revisionSkill.improvementRatePct).toBeGreaterThan(80);
    expect(metrics.economic.sampleCount).toBeGreaterThanOrEqual(3);
    expect(metrics.economic.paperMaxDdPct).not.toBeNull();
    expect(metrics.economic.buyHoldMaxDdPct).not.toBeNull();
  });

  it('never labels high-coverage mixed shifts as over-breach and never marks sharp CRPS degradation as improved', () => {
    const pts: ReplayCalibrationPoint[] = [];
    let d = '2026-04-01';
    for (let i = 0; i < 16; i++) {
      const maturedDate = addTradingDays(d, 5);
      const afterShift = i >= 10;
      // Before i=10: coverage is 90% (only 1 lower breach at i=5), CRPS ~ 1.0%
      // At i=10: mixed shift lowerBandScale 1.14 -> 1.10, upperBandScale 0.95 -> 1.05
      // After i=10: lower breach drops to 0% (100% coverage), BUT actual swings wildly so CRPS jumps +1.2%+
      const actualPct = !afterShift
        ? (i === 5 ? -2.8 : 0.4)
        : (i % 2 === 0 ? 4.8 : -4.2);
      pts.push({
        date: d,
        maturedDate,
        horizonDays: 5,
        regimeTag: 'balanced_neutral',
        regimeLabel: '均衡震荡',
        raw: { p10: -2.0, p25: -1.0, p50: 0.1, p75: 1.0, p90: 2.0 },
        calibrated: afterShift
          ? { p10: -5.5, p25: -2.5, p50: 0.1, p75: 2.5, p90: 5.5 }
          : { p10: -2.2, p25: -1.0, p50: 0.1, p75: 1.0, p90: 2.2 },
        actualPct,
        autoCalibration: {
          applied: true,
          biasShiftPct: 0,
          bandScale: afterShift ? 1.08 : 1.05,
          lowerBandScale: afterShift ? 1.10 : 1.14,
          upperBandScale: afterShift ? 1.05 : 0.95,
          baselineBlendWeight: 0,
          regimeAware: false,
        },
      });
      d = addTradingDays(d, 2);
    }

    const fb = buildFeedbackLoopSummary({
      history: pts,
      horizonDays: 5,
      maxAsOfDate: pts[pts.length - 1].maturedDate,
    });
    const shiftEv = fb.events.find(e => e.category === 'conformal_shift');
    expect(shiftEv).toBeDefined();
    expect(shiftEv?.categoryLabel).toBe('上下安全垫不对称微调');
    expect(shiftEv?.triggerSummary).not.toContain('越界偏多');
    expect(shiftEv?.followupStatus).not.toBe('improved');
    expect(shiftEv?.followupLabel).toBe('兜住急跌 · 误差放大');
  });

  it('evaluates sealed ledger scorecard with readyForPrimary threshold at 10 and sealType priority', () => {
    // Build 30 trading days of records
    const records: Array<{ date: string; londonClose: number }> = [];
    let d = '2026-03-02';
    let px = 3000;
    for (let i = 0; i < 30; i++) {
      records.push({ date: d, londonClose: Number(px.toFixed(2)) });
      d = addTradingDays(d, 1);
      px *= i % 3 === 0 ? 0.992 : 1.007;
    }

    // Create 12 sealed days (each matures for 5D since 12 + 5 < 30)
    const snapshots: ForecastSnapshotRecord[] = [];
    for (let i = 0; i < 12; i++) {
      // Add an AI seal and a close seal on the same day -> close seal should win
      snapshots.push(makeMockSnapshot({
        asOfDate: records[i].date,
        sealType: 'daily_ai_seal',
        spotUsd: records[i].londonClose,
        p50: -3.0,
      }));
      snapshots.push(makeMockSnapshot({
        asOfDate: records[i].date,
        sealType: 'daily_close_seal',
        spotUsd: records[i].londonClose,
        p50: 0.8,
        rawP50: 1.5,
      }));
    }

    const scUnder = evaluateSealedLedgerScorecard(snapshots.slice(0, 14), records, { minRequiredSamples: 10 });
    expect(scUnder.uniqueDates).toBe(7);
    expect(scUnder.readyForPrimary).toBe(false);

    const scReady = evaluateSealedLedgerScorecard(snapshots, records, { minRequiredSamples: 10 });
    expect(scReady.uniqueDates).toBe(12);
    expect(scReady.matured5dCount).toBe(12);
    expect(scReady.readyForPrimary).toBe(true);
    expect(scReady.recentRows.length).toBe(12);
    // Verify daily_close_seal took precedence over daily_ai_seal
    expect(scReady.recentRows.every(r => r.sealType === 'daily_close_seal')).toBe(true);
    expect(scReady.recentRows.every(r => r.p50Pct === 0.8)).toBe(true);
  });
});

describe('GoldRush v2.9 — Growth Alignment Feedback Loop & Zero-Look-Ahead', () => {
  function buildSyntheticFeedbackHistory(): ReplayCalibrationPoint[] {
    const pts: ReplayCalibrationPoint[] = [];
    let d = '2026-01-05';
    for (let i = 0; i < 28; i++) {
      const maturedDate = addTradingDays(d, 5);
      // Days 0..10: poor coverage triggers drift_alert & conformal widening at i=10
      // Days 11..27: widened bands recover coverage to ~90% -> triggers drift_resolved + improved followup
      const inStress = i < 10;
      const widened = i >= 10;
      const actualPct = inStress ? (i % 2 === 0 ? -3.4 : 3.2) : (i % 2 === 0 ? -1.4 : 1.5);
      pts.push({
        date: d,
        maturedDate,
        horizonDays: 5,
        regimeTag: i >= 12 ? 'high_vol_crisis' : 'balanced_neutral',
        regimeLabel: i >= 12 ? '高波动避险' : '均衡震荡',
        raw: { p10: -2.0, p25: -1.0, p50: 0.2, p75: 1.1, p90: 2.0 },
        calibrated: widened
          ? { p10: -3.2, p25: -1.5, p50: 0.1, p75: 1.5, p90: 3.0 }
          : { p10: -2.0, p25: -1.0, p50: 0.2, p75: 1.1, p90: 2.0 },
        actualPct,
        autoCalibration: {
          applied: true,
          biasShiftPct: widened ? -0.1 : 0,
          bandScale: widened ? 1.35 : 1.0,
          lowerBandScale: widened ? 1.45 : 1.0,
          upperBandScale: widened ? 1.25 : 1.0,
          baselineBlendWeight: i >= 14 ? 0.22 : 0.0,
          regimeAware: true,
        },
      });
      d = addTradingDays(d, 2);
    }
    return pts;
  }

  it('detects conformal/drift/regime/skill events, backfills efficacy, and obeys strict zero-look-ahead truncation', () => {
    const fullHistory = buildSyntheticFeedbackHistory();
    const cutoffDate = fullHistory[14].maturedDate;

    // Truncation invariance: feeding future rows beyond maxAsOfDate MUST yield identical result
    const atCutoffWithFuture = buildFeedbackLoopSummary({
      history: fullHistory,
      horizonDays: 5,
      maxAsOfDate: cutoffDate,
    });
    const atCutoffTruncated = buildFeedbackLoopSummary({
      history: fullHistory.slice(0, 15),
      horizonDays: 5,
      maxAsOfDate: cutoffDate,
    });
    expect(atCutoffWithFuture).toEqual(atCutoffTruncated);

    // At cutoff (i=14), the skill_shrink event on index 14 has 0 matured followup samples -> pending
    const shrinkAtCutoff = atCutoffTruncated.events.find(e => e.category === 'skill_shrink');
    expect(shrinkAtCutoff).toBeDefined();
    expect(shrinkAtCutoff?.followupStatus).toBe('pending');
    expect(shrinkAtCutoff?.followupMetrics).toBeNull();

    // Rolling series also strictly obeys maxAsOfDate
    const seriesFull = buildRollingBeforeAfterSeries(fullHistory, cutoffDate, 10);
    const seriesTrunc = buildRollingBeforeAfterSeries(fullHistory.slice(0, 15), cutoffDate, 10);
    expect(seriesFull).toEqual(seriesTrunc);

    // Once full history matures, conformal_shift & drift_alert have verified improved efficacy
    const finalMaxDate = fullHistory[fullHistory.length - 1].maturedDate;
    const fullSummary = buildFeedbackLoopSummary({
      history: fullHistory,
      horizonDays: 5,
      maxAsOfDate: finalMaxDate,
    });
    expect(fullSummary.totalEvents).toBeGreaterThanOrEqual(3);
    expect(fullSummary.verifiedTotalCount).toBeGreaterThanOrEqual(2);
    expect(fullSummary.verifiedImprovedCount).toBeGreaterThanOrEqual(1);
    const conformalEv = fullSummary.events.find(e => e.category === 'conformal_shift');
    expect(conformalEv?.followupStatus).toBe('improved');
    expect(conformalEv?.followupMetrics?.afterCoverage80Pct).toBeGreaterThan(
      conformalEv?.followupMetrics?.beforeCoverage80Pct ?? 100,
    );

    // Append-Only persistence merges latest status per eventId
    const dir = makeTempDir();
    const fbPath = path.join(dir, 'feedback-ledger.jsonl');
    const added1 = syncFeedbackLedgerFile(fbPath, atCutoffTruncated.events);
    expect(added1).toBeGreaterThan(0);
    const addedDup = syncFeedbackLedgerFile(fbPath, atCutoffTruncated.events);
    expect(addedDup).toBe(0);
    const addedEvolved = syncFeedbackLedgerFile(fbPath, fullSummary.events);
    expect(addedEvolved).toBeGreaterThan(0);
    const stored = readFeedbackLedgerFile(fbPath);
    const storedConf = stored.find(e => e.category === 'conformal_shift');
    expect(storedConf?.followupStatus).toBe('improved');
  });
});

describe('GoldRush v2.9 — Real Dataset End-to-End Integration', () => {
  it('builds forecast alignment context, dual-tab 4D scorecard, and feedback HTML without errors', () => {
    const tmpDocsDir = makeTempDir();
    const repoDocsDir = path.join(process.cwd(), 'docs');
    const records = loadDailyForecastDataset(repoDocsDir);
    expect(records.length).toBeGreaterThan(300);

    const forecast = buildDailyGoldForecast(records, {
      horizons: [5, 20, 60],
      usdCnyRate: 7.2,
    });
    expect(forecast).not.toBeNull();
    expect(Array.isArray(forecast.horizons['5'].points)).toBe(true);
    expect(Array.isArray(forecast.horizons['5'].rawPoints)).toBe(true);
    expect(forecast.horizons['5'].points[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const snap = buildForecastSnapshotRecord(forecast, 'daily_close_seal');
    expect(snap).not.toBeNull();
    expect(snap!.horizons['5'].points?.length).toBe(5);

    const alignment = buildForecastAlignmentContext(records, forecast, [snap!], {
      usdCnyRate: 7.2,
    });
    expect(alignment.sealedToday).toBe(true);
    expect(alignment.prevDayOverlay).not.toBeNull();
    expect(alignment.targetTrails['5']).toBeDefined();
    expect(Object.keys(alignment.targetTrails['5']).length).toBe(5);

    const scorecard = buildForecastScorecard(records, buildDailyGoldForecast, {
      docsDir: tmpDocsDir,
      noCache: true,
    });
    expect(scorecard).not.toBeNull();
    expect(scorecard.defaultTab).toBe('replay');
    expect(scorecard.replayFourDim5d.alwaysBullish).toBeDefined();
    expect(scorecard.replayFourDim5d.revisionSkill).toBeDefined();
    expect(scorecard.replayFourDim5d.economic).toBeDefined();
    expect(scorecard.feedbackLoop).toBeDefined();
    expect(scorecard.feedbackLoop['5']).toBeDefined();
    expect(scorecard.feedbackLoop['20']).toBeDefined();

    expect(scorecard.replayFourDim5d.alwaysBullish.totalDirectional).toBe(
      scorecard.replayFourDim5d.calibration.directionTotal,
    );
    expect(scorecard.replayFourDim5d.alwaysBullish.modelHitRatePct).toBe(
      scorecard.replayFourDim5d.calibration.directionHitRatePct,
    );
    expect(scorecard.replayFourDim20d.alwaysBullish.totalDirectional).toBe(
      scorecard.replayFourDim20d.calibration.directionTotal,
    );

    const scHtml = renderForecastScorecardHtml(scorecard);
    expect(scHtml).toContain('tab-sc-sealed');
    expect(scHtml).toContain('tab-sc-replay');
    expect(scHtml).toContain('fc-recon-details');
    expect(scHtml).toContain('直白体检：');
    expect(scHtml).toContain('1. 猜涨跌准不准');
    expect(scHtml).toContain('2. 预测区间兜不兜得住');

    const fbHtml = renderFeedbackLoopHtml(scorecard.feedbackLoop);
    expect(fbHtml).toContain('fc-feedback-panel');
    expect(fbHtml).toContain('猜偏了怎么改？');
    expect(fbHtml).toContain('tab-fb-5');
    expect(fbHtml).toContain('tab-fb-20');
    expect(fbHtml).not.toMatch(/越界偏多[^<]*覆盖\s*(8\d|9\d|100)%/);
  }, 20000);
});
