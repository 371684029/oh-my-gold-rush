// 因子 IC 粗算 — 从历史报告 quantFactors 对后 5 日收益做 Spearman 相关
// 目的：标出近期失效因子，供 calibrate 展示；不自动狂调权重（需人工确认）

import type { AnalysisReportRow } from '../db/reports.js';
import type { GoldPricesRepo } from '../db/gold-prices.js';
import { parseReportJson } from './smart-analysis.js';
import { forwardReturnPct } from './forward-return.js';
import { effectiveSampleSizeOverlap } from './decision-thresholds.js';

export interface FactorIcRow {
  key: string;
  name: string;
  /** Spearman ρ（因子分 vs 后 5 日收益） */
  ic: number | null;
  /** F16: 非重叠步长抽样后的独立样本 Spearman IC */
  nonOverlappingIc?: number | null;
  /** F16: 滚动窗口 ICIR（均值 / 标准差），评估因子稳定性 */
  icir?: number | null;
  sample: number;
  /** F16: 重叠窗口 Bartlett 等效独立样本数 */
  effectiveSample?: number;
  /** |IC| < 0.05 且样本够 → 疑似失效 */
  stale: boolean;
  note: string;
}

export interface FactorIcReport {
  horizonDays: number;
  minSample: number;
  rows: FactorIcRow[];
  staleKeys: string[];
  summary: string;
}

function spearman(xs: number[], ys: number[]): number | null {
  const n = xs.length;
  if (n < 5 || n !== ys.length) return null;
  const rank = (arr: number[]) => {
    const sorted = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
    const ranks = new Array(n);
    for (let i = 0; i < n; ) {
      let j = i;
      while (j < n && sorted[j].v === sorted[i].v) j++;
      const avg = (i + j - 1) / 2 + 1;
      for (let k = i; k < j; k++) ranks[sorted[k].i] = avg;
      i = j;
    }
    return ranks;
  };
  const rx = rank(xs);
  const ry = rank(ys);
  let sx = 0, sy = 0, sxy = 0;
  const mx = rx.reduce((a, b) => a + b, 0) / n;
  const my = ry.reduce((a, b) => a + b, 0) / n;
  for (let i = 0; i < n; i++) {
    const dx = rx[i] - mx;
    const dy = ry[i] - my;
    sx += dx * dx;
    sy += dy * dy;
    sxy += dx * dy;
  }
  if (sx <= 0 || sy <= 0) return null;
  return sxy / Math.sqrt(sx * sy);
}

/**
 * 计算各量化因子对后 N 日收益的 Spearman IC
 */
