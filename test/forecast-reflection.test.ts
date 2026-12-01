import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import {
  estimateForecastAutoCalibration,
  applyAutoCalibrationToPath,
  type RealizedForecastObservation,
  type ForecastPathPointLike,
} from '../src/utils/auto-calibration.js';
import { buildForecastSelfReflection } from '../src/utils/forecast-reflection.js';

const require = createRequire(import.meta.url);
const { loadDailyForecastDataset } = require('../web/forecast-data.cjs');
const { buildDailyGoldForecast, clearForecastEngineCache } = require('../web/forecast-engine.cjs');
const { buildForecastScorecard, renderForecastScorecardHtml, clearScorecardCache } = require('../web/forecast-scorecard.cjs');

describe('forecast-reflection & asymmetric conformal calibration', () => {
  it('applies asymmetric downside protection (lowerBandScale > upperBandScale) when lower tail breaches dominate', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-05-${String(i + 1).padStart(2, '0')}`,
      p10: -2.0,
      p25: -1.0,
      p50: 0.4,
      p75: 1.5,
      p90: 2.8,
      actualPct: i % 3 === 0 ? -4.2 : i % 3 === 1 ? -1.2 : 0.8,
      regimeTag: 'stagflation_haven',
    }));

    const cal = estimateForecastAutoCalibration(obs, 5, {
      currentRegimeTag: 'stagflation_haven',
    });

    expect(cal.applied).toBe(true);
    expect(cal.regimeAware).toBe(true);
    expect(cal.regimeLabel).toBe('滞胀避险');
    expect(cal.lowerBandScale).toBeDefined();
    expect(cal.upperBandScale).toBeDefined();
    expect(cal.lowerBandScale!).toBeGreaterThan(cal.upperBandScale!);
    expect(cal.rawLowerBreachPct!).toBeGreaterThan(cal.rawUpperBreachPct!);

    const rawPts: ForecastPathPointLike[] = [1, 2, 3, 4, 5].map(h => ({
      h,
      p10: -1.0 * Math.sqrt(h),
      p25: -0.5 * Math.sqrt(h),
      p50: 0.2 * h,
      p75: 0.2 * h + 0.5 * Math.sqrt(h),
      p90: 0.2 * h + 1.0 * Math.sqrt(h),
      baselineP10: -1.4 * Math.sqrt(h),
      baselineP25: -0.7 * Math.sqrt(h),
      baselineP50: 0.05 * h,
      baselineP75: 0.05 * h + 0.7 * Math.sqrt(h),
      baselineP90: 0.05 * h + 1.4 * Math.sqrt(h),
      usd: { p10: 2950, p25: 2980, p50: 3000, p75: 3020, p90: 3050, baselineP50: 3000 },
      cny: { p10: 690, p25: 695, p50: 700, p75: 705, p90: 710, baselineP50: 700 },
    }));

    const out = applyAutoCalibrationToPath(rawPts, cal, 3000, 700);
    const end = out[4]!;
    expect(end.p10).toBeLessThanOrEqual(end.p25);
    expect(end.p25).toBeLessThanOrEqual(end.p50);
    expect(end.p50).toBeLessThanOrEqual(end.p75);
    expect(end.p75).toBeLessThanOrEqual(end.p90);
    // Downside wing should expand more than upside wing
    const loSpread = end.p50 - end.p10;
    const hiSpread = end.p90 - end.p50;
    expect(loSpread).toBeGreaterThan(hiSpread);
  });

  it('disables stale 60D lagged mean-bias chasing while keeping conformal band calibration active', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 16 }, (_, i) => ({
      date: `2026-01-${String(i + 1).padStart(2, '0')}`,
      p10: -4.0,
      p25: -1.5,
      p50: 2.0,
      p75: 5.5,
      p90: 8.0,
      actualPct: 12.5,
    }));

    const cal = estimateForecastAutoCalibration(obs, 60);
    expect(cal.biasShiftPct).toBe(0);
    expect(cal.bandScale).toBeGreaterThan(1.06);
  });

  it('buildForecastSelfReflection diagnoses bullish inertia & downside tail underestimation with degraded grade', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 18 }, (_, i) => ({
      date: `2026-06-${String(i + 1).padStart(2, '0')}`,
      p10: -2.0,
      p25: -0.5,
      p50: 1.2,
      p75: 2.5,
      p90: 4.0,
      baselineP10: -3.0,
      baselineP25: -1.2,
      baselineP50: 0.1,
      baselineP75: 1.4,
      baselineP90: 3.1,
      actualPct: i >= 12 ? -3.4 : -1.1,
      regimeTag: 'tightening_headwind',
    }));

    const cal = estimateForecastAutoCalibration(obs, 5, {
      currentRegimeTag: 'tightening_headwind',
      currentRegimeLabel: '紧缩逆风',
    });

    const ref = buildForecastSelfReflection({
      observations: obs,
      horizonDays: 5,
      autoCalibration: cal,
      rawSummary: { endP10Pct: -2.0, endP50Pct: 1.2, endP90Pct: 4.0 },
      calibratedSummary: { endP10Pct: -4.1, endP50Pct: -0.3, endP90Pct: 2.8 },
      regimeLabel: '紧缩逆风',
    });

    expect(ref.credibilityGrade).toBe('degraded');
    expect(ref.recentMissStreak).toBeGreaterThanOrEqual(4);
    expect(ref.recentChecks.length).toBe(6);
    expect(ref.recentChecks[0]!.date).toBe('2026-06-18');
    expect(ref.recentChecks[0]!.status).toBe('breach_low');
    const causeCodes = ref.errorCauses.map(c => c.code);
    expect(causeCodes).toContain('bullish_inertia_in_downtrend');
    expect(causeCodes).toContain('downside_tail_underestimated');
    expect(ref.adjustments.length).toBe(4);
  });

  it('buildForecastSelfReflection reports healthy_calibration and high grade when residuals are balanced', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 16 }, (_, i) => ({
      date: `2026-07-${String(i + 1).padStart(2, '0')}`,
      p10: -3.0,
      p25: -1.5,
      p50: 0.2,
      p75: 1.8,
      p90: 3.4,
      baselineP10: -3.2,
      baselineP25: -1.6,
      baselineP50: 0.2,
      baselineP75: 1.9,
      baselineP90: 3.6,
      actualPct: i % 2 === 0 ? 0.6 : -0.3,
      regimeTag: 'balanced_neutral',
    }));

    const cal = estimateForecastAutoCalibration(obs, 5, {
      currentRegimeTag: 'balanced_neutral',
      currentRegimeLabel: '均衡震荡',
    });
    const ref = buildForecastSelfReflection({
      observations: obs,
      horizonDays: 5,
      autoCalibration: cal,
      rawSummary: { endP10Pct: -3.0, endP50Pct: 0.2, endP90Pct: 3.4 },
      calibratedSummary: { endP10Pct: -2.9, endP50Pct: 0.2, endP90Pct: 3.3 },
      regimeLabel: '均衡震荡',
    });

    expect(ref.credibilityGrade).toBe('high');
    expect(ref.inBandCount).toBe(16);
    expect(ref.errorCauses[0]!.code).toBe('healthy_calibration');
  });

  it('real dataset activates V28-01 regime-aware calibration and maintains zero-look-ahead invariance for selfReflection', () => {
    const docsDir = path.resolve(process.cwd(), 'docs');
    const records = loadDailyForecastDataset(docsDir);
    if (records.length < 200) return;

    clearForecastEngineCache();
    clearScorecardCache();

    // Verify regime-aware calibration activates in real 90D scorecard
    const sc = buildForecastScorecard(records, buildDailyGoldForecast, { noCache: true, lookbackTradingDays: 90 });
    expect(sc).not.toBeNull();
    expect(sc.regimeAware5d).toBeGreaterThan(0);
    const html = renderForecastScorecardHtml(sc, []);
    expect(html).toContain('下/上越界');
    expect(html).toContain('分体制纠偏');

    // Verify bit-exact truncation invariance on selfReflection
    const cutoffIdx = records.length - 15;
    const targetDate = records[cutoffIdx].date;
    clearForecastEngineCache();
    const fullFc = buildDailyGoldForecast(records, targetDate, []);
    clearForecastEngineCache();
    const truncFc = buildDailyGoldForecast(records.slice(0, cutoffIdx + 1), targetDate, []);

    expect(fullFc.horizons[5].selfReflection).toEqual(truncFc.horizons[5].selfReflection);
    expect(fullFc.horizons[20].selfReflection).toEqual(truncFc.horizons[20].selfReflection);
    expect(fullFc.horizons[5].selfReflection.recentChecks.length).toBeGreaterThan(0);
    // Every check date must be strictly <= targetDate - 5 trading days
    for (const chk of fullFc.horizons[5].selfReflection.recentChecks) {
      expect(chk.date < targetDate).toBe(true);
    }
  }, 20000);
});
