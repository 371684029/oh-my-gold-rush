// GoldRush v2.9 — 成长一致：跨日自学习反馈闭环台账与 10/20 交易日药效自动验真引擎
// 单一权威源（TS），由 scripts/sync-web-cjs.mjs 自动同步生成 web/feedback-ledger.cjs。
// 铁律：所有事件检测、滚动 30 日曲线与 10/20 日后药效回填均严格零前视泄漏。

import fs from 'node:fs';
import path from 'node:path';
import { computeFiveQuantileCrps } from './prob-calibration.js';

export const FEEDBACK_LEDGER_FILENAME = 'feedback-ledger.jsonl';

export type FeedbackCategory =
  | 'conformal_shift'
  | 'regime_switch'
  | 'skill_shrink'
  | 'drift_alert'
  | 'drift_resolved';

export type FollowupStatus = 'pending' | 'improved' | 'neutral' | 'degraded';

export interface ReplayCalibrationPoint {
  date: string;
  maturedDate: string;
  horizonDays: number;
  regimeTag: string | null;
  regimeLabel: string | null;
  raw: { p10: number; p25: number; p50: number; p75: number; p90: number };
  calibrated: { p10: number; p25: number; p50: number; p75: number; p90: number };
  actualPct: number;
  autoCalibration: {
    applied: boolean;
    biasShiftPct: number;
    bandScale: number;
    lowerBandScale?: number;
    upperBandScale?: number;
    baselineBlendWeight: number;
    regimeAware?: boolean;
  };
}

export interface FeedbackFollowupMetrics {
  windowSamples: number;
  beforeCoverage80Pct: number;
  afterCoverage80Pct: number;
  beforeLowerBreachPct: number;
  afterLowerBreachPct: number;
  beforeCrpsPct: number;
  afterCrpsPct: number;
  summaryText: string;
}

export interface FeedbackEvent {
  eventId: string;
  date: string;
  horizonDays: number;
  category: FeedbackCategory;
  categoryLabel: string;
  triggerSummary: string;
  rootCause: string;
  actionTaken: string;
  beforeParams: string;
  afterParams: string;
  followupHorizonSamples: number;
  followupStatus: FollowupStatus;
  followupLabel: string;
  followupMetrics: FeedbackFollowupMetrics | null;
}

export interface RollingBeforeAfterPoint {
  date: string;
  rawCoverage80Pct: number;
  calCoverage80Pct: number;
  rawCrpsPct: number;
  calCrpsPct: number;
}

export interface FeedbackLoopSummary {
  horizonDays: number;
  loopState: 'healthy' | 'tightening' | 'degraded';
  loopLabel: string;
  loopSummary: string;
  totalEvents: number;
  verifiedTotalCount: number;
  verifiedImprovedCount: number;
  latestImprovementLine: string;
  events: FeedbackEvent[];
  rollingSeries: RollingBeforeAfterPoint[];
}

function round(v: number, digits = 2): number {
  const m = Math.pow(10, digits);
  return Math.round(v * m) / m;
}

function summarizeWindow(points: ReplayCalibrationPoint[], useRaw: boolean) {
  if (!points.length) {
    return { cov80: 0, lowerBreach: 0, crps: 0 };
  }
  let in80 = 0;
  let loBreach = 0;
  let crpsSum = 0;
  for (const pt of points) {
    const q = useRaw ? pt.raw : pt.calibrated;
    if (pt.actualPct >= q.p10 && pt.actualPct <= q.p90) in80++;
    if (pt.actualPct < q.p10) loBreach++;
    crpsSum += computeFiveQuantileCrps(pt.actualPct, q);
  }
  return {
    cov80: round((in80 / points.length) * 100, 1),
    lowerBreach: round((loBreach / points.length) * 100, 1),
    crps: round(crpsSum / points.length, 2),
  };
}

/**
 * 计算严格因果的「纠偏前 Raw vs 纠偏后 Calibrated」滚动对比曲线（默认窗口 15 个已到期观测，确保 90D 回放也能绘出平滑演化轨迹）
 */
