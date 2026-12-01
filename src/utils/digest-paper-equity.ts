// v2.9 P1 — 周期摘要附带纸面权益与换手观测

import type { AnalysisReportRow } from '../db/reports.js';
import type { GoldPricesRepo } from '../db/gold-prices.js';
import {
  buildPaperEquity,
  extractPositionDecisions,
  type PaperEquityBar,
  type PaperEquityPoint,
} from './paper-equity.js';

function validClose(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

export function buildLondonCloseBars(
  reports: AnalysisReportRow[],
  prices: GoldPricesRepo,
): PaperEquityBar[] {
  const sorted = [...reports].sort((a, b) => a.date.localeCompare(b.date));
  if (sorted.length === 0) return [];
  const earliest = sorted[0].date;
  const bars: PaperEquityBar[] = [];
  const first = prices.getByDate(earliest);
  if (validClose(first?.londonClose)) {
    bars.push({ date: earliest, close: first!.londonClose! });
  }
  for (const p of prices.getAfter(earliest, 10_000)) {
    if (validClose(p.londonClose)) {
      bars.push({ date: p.date, close: p.londonClose! });
    }
  }
  return bars;
}

export function summarizePositionTurnover(points: PaperEquityPoint[]): {
  meanDailyDeltaPp: number | null;
  daysAbove8Pp: number;
} {
  if (points.length < 2) return { meanDailyDeltaPp: null, daysAbove8Pp: 0 };
  const deltas: number[] = [];
  let above = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.abs(points[i].appliedPct - points[i - 1].appliedPct);
    deltas.push(d);
    if (d >= 8) above++;
  }
  const mean = deltas.reduce((a, b) => a + b, 0) / deltas.length;
  return { meanDailyDeltaPp: Math.round(mean * 10) / 10, daysAbove8Pp: above };
}

export function buildDigestPaperEquityLines(
  reports: AnalysisReportRow[],
  prices: GoldPricesRepo,
  windowDays = 90,
): string[] {
  const recent = [...reports]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-windowDays);
  if (recent.length < 5) {
    return ['纸面权益：报告不足，待积累'];
  }
  const bars = buildLondonCloseBars(recent, prices);
  const equity = buildPaperEquity(bars, extractPositionDecisions(recent));
  const turn = summarizePositionTurnover(equity.points);
  const s = equity.strategy;
  const lines: string[] = [];
  if (s.totalReturnPct != null && s.maxDrawdownPct != null) {
    lines.push(
      `近 ${recent.length} 个交易日纸面权益：策略 ${s.totalReturnPct > 0 ? '+' : ''}${s.totalReturnPct}% / MaxDD ${s.maxDrawdownPct}%（满仓 ${equity.hold.totalReturnPct ?? '—'}% / MaxDD ${equity.hold.maxDrawdownPct ?? '—'}%）`,
    );
  }
  if (turn.meanDailyDeltaPp != null) {
    lines.push(
      `仓位日变动均值 ${turn.meanDailyDeltaPp}pp；单日跳变≥8pp 共 ${turn.daysAbove8Pp} 天`,
    );
  }
  return lines.length ? lines : ['纸面权益：收盘价不足，无法回放'];
}