// GoldRush v3.1 — Wave 1 / Wave 2 / Wave 3 核心回归测试
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  computeRegimeShrunkDrift,
  buildDemeanedLogFhsPath,
} from '../src/utils/fhs-math.js';
import {
  estimateForecastAutoCalibration,
  type RealizedForecastObservation,
} from '../src/utils/auto-calibration.js';
import { buildReliabilityCard } from '../src/utils/reliability-card.js';
import { recommendPosition } from '../src/utils/position-recommend.js';
import { buildPlainForecastExplanation } from '../src/utils/plain-forecast-explain.js';
import { truncateCleanSentence } from '../src/utils/long-term-outlook.js';
import {
  buildWeeklyReflect,
  formatReflectPromptContext,
  formatWeeklyReflectMarkdown,
} from '../src/utils/weekly-reflect.js';
import {
  evaluateProbFanCalibration,
  isLowSnrNeutral,
} from '../src/utils/prob-calibration.js';
import {
  evaluateDualScore,
  buildDualPrimaryGuidance,
  formatDualScoreMarkdown,
} from '../src/utils/dual-score.js';
import { formatReportMarkdown } from '../src/utils/report-md.js';
import { pickStaleFieldLabels } from '../src/utils/stale-fields.js';
import {
  GOLD_STALE_YELLOW_HOURS,
  GOLD_STALE_RED_HOURS,
  OPTIONAL_STALE_YELLOW_DAYS,
} from '../src/utils/stale-thresholds.js';
import type { DataQualityGate } from '../src/utils/data-quality-gate.js';
import type { PredictionRecentRow } from '../src/utils/prediction-track.js';

const require = createRequire(import.meta.url);