export function buildRollingBeforeAfterSeries(
  history: ReplayCalibrationPoint[],
  maxAsOfDate: string,
  windowSize = 15,
): RollingBeforeAfterPoint[] {
  const causal = (history || [])
    .filter(p => p.maturedDate <= maxAsOfDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  const minWin = Math.min(windowSize, 8);
  if (causal.length < minWin) return [];

  const out: RollingBeforeAfterPoint[] = [];
  for (let i = minWin - 1; i < causal.length; i++) {
    const slice = causal.slice(Math.max(0, i - windowSize + 1), i + 1);
    const rawM = summarizeWindow(slice, true);
    const calM = summarizeWindow(slice, false);
    out.push({
      date: causal[i].date,
      rawCoverage80Pct: rawM.cov80,
      calCoverage80Pct: calM.cov80,
      rawCrpsPct: rawM.crps,
      calCrpsPct: calM.crps,
    });
  }
  return out;
}

/**
 * 严格因果扫描历史已到期观测，自动检测模型自学习反馈事件，并在满 followupSamples 笔后续到期样本后回填药效。
 * 绝不读取 maturedDate > maxAsOfDate 的未来实盘结果。
 */
export function buildFeedbackLoopSummary(params: {
  history: ReplayCalibrationPoint[];
  horizonDays: number;
  maxAsOfDate: string;
}): FeedbackLoopSummary {
  const { history, horizonDays, maxAsOfDate } = params;
  const causal = (history || [])
    .filter(p => p.maturedDate <= maxAsOfDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  // 5D 用 5 个采样点（约 10 个交易日），20D 用 6 个采样点（约 18–20 个交易日）作为药效验真窗口
  const followupSamples = horizonDays <= 5 ? 5 : 6;
  const rollingSeries = buildRollingBeforeAfterSeries(causal, maxAsOfDate, horizonDays <= 5 ? 12 : 10);

  const detected: FeedbackEvent[] = [];
  let inDriftAlert = false;
  let lastEventIdxByCat: Record<string, number> = {};

  const canEmit = (cat: FeedbackCategory, idx: number, cooldown = 3) => {
    const prevIdx = lastEventIdxByCat[cat];
    return prevIdx == null || (idx - prevIdx) >= cooldown;
  };

  for (let i = 1; i < causal.length; i++) {
    const prev = causal[i - 1];
    const curr = causal[i];
    const preSlice = causal.slice(Math.max(0, i - 10), i);
    const preCal = summarizeWindow(preSlice, false);

    const prevLo = prev.autoCalibration.lowerBandScale ?? prev.autoCalibration.bandScale ?? 1;
    const currLo = curr.autoCalibration.lowerBandScale ?? curr.autoCalibration.bandScale ?? 1;
    const prevHi = prev.autoCalibration.upperBandScale ?? prev.autoCalibration.bandScale ?? 1;
    const currHi = curr.autoCalibration.upperBandScale ?? curr.autoCalibration.bandScale ?? 1;
    const prevBlend = prev.autoCalibration.baselineBlendWeight ?? 0;
    const currBlend = curr.autoCalibration.baselineBlendWeight ?? 0;

    // 1) 漂移告警触发 / 解除
    if (preSlice.length >= 6) {
      if (!inDriftAlert && preCal.cov80 < 68 && canEmit('drift_alert', i, 4)) {
        inDriftAlert = true;
        lastEventIdxByCat['drift_alert'] = i;
        detected.push({
          eventId: `fb_${horizonDays}d_${curr.date}_drift_alert`,
          date: curr.date,
          horizonDays,
          category: 'drift_alert',
          categoryLabel: '漂移警戒开启',
          triggerSummary: `近 ${preSlice.length} 笔实盘 P10–P90 覆盖率跌至 ${preCal.cov80}%（低于 68% 警戒线）`,
          rootCause: preCal.lowerBreach >= 18
            ? `下行急跌导致下沿跌穿偏高（${preCal.lowerBreach}%），原预测带低估左侧尾险`
            : '近期行情节奏切换，原有预测带宽与波动率阶段性失配',
          actionTaken: '开启漂移降级提示，收紧操作边界并触发非对称共形扩宽',
          beforeParams: `状态 健康 · 带宽 ×${prevLo.toFixed(2)}/×${prevHi.toFixed(2)}`,
          afterParams: `状态 警戒 · 带宽 ×${currLo.toFixed(2)}/×${currHi.toFixed(2)}`,
          followupHorizonSamples: followupSamples,
          followupStatus: 'pending',
          followupLabel: '药效待验证',
          followupMetrics: null,
        });
      } else if (inDriftAlert && preCal.cov80 >= 75 && canEmit('drift_resolved', i, 3)) {
        inDriftAlert = false;
        lastEventIdxByCat['drift_resolved'] = i;
        detected.push({
          eventId: `fb_${horizonDays}d_${curr.date}_drift_resolved`,
          date: curr.date,
          horizonDays,
          category: 'drift_resolved',
          categoryLabel: '漂移警戒解除',
          triggerSummary: `连续自动纠偏后，近 ${preSlice.length} 笔覆盖率回升至 ${preCal.cov80}%（重回 75%–85% 健康带）`,
          rootCause: '新体制下的带宽缩放与基准收缩完成适配，越界频率恢复常态',
          actionTaken: '自动解除漂移降级警戒，恢复常规参考权限',
          beforeParams: '状态 漂移警戒',
          afterParams: `状态 正常（覆盖 ${preCal.cov80}%）`,
          followupHorizonSamples: followupSamples,
          followupStatus: 'pending',
          followupLabel: '药效待验证',
          followupMetrics: null,
        });
      }
    }

    // 2) 非对称共形带宽显著跳变
    const loDelta = currLo - prevLo;
    const hiDelta = currHi - prevHi;
    if ((Math.abs(loDelta) >= 0.09 || Math.abs(hiDelta) >= 0.09) && canEmit('conformal_shift', i, 3)) {
      lastEventIdxByCat['conformal_shift'] = i;
      const widened = loDelta > 0.05 || hiDelta > 0.05;
      detected.push({
        eventId: `fb_${horizonDays}d_${curr.date}_conformal_shift`,
        date: curr.date,
        horizonDays,
        category: 'conformal_shift',
        categoryLabel: widened ? '风险带自动加宽' : '风险带自动收敛',
        triggerSummary: widened
          ? `近期实盘越界偏多（覆盖 ${preCal.cov80}% · 下越界 ${preCal.lowerBreach}%），触发非对称共形扩容`
          : `近期实盘持续落带且波动回落（覆盖 ${preCal.cov80}%），自动收紧多余带宽防区间过松`,
        rootCause: loDelta > hiDelta + 0.04
          ? '下跌侧误差明显大于上涨侧，定向放宽下沿安全垫'
          : (widened ? '市场真实波动高于历史相似日均值' : '高波动阶段消退，恢复紧致预测带'),
        actionTaken: `下沿倍率 ×${prevLo.toFixed(2)} → ×${currLo.toFixed(2)}，上沿倍率 ×${prevHi.toFixed(2)} → ×${currHi.toFixed(2)}`,
        beforeParams: `下/上 ×${prevLo.toFixed(2)} / ×${prevHi.toFixed(2)}`,
        afterParams: `下/上 ×${currLo.toFixed(2)} / ×${currHi.toFixed(2)}`,
        followupHorizonSamples: followupSamples,
        followupStatus: 'pending',
        followupLabel: '药效待验证',
        followupMetrics: null,
      });
    }

    // 3) 宏观分体制纠偏切换
    if (prev.regimeTag && curr.regimeTag && prev.regimeTag !== curr.regimeTag && curr.autoCalibration.regimeAware && canEmit('regime_switch', i, 3)) {
      lastEventIdxByCat['regime_switch'] = i;
      detected.push({
        eventId: `fb_${horizonDays}d_${curr.date}_regime_switch`,
        date: curr.date,
        horizonDays,
        category: 'regime_switch',
        categoryLabel: '分体制纠偏切换',
        triggerSummary: `市场环境由「${prev.regimeLabel || prev.regimeTag}」切入「${curr.regimeLabel || curr.regimeTag}」`,
        rootCause: '不同宏观体制下的波动结构与尾部不对称性差异显著，混用旧体制参数容易失准',
        actionTaken: `启用「${curr.regimeLabel || curr.regimeTag}」分层历史残差池（70/30 融合）`,
        beforeParams: `体制 ${prev.regimeLabel || prev.regimeTag}`,
        afterParams: `体制 ${curr.regimeLabel || curr.regimeTag} · 倍率 ×${currLo.toFixed(2)}/×${currHi.toFixed(2)}`,
        followupHorizonSamples: followupSamples,
        followupStatus: 'pending',
        followupLabel: '药效待验证',
        followupMetrics: null,
      });
    }

    // 4) 技能门控向基准收缩激活（跑输常态基准时主动降权）
    if (prevBlend < 0.10 && currBlend >= 0.12 && canEmit('skill_shrink', i, 4)) {
      lastEventIdxByCat['skill_shrink'] = i;
      detected.push({
        eventId: `fb_${horizonDays}d_${curr.date}_skill_shrink`,
        date: curr.date,
        horizonDays,
        category: 'skill_shrink',
        categoryLabel: '主动降权向基准收缩',
        triggerSummary: `近期条件模型概率误差暂时跑输常态基准，触发技能门控保守保护`,
        rootCause: '行情处于结构拐点，短期相似日惯性容易过度自信',
        actionTaken: `自动混入 ${Math.round(currBlend * 100)}% 历史无条件基准分布，降低单边错判幅度`,
        beforeParams: `基准混合 ${Math.round(prevBlend * 100)}%`,
        afterParams: `基准混合 ${Math.round(currBlend * 100)}%`,
        followupHorizonSamples: followupSamples,
        followupStatus: 'pending',
        followupLabel: '药效待验证',
        followupMetrics: null,
      });
    }
  }

  // 严格零前视药效回填：仅当事件日期之后已有 >= followupSamples 笔完全到期观测（maturedDate <= maxAsOfDate）才验真
  const idxByDate = new Map(causal.map((c, idx) => [c.date, idx]));
  for (const ev of detected) {
    const idx = idxByDate.get(ev.date);
    if (idx == null) continue;
    const beforeSlice = causal.slice(Math.max(0, idx - followupSamples), idx);
    const afterSlice = causal.slice(idx + 1, idx + 1 + followupSamples);
    if (beforeSlice.length < 3 || afterSlice.length < followupSamples) {
      ev.followupStatus = 'pending';
      ev.followupLabel = `待满 ${followupSamples} 笔到期验证 (${afterSlice.length}/${followupSamples})`;
      ev.followupMetrics = null;
      continue;
    }

    const beforeM = summarizeWindow(beforeSlice, false);
    const afterM = summarizeWindow(afterSlice, false);

    const beforeDist80 = Math.abs(beforeM.cov80 - 80);
    const afterDist80 = Math.abs(afterM.cov80 - 80);
    const covImproved = afterDist80 < beforeDist80 - 2;
    const crpsImproved = afterM.crps < beforeM.crps - 0.05;
    const loImproved = afterM.lowerBreach < beforeM.lowerBreach - 3;

    const covWorsened = afterDist80 > beforeDist80 + 8 && afterM.cov80 < 70;
    const crpsWorsened = afterM.crps > beforeM.crps + 0.35;

    let status: FollowupStatus = 'neutral';
    let label = '基本持平';
    if (covImproved || crpsImproved || loImproved) {
      status = 'improved';
      label = '药效已见效';
    } else if (covWorsened && crpsWorsened) {
      status = 'degraded';
      label = '仍需观察复盘';
    }

    ev.followupStatus = status;
    ev.followupLabel = label;
    ev.followupMetrics = {
      windowSamples: afterSlice.length,
      beforeCoverage80Pct: beforeM.cov80,
      afterCoverage80Pct: afterM.cov80,
      beforeLowerBreachPct: beforeM.lowerBreach,
      afterLowerBreachPct: afterM.lowerBreach,
      beforeCrpsPct: beforeM.crps,
      afterCrpsPct: afterM.crps,
      summaryText: `后续 ${afterSlice.length} 笔实盘：覆盖 ${beforeM.cov80}% → ${afterM.cov80}% · 下越界 ${beforeM.lowerBreach}% → ${afterM.lowerBreach}% · CRPS ${beforeM.crps.toFixed(2)}% → ${afterM.crps.toFixed(2)}%`,
    };
  }

  const latestEvents = detected.slice(-10).reverse();
  const verified = detected.filter(e => e.followupStatus !== 'pending');
  const improved = verified.filter(e => e.followupStatus === 'improved');
  const latestPoint = causal.length ? causal[causal.length - 1] : null;
  const recentWin = causal.slice(-10);
  const recentCal = summarizeWindow(recentWin, false);
  const recentRaw = summarizeWindow(recentWin, true);

  let loopState: FeedbackLoopSummary['loopState'] = 'healthy';
  let loopLabel = '闭环运行健康';
  let loopSummary = `近 ${recentWin.length} 笔实盘覆盖 ${recentCal.cov80}%（纠偏前 ${recentRaw.cov80}%），自动纠偏处于常态守护状态。`;

  if (inDriftAlert || recentCal.cov80 < 68) {
    loopState = 'degraded';
    loopLabel = '漂移警戒降级中';
    loopSummary = `近 ${recentWin.length} 笔实盘覆盖 ${recentCal.cov80}% 低于健康带，系统已自动拉宽防御边界并降低参考置信度。`;
  } else if (latestPoint && ((latestPoint.autoCalibration.lowerBandScale ?? 1) >= 1.15 || (latestPoint.autoCalibration.baselineBlendWeight ?? 0) >= 0.12)) {
    loopState = 'tightening';
    loopLabel = '自动纠偏收紧中';
    loopSummary = `已根据近期波动与体制变化主动收紧风控（覆盖 ${recentRaw.cov80}% → ${recentCal.cov80}%），待后续到期样本持续验真。`;
  }

  const latestVerified = verified.length ? verified[verified.length - 1] : null;
  const latestImprovementLine = latestVerified?.followupMetrics
    ? `最近一次已验真调整（${latestVerified.date} ${latestVerified.categoryLabel}）：${latestVerified.followupMetrics.summaryText}`
    : (recentWin.length >= 4
        ? `近 ${recentWin.length} 笔对比：自动纠偏将覆盖率由 ${recentRaw.cov80}% 调至 ${recentCal.cov80}%，CRPS 由 ${recentRaw.crps.toFixed(2)}% 调至 ${recentCal.crps.toFixed(2)}%`
        : '样本积累中，满 10 个交易日后自动回填药效对比');

  return {
    horizonDays,
    loopState,
    loopLabel,
    loopSummary,
    totalEvents: detected.length,
    verifiedTotalCount: verified.length,
    verifiedImprovedCount: improved.length,
    latestImprovementLine,
    events: latestEvents,
    rollingSeries,
  };
}

export function getFeedbackLedgerPath(docsDir: string): string {
  return path.join(docsDir, 'market-data', FEEDBACK_LEDGER_FILENAME);
}

/** 严格 Append-Only 持久化反馈台账：新事件或状态演进事件追加写入，读取时按 eventId 合并最新验真态 */
export function syncFeedbackLedgerFile(ledgerPath: string, events: FeedbackEvent[]): number {
  if (!ledgerPath || !Array.isArray(events) || events.length === 0) return 0;
  const existing = readFeedbackLedgerFile(ledgerPath);
  const byId = new Map(existing.map(e => [e.eventId, e]));

  let appended = 0;
  const toWrite: FeedbackEvent[] = [];
  for (const ev of events) {
    const prev = byId.get(ev.eventId);
    if (!prev || prev.followupStatus !== ev.followupStatus) {
      toWrite.push(ev);
      byId.set(ev.eventId, ev);
      appended++;
    }
  }
  if (toWrite.length > 0) {
    fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
    fs.appendFileSync(ledgerPath, toWrite.map(e => JSON.stringify(e)).join('\n') + '\n', 'utf-8');
  }
  return appended;
}

export function readFeedbackLedgerFile(ledgerPath: string): FeedbackEvent[] {
  if (!ledgerPath || !fs.existsSync(ledgerPath)) return [];
  const raw = fs.readFileSync(ledgerPath, 'utf-8');
  const byId = new Map<string, FeedbackEvent>();
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const parsed = JSON.parse(t) as FeedbackEvent;
      if (parsed && parsed.eventId) byId.set(parsed.eventId, parsed);
    } catch { /* ignore malformed line */ }
  }
  return [...byId.values()].sort((a, b) => a.date.localeCompare(b.date));
}
