// GoldRush v2.7 — 严格零前视「在线自动纠偏与自适应共形校准」引擎（纯函数，零 DB/网络依赖）
//
// 核心解决“分析报告与走势预测有时候准、有时候不准”的两大结构性问题：
//   1. 走势预测扇面（/forecast）：基于严格已走完的过去实盘误差（t + H <= asOf），执行：
//      - 指数加权中心漂移纠偏（EWMA Bias Correction，消除系统性偏乐观/偏悲观）
//      - 自适应共形带宽缩放（Adaptive Conformal Scale，把 P10–P90 实盘覆盖率自动拉回 75%–85% 目标带）
//      - 技能门控均值收缩（Skill-Gated Shrinkage，近期条件模型跑输基准时自动减缓方向押注）
//   2. 分析报告评分（CLI analysis + Web 报告）：
//      - 滚动近期偏差 + 分桶经验贝叶斯双层平滑纠偏（安全限幅 [-8, +8]）
//      - 双体系（LLM vs 量化）历史命中率 Beta-Binomial 动态可靠度加权参考分

import { computeFiveQuantileCrps } from './prob-calibration.js';

export interface RealizedForecastObservation {
  date: string;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  baselineP10?: number | null;
  baselineP25?: number | null;
  baselineP50?: number | null;
  baselineP75?: number | null;
  baselineP90?: number | null;
  /** 事后已走完的真实涨跌幅（%，严格满足观测日 + H <= asOf） */
  actualPct: number;
  /** 该历史观测日当日严格因果判定的宏观体制标签（V28-01 分体制纠偏） */
  regimeTag?: string | null;
  /** 可选：用于长期重叠月窗降权（如 1/overlapFactor） */
  obsWeight?: number;
}

export interface ForecastAutoCalibrationResult {
  applied: boolean;
  horizonDays: number;
  observedSamples: number;
  /** 纠偏前历史观测 P10–P90 实盘覆盖率（%） */
  rawCoverage80Pct: number | null;
  /** 纠偏前跌破下沿 P10 占比（%）与突破上沿 P90 占比（%），用于透明展示尾翼对称度 */
  rawLowerBreachPct?: number | null;
  rawUpperBreachPct?: number | null;
  /** 纠偏后参考覆盖率（%，用于长期/审计展示） */
  calibratedCoverage80Pct?: number | null;
  /** 纠偏前历史平均残差 actual - p50（%，负=原模型偏乐观，正=原模型偏悲观） */
  rawMeanBiasPct: number | null;
  /** 纠偏前 CRPS 与相对无条件基准的 CRPSS */
  rawMeanCrps: number | null;
  rawCrpss: number | null;
  /** 本次施加到终点中位线的漂移修正量（%） */
  biasShiftPct: number;
  /** 本次施加到概率扇面带宽的综合共形缩放倍率（>1 加宽防低估风险，<1 温和收紧） */
  bandScale: number;
  /** 非对称共形下沿缩放倍率（专治下跌肥尾低估，施加于 P10/P25） */
  lowerBandScale?: number;
  /** 非对称共形上沿缩放倍率（施加于 P75/P90） */
  upperBandScale?: number;
  /** 技能门控：当条件模型近期跑输基准时向基准收缩的比例（0..0.40） */
  baselineBlendAlpha: number;
  /** 状态分类：normal / widened / tightened / bias_corrected / safe_fallback / insufficient */
  mode: 'normal' | 'widened' | 'tightened' | 'bias_corrected' | 'safe_fallback' | 'insufficient';
  /** V31-D1：药效熔断自动回滚保护是否激活 */
  safeFallback?: boolean;
  /** V31-D2：实际生效的同体制混合权重（随样本量渐进） */
  effectiveRegimeWeight?: number;
  /** V31-D2：波动扩张左尾棘轮是否生效 */
  downsideRatchetActive?: boolean;
  /** V28-01：是否启用了分宏观体制专属纠偏（同体制样本 >= 12 时渐进混合） */
  regimeAware?: boolean;
  regimeTag?: string | null;
  regimeLabel?: string | null;
  regimeSampleCount?: number;
  /** V28-04：长期月线校准时的等效独立周期数 */
  effectiveIndependentPeriods?: number;
  /** 给专业用户看的紧凑审计标签 */
  badge: string;
  /** 给非金融用户看的白话自动纠偏说明 */
  plainSummary: string;
}

export interface DualTrackReliabilityResult {
  applied: boolean;
  llmWeight: number;
  quantWeight: number;
  llmPosteriorAccPct: number;
  quantPosteriorAccPct: number;
  adaptiveScore: number;
  rawLlmScore: number;
  rawQuantScore: number;
  plainReason: string;
}