export function computeFactorIc(
  reports: AnalysisReportRow[],
  prices: GoldPricesRepo,
  opts?: { horizonDays?: number; minSample?: number },
): FactorIcReport {
  const horizonDays = opts?.horizonDays ?? 5;
  const minSample = opts?.minSample ?? 8;

  const series = new Map<string, { name: string; xs: number[]; ys: number[] }>();

  const sorted = [...reports].sort((a, b) => a.date.localeCompare(b.date));
  for (const row of sorted) {
    const report = parseReportJson(row.reportJson);
    const factors = report?.overall?.quantFactors;
    if (!factors) continue;
    const ret = forwardReturnPct(prices, row.date, horizonDays);
    if (ret == null) continue;

    for (const [key, f] of Object.entries(factors)) {
      if (!f || typeof f.normalizedScore !== 'number') continue;
      let bucket = series.get(key);
      if (!bucket) {
        bucket = { name: f.name || key, xs: [], ys: [] };
        series.set(key, bucket);
      }
      bucket.xs.push(f.normalizedScore);
      bucket.ys.push(ret);
    }
  }

  const rows: FactorIcRow[] = [];
  const step = Math.max(1, horizonDays);
  for (const [key, bucket] of series) {
    const ic = spearman(bucket.xs, bucket.ys);
    const sample = bucket.xs.length;
    const effectiveSample = effectiveSampleSizeOverlap(sample, horizonDays);

    // F16: 非重叠抽样 IC
    const noXs: number[] = [];
    const noYs: number[] = [];
    for (let i = 0; i < sample; i += step) {
      noXs.push(bucket.xs[i]);
      noYs.push(bucket.ys[i]);
    }
    const nonOverlappingIcRaw = spearman(noXs, noYs);

    // F16: 滚动分块 Rank ICIR（每 10 个观测一块，至少 3 块）
    let icir: number | null = null;
    const chunkSize = 10;
    if (sample >= chunkSize * 3) {
      const chunkIcs: number[] = [];
      for (let i = 0; i + chunkSize <= sample; i += chunkSize) {
        const cIc = spearman(bucket.xs.slice(i, i + chunkSize), bucket.ys.slice(i, i + chunkSize));
        if (cIc != null) chunkIcs.push(cIc);
      }
      if (chunkIcs.length >= 3) {
        const m = chunkIcs.reduce((a, b) => a + b, 0) / chunkIcs.length;
        const variance = chunkIcs.reduce((a, b) => a + (b - m) ** 2, 0) / (chunkIcs.length - 1);
        const sd = Math.sqrt(Math.max(0, variance));
        if (sd > 1e-6) icir = Math.round((m / sd) * 100) / 100;
      }
    }

    const stale = sample >= minSample && ic != null && Math.abs(ic) < 0.05;
    let note = '样本不足';
    if (ic == null) note = sample < 5 ? '样本不足' : '无法计算';
    else if (stale) note = '近期近失效（|IC|<0.05）';
    else if (ic >= 0.1) note = '正向有效';
    else if (ic <= -0.1) note = '反向（可能逻辑反了或拥挤）';
    else note = '弱相关';
    rows.push({
      key,
      name: bucket.name,
      ic: ic != null ? Math.round(ic * 1000) / 1000 : null,
      nonOverlappingIc: nonOverlappingIcRaw != null ? Math.round(nonOverlappingIcRaw * 1000) / 1000 : null,
      icir,
      sample,
      effectiveSample,
      stale,
      note,
    });
  }

  rows.sort((a, b) => Math.abs(b.ic ?? 0) - Math.abs(a.ic ?? 0));
  const staleKeys = rows.filter(r => r.stale).map(r => r.key);
  const summary = staleKeys.length
    ? `疑似失效因子：${staleKeys.join('、')}（仅展示，勿自动狂调权重）`
    : rows.length
      ? '未见明显失效因子（|IC|<0.05 且样本够）'
      : '暂无 quantFactors 历史，无法算 IC';

  return { horizonDays, minSample, rows, staleKeys, summary };
}

export function formatFactorIcConsole(report: FactorIcReport, indent = '  '): string {
  const lines = [
    `${indent}📉 因子 IC（Spearman vs 后 ${report.horizonDays} 日收益）`,
    `${indent}  ${report.summary}`,
  ];
  if (!report.rows.length) return lines.join('\n');
  lines.push(`${indent}  因子                IC     样本  说明`);
  for (const r of report.rows) {
    const icStr = r.ic == null ? '  N/A' : r.ic.toFixed(3).padStart(6);
    const mark = r.stale ? '⚠️' : '  ';
    lines.push(
      `${indent}  ${mark}${(r.name || r.key).slice(0, 14).padEnd(14)} ${icStr}  ${String(r.sample).padStart(4)}  ${r.note}`,
    );
  }
  return lines.join('\n');
}

export function formatFactorIcMarkdown(report: FactorIcReport): string {
  const lines = [
    '## 📉 因子 IC（研究卫生）',
    '',
    `> 后 ${report.horizonDays} 日收益 · Spearman · ${report.summary}`,
    '',
    '| 因子 | IC | 样本 | 状态 |',
    '|------|-----|------|------|',
  ];
  for (const r of report.rows) {
    lines.push(
      `| ${r.stale ? '⚠️ ' : ''}${r.name} (\`${r.key}\`) | ${r.ic ?? 'N/A'} | ${r.sample} | ${r.note} |`,
    );
  }
  lines.push('');
  lines.push('> IC 仅供研究；连续两期滚动窗 IC ≤ 0 时启用 0.5× 温和降权（保底不归零），冲突时仍不抬单侧总权重。');
  lines.push('');
  return lines.join('\n');
}