describe('GoldRush v3.1 Wave 1 — 预测去漂移、自动回滚与硬兜底', () => {
  it('B1: computeRegimeShrunkDrift 严格因果且在均线下方/实际利率抬升时收紧 5D/20D 正漂移', () => {
    const prices: number[] = [];
    for (let i = 0; i < 80; i++) {
      prices.push(2500 * Math.pow(1.0025, i));
    }
    const bull5 = computeRegimeShrunkDrift(prices, 79, 5, { ma60DevPct: 2.0, tipsDelta60dBp: -10 });
    const bear5 = computeRegimeShrunkDrift(prices, 79, 5, { ma60DevPct: -2.0, tipsDelta60dBp: 30 });
    const bear20 = computeRegimeShrunkDrift(prices, 79, 20, { ma60DevPct: -2.5, tipsDelta60dBp: 35 });

    // 5D 收缩后漂移远低于无收缩历史均值，均线下方归零
    expect(bull5.shrinkLambda).toBeLessThanOrEqual(0.2);
    expect(bear5.muTarget).toBe(0);
    // 20D 在均线下方 + TIPS 走高时允许轻度负漂移
    expect(bear20.muTarget).toBeLessThanOrEqual(0);

    // 严格零前视：追加未来暴涨价格不得影响 asOfIdx=79 的结果
    const extended = [...prices, 4000, 4500, 5000, 5500, 6000];
    const truncatedRes = computeRegimeShrunkDrift(prices, 79, 20, { ma60DevPct: 1.0 });
    const extendedRes = computeRegimeShrunkDrift(extended, 79, 20, { ma60DevPct: 1.0 });
    expect(extendedRes).toEqual(truncatedRes);

    // buildDemeanedLogFhsPath 支持自定义 muTarget 且不改变默认向后兼容
    const samplePrices = [2000, 2020, 2000, 2020, 2000, 2020];
    const pDefault = buildDemeanedLogFhsPath(samplePrices, 0, 5, 1.0, 0.005);
    const pZeroMu = buildDemeanedLogFhsPath(samplePrices, 0, 5, 1.0, 0.005, 0);
    expect(pZeroMu[4]).toBeLessThan(pDefault[4]);
  });

  it('B2/D2: 方向一致率门控 + 渐进式 regime 权重 (20%~55%) + 下行波动率棘轮', () => {
    const alternating: RealizedForecastObservation[] = Array.from({ length: 35 }, (_, i) => ({
      date: `2026-08-${String((i % 28) + 1).padStart(2, '0')}`,
      p10: -2,
      p25: -1,
      p50: 0.5,
      p75: 1.5,
      p90: 2.5,
      actualPct: i % 2 === 0 ? 1.8 : -0.8,
      regimeTag: 'trend_up',
    }));
    const res = estimateForecastAutoCalibration(alternating, 5, {
      currentRegimeTag: 'trend_up',
      recentVolRatio: 1.4,
    });
    // 符号交替未达 72% 同号门控，不强制挪动 p50 中位数
    expect(res.biasShiftPct).toBe(0);
    // 下行波动率棘轮生效：下沿缩放 >= 1.05
    expect(res.downsideRatchetActive).toBe(true);
    expect(res.lowerBandScale).toBeGreaterThanOrEqual(1.05);
    // 渐进权重上限 <= 0.55
    if (res.effectiveRegimeWeight != null) {
      expect(res.effectiveRegimeWeight).toBeLessThanOrEqual(0.55);
      expect(res.effectiveRegimeWeight).toBeGreaterThanOrEqual(0.20);
    }
  });

  it('D1: 在线药效熔断（forceSafeFallback）强制零偏移与宽保护带', () => {
    const obs: RealizedForecastObservation[] = Array.from({ length: 24 }, (_, i) => ({
      date: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`,
      p10: -1.5,
      p25: -0.6,
      p50: 0.4,
      p75: 1.2,
      p90: 2.0,
      actualPct: -2.2,
    }));
    const safe = estimateForecastAutoCalibration(obs, 5, { forceSafeFallback: true });
    expect(safe.safeFallback).toBe(true);
    expect(safe.mode).toBe('safe_fallback');
    expect(safe.biasShiftPct).toBe(0);
    expect(safe.lowerBandScale).toBeGreaterThanOrEqual(1.0);
    expect(safe.upperBandScale).toBeGreaterThanOrEqual(1.0);
    expect(safe.baselineBlendAlpha).toBeGreaterThanOrEqual(0.25);
  });

  it('A3: quant_missing 不再白送 25/25，且 >=2 维超时硬封顶可信度 <=45、仓位 <=40% 且不高于昨日', () => {
    const greenGate: DataQualityGate = {
      tier: 'green',
      actionable: true,
      overallConfidence: 82,
      goldOk: true,
      anchorDeviationPct: 0.2,
      reasons: [],
      banners: [],
      hasSingleSource: false,
      missingOptional: [],
      staleFields: [],
    };
    const dualMissing = evaluateDualScore(55, null, { dataActionable: true });
    expect(dualMissing.alignment).toBe('quant_missing');

    const card = buildReliabilityCard({
      llmScore: 55,
      direction: 'neutral',
      quantScore: null,
      dataGate: greenGate,
      dual: dualMissing,
      consistency: { level: 'strong', agreeCount: 4, totalCount: 4, summary: '4/4 一致' },
      timedOutDimensions: 3,
      llmStatus: 'quant_fallback',
    });
    const dualFactor = card.factors.find(f => f.name === '双打分');
    expect(dualFactor?.points).toBe(8);
    expect(card.score).toBeLessThanOrEqual(45);
    expect(card.bandHalfWidth).toBeGreaterThanOrEqual(10);

    const pos = recommendPosition({
      llmScore: 72,
      quantScore: 68,
      dataActionable: true,
      dualPolicy: 'both',
      previousTargetPct: 35,
      timedOutDimensions: 2,
    });
    expect(pos.targetPct).toBeLessThanOrEqual(35);
    expect(pos.targetPct).toBeLessThanOrEqual(40);
  });
});

describe('GoldRush v3.1 Wave 2 — 报表修复与通胀双刃剑白话解读', () => {
  it('X2: 高 CPI 与高 TIPS/强 DXY 同屏时拆解“短期抽水 vs 长期托底”', () => {
    const exp = buildPlainForecastExplanation({
      horizonKey: '1y',
      isLongTerm: true,
      spotUsd: 4200,
      spotCny: 980,
      endP50Pct: 8.5,
      endP25Pct: 1.0,
      endP75Pct: 16.0,
      endP10Pct: -6.0,
      endP90Pct: 24.0,
      endP50Usd: 4557,
      endP50Cny: 1063,
      upEndProb: 68,
      maxDdP50: -8.5,
      maxDdP90: -16.2,
      cpiYoY: 3.7,
      tips: 2.78,
      dxy: 104.7,
    });
    const cpiItem = exp.bullishDrivers.find(d => d.title.includes('CPI'));
    expect(cpiItem?.title).toContain('短期抽水');
    expect(cpiItem?.plainText).toContain('双刃剑');
    expect(exp.macroTensionNote).toContain('美元抽水');
    expect(exp.macroTensionNote).toContain('2.78%');
  });

  it('X1: truncateCleanSentence 标点感知截断，杜绝“持有黄；”残句', () => {
    const sample = '央行持续增持黄金储备，长期来看具备显著的抗通胀保值价值，但短期仍受实际利率与美元波动压制。';
    const cut = truncateCleanSentence(sample, 24);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut).not.toMatch(/[，、；：]…$/);
    expect(cut.length).toBeLessThanOrEqual(25);
  });

  it('X1 & C1: reflect 统一 ≥58/≤42 口径、附 Wilson 95% 区间并注入低分档防踏空记忆', () => {
    const rows: PredictionRecentRow[] = [
      {
        date: '2026-11-10',
        llmScore: 28,
        quantScore: 62,
        direction: 'bearish',
        pred: 'down',
        actual5dPct: 3.2,
        hit: false,
        status: 'miss',
        alignPct: -3.2,
        bucketAvgReturn: 0.4,
        vsBucketPct: 2.8,
        quantPred: 'up',
        quantHit: true,
        quantStatus: 'hit',
      },
      {
        date: '2026-11-12',
        llmScore: 30,
        quantScore: 60,
        direction: 'bearish',
        pred: 'down',
        actual5dPct: 2.5,
        hit: false,
        status: 'miss',
        alignPct: -2.5,
        bucketAvgReturn: 0.4,
        vsBucketPct: 2.1,
        quantPred: 'up',
        quantHit: true,
        quantStatus: 'hit',
      },
      {
        date: '2026-11-14',
        llmScore: 64,
        quantScore: 65,
        direction: 'bullish',
        pred: 'up',
        actual5dPct: 1.8,
        hit: true,
        status: 'hit',
        alignPct: 1.8,
        bucketAvgReturn: 0.8,
        vsBucketPct: 1.0,
        quantPred: 'up',
        quantHit: true,
        quantStatus: 'hit',
      },
    ];
    const reflect = buildWeeklyReflect({
      asOf: '2026-11-20',
      days: 14,
      outcomes: rows,
    });
    const md = formatWeeklyReflectMarkdown(reflect);
    expect(md).toContain('≥58');
    expect(md).toContain('≤42');
    expect(md).toContain('95% 区间');
    expect(md).not.toContain('DEFAULT_WEIGHTS');
    expect(md).not.toContain('>55');

    const ctx = formatReflectPromptContext(reflect);
    expect(ctx).toContain('极低分档防踏空记忆');
  });
});

describe('GoldRush v3.1 Wave 3 — SNR 门控、双分主参考与架构加固', () => {
  it('B3: isLowSnrNeutral 随带宽自适应过滤低信噪比样本并透出 directionalCallRatePct', () => {
    expect(isLowSnrNeutral(0.28, -5.0, 5.0)).toBe(true);
    expect(isLowSnrNeutral(0.80, -5.0, 5.0)).toBe(false);

    const rep = evaluateProbFanCalibration([
      { date: '2026-10-01', p10: -5, p25: -2, p50: 0.25, p75: 2, p90: 5, actualPct: -1.0 },
      { date: '2026-10-02', p10: -2, p25: -0.5, p50: 1.5, p75: 2.5, p90: 4, actualPct: 1.8 },
    ], 5);
    expect(rep.directionTotal).toBe(1);
    expect(rep.directionHits).toBe(1);
    expect(rep.directionalCallRatePct).toBe(50);
  });

  it('C3 & X3: 双分主参考提示与日报顶部 30 秒决策卡 + 中文枚举', () => {
    const guidance = buildDualPrimaryGuidance({
      llmHitRate: 45.5,
      llmTotal: 11,
      llmTrailingMisses: 4,
      quantHitRate: 66.7,
      quantTotal: 9,
      midTermHitRate: 86.7,
      midTermTotal: 15,
    });
    expect(guidance).toContain('量化 5日');
    expect(guidance).toContain('中期 20日');

    const dualMd = formatDualScoreMarkdown(evaluateDualScore(40, 62));
    expect(dualMd).toContain('双分冲突');
    expect(dualMd).not.toContain('`hold_on_conflict`');

    const md = formatReportMarkdown({
      timestamp: '2026-12-01T02:00:00.000Z',
      marketData: { london: { price: { value: 4210.5 } } } as any,
      technical: { score: 50, direction: 'neutral', summary: '震荡' } as any,
      fundamental: { score: 50, direction: 'neutral', summary: '中性' } as any,
      sentiment: { score: 50, direction: 'neutral', summary: '中性' } as any,
      fund: { valuation: { level: 'high' } } as any,
      rebuttal: { bearScore: 55, rebuttalStrength: 'moderate', bearPoints: [], bullVulnerabilities: [], tailRisks: [] } as any,
      tailRisks: [],
      dataQuality: { overallConfidence: 82, warnings: [] },
      overall: { score: 55, quantScore: 60, direction: 'neutral', scenarios: {} as any } as any,
    }, 'all', { llmStatus: 'quant_fallback', timedOutDimensions: 3 });

    expect(md).toContain('## ⚡ 30 秒极简决策卡');
    expect(md).toContain('(北京时间)');
    expect(md).toContain('零-LLM 量化兜底');
    expect(md).toContain('偏高（谨慎追高）');
    expect(md).toContain('中等反驳');
  });

  it('E1/E2/E3: stale-thresholds 单源解耦、docs-routes 模块可加载、LLM 回归 fixture 完整', () => {
    expect(GOLD_STALE_YELLOW_HOURS).toBe(48);
    expect(GOLD_STALE_RED_HOURS).toBe(96);
    expect(OPTIONAL_STALE_YELLOW_DAYS).toBe(7);

    const stale = pickStaleFieldLabels({
      london: { price: { value: 4200, verifiedAt: '2026-11-28T00:00:00.000Z' } },
    } as any, '2026-12-01T12:00:00.000Z');
    expect(stale.some(s => s.startsWith('伦敦金'))).toBe(true);

    const docsRoutes = require('../web/routes/docs-routes.cjs');
    expect(typeof docsRoutes.handleDocsRoutes).toBe('function');

    const fixtureDir = path.resolve(process.cwd(), 'test/fixtures/llm');
    for (const name of ['bull-trend.json', 'sharp-pullback.json', 'high-vol-chop.json', 'timeout-fallback.json']) {
      const parsed = JSON.parse(fs.readFileSync(path.join(fixtureDir, name), 'utf-8'));
      expect(parsed.scenario).toBeTruthy();
      expect(parsed.technical?.score).toBeTypeOf('number');
    }
  });
});