export interface AdaptiveReportCalibrationResult {
  rawScore: number;
  calibratedScore: number;
  totalOffset: number;
  bucketOffset: number;
  rollingBiasOffset: number;
  applied: boolean;
  dualTrackBlend: DualTrackReliabilityResult | null;
  plainReason: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round(v: number, digits = 2): number {
  const m = Math.pow(10, digits);
  return Math.round(v * m) / m;
}

/** 计算带权重的经验分位数（用于共形非一致性分数的 80% 分位） */
function weightedEmpiricalQuantile(values: number[], weights: number[], q: number): number {
  if (values.length === 0) return 1;
  const pairs = values
    .map((v, i) => ({ v, w: Math.max(0, weights[i] ?? 0) }))
    .sort((a, b) => a.v - b.v);
  const totalW = pairs.reduce((s, p) => s + p.w, 0);
  if (totalW <= 0) return pairs[Math.floor(pairs.length * q)]?.v ?? 1;
  const target = q * totalW;
  let acc = 0;
  for (const p of pairs) {
    acc += p.w;
    if (acc >= target) return p.v;
  }
  return pairs[pairs.length - 1]!.v;
}

/** 内部工具：对任意一组已实现观测计算 EWMA 偏差与有限样本非对称共形带宽倍率 */
function computeSubsetConformalStats(
  subset: RealizedForecastObservation[],
  horizonDays: number,
  halfLife: number,
  targetCov: number,
  maxBiasCap: number,
  deadzone: number,
): {
  n: number;
  rawCoverage80Pct: number;
  ewmaBias: number;
  biasShiftRaw: number;
  conformalTargetScale: number;
  blendedScale: number;
  lowerScale: number;
  upperScale: number;
} {
  const n = subset.length;
  const decay = Math.LN2 / Math.max(2, halfLife);
  const weights: number[] = [];
  for (let i = 0; i < n; i++) {
    const age = n - 1 - i;
    const baseW = Number.isFinite(subset[i]!.obsWeight) && (subset[i]!.obsWeight ?? 0) > 0
      ? (subset[i]!.obsWeight as number)
      : 1;
    weights.push(Math.exp(-decay * age) * baseW);
  }
  const wSum = weights.reduce((a, b) => a + b, 0) || 1;

  let in80W = 0;
  let wBiasSum = 0;
  for (let i = 0; i < n; i++) {
    const o = subset[i]!;
    const w = weights[i]!;
    if (o.actualPct >= o.p10 && o.actualPct <= o.p90) in80W += w;
    wBiasSum += w * (o.actualPct - o.p50);
  }
  const ewmaBias = wBiasSum / wSum;
  // B2 (v3.1): 方向一致率门控 — 仅在近窗残差存在持续单边偏差（同向占比 >= 72%）时才允许中心追偏，
  // 杜绝震荡反转市里 EWMA 滞后追偏把 5D/20D 方向越纠越反
  const recentForSign = subset.slice(-15);
  let posErr = 0;
  let negErr = 0;
  for (const o of recentForSign) {
    const err = o.actualPct - o.p50;
    if (err > 0.15) posErr++;
    else if (err < -0.15) negErr++;
  }
  const signTotal = posErr + negErr;
  const dominantSignRatio = signTotal > 0 ? Math.max(posErr, negErr) / signTotal : 0;
  const biasSignConsistent = signTotal >= 6 && dominantSignRatio >= 0.72;

  const biasShrink = n / (n + 14);
  const effectiveBiasRaw = maxBiasCap > 0 && biasSignConsistent && Math.abs(ewmaBias) > deadzone
    ? Math.sign(ewmaBias) * (Math.abs(ewmaBias) - deadzone * 0.5) * 0.45 * biasShrink
    : 0;
  const biasShiftRaw = maxBiasCap > 0 ? clamp(effectiveBiasRaw, -maxBiasCap, maxBiasCap) : 0;

  // 有限样本共形分位修正（Romano-Patterson-Candès / Vovk）：
  // 小样本下直接使用 0.80/0.90 会系统性低估覆盖率，加入 (1-q)/(n+1) 有限样本余量
  const qSym = Math.min(0.92, targetCov + (1 - targetCov) / (n + 1) + 0.02);
  const qTail = Math.min(0.95, 0.90 + 0.10 / (n + 1) + 0.01);

  // 仅减去 0.25 * biasShiftRaw（而非 0.60），防止样本内去偏低估真实样本外残差宽度
  const nonconformityRatios: number[] = [];
  const lowerRatios: number[] = [];
  const upperRatios: number[] = [];
  for (let i = 0; i < n; i++) {
    const o = subset[i]!;
    const center = o.p50 + biasShiftRaw * 0.25;
    const halfWidth = Math.max(0.35, (o.p90 - o.p10) / 2);
    const centeredErr = Math.abs(o.actualPct - center);
    nonconformityRatios.push(clamp(centeredErr / halfWidth, 0.25, 2.5));

    const loHalf = Math.max(0.35, o.p50 - o.p10);
    const hiHalf = Math.max(0.35, o.p90 - o.p50);
    lowerRatios.push(clamp(Math.max(0, center - o.actualPct) / loHalf, 0.25, 2.5));
    upperRatios.push(clamp(Math.max(0, o.actualPct - center) / hiHalf, 0.25, 2.5));
  }
  const conformalTargetScale = weightedEmpiricalQuantile(nonconformityRatios, weights, qSym);
  const scaleShrink = n / (n + 5);
  const blendedScale = 1 + (conformalTargetScale - 1) * scaleShrink;

  // 分层收缩非对称共形尾翼缩放：
  // 样本越多越信任单侧尾部残差；同时用 floor = Math.min(blendedScale, 0.95) 防止安静单侧过度收窄引发反弹越界
  const lowerTarget = weightedEmpiricalQuantile(lowerRatios, weights, qTail);
  const upperTarget = weightedEmpiricalQuantile(upperRatios, weights, qTail);
  const lowerRaw = 1 + (lowerTarget - 1) * scaleShrink;
  const upperRaw = 1 + (upperTarget - 1) * scaleShrink;
  const asymWeight = 0.60 * (n / (n + 14));
  const rawCoverage80Pct = round((in80W / wSum) * 100, 1);
  // 5 日覆盖明显高于名义 80% 时，允许共形缩放收到 0.82，把过宽区间收回目标带。
  // 20 日及以上仍保留 0.95 下限，避免中期区间被安静样本收得过窄。
  const tightenFloor = horizonDays <= 5 && rawCoverage80Pct > 88 ? 0.82 : 0.95;
  const quietTailFloor = Math.min(blendedScale, tightenFloor);
  const lowerScale = Math.max(quietTailFloor, blendedScale * (1 - asymWeight) + lowerRaw * asymWeight);
  const upperScale = Math.max(quietTailFloor, blendedScale * (1 - asymWeight) + upperRaw * asymWeight);

  return {
    n,
    rawCoverage80Pct,
    ewmaBias,
    biasShiftRaw,
    conformalTargetScale,
    blendedScale,
    lowerScale,
    upperScale,
  };
}

/**
 * 基于严格已实现的历史预测-实盘观测序列（按时间升序，最新在末尾），
 * 计算在线自适应共形纠偏参数（零前视泄漏）。
 *
 * V28-01 分体制层次化共形纠偏：
 *   - 若提供 currentRegimeTag 且历史同体制样本 >= regimeMinSamples（默认 12），
 *     采用 70% 同体制估计 + 30% 全局估计的层次化混合，兼顾体制响应速度与小样本稳健性；
 *   - 若同体制样本 < 12，平滑回退至全局估计并透明标注。
 */
export function estimateForecastAutoCalibration(
  observations: RealizedForecastObservation[],
  horizonDays: number,
  options: {
    minSamples?: number;
    halfLifeObs?: number;
    targetCoverage80?: number;
    currentRegimeTag?: string | null;
    currentRegimeLabel?: string | null;
    regimeMinSamples?: number;
    regimeBlendWeight?: number;
    /** V31-D2：近 10 日与近 60 日实现波动率之比（>1.25 时触发下跌左尾棘轮保护） */
    recentVolRatio?: number | null;
    /** V31-D1：由调用方传入的历史连续降级状态（可选；同时内置严格因果自检） */
    forceSafeFallback?: boolean;
  } = {},
): ForecastAutoCalibrationResult {
  const minSamples = options.minSamples ?? 8;
  const halfLife = options.halfLifeObs ?? 10;
  const targetCov = options.targetCoverage80 ?? 0.80;
  const currentRegimeTag = options.currentRegimeTag ?? null;
  const currentRegimeLabel = options.currentRegimeLabel ?? null;
  const regimeMinSamples = options.regimeMinSamples ?? 12;

  const valid = (observations || []).filter(
    o => Number.isFinite(o.actualPct) && Number.isFinite(o.p10) && Number.isFinite(o.p50) && Number.isFinite(o.p90),
  );
  const n = valid.length;
  const sameRegime = currentRegimeTag
    ? valid.filter(o => o.regimeTag === currentRegimeTag)
    : [];

  if (n < minSamples) {
    return {
      applied: false,
      horizonDays,
      observedSamples: n,
      rawCoverage80Pct: null,
      rawLowerBreachPct: null,
      rawUpperBreachPct: null,
      rawMeanBiasPct: null,
      rawMeanCrps: null,
      rawCrpss: null,
      biasShiftPct: 0,
      bandScale: 1,
      lowerBandScale: 1,
      upperBandScale: 1,
      baselineBlendAlpha: 0,
      mode: 'insufficient',
      safeFallback: false,
      regimeAware: false,
      regimeTag: currentRegimeTag,
      regimeLabel: currentRegimeLabel,
      regimeSampleCount: sameRegime.length,
      badge: `纠偏待积累 (${n}/${minSamples})`,
      plainSummary: `目前已验证的历史样本为 ${n} 组（需满 ${minSamples} 组才开启自动纠偏），当前先按原始历史规律展示，避免样本太少反而调偏。`,
    };
  }

  // 1) 全局统计（作为基线 + 层次化回退底座）
  //    B2 (v3.1)：带宽校准与中心追偏解耦 — 大幅收紧 5D/20D 中心漂移上限（5D: 0.6%, 20D: 1.5%, 60D: 0），
  //    把纠偏算力集中到非对称上下尾安全垫（P10/P90）
  const maxBiasCap = horizonDays <= 5 ? 0.60 : horizonDays <= 20 ? 1.50 : 0;
  const deadzone = horizonDays <= 5 ? 0.40 : 0.70;
  const globalStats = computeSubsetConformalStats(valid, horizonDays, halfLife, targetCov, maxBiasCap, deadzone);

  // 全局未加权实盘覆盖率、下/上尾越界比例与 CRPS / CRPSS 审计
  let in80Count = 0;
  let breachLowCount = 0;
  let breachHighCount = 0;
  let crpsSum = 0;
  let baseCrpsSum = 0;
  let baseCrpsN = 0;
  for (let i = 0; i < n; i++) {
    const o = valid[i]!;
    if (o.actualPct < o.p10) breachLowCount++;
    else if (o.actualPct > o.p90) breachHighCount++;
    else in80Count++;
    crpsSum += computeFiveQuantileCrps(o.actualPct, o);
    if (
      o.baselineP10 != null && o.baselineP25 != null && o.baselineP50 != null
      && o.baselineP75 != null && o.baselineP90 != null
    ) {
      baseCrpsSum += computeFiveQuantileCrps(o.actualPct, {
        p10: o.baselineP10,
        p25: o.baselineP25,
        p50: o.baselineP50,
        p75: o.baselineP75,
        p90: o.baselineP90,
      });
      baseCrpsN++;
    }
  }
  const rawCoverage80Pct = round((in80Count / n) * 100, 1);
  const rawLowerBreachPct = round((breachLowCount / n) * 100, 1);
  const rawUpperBreachPct = round((breachHighCount / n) * 100, 1);
  const rawMeanCrps = round(crpsSum / n, 3);
  const baseCrps = baseCrpsN > 0 ? baseCrpsSum / baseCrpsN : null;
  const rawCrpss = baseCrps != null && baseCrps > 0 ? round(1 - rawMeanCrps / baseCrps, 3) : null;

  // 2) V31-D2 分宏观体制渐进阻尼混合：按同体制样本量渐进赋权 [0.20, 0.55]（避免刚满 12 笔就 70% 剧烈换挡）
  const effectiveRegimeWeight = options.regimeBlendWeight != null
    ? clamp(options.regimeBlendWeight, 0.20, 0.85)
    : round(clamp(0.20 + Math.max(0, sameRegime.length - regimeMinSamples) * 0.025, 0.20, 0.55), 2);

  let regimeAware = false;
  let finalBiasRaw = globalStats.biasShiftRaw;
  let finalLowerScaleRaw = globalStats.lowerScale;
  let finalUpperScaleRaw = globalStats.upperScale;
  let displayEwmaBias = globalStats.ewmaBias;
  let displayCoveragePct = rawCoverage80Pct;

  if (currentRegimeTag && sameRegime.length >= regimeMinSamples) {
    regimeAware = true;
    const regStats = computeSubsetConformalStats(sameRegime, horizonDays, Math.max(6, Math.round(halfLife * 0.85)), targetCov, maxBiasCap, deadzone);
    // 先把全局与同体制单分量限幅到安全区间 [0.85, 1.60] 再混合，防止全局极端尾值盖过渐进体制信号
    const gLo = clamp(globalStats.lowerScale, 0.85, 1.60);
    const gHi = clamp(globalStats.upperScale, 0.85, 1.55);
    const rLo = clamp(regStats.lowerScale, 0.85, 1.60);
    const rHi = clamp(regStats.upperScale, 0.85, 1.55);
    finalBiasRaw = effectiveRegimeWeight * regStats.biasShiftRaw + (1 - effectiveRegimeWeight) * globalStats.biasShiftRaw;
    finalLowerScaleRaw = effectiveRegimeWeight * rLo + (1 - effectiveRegimeWeight) * gLo;
    finalUpperScaleRaw = effectiveRegimeWeight * rHi + (1 - effectiveRegimeWeight) * gHi;
    displayEwmaBias = effectiveRegimeWeight * regStats.ewmaBias + (1 - effectiveRegimeWeight) * globalStats.ewmaBias;
    const regIn80 = sameRegime.filter(o => o.actualPct >= o.p10 && o.actualPct <= o.p90).length;
    displayCoveragePct = round((regIn80 / sameRegime.length) * 100, 1);
  }

  // V31-D2 波动扩张左尾棘轮（Downside Ratchet）：近 10 日波动显著高于 60 日常态时，禁止收窄下沿安全垫
  const recentVolRatio = options.recentVolRatio ?? null;
  let downsideRatchetActive = false;
  if (recentVolRatio != null && Number.isFinite(recentVolRatio) && recentVolRatio > 1.25) {
    if (finalLowerScaleRaw < 1.05) {
      finalLowerScaleRaw = 1.05;
      downsideRatchetActive = true;
    }
  }

  // V31-D1 严格因果药效熔断自动回滚自检（Auto-Rollback Guard）：
  // 用前段历史估出的参数在最近 8 笔已到期样本上做严格样本外回检；若近期纠偏后 CRPS 持续劣于原始模型且覆盖偏低，
  // 或调用方显式检测到连续 2 次 degraded，自动切回稳健兜底模式（safe_fallback）
  let safeFallback = Boolean(options.forceSafeFallback);
  if (!safeFallback && n >= 16) {
    const splitIdx = n - 8;
    const trainSlice = valid.slice(0, splitIdx);
    const evalSlice = valid.slice(splitIdx);
    const trainStats = computeSubsetConformalStats(trainSlice, horizonDays, halfLife, targetCov, maxBiasCap, deadzone);
    let rawEvalCrps = 0;
    let calEvalCrps = 0;
    let calIn80 = 0;
    for (const o of evalSlice) {
      rawEvalCrps += computeFiveQuantileCrps(o.actualPct, o);
      const mid = o.p50 + trainStats.biasShiftRaw;
      const calQ = {
        p10: mid - Math.max(0.05, (o.p50 - o.p10) * trainStats.lowerScale),
        p25: mid - Math.max(0.02, (o.p50 - o.p25) * trainStats.lowerScale),
        p50: mid,
        p75: mid + Math.max(0.02, (o.p75 - o.p50) * trainStats.upperScale),
        p90: mid + Math.max(0.05, (o.p90 - o.p50) * trainStats.upperScale),
      };
      calEvalCrps += computeFiveQuantileCrps(o.actualPct, calQ);
      if (o.actualPct >= calQ.p10 && o.actualPct <= calQ.p90) calIn80++;
    }
    const avgRawEval = rawEvalCrps / evalSlice.length;
    const avgCalEval = calEvalCrps / evalSlice.length;
    const calEvalCov = (calIn80 / evalSlice.length) * 100;
    if (avgCalEval > avgRawEval + 0.12 && calEvalCov < 70) {
      safeFallback = true;
    }
  }

  // 3) 技能门控收缩：若近期条件预测跑输无条件基准（CRPSS < -0.01），自动向基准平滑靠拢
  let baselineBlendAlpha = 0;
  if (rawCrpss != null && rawCrpss < -0.01) {
    baselineBlendAlpha = round(clamp((-rawCrpss) * 3.5, 0.12, 0.40), 2);
  }

  let biasShiftPct = maxBiasCap > 0 ? round(clamp(finalBiasRaw, -maxBiasCap, maxBiasCap), 2) : 0;
  const bandFloor = horizonDays <= 5 && rawCoverage80Pct > 88 ? 0.82 : 0.90;
  let lowerBandScale = round(clamp(finalLowerScaleRaw, bandFloor, 1.60), 2);
  let upperBandScale = round(clamp(finalUpperScaleRaw, bandFloor, 1.55), 2);

  if (safeFallback) {
    // 药效熔断安全兜底：停止中心追偏、禁止激进收窄区间、提高基准收缩下限
    biasShiftPct = 0;
    lowerBandScale = round(clamp(Math.max(1.0, globalStats.lowerScale, downsideRatchetActive ? 1.05 : 1.0), 1.0, 1.60), 2);
    upperBandScale = round(clamp(Math.max(1.0, globalStats.upperScale), 1.0, 1.55), 2);
    baselineBlendAlpha = round(Math.max(baselineBlendAlpha, 0.25), 2);
  }

  const bandScale = round(clamp((lowerBandScale + upperBandScale) / 2, bandFloor, 1.55), 2);

  const significantBias = Math.abs(biasShiftPct) >= 0.25;
  const significantWiden = bandScale >= 1.06 || lowerBandScale >= 1.08 || upperBandScale >= 1.08;
  const significantTighten = !safeFallback && !significantWiden && bandScale <= 0.94;
  const isAsymmetric = Math.abs(lowerBandScale - upperBandScale) >= 0.08;
  const applied = safeFallback || significantBias || significantWiden || significantTighten || baselineBlendAlpha > 0;

  const regimeShort = currentRegimeLabel || (
    currentRegimeTag === 'stagflation_haven' ? '滞胀避险'
    : currentRegimeTag === 'high_vol_crisis' ? '高波避险'
    : currentRegimeTag === 'tightening_headwind' ? '紧缩逆风'
    : currentRegimeTag === 'easing_tailwind' ? '宽松顺风'
    : currentRegimeTag === 'balanced_neutral' ? '均衡震荡'
    : null
  );
  const regimePrefix = regimeAware && regimeShort ? `${regimeShort}体制纠偏` : '自动纠偏';

  let mode: ForecastAutoCalibrationResult['mode'] = 'normal';
  let badge = regimeAware && regimeShort
    ? `${regimeShort}体制校准健康 · 无需纠偏`
    : '校准健康 · 无需纠偏';
  if (safeFallback) {
    mode = 'safe_fallback';
    badge = `药效熔断 · 稳健兜底 (下×${lowerBandScale.toFixed(2)}/上×${upperBandScale.toFixed(2)} · 基准${Math.round(baselineBlendAlpha * 100)}%)`;
  } else if (significantWiden) {
    mode = 'widened';
    const scaleTag = isAsymmetric
      ? `下沿×${lowerBandScale.toFixed(2)}/上沿×${upperBandScale.toFixed(2)}`
      : `区间×${bandScale.toFixed(2)}`;
    badge = `${regimePrefix} · ${scaleTag}${significantBias ? ` · 中位${biasShiftPct > 0 ? '+' : ''}${biasShiftPct}%` : ''}`;
  } else if (significantTighten) {
    mode = 'tightened';
    badge = `${regimePrefix} · 区间收紧×${bandScale.toFixed(2)}`;
  } else if (significantBias || baselineBlendAlpha > 0) {
    mode = 'bias_corrected';
    badge = significantBias
      ? `${regimePrefix} · 中位${biasShiftPct > 0 ? '+' : ''}${biasShiftPct}%`
      : `${regimePrefix} · 基准回缩${Math.round(baselineBlendAlpha * 100)}%`;
  }

  // 4) 生成非金融人士也能看懂的白话纠偏说明
  const actions: string[] = [];
  if (safeFallback) {
    actions.push(`近期自校准在急变行情下药效走弱，系统已自动熔断回滚至稳健兜底：暂停中心追偏、只保底加宽不收窄（下×${lowerBandScale.toFixed(2)}/上×${upperBandScale.toFixed(2)}），并提高历史常态基准占比至 ${Math.round(baselineBlendAlpha * 100)}%`);
  } else {
    if (significantWiden) {
      if (isAsymmetric) {
        actions.push(`按上下尾实盘越界差异非对称加宽预测带（下沿×${lowerBandScale.toFixed(2)}、上沿×${upperBandScale.toFixed(2)}；此前下越界 ${rawLowerBreachPct}% / 上越界 ${rawUpperBreachPct}%，总覆盖 ${displayCoveragePct}%）`);
      } else {
        actions.push(`把预测波动带自动加宽了 ${Math.round((bandScale - 1) * 100)}%（此前${regimeAware && regimeShort ? `「${regimeShort}」同类环境下 ${sameRegime.length} 次实盘` : `${n} 次实盘`}只有 ${displayCoveragePct}% 落在原区间内，说明近期行情晃得比平时更剧烈）`);
      }
    } else if (significantTighten) {
      actions.push(`把预测波动带温和收窄了 ${Math.round((1 - bandScale) * 100)}%（此前区间过宽，覆盖率达 ${displayCoveragePct}%）`);
    }
    if (downsideRatchetActive) {
      actions.push('近期短窗波动明显放大，已启动下跌左尾棘轮保护（下沿不低于 ×1.05）');
    }
    if (significantBias) {
      const dirWord = biasShiftPct < 0 ? '偏乐观' : '偏悲观';
      const adjWord = biasShiftPct < 0 ? '下调' : '上调';
      actions.push(`将中位预测线自动${adjWord}了 ${Math.abs(biasShiftPct).toFixed(2)}%（此前实盘平均比原预测${dirWord}约 ${Math.abs(round(displayEwmaBias, 2))}%）`);
    }
    if (baselineBlendAlpha > 0) {
      actions.push(`提高 ${Math.round(baselineBlendAlpha * 100)}% 的历史常态基准权重，防止行情拐点期惯性误判`);
    }
  }

  const regPct = Math.round(effectiveRegimeWeight * 100);
  const regimeNote = regimeAware && regimeShort
    ? `本次启用了「${regimeShort}」分体制渐进纠偏（${regPct}% 同体制 ${sameRegime.length} 组样本 + ${100 - regPct}% 全局 ${n} 组样本混合），`
    : (currentRegimeTag && regimeShort
      ? `当前「${regimeShort}」同体制历史样本仅 ${sameRegime.length} 组（不足 ${regimeMinSamples} 组门槛），已平滑回退至全局 ${n} 组实盘样本纠偏：`
      : `系统自动复盘了最近 ${n} 次已走完的 ${horizonDays} 日真实行情，`);

  const plainSummary = applied
    ? `${regimeNote}${actions.join('；')}。`
    : `${regimeNote}原区间覆盖率为 ${displayCoveragePct}%（处于 75%–85% 理想健康区间），偏差很小，无需强行调整。`;

  return {
    applied,
    horizonDays,
    observedSamples: n,
    rawCoverage80Pct,
    rawLowerBreachPct,
    rawUpperBreachPct,
    rawMeanBiasPct: round(displayEwmaBias, 2),
    rawMeanCrps,
    rawCrpss,
    biasShiftPct,
    bandScale,
    lowerBandScale,
    upperBandScale,
    baselineBlendAlpha,
    mode,
    safeFallback,
    effectiveRegimeWeight,
    downsideRatchetActive,
    regimeAware,
    regimeTag: currentRegimeTag,
    regimeLabel: regimeShort,
    regimeSampleCount: sameRegime.length,
    badge,
    plainSummary,
  };
}

/**
 * V28-04：1 年 / 2 年长周期月线滚动共形校准（严格零前视 + 非重叠加权防自相关虚高）。
 *
 * 仅用于 12 个月（1Y）与 24 个月（2Y）；5 年周期样本独立期数过少，不调用本函数以免过拟合。
 */
export function estimateLongTermConformalCalibration(
  observations: RealizedForecastObservation[],
  horizonMonths: number,
  options: {
    minEffectivePeriods?: number;
    targetCoverage80?: number;
    stepMonths?: number;
  } = {},
): ForecastAutoCalibrationResult {
  const horizonDays = Math.round(horizonMonths * 21);
  const stepMonths = Math.max(1, options.stepMonths ?? Math.max(6, Math.floor(horizonMonths / 2)));
  const minEffective = options.minEffectivePeriods ?? 6;
  const targetCov = options.targetCoverage80 ?? 0.80;

  const valid = (observations || []).filter(
    o => Number.isFinite(o.actualPct) && Number.isFinite(o.p10) && Number.isFinite(o.p50) && Number.isFinite(o.p90),
  );
  const n = valid.length;
  // 按步长估算等效独立周期数，防止重叠月窗把 10 个独立年份算成 120 个独立样本
  const overlapRatio = Math.max(1, horizonMonths / stepMonths);
  const effectiveIndependentPeriods = round(n / overlapRatio, 1);

  if (n < 6 || effectiveIndependentPeriods < minEffective) {
    return {
      applied: false,
      horizonDays,
      observedSamples: n,
      rawCoverage80Pct: null,
      calibratedCoverage80Pct: null,
      rawMeanBiasPct: null,
      rawMeanCrps: null,
      rawCrpss: null,
      biasShiftPct: 0,
      bandScale: 1,
      baselineBlendAlpha: 0,
      mode: 'insufficient',
      effectiveIndependentPeriods,
      badge: `长周期校准样本积累中 (${effectiveIndependentPeriods}/${minEffective})`,
      plainSummary: `当前历史月线等效独立周期仅 ${effectiveIndependentPeriods} 轮（需满 ${minEffective} 轮），维持原始长周期概率带。`,
    };
  }

  // 温和时间衰减（半衰期约 12 轮等效独立周期，既保留跨牛熊记忆，也适度反映近 10 年通胀体制变化）
  const decay = Math.LN2 / Math.max(6, 12 * overlapRatio);
  const weights: number[] = [];
  for (let i = 0; i < n; i++) {
    const age = n - 1 - i;
    const baseW = Number.isFinite(valid[i]!.obsWeight) && (valid[i]!.obsWeight ?? 0) > 0
      ? (valid[i]!.obsWeight as number)
      : (1 / overlapRatio);
    weights.push(Math.exp(-decay * age) * baseW);
  }
  const wSum = weights.reduce((a, b) => a + b, 0) || 1;

  let in80Count = 0;
  let wBiasSum = 0;
  let crpsSum = 0;
  for (let i = 0; i < n; i++) {
    const o = valid[i]!;
    const w = weights[i]!;
    if (o.actualPct >= o.p10 && o.actualPct <= o.p90) in80Count++;
    wBiasSum += w * (o.actualPct - o.p50);
    crpsSum += computeFiveQuantileCrps(o.actualPct, o);
  }
  const rawCoverage80Pct = round((in80Count / n) * 100, 1);
  const ewmaBias = wBiasSum / wSum;
  const rawMeanCrps = round(crpsSum / n, 3);

  // 长周期中心偏差仅在超过较大噪声死区后做保守微调，避免过拟合单一多头周期
  const maxBiasCap = horizonMonths <= 12 ? 4.0 : 6.5;
  const deadzone = horizonMonths <= 12 ? 1.8 : 2.8;
  const biasShrink = effectiveIndependentPeriods / (effectiveIndependentPeriods + 10);
  const effectiveBiasRaw = Math.abs(ewmaBias) > deadzone
    ? Math.sign(ewmaBias) * (Math.abs(ewmaBias) - deadzone * 0.6) * 0.40 * biasShrink
    : 0;
  const biasShiftPct = round(clamp(effectiveBiasRaw, -maxBiasCap, maxBiasCap), 2);

  // 共形带宽缩放（安全限幅 [0.85, 1.45]）
  const ratios: number[] = [];
  for (let i = 0; i < n; i++) {
    const o = valid[i]!;
    const halfWidth = Math.max(1.5, (o.p90 - o.p10) / 2);
    const centeredErr = Math.abs(o.actualPct - (o.p50 + biasShiftPct * 0.5));
    ratios.push(clamp(centeredErr / halfWidth, 0.35, 2.2));
  }
  const conformalTarget = weightedEmpiricalQuantile(ratios, weights, targetCov);
  const scaleShrink = effectiveIndependentPeriods / (effectiveIndependentPeriods + 4);
  const bandScale = round(clamp(1 + (conformalTarget - 1) * scaleShrink, 0.85, 1.45), 2);

  // 计算校准后的参考实盘覆盖率（用于审计对比展示）
  let calIn80 = 0;
  for (let i = 0; i < n; i++) {
    const o = valid[i]!;
    const newMid = o.p50 + biasShiftPct;
    const lo = newMid - Math.max(0.5, (o.p50 - o.p10) * bandScale);
    const hi = newMid + Math.max(0.5, (o.p90 - o.p50) * bandScale);
    if (o.actualPct >= lo && o.actualPct <= hi) calIn80++;
  }
  const calibratedCoverage80Pct = round((calIn80 / n) * 100, 1);

  const significantBias = Math.abs(biasShiftPct) >= 0.8;
  const significantWiden = bandScale >= 1.05;
  const significantTighten = bandScale <= 0.95;
  const applied = significantBias || significantWiden || significantTighten;

  let mode: ForecastAutoCalibrationResult['mode'] = 'normal';
  let badge = `26年月线共形校准健康 (覆盖 ${rawCoverage80Pct}%)`;
  if (significantWiden) {
    mode = 'widened';
    badge = `26年月线共形校准 · 区间×${bandScale.toFixed(2)} (覆盖 ${rawCoverage80Pct}%→${calibratedCoverage80Pct}%)`;
  } else if (significantTighten) {
    mode = 'tightened';
    badge = `26年月线共形校准 · 区间收紧×${bandScale.toFixed(2)} (覆盖 ${rawCoverage80Pct}%→${calibratedCoverage80Pct}%)`;
  } else if (significantBias) {
    mode = 'bias_corrected';
    badge = `26年月线共形校准 · 中位${biasShiftPct > 0 ? '+' : ''}${biasShiftPct}%`;
  }

  const label = horizonMonths <= 12 ? '1 年' : '2 年';
  const actions: string[] = [];
  if (significantWiden) {
    actions.push(`将 ${label} 波动带自动加宽 ${Math.round((bandScale - 1) * 100)}%（历史原始覆盖率 ${rawCoverage80Pct}% → 校准后 ${calibratedCoverage80Pct}%）`);
  } else if (significantTighten) {
    actions.push(`将 ${label} 波动带温和收窄 ${Math.round((1 - bandScale) * 100)}%（原区间偏宽，覆盖率 ${rawCoverage80Pct}% → 校准后 ${calibratedCoverage80Pct}%）`);
  }
  if (significantBias) {
    actions.push(`中位线微调 ${biasShiftPct > 0 ? '+' : ''}${biasShiftPct.toFixed(2)}%`);
  }

  const plainSummary = applied
    ? `基于 26 年月线严格无前视回放（${n} 个历史起点 / 等效 ${effectiveIndependentPeriods} 个独立周期），系统已完成长周期共形校准：${actions.join('；')}。`
    : `基于 26 年月线严格无前视回放（${n} 个历史起点 / 等效 ${effectiveIndependentPeriods} 个独立周期），原 ${label} 区间实盘覆盖率为 ${rawCoverage80Pct}%（处于 75%–85% 理想带），无需强行缩放。`;

  return {
    applied,
    horizonDays,
    observedSamples: n,
    rawCoverage80Pct,
    calibratedCoverage80Pct,
    rawMeanBiasPct: round(ewmaBias, 2),
    rawMeanCrps,
    rawCrpss: null,
    biasShiftPct,
    bandScale,
    baselineBlendAlpha: 0,
    mode,
    effectiveIndependentPeriods,
    badge,
    plainSummary,
  };
}

export interface ForecastPathPointLike {
  h: number;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  baselineP50: number;
  baselineP10?: number;
  baselineP25?: number;
  baselineP75?: number;
  baselineP90?: number;
  usd: { p10: number; p25: number; p50: number; p75: number; p90: number; baselineP50: number };
  cny: { p10: number; p25: number; p50: number; p75: number; p90: number; baselineP50: number };
}

/**
 * 将严格因果算出的自动纠偏参数平滑施加到未来路径的每一天（支持非对称尾翼缩放 + 全分位技能门控回缩，保持五分位严格单调且零跳空）。
 */
export function applyAutoCalibrationToPath(
  points: ForecastPathPointLike[],
  cal: ForecastAutoCalibrationResult,
  spotUsd: number,
  spotCny: number,
): ForecastPathPointLike[] {
  if (!Array.isArray(points) || points.length === 0 || !cal.applied) {
    return points;
  }
  const H = Math.max(1, points.length);
  const toUsd = (pct: number) => round(spotUsd * (1 + pct / 100), 2);
  const toCny = (pct: number) => round(spotCny * (1 + pct / 100), 2);
  const targetLoScale = cal.lowerBandScale ?? cal.bandScale;
  const targetHiScale = cal.upperBandScale ?? cal.bandScale;
  const alpha = clamp(cal.baselineBlendAlpha || 0, 0, 0.55);

  return points.map(pt => {
    const progress = clamp(pt.h / H, 0, 1);
    const sqrtProg = Math.sqrt(progress);
    // 技能门控向无条件基准平滑靠拢（中心 + 可用时的四分位展宽）+ 线性进度施加中心纠偏
    const blendedMid = pt.p50 * (1 - alpha) + pt.baselineP50 * alpha;
    const newP50 = blendedMid + cal.biasShiftPct * progress;
    const sp10Base = pt.baselineP10 != null ? Math.max(0.05, pt.baselineP50 - pt.baselineP10) : (pt.p50 - pt.p10);
    const sp25Base = pt.baselineP25 != null ? Math.max(0.02, pt.baselineP50 - pt.baselineP25) : (pt.p50 - pt.p25);
    const sp75Base = pt.baselineP75 != null ? Math.max(0.02, pt.baselineP75 - pt.baselineP50) : (pt.p75 - pt.p50);
    const sp90Base = pt.baselineP90 != null ? Math.max(0.05, pt.baselineP90 - pt.baselineP50) : (pt.p90 - pt.p50);

    const sp10 = (pt.p50 - pt.p10) * (1 - alpha) + sp10Base * alpha;
    const sp25 = (pt.p50 - pt.p25) * (1 - alpha) + sp25Base * alpha;
    const sp75 = (pt.p75 - pt.p50) * (1 - alpha) + sp75Base * alpha;
    const sp90 = (pt.p90 - pt.p50) * (1 - alpha) + sp90Base * alpha;

    // 上下尾分别随 sqrt(progress) 平滑应用非对称共形缩放，保持单调不交叉
    const effLoScale = 1 + (targetLoScale - 1) * sqrtProg;
    const effHiScale = 1 + (targetHiScale - 1) * sqrtProg;
    const p10 = newP50 - Math.max(0.05, sp10 * effLoScale);
    const p25 = newP50 - Math.max(0.02, sp25 * effLoScale);
    const p75 = newP50 + Math.max(0.02, sp75 * effHiScale);
    const p90 = newP50 + Math.max(0.05, sp90 * effHiScale);

    // 同步调整人民币路径（保留原汇率联动差值，叠加同样的中心偏移与非对称带宽缩放）
    const cnyMidPctOld = spotCny > 0 ? ((pt.cny.p50 / spotCny) - 1) * 100 : pt.p50;
    const cnyBasePct = spotCny > 0 ? ((pt.cny.baselineP50 / spotCny) - 1) * 100 : pt.baselineP50;
    const cnyP10Old = spotCny > 0 ? ((pt.cny.p10 / spotCny) - 1) * 100 : pt.p10;
    const cnyP25Old = spotCny > 0 ? ((pt.cny.p25 / spotCny) - 1) * 100 : pt.p25;
    const cnyP75Old = spotCny > 0 ? ((pt.cny.p75 / spotCny) - 1) * 100 : pt.p75;
    const cnyP90Old = spotCny > 0 ? ((pt.cny.p90 / spotCny) - 1) * 100 : pt.p90;

    const cnyBlendedMid = cnyMidPctOld * (1 - alpha) + cnyBasePct * alpha;
    const cnyNewP50 = cnyBlendedMid + cal.biasShiftPct * progress;
    const cp10 = cnyNewP50 - Math.max(0.05, (cnyMidPctOld - cnyP10Old) * effLoScale);
    const cp25 = cnyNewP50 - Math.max(0.02, (cnyMidPctOld - cnyP25Old) * effLoScale);
    const cp75 = cnyNewP50 + Math.max(0.02, (cnyP75Old - cnyMidPctOld) * effHiScale);
    const cp90 = cnyNewP50 + Math.max(0.05, (cnyP90Old - cnyMidPctOld) * effHiScale);

    return {
      h: pt.h,
      p10: round(p10, 2),
      p25: round(Math.max(p10, p25), 2),
      p50: round(Math.max(p25, newP50), 2),
      p75: round(Math.max(newP50, p75), 2),
      p90: round(Math.max(p75, p90), 2),
      baselineP50: pt.baselineP50,
      ...(pt.baselineP10 != null ? { baselineP10: pt.baselineP10 } : {}),
      ...(pt.baselineP25 != null ? { baselineP25: pt.baselineP25 } : {}),
      ...(pt.baselineP75 != null ? { baselineP75: pt.baselineP75 } : {}),
      ...(pt.baselineP90 != null ? { baselineP90: pt.baselineP90 } : {}),
      usd: {
        p10: toUsd(p10),
        p25: toUsd(Math.max(p10, p25)),
        p50: toUsd(Math.max(p25, newP50)),
        p75: toUsd(Math.max(newP50, p75)),
        p90: toUsd(Math.max(p75, p90)),
        baselineP50: pt.usd.baselineP50,
      },
      cny: {
        p10: toCny(cp10),
        p25: toCny(Math.max(cp10, cp25)),
        p50: toCny(Math.max(cp25, cnyNewP50)),
        p75: toCny(Math.max(cnyNewP50, cp75)),
        p90: toCny(Math.max(cp75, cp90)),
        baselineP50: pt.cny.baselineP50,
      },
    };
  });
}

/**
 * 根据纠偏后的 5 分位区间重算近似收涨概率（基于分段线性 CDF，保证与 P10–P90 区间完全自洽）。
 */
export function estimateUpProbFromQuantiles(q: {
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
}): number {
  const knots: Array<{ x: number; cdf: number }> = [
    { x: q.p10 - Math.max(0.5, (q.p25 - q.p10) * 1.2), cdf: 0.02 },
    { x: q.p10, cdf: 0.10 },
    { x: q.p25, cdf: 0.25 },
    { x: q.p50, cdf: 0.50 },
    { x: q.p75, cdf: 0.75 },
    { x: q.p90, cdf: 0.90 },
    { x: q.p90 + Math.max(0.5, (q.p90 - q.p75) * 1.2), cdf: 0.98 },
  ];
  let cdfAtZero = 0.5;
  if (0 <= knots[0]!.x) {
    cdfAtZero = 0.02;
  } else if (0 >= knots[knots.length - 1]!.x) {
    cdfAtZero = 0.98;
  } else {
    for (let i = 0; i < knots.length - 1; i++) {
      const a = knots[i]!;
      const b = knots[i + 1]!;
      if (0 >= a.x && 0 <= b.x) {
        const span = b.x - a.x;
        const frac = span > 1e-6 ? (0 - a.x) / span : 0.5;
        cdfAtZero = a.cdf + frac * (b.cdf - a.cdf);
        break;
      }
    }
  }
  return round(clamp((1 - cdfAtZero) * 100, 5, 95), 1);
}

/**
 * 分析报告双体系（LLM vs 量化）历史命中率 Beta-Binomial 动态可靠度融合：
 * 哪套体系近 90 天实盘更准，就温和提高哪一侧在自动纠偏参考分中的话语权（权重严格限幅 [0.30, 0.70]）。
 */
export function blendDualTrackAdaptive(input: {
  llmScore: number;
  quantScore: number;
  llmHits: number;
  llmTotal: number;
  quantHits: number;
  quantTotal: number;
}): DualTrackReliabilityResult {
  const priorAlpha = 4;
  const priorBeta = 4;
  const llmPost = (Math.max(0, input.llmHits) + priorAlpha) / (Math.max(0, input.llmTotal) + priorAlpha + priorBeta);
  const quantPost = (Math.max(0, input.quantHits) + priorAlpha) / (Math.max(0, input.quantTotal) + priorAlpha + priorBeta);

  const totalSamples = Math.max(0, input.llmTotal) + Math.max(0, input.quantTotal);
  const applied = totalSamples >= 8;

  let llmW = 0.5;
  if (applied) {
    // 胜率差每 10pp 对应约 8% 的权重倾斜，安全限幅 [0.30, 0.70]
    const diff = llmPost - quantPost;
    llmW = round(clamp(0.5 + diff * 0.85, 0.30, 0.70), 2);
  }
  const quantW = round(1 - llmW, 2);
  const adaptiveScore = Math.round(clamp(input.llmScore * llmW + input.quantScore * quantW, 0, 100));

  const llmPct = round(llmPost * 100, 1);
  const quantPct = round(quantPost * 100, 1);
  const plainReason = !applied
    ? `近 90 天有效对账样本不足（共 ${totalSamples} 次），暂按 LLM 50% + 量化 50% 等权参考。`
    : quantW > llmW + 0.03
      ? `近期量化体系实盘更稳（贝叶斯平滑命中 ${quantPct}% vs LLM ${llmPct}%），自动提高量化参考权重至 ${Math.round(quantW * 100)}%。`
      : llmW > quantW + 0.03
        ? `近期 AI 综合研判实盘更准（贝叶斯平滑命中 ${llmPct}% vs 量化 ${quantPct}%），自动提高 AI 权重至 ${Math.round(llmW * 100)}%。`
        : `近期 AI 与量化两套体系表现接近（${llmPct}% vs ${quantPct}%），维持均衡权重。`;

  return {
    applied,
    llmWeight: llmW,
    quantWeight: quantW,
    llmPosteriorAccPct: llmPct,
    quantPosteriorAccPct: quantPct,
    adaptiveScore,
    rawLlmScore: Math.round(input.llmScore),
    rawQuantScore: Math.round(input.quantScore),
    plainReason,
  };
}

/**
 * 分析报告综合自动纠偏（结合现有分桶偏移 + 近 60 天全局滚动方向偏差 + 双体系历史可靠度）。
 * 保持严格透明：原分、分桶偏移、滚动偏移、最终展示分全部留痕，总偏移安全限幅 [-8, +8]。
 */
export function computeAdaptiveReportCalibration(input: {
  rawScore: number;
  bucketOffset: number;
  /** 近 60 天已回填报告的平均（实盘涨概率 - 预期涨概率），例如 -0.12 表示近期系统性偏乐观 12pp */
  rollingWinRateResidual?: number | null;
  rollingSampleSize?: number;
  dualTrack?: {
    quantScore: number;
    llmHits: number;
    llmTotal: number;
    quantHits: number;
    quantTotal: number;
  } | null;
}): AdaptiveReportCalibrationResult {
  const clampedRaw = Math.round(clamp(input.rawScore, 0, 100));
  const bucketOffset = Math.round(clamp(input.bucketOffset || 0, -6, 6));

  let rollingBiasOffset = 0;
  const rN = input.rollingSampleSize ?? 0;
  if (input.rollingWinRateResidual != null && Number.isFinite(input.rollingWinRateResidual) && rN >= 10) {
    const shrink = rN / (rN + 20);
    // 每 10pp 全局胜率残差修正约 3.5 分，单层截断 [-5, +5]
    rollingBiasOffset = Math.round(clamp(input.rollingWinRateResidual * 35 * shrink, -5, 5));
  }

  const totalOffset = Math.round(clamp(bucketOffset + rollingBiasOffset, -8, 8));
  const calibratedScore = Math.round(clamp(clampedRaw + totalOffset, 0, 100));

  const dualTrackBlend = input.dualTrack
    ? blendDualTrackAdaptive({
        llmScore: calibratedScore,
        quantScore: input.dualTrack.quantScore,
        llmHits: input.dualTrack.llmHits,
        llmTotal: input.dualTrack.llmTotal,
        quantHits: input.dualTrack.quantHits,
        quantTotal: input.dualTrack.quantTotal,
      })
    : null;

  const parts: string[] = [];
  if (bucketOffset !== 0) {
    parts.push(`同评分区间历史校准 ${bucketOffset > 0 ? '+' : ''}${bucketOffset} 分`);
  }
  if (rollingBiasOffset !== 0) {
    parts.push(`近 ${rN} 次实盘滚动偏差纠偏 ${rollingBiasOffset > 0 ? '+' : ''}${rollingBiasOffset} 分`);
  }
  if (dualTrackBlend?.applied) {
    parts.push(dualTrackBlend.plainReason);
  }

  return {
    rawScore: clampedRaw,
    calibratedScore,
    totalOffset,
    bucketOffset,
    rollingBiasOffset,
    applied: totalOffset !== 0 || Boolean(dualTrackBlend?.applied),
    dualTrackBlend,
    plainReason: parts.length > 0
      ? parts.join('；')
      : '历史偏差处于正常容差范围内，保持原评分不变。',
  };
}