// ============================================================
// V28-02: 因子 IC 滚动衰退自动降权（连续 2 窗 OOS IC <= 0 -> 0.5x，带保底权重）
// ============================================================

export interface FactorDecayEntry {
  key: string;
  name: string;
  prevWindowIc: number | null;
  recentWindowIc: number | null;
  prevSample: number;
  recentSample: number;
  decayed: boolean;
  multiplier: number;
  reason: string;
}

export interface FactorDecayReport {
  horizonDays: number;
  minWindowSample: number;
  rows: FactorDecayEntry[];
  decayedKeys: string[];
  multipliers: Record<string, number>;
  summary: string;
}

export interface WalkForwardFactorDecayComparison {
  sampleCount: number;
  decayedKeys: string[];
  fixedIc: number | null;
  decayedIc: number | null;
  fixedHitRatePct: number | null;
  decayedHitRatePct: number | null;
  deltaHitRatePct: number | null;
  summary: string;
}

/**
 * 严格因果计算各量化因子的连续两期滚动窗 Spearman IC，并输出温和降权乘数（0.5 或 1.0）。
 *
 * 规则：
 *   - 若提供 asOfDate，仅纳入 report.date < asOfDate 且已完整走完 horizonDays 的历史样本（零前视）；
 *   - 将每因子最近 2 * windowSize 条观测切分为连续 2 个不重叠窗口（早期窗 + 近期窗），
 *     每窗至少需 minWindowSample（默认 8）条有效观测；
 *   - 仅当两窗 IC 均 <= 0 时才将该因子权重乘以 decayMultiplier（默认 0.5）。
 */
