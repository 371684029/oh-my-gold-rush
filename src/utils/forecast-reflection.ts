// GoldRush v2.9 — 预测「反思性与可信度」纯函数引擎（严格零前视，零 DB/网络依赖）
//
// 核心目标：回答普通用户最关心的三个问题——
//   1. 这套模型最近几次到底准不准？（列出最近已走完的真实预测 vs 实盘明细）
//   2. 为什么会偏？（基于真实残差、上下尾越界对称度与 CRPSS 自动归因，不编造）
//   3. 今天模型吸取教训后具体改了什么？（透明展示纠偏前 → 纠偏后的 P50/P10/P90 与降权边界）

import type {
  ForecastAutoCalibrationResult,
  RealizedForecastObservation,
} from './auto-calibration.js';

export type ReflectionCheckStatus = 'exact_hit' | 'in_band' | 'breach_low' | 'breach_high';

export interface ReflectionRecentCheck {
  date: string;
  horizonDays: number;
  predictedP50: number;
  predictedP10: number;
  predictedP90: number;
  actualPct: number;
  errorPct: number;
  status: ReflectionCheckStatus;
  statusLabel: string;
}

export interface ReflectionRootCause {
  code:
    | 'bullish_inertia_in_downtrend'
    | 'bearish_underestimate_in_uptrend'
    | 'downside_tail_underestimated'
    | 'upside_tail_underestimated'
    | 'underperforming_baseline'
    | 'narrow_band_high_vol'
    | 'healthy_calibration';
  severity: 'high' | 'medium' | 'ok';
  title: string;
  detail: string;
}

export interface ReflectionAdjustmentRow {
  label: string;
  before: string;
  after: string;
  note: string;
}

export interface ForecastSelfReflection {
  horizonDays: number;
  sampleCount: number;
  credibilityGrade: 'high' | 'caution' | 'degraded';
  credibilityLabel: string;
  credibilityReason: string;
  actionBoundary: string;
  summaryLine: string;
  inBandCount: number;
  inBandPct: number | null;
  breachLowCount: number;
  breachHighCount: number;
  recentMissStreak: number;
  recentChecks: ReflectionRecentCheck[];
  errorCauses: ReflectionRootCause[];
  adjustments: ReflectionAdjustmentRow[];
}

export interface BuildForecastSelfReflectionInput {
  observations: RealizedForecastObservation[];
  horizonDays: number;
  autoCalibration: ForecastAutoCalibrationResult;
  rawSummary: {
    endP10Pct: number;
    endP50Pct: number;
    endP90Pct: number;
  };
  calibratedSummary: {
    endP10Pct: number;
    endP50Pct: number;
    endP90Pct: number;
  };
  regimeLabel?: string | null;
  maxRecentChecks?: number;
}

function round(v: number, digits = 2): number {
  const m = Math.pow(10, digits);
  return Math.round(v * m) / m;
}

function fmtSignedPct(v: number): string {
  const r = round(v, 2);
  return `${r >= 0 ? '+' : ''}${r.toFixed(2)}%`;
}

function classifyCheck(obs: RealizedForecastObservation, horizonDays: number): {
  status: ReflectionCheckStatus;
  statusLabel: string;
} {
  if (obs.actualPct < obs.p10) {
    return { status: 'breach_low', statusLabel: '跌破下沿 P10' };
  }
  if (obs.actualPct > obs.p90) {
    return { status: 'breach_high', statusLabel: '突破上沿 P90' };
  }
  const deadzone = horizonDays <= 5 ? 0.25 : 0.4;
  const predDir = obs.p50 > deadzone ? 1 : obs.p50 < -deadzone ? -1 : 0;
  const actDir = obs.actualPct > deadzone ? 1 : obs.actualPct < -deadzone ? -1 : 0;
  if (predDir === actDir || predDir === 0) {
    return { status: 'exact_hit', statusLabel: '区间+方向命中' };
  }
  return { status: 'in_band', statusLabel: '区间内·方向偏' };
}

/**
 * 基于严格已兑现的历史预测-实盘序列（t + H <= asOf），构造可审计的模型自省与错因复盘结论。
 */
