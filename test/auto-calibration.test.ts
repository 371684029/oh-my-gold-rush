import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import {
  estimateForecastAutoCalibration,
  applyAutoCalibrationToPath,
  estimateUpProbFromQuantiles,
  blendDualTrackAdaptive,
  computeAdaptiveReportCalibration,
  type RealizedForecastObservation,
  type ForecastPathPointLike,
} from '../src/utils/auto-calibration.js';

const require = createRequire(import.meta.url);
const { buildDailyGoldForecast, clearForecastEngineCache } = require('../web/forecast-engine.cjs');
const { buildForecastScorecard, clearScorecardCache } = require('../web/forecast-scorecard.cjs');

describe('auto-calibration — 在线自适应共形纠偏引擎', () => {
  it('样本不足时绝不强行纠偏（applied=false, bandScale=1, biasShiftPct=0）', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 5 }, (_, i) => ({
      date: `2026-01-0${i + 1}`,
      p10: -2,
      p25: -1,
      p50: 0,
      p75: 1,
      p90: 2,
      actualPct: 3.5,
    }));
    const res = estimateForecastAutoCalibration(obs, 5);
    expect(res.applied).toBe(false);
    expect(res.mode).toBe('insufficient');
    expect(res.bandScale).toBe(1);
    expect(res.biasShiftPct).toBe(0);
    expect(res.plainSummary).toContain('需满 8 组');
  });

  it('5 日区间过宽时允许收到 0.90 以下', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 24 }, (_, i) => ({
      date: `2026-04-${String(i + 1).padStart(2, '0')}`,
      p10: -4,
      p25: -2,
      p50: 0,
      p75: 2,
      p90: 4,
      actualPct: (i % 5) * 0.1 - 0.2,
    }));
    const res = estimateForecastAutoCalibration(obs, 5);
    expect(res.rawCoverage80Pct).toBeGreaterThan(88);
    expect(res.bandScale).toBeLessThan(0.95);
    expect(res.bandScale).toBeGreaterThanOrEqual(0.82);
  });

  it('历史区间明显过窄时自动放大带宽（bandScale > 1.06）', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 16 }, (_, i) => ({
      date: `2026-02-${String(i + 1).padStart(2, '0')}`,
      p10: -1.5,
      p25: -0.7,
      p50: 0,
      p75: 0.7,
      p90: 1.5,
      actualPct: i % 2 === 0 ? 2.6 : -2.4,
    }));
    const res = estimateForecastAutoCalibration(obs, 5);
    expect(res.applied).toBe(true);
    expect(res.mode).toBe('widened');
    expect(res.bandScale).toBeGreaterThan(1.1);
    expect(res.bandScale).toBeLessThanOrEqual(1.55);
    expect(res.rawCoverage80Pct).toBe(0);
    expect(res.plainSummary).toContain('自动加宽');
  });

  it('历史模型持续偏乐观时自动下调中位线（biasShiftPct < 0）', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 18 }, (_, i) => ({
      date: `2026-03-${String(i + 1).padStart(2, '0')}`,
      p10: -1.0,
      p25: 0.5,
      p50: 2.0,
      p75: 3.5,
      p90: 5.0,
      actualPct: -0.8 + (i % 3) * 0.2,
    }));
    const res = estimateForecastAutoCalibration(obs, 5);
    expect(res.applied).toBe(true);
    expect(res.biasShiftPct).toBeLessThan(-0.4);
    expect(res.biasShiftPct).toBeGreaterThanOrEqual(-2.8);
    expect(res.plainSummary).toContain('下调');
  });

  it('条件模型近期明显跑输无条件基准时启用技能门控收缩（baselineBlendAlpha > 0）', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 14 }, (_, i) => ({
      date: `2026-04-${String(i + 1).padStart(2, '0')}`,
      p10: 1.0,
      p25: 2.0,
      p50: 3.0,
      p75: 4.0,
      p90: 5.0,
      baselineP10: -2.0,
      baselineP25: -0.8,
      baselineP50: 0.1,
      baselineP75: 1.0,
      baselineP90: 2.2,
      actualPct: i % 2 === 0 ? 0.2 : -0.4,
    }));
    const res = estimateForecastAutoCalibration(obs, 5);
    expect(res.rawCrpss).not.toBeNull();
    expect(res.rawCrpss!).toBeLessThan(-0.015);
    expect(res.baselineBlendAlpha).toBeGreaterThanOrEqual(0.10);
    expect(res.baselineBlendAlpha).toBeLessThanOrEqual(0.40);
  });

  it('applyAutoCalibrationToPath 保证五分位严格单调且 USD/CNY 同步缩放', () => {
    const rawPts: ForecastPathPointLike[] = [1, 2, 3, 4, 5].map(h => ({
      h,
      p10: -1.2 * Math.sqrt(h),
      p25: -0.6 * Math.sqrt(h),
      p50: 0.3 * h,
      p75: 0.3 * h + 0.6 * Math.sqrt(h),
      p90: 0.3 * h + 1.2 * Math.sqrt(h),
      baselineP50: 0.05 * h,
      usd: {
        p10: 3000 * (1 - 0.012 * Math.sqrt(h)),
        p25: 3000 * (1 - 0.006 * Math.sqrt(h)),
        p50: 3000 * (1 + 0.003 * h),
        p75: 3000 * (1 + 0.003 * h + 0.006 * Math.sqrt(h)),
        p90: 3000 * (1 + 0.003 * h + 0.012 * Math.sqrt(h)),
        baselineP50: 3000 * (1 + 0.0005 * h),
      },
      cny: {
        p10: 700 * (1 - 0.012 * Math.sqrt(h)),
        p25: 700 * (1 - 0.006 * Math.sqrt(h)),
        p50: 700 * (1 + 0.003 * h),
        p75: 700 * (1 + 0.003 * h + 0.006 * Math.sqrt(h)),
        p90: 700 * (1 + 0.003 * h + 0.012 * Math.sqrt(h)),
        baselineP50: 700 * (1 + 0.0005 * h),
      },
    }));

    const cal = {
      applied: true,
      horizonDays: 5,
      observedSamples: 20,
      rawCoverage80Pct: 60,
      rawMeanBiasPct: -1.2,
      rawMeanCrps: 1.8,
      rawCrpss: -0.05,
      biasShiftPct: -0.8,
      bandScale: 1.35,
      baselineBlendAlpha: 0.15,
      mode: 'widened' as const,
      badge: '自动纠偏 · 区间×1.35 · 中位-0.8%',
      plainSummary: '测试',
    };

    const out = applyAutoCalibrationToPath(rawPts, cal, 3000, 700);
    expect(out.length).toBe(5);
    for (const pt of out) {
      expect(pt.p10).toBeLessThanOrEqual(pt.p25);
      expect(pt.p25).toBeLessThanOrEqual(pt.p50);
      expect(pt.p50).toBeLessThanOrEqual(pt.p75);
      expect(pt.p75).toBeLessThanOrEqual(pt.p90);
      expect(pt.usd.p10).toBeLessThanOrEqual(pt.usd.p50);
      expect(pt.usd.p50).toBeLessThanOrEqual(pt.usd.p90);
      expect(pt.cny.p10).toBeLessThanOrEqual(pt.cny.p50);
      expect(pt.cny.p50).toBeLessThanOrEqual(pt.cny.p90);
    }
    // 终点带宽应明显大于原始带宽
    const rawW = rawPts[4]!.p90 - rawPts[4]!.p10;
    const calW = out[4]!.p90 - out[4]!.p10;
    expect(calW).toBeGreaterThan(rawW * 1.25);
  });

  it('estimateUpProbFromQuantiles 分布对称时约 50%，偏正时 >50%，偏负时 <50%', () => {
    expect(estimateUpProbFromQuantiles({ p10: -4, p25: -2, p50: 0, p75: 2, p90: 4 })).toBe(50);
    expect(estimateUpProbFromQuantiles({ p10: -1, p25: 1, p50: 3, p75: 5, p90: 8 })).toBeGreaterThan(75);
    expect(estimateUpProbFromQuantiles({ p10: -8, p25: -5, p50: -3, p75: -1, p90: 1 })).toBeLessThan(25);
  });

  it('blendDualTrackAdaptive 与 computeAdaptiveReportCalibration 正确融合双体系可靠度并安全限幅', () => {
    const dual = blendDualTrackAdaptive({
      llmScore: 66,
      quantScore: 48,
      llmHits: 5,
      llmTotal: 11,
      quantHits: 7,
      quantTotal: 9,
    });
    expect(dual.applied).toBe(true);
    expect(dual.quantWeight).toBeGreaterThan(dual.llmWeight);
    expect(dual.quantWeight).toBeLessThanOrEqual(0.70);
    expect(dual.llmWeight).toBeGreaterThanOrEqual(0.30);
    expect(dual.adaptiveScore).toBeLessThan(60);

    const rep = computeAdaptiveReportCalibration({
      rawScore: 70,
      bucketOffset: -4,
      rollingWinRateResidual: -0.25,
      rollingSampleSize: 20,
      dualTrack: {
        quantScore: 50,
        llmHits: 5,
        llmTotal: 11,
        quantHits: 7,
        quantTotal: 9,
      },
    });
    expect(rep.applied).toBe(true);
    expect(rep.totalOffset).toBeGreaterThanOrEqual(-8);
    expect(rep.totalOffset).toBeLessThanOrEqual(8);
    expect(rep.calibratedScore).toBe(70 + rep.totalOffset);
    expect(rep.dualTrackBlend?.applied).toBe(true);
  });

  it('forecast-engine 端到端严格零前视截断不变性（引入自动纠偏后仍逐比特一致）', () => {
    clearForecastEngineCache();
    clearScorecardCache();
    // 构造 160 天确定性合成序列（含先稳后震荡行情，触发在线共形纠偏）
    const records = Array.from({ length: 160 }, (_, i) => {
      const d = new Date(Date.UTC(2025, 0, 1 + i));
      const date = d.toISOString().slice(0, 10);
      const wave = i < 110 ? Math.sin(i / 6) * 22 : Math.sin(i / 2.3) * 85;
      const londonClose = Math.round((2700 + i * 2.4 + wave) * 100) / 100;
      return {
        date,
        londonClose,
        usdCnyRate: 7.22,
        tipsYield: 1.9 + Math.sin(i / 14) * 0.2,
        dxy: 103.5 + Math.cos(i / 11) * 1.8,
        us10y: 4.3,
        overallScore: 55,
        quantScore: 54,
        gate: { tier: 'green', actionable: true },
      };
    });

    const targetIdx = 140;
    const targetDate = records[targetIdx]!.date;

    const fullFc = buildDailyGoldForecast(records, targetDate, []);
    clearForecastEngineCache();
    const truncFc = buildDailyGoldForecast(records.slice(0, targetIdx + 1), targetDate, []);

    expect(fullFc.horizons['5'].summary.endP50Pct).toBe(truncFc.horizons['5'].summary.endP50Pct);
    expect(fullFc.horizons['5'].summary.endP10Pct).toBe(truncFc.horizons['5'].summary.endP10Pct);
    expect(fullFc.horizons['5'].summary.endP90Pct).toBe(truncFc.horizons['5'].summary.endP90Pct);
    expect(fullFc.horizons['5'].autoCalibration).toEqual(truncFc.horizons['5'].autoCalibration);
    expect(fullFc.horizons['5'].plainExplain.headline).toBe(truncFc.horizons['5'].plainExplain.headline);
    expect(fullFc.horizons['5'].summary.rawSummary).toBeDefined();

    const sc = buildForecastScorecard(records, buildDailyGoldForecast, { noCache: true });
    expect(sc).not.toBeNull();
    expect(sc.rawHorizon5d).toBeDefined();
    expect(sc.horizon5d).toBeDefined();
  });
});