export function computeRollingFactorDecay(
  reports: AnalysisReportRow[],
  prices: GoldPricesRepo,
  opts?: {
    horizonDays?: number;
    windowSize?: number;
    minWindowSample?: number;
    decayMultiplier?: number;
    asOfDate?: string;
  },
): FactorDecayReport {
  const horizonDays = opts?.horizonDays ?? 5;
  const minWindowSample = opts?.minWindowSample ?? 8;
  const targetWindow = Math.max(minWindowSample, opts?.windowSize ?? 12);
  const decayMultiplier = opts?.decayMultiplier ?? 0.5;
  const asOfDate = opts?.asOfDate;

  const series = new Map<string, { name: string; xs: number[]; ys: number[] }>();
  const sorted = [...reports]
    .filter(r => !asOfDate || r.date < asOfDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  for (const row of sorted) {
    const report = parseReportJson(row.reportJson);
    const factors = report?.overall?.quantFactors;
    if (!factors) continue;
    const ret = forwardReturnPct(prices, row.date, horizonDays, { allowPartial: false });
    if (ret == null) continue;

    for (const [key, f] of Object.entries(factors)) {
      if (!f || typeof f.normalizedScore !== 'number') continue;
      if (typeof f.weight === 'number' && f.weight <= 0) continue;
      let bucket = series.get(key);
      if (!bucket) {
        bucket = { name: f.name || key, xs: [], ys: [] };
        series.set(key, bucket);
      }
      bucket.xs.push(f.normalizedScore);
      bucket.ys.push(ret);
    }
  }

  const rows: FactorDecayEntry[] = [];
  const multipliers: Record<string, number> = {};
  const decayedKeys: string[] = [];

  for (const [key, bucket] of series) {
    const total = bucket.xs.length;
    if (total < minWindowSample * 2) {
      multipliers[key] = 1;
      rows.push({
        key,
        name: bucket.name,
        prevWindowIc: null,
        recentWindowIc: null,
        prevSample: Math.floor(total / 2),
        recentSample: total - Math.floor(total / 2),
        decayed: false,
        multiplier: 1,
        reason: `样本不足（需 ≥${minWindowSample * 2} 条构成连续双窗，当前 ${total} 条）`,
      });
      continue;
    }

    const winLen = Math.min(targetWindow, Math.floor(total / 2));
    const recentStart = total - winLen;
    const prevStart = recentStart - winLen;

    const prevIcRaw = spearman(
      bucket.xs.slice(prevStart, recentStart),
      bucket.ys.slice(prevStart, recentStart),
    );
    const recentIcRaw = spearman(
      bucket.xs.slice(recentStart, total),
      bucket.ys.slice(recentStart, total),
    );
    const prevWindowIc = prevIcRaw != null ? Math.round(prevIcRaw * 1000) / 1000 : null;
    const recentWindowIc = recentIcRaw != null ? Math.round(recentIcRaw * 1000) / 1000 : null;

    const decayed = prevWindowIc != null && recentWindowIc != null && prevWindowIc <= 0 && recentWindowIc <= 0;
    const multiplier = decayed ? decayMultiplier : 1;
    multipliers[key] = multiplier;
    if (decayed) decayedKeys.push(key);

    rows.push({
      key,
      name: bucket.name,
      prevWindowIc,
      recentWindowIc,
      prevSample: winLen,
      recentSample: winLen,
      decayed,
      multiplier,
      reason: decayed
        ? `连续两窗 IC≤0 (${prevWindowIc} / ${recentWindowIc}) → 温和降权 ×${decayMultiplier}`
        : '权重保持 1.0×',
    });
  }

  rows.sort((a, b) => Number(b.decayed) - Number(a.decayed) || (a.recentWindowIc ?? 0) - (b.recentWindowIc ?? 0));
  const summary = decayedKeys.length > 0
    ? `检测到 ${decayedKeys.length} 个连续两窗非正因子：${decayedKeys.join('、')}，已施加 ${decayMultiplier}× 温和降权并保留保底权重`
    : '暂无连续两窗 IC≤0 的衰退因子，所有量化因子维持默认名义权重';

  return { horizonDays, minWindowSample, rows, decayedKeys, multipliers, summary };
}

/**
 * V28-02 Walk-Forward 样本外对比：严格在前半训练窗计算因子降权乘数，
 * 在后半样本外测试窗对比「固定权重」与「自适应降权」的合成量化分 IC 与 5 日方向命中率。
 */
export function evaluateWalkForwardFactorDecay(
  reports: AnalysisReportRow[],
  prices: GoldPricesRepo,
  opts?: { horizonDays?: number; minWindowSample?: number },
): WalkForwardFactorDecayComparison {
  const horizonDays = opts?.horizonDays ?? 5;
  const minWindowSample = opts?.minWindowSample ?? 6;
  const realized: Array<{ date: string; factors: Record<string, { normalizedScore: number; weight: number }>; ret: number }> = [];

  const sorted = [...reports].sort((a, b) => a.date.localeCompare(b.date));
  for (const row of sorted) {
    const parsed = parseReportJson(row.reportJson);
    const factors = parsed?.overall?.quantFactors;
    if (!factors) continue;
    const ret = forwardReturnPct(prices, row.date, horizonDays, { allowPartial: false });
    if (ret == null) continue;
    realized.push({ date: row.date, factors, ret });
  }

  if (realized.length < minWindowSample * 2 + 6) {
    return {
      sampleCount: realized.length,
      decayedKeys: [],
      fixedIc: null,
      decayedIc: null,
      fixedHitRatePct: null,
      decayedHitRatePct: null,
      deltaHitRatePct: null,
      summary: `量化因子历史样本不足（当前 ${realized.length} 条），暂不执行固定 vs 降权样本外对照`,
    };
  }

  const splitIdx = Math.max(minWindowSample * 2, Math.floor(realized.length * 0.6));
  const cutoffDate = realized[splitIdx]!.date;
  const trainDecay = computeRollingFactorDecay(reports, prices, {
    horizonDays,
    minWindowSample,
    asOfDate: cutoffDate,
  });

  const testSlice = realized.slice(splitIdx);
  const fixedScores: number[] = [];
  const decayedScores: number[] = [];
  const rets: number[] = [];

  const evalComposite = (
    factors: Record<string, { normalizedScore: number; weight: number }>,
    mults: Record<string, number> | null,
  ): number => {
    let wSum = 0;
    let sSum = 0;
    for (const [k, f] of Object.entries(factors)) {
      if (!f || typeof f.normalizedScore !== 'number' || typeof f.weight !== 'number' || f.weight <= 0) continue;
      const m = mults ? (mults[k] ?? 1) : 1;
      const wEff = m < 1 ? Math.max(0.02, f.weight * m) : f.weight;
      wSum += wEff;
      sSum += f.normalizedScore * wEff;
    }
    return wSum > 0 ? sSum / wSum : 50;
  };

  let fixedHits = 0;
  let fixedDirN = 0;
  let decayedHits = 0;
  let decayedDirN = 0;

  for (const item of testSlice) {
    const fs = evalComposite(item.factors, null);
    const ds = evalComposite(item.factors, trainDecay.multipliers);
    fixedScores.push(fs);
    decayedScores.push(ds);
    rets.push(item.ret);

    if (Math.abs(item.ret) >= 0.1) {
      if (fs >= 58 || fs <= 42) {
        fixedDirN++;
        if ((fs >= 58 && item.ret > 0) || (fs <= 42 && item.ret < 0)) fixedHits++;
      }
      if (ds >= 58 || ds <= 42) {
        decayedDirN++;
        if ((ds >= 58 && item.ret > 0) || (ds <= 42 && item.ret < 0)) decayedHits++;
      }
    }
  }

  const fixedIcRaw = spearman(fixedScores, rets);
  const decayedIcRaw = spearman(decayedScores, rets);
  const fixedIc = fixedIcRaw != null ? Math.round(fixedIcRaw * 1000) / 1000 : null;
  const decayedIc = decayedIcRaw != null ? Math.round(decayedIcRaw * 1000) / 1000 : null;
  const fixedHitRatePct = fixedDirN > 0 ? Math.round((fixedHits / fixedDirN) * 1000) / 10 : null;
  const decayedHitRatePct = decayedDirN > 0 ? Math.round((decayedHits / decayedDirN) * 1000) / 10 : null;
  const deltaHitRatePct = fixedHitRatePct != null && decayedHitRatePct != null
    ? Math.round((decayedHitRatePct - fixedHitRatePct) * 10) / 10
    : null;

  const summary = trainDecay.decayedKeys.length === 0
    ? `训练窗无触发降权的因子（OOS ${testSlice.length} 条），固定权重与自适应权重一致（OOS IC ${fixedIc ?? 'N/A'}）`
    : `训练窗降权 [${trainDecay.decayedKeys.join(',')}] · OOS(${testSlice.length}条): 固定IC=${fixedIc ?? 'N/A'} vs 降权IC=${decayedIc ?? 'N/A'}；命中率 ${fixedHitRatePct ?? 'N/A'}% → ${decayedHitRatePct ?? 'N/A'}%`;

  return {
    sampleCount: testSlice.length,
    decayedKeys: trainDecay.decayedKeys,
    fixedIc,
    decayedIc,
    fixedHitRatePct,
    decayedHitRatePct,
    deltaHitRatePct,
    summary,
  };
}

export function formatFactorDecayConsole(report: FactorDecayReport, indent = '  '): string {
  const lines = [
    `${indent}⚙️ 因子滚动 IC 自动降权审计（连续 2 窗 IC ≤ 0 → 0.5×，保底不归零）`,
    `${indent}  ${report.summary}`,
  ];
  for (const r of report.rows) {
    const pStr = r.prevWindowIc == null ? '  N/A' : r.prevWindowIc.toFixed(3).padStart(6);
    const cStr = r.recentWindowIc == null ? '  N/A' : r.recentWindowIc.toFixed(3).padStart(6);
    const tag = r.decayed ? '⬇️ 0.5×' : '  1.0×';
    lines.push(`${indent}  ${tag} ${(r.name || r.key).slice(0, 14).padEnd(14)} 上窗=${pStr} 近窗=${cStr}  ${r.reason}`);
  }
  return lines.join('\n');
}