export function buildForecastSelfReflection(
  input: BuildForecastSelfReflectionInput,
): ForecastSelfReflection {
  const horizonDays = input.horizonDays;
  const maxChecks = Math.max(3, Math.min(10, input.maxRecentChecks ?? 6));
  const valid = (input.observations || []).filter(
    o =>
      Number.isFinite(o.actualPct)
      && Number.isFinite(o.p10)
      && Number.isFinite(o.p50)
      && Number.isFinite(o.p90),
  );
  const n = valid.length;
  const cal = input.autoCalibration;

  let inBandCount = 0;
  let breachLowCount = 0;
  let breachHighCount = 0;
  let posPredCount = 0;
  let negActualCount = 0;
  let errSum = 0;

  for (const o of valid) {
    errSum += o.actualPct - o.p50;
    if (o.p50 > 0.25) posPredCount++;
    if (o.actualPct < -0.25) negActualCount++;
    if (o.actualPct < o.p10) breachLowCount++;
    else if (o.actualPct > o.p90) breachHighCount++;
    else inBandCount++;
  }

  const inBandPct = n > 0 ? round((inBandCount / n) * 100, 1) : null;
  const breachLowPct = n > 0 ? round((breachLowCount / n) * 100, 1) : 0;
  const breachHighPct = n > 0 ? round((breachHighCount / n) * 100, 1) : 0;
  const meanErrPct = n > 0 ? round(errSum / n, 2) : 0;

  // 统计最近连续越界或方向大错的连错次数（从最新往回看）
  let recentMissStreak = 0;
  for (let i = n - 1; i >= 0; i--) {
    const o = valid[i]!;
    const outBand = o.actualPct < o.p10 || o.actualPct > o.p90;
    const bigDirMiss = (o.p50 > 0.4 && o.actualPct < -0.4) || (o.p50 < -0.4 && o.actualPct > 0.4);
    if (outBand || bigDirMiss) recentMissStreak++;
    else break;
  }

  // 最近 N 次已走完的实盘对账明细（按日期降序，最新在上）
  const recentSlice = valid.slice(-maxChecks).reverse();
  const recentChecks: ReflectionRecentCheck[] = recentSlice.map(o => {
    const cls = classifyCheck(o, horizonDays);
    return {
      date: o.date,
      horizonDays,
      predictedP50: round(o.p50, 2),
      predictedP10: round(o.p10, 2),
      predictedP90: round(o.p90, 2),
      actualPct: round(o.actualPct, 2),
      errorPct: round(o.actualPct - o.p50, 2),
      status: cls.status,
      statusLabel: cls.statusLabel,
    };
  });

  // 1) 自动错因归因（严格基于残差与越界分布，不臆造）
  const errorCauses: ReflectionRootCause[] = [];
  if (n >= 6) {
    const posPredShare = posPredCount / n;
    const negActShare = negActualCount / n;
    if (meanErrPct <= -0.55 && posPredShare >= 0.60 && negActShare >= 0.45) {
      errorCauses.push({
        code: 'bullish_inertia_in_downtrend',
        severity: meanErrPct <= -1.2 ? 'high' : 'medium',
        title: '下跌/回撤段存在多头惯性偏误',
        detail: `近 ${n} 组实盘中，原模型有 ${Math.round(posPredShare * 100)}% 给出看涨中位线，但实盘下跌占比达 ${Math.round(negActShare * 100)}%，平均高估 ${Math.abs(meanErrPct).toFixed(2)}%（历史牛市相似日容易把回调误判成抄底反弹）。`,
      });
    } else if (meanErrPct >= 0.65 && (inBandPct == null || inBandPct < 80)) {
      errorCauses.push({
        code: 'bearish_underestimate_in_uptrend',
        severity: meanErrPct >= 1.5 ? 'high' : 'medium',
        title: '单边强势段预测偏保守',
        detail: `近 ${n} 组实盘平均比原中位预测多涨了 +${meanErrPct.toFixed(2)}%，模型对加速突破行情的顺势弹性偏低。`,
      });
    }

    if (breachLowPct >= 16 && breachLowPct >= breachHighPct * 1.35) {
      errorCauses.push({
        code: 'downside_tail_underestimated',
        severity: breachLowPct >= 22 ? 'high' : 'medium',
        title: '下沿尾部风险低估（跌破 P10 显著多于突破 P90）',
        detail: `实盘跌破下沿 P10 占比 ${breachLowPct}%（${breachLowCount}/${n}），明显高于突破上沿 P90 的 ${breachHighPct}%（${breachHighCount}/${n}），急跌时的左侧肥尾比常态更陡。`,
      });
    } else if (breachHighPct >= 16 && breachHighPct >= breachLowPct * 1.35) {
      errorCauses.push({
        code: 'upside_tail_underestimated',
        severity: breachHighPct >= 22 ? 'high' : 'medium',
        title: '上沿突破空间低估（冲破 P90 偏多）',
        detail: `实盘突破上沿 P90 占比 ${breachHighPct}%（${breachHighCount}/${n}），高于跌破下沿的 ${breachLowPct}%，急涨段上行尾翼偏窄。`,
      });
    } else if (inBandPct != null && inBandPct < 70) {
      errorCauses.push({
        code: 'narrow_band_high_vol',
        severity: inBandPct < 60 ? 'high' : 'medium',
        title: '波动放大导致原概率区间偏窄',
        detail: `近 ${n} 组实盘仅 ${inBandPct}% 落在原 P10–P90 区间内（健康目标 75%–85%），说明近期波动跳升快于历史均态。`,
      });
    }

    if (cal.rawCrpss != null && cal.rawCrpss < -0.015) {
      errorCauses.push({
        code: 'underperforming_baseline',
        severity: cal.rawCrpss < -0.05 ? 'high' : 'medium',
        title: '条件相似日近期跑输无条件基准',
        detail: `近期原始预测相对历史常态基准的技能分 CRPSS 为 ${(cal.rawCrpss * 100).toFixed(1)}%，说明行情正在切换体制，单靠历史相似日容易过度拟合。`,
      });
    }
  }

  if (errorCauses.length === 0) {
    errorCauses.push({
      code: 'healthy_calibration',
      severity: 'ok',
      title: n >= 6 ? '近期误差分布基本均衡，未发现显著系统性偏误' : '已走完样本仍在积累中',
      detail: n >= 6
        ? `近 ${n} 组实盘有 ${inBandPct}% 落在原 P10–P90 区间内（下越界 ${breachLowPct}% / 上越界 ${breachHighPct}%），平均偏差 ${fmtSignedPct(meanErrPct)}，整体处于健康容差带。`
        : `当前仅有 ${n} 组已走完的 ${horizonDays} 日实盘核对样本，系统保持中性保守策略。`,
    });
  }

  // 2) 自省可信度评级与使用边界
  let credibilityGrade: ForecastSelfReflection['credibilityGrade'] = 'high';
  let credibilityLabel = '可信度高 · 校准健康';
  let credibilityReason = `近 ${n} 组已兑现实盘覆盖率 ${inBandPct ?? '—'}%，误差与上下尾基本对称。`;
  let actionBoundary = '可结合八维依据与自身仓位节奏参考主区间，但仍须预留极端下沿 P10 的回撤缓冲。';

  if (n < 8) {
    credibilityGrade = 'caution';
    credibilityLabel = '谨慎参考 · 样本积累中';
    credibilityReason = `已走完的 ${horizonDays} 日实盘对账样本仅 ${n} 组，尚不足以判定近期是否稳定。`;
    actionBoundary = '建议仅作方向辅助，优先参考下方长期锚定与分批纪律，避免重仓押注单点位。';
  } else if (
    (inBandPct != null && inBandPct < 60)
    || recentMissStreak >= 4
    || cal.baselineBlendAlpha >= 0.25
    || (cal.rawCrpss != null && cal.rawCrpss < -0.06)
  ) {
    credibilityGrade = 'degraded';
    credibilityLabel = '失准修复期 · 已自动降权';
    credibilityReason = recentMissStreak >= 4
      ? `最近连续 ${recentMissStreak} 组实盘出现方向大偏或越界（原区间覆盖 ${inBandPct}%），行情处于体制切换或高波拐点期。`
      : `原模型近期实盘覆盖率偏低（${inBandPct}%）或明显跑输基准，系统已主动放宽风控区间并向常态基准回缩。`;
    actionBoundary = '当前不适合据此做短线追涨杀跌或加杠杆；请以「防回撤下沿 P10」与分批定投为主，等待连错收敛后再提高参考权重。';
  } else if (
    (inBandPct != null && inBandPct < 72)
    || Math.abs(meanErrPct) >= 0.8
    || breachLowPct >= 18
    || breachHighPct >= 18
    || (cal.rawCrpss != null && cal.rawCrpss < -0.015)
  ) {
    credibilityGrade = 'caution';
    credibilityLabel = '谨慎参考 · 自动纠偏生效中';
    credibilityReason = `原模型近期存在一定偏差（覆盖 ${inBandPct}% · 平均残差 ${fmtSignedPct(meanErrPct)}），本次已由共形引擎自动修正。`;
    actionBoundary = '建议重点看纠偏后的核心区间（P25–P75）与下沿底线（P10），不要把中位线 P50 当作必达目标价。';
  }

  // 3) 本次具体做了哪些纠偏（纠偏前 → 纠偏后透明审计表）
  const loScale = cal.lowerBandScale ?? cal.bandScale;
  const hiScale = cal.upperBandScale ?? cal.bandScale;
  const regimeNote = cal.regimeAware && cal.regimeLabel
    ? `分体制纠偏生效（${cal.regimeLabel} · 同体制 ${cal.regimeSampleCount ?? 0} 组 70% + 全局 ${n} 组 30%）`
    : (cal.regimeLabel
      ? `「${cal.regimeLabel}」同体制样本 ${cal.regimeSampleCount ?? 0} 组，平滑回退全局 ${n} 组样本`
      : `基于近 ${n} 组全局实盘样本`);

  const adjustments: ReflectionAdjustmentRow[] = [
    {
      label: '主预测中位线 (P50)',
      before: fmtSignedPct(input.rawSummary.endP50Pct),
      after: fmtSignedPct(input.calibratedSummary.endP50Pct),
      note: horizonDays >= 60
        ? '60日视野禁用滞后均值追偏（防牛熊切换反推），仅做基准收缩'
        : (Math.abs(cal.biasShiftPct) >= 0.1
          ? `EWMA 纠偏 ${fmtSignedPct(cal.biasShiftPct)}`
          : '中心偏差较小，保持原中位方向'),
    },
    {
      label: '下沿防守线 (P10)',
      before: fmtSignedPct(input.rawSummary.endP10Pct),
      after: fmtSignedPct(input.calibratedSummary.endP10Pct),
      note: loScale >= 1.03
        ? `下沿非对称加宽 ×${loScale.toFixed(2)}（强化急跌保护）`
        : loScale <= 0.97
          ? `下沿温和收窄 ×${loScale.toFixed(2)}`
          : `下沿宽度健康（×${loScale.toFixed(2)}）`,
    },
    {
      label: '上沿乐观线 (P90)',
      before: fmtSignedPct(input.rawSummary.endP90Pct),
      after: fmtSignedPct(input.calibratedSummary.endP90Pct),
      note: hiScale >= 1.03
        ? `上沿加宽 ×${hiScale.toFixed(2)}（覆盖急涨尾翼）`
        : hiScale <= 0.97
          ? `上沿温和收窄 ×${hiScale.toFixed(2)}`
          : `上沿宽度健康（×${hiScale.toFixed(2)}）`,
    },
    {
      label: '体制分层与技能降权',
      before: '无分层 · 0% 回缩',
      after: `${cal.regimeAware ? '同体制70%' : '全局'} · 回缩 ${Math.round(cal.baselineBlendAlpha * 100)}%`,
      note: regimeNote,
    },
  ];

  const summaryLine = n > 0
    ? `复盘最近 ${n} 组已走完的 ${horizonDays} 日实盘：${inBandCount} 组落在原区间内（${inBandPct}%），跌破下沿 ${breachLowCount} 组、突破上沿 ${breachHighCount} 组${recentMissStreak >= 2 ? `（最近连续 ${recentMissStreak} 组出现偏差）` : ''}。${cal.applied ? `本次已自动触发纠偏（下沿×${loScale.toFixed(2)} / 上沿×${hiScale.toFixed(2)}${Math.abs(cal.biasShiftPct) >= 0.25 ? ` · 中位${fmtSignedPct(cal.biasShiftPct)}` : ''}${cal.baselineBlendAlpha > 0 ? ` · 基准回缩${Math.round(cal.baselineBlendAlpha * 100)}%` : ''}）。` : '各项误差处于健康容差内，保持原预测不变。'}`
    : `暂无足够的已兑现 ${horizonDays} 日实盘样本，待后续交易日走完后自动生成错因复盘。`;

  return {
    horizonDays,
    sampleCount: n,
    credibilityGrade,
    credibilityLabel,
    credibilityReason,
    actionBoundary,
    summaryLine,
    inBandCount,
    inBandPct,
    breachLowCount,
    breachHighCount,
    recentMissStreak,
    recentChecks,
    errorCauses,
    adjustments,
  };
}
