// v3.0 D5 — 数据新鲜度字段标签（与 data-quality-gate / meta staleFields 同源）

import type { MarketData } from '../types/market.js';
import {
  GOLD_STALE_RED_HOURS,
  GOLD_STALE_YELLOW_HOURS,
  OPTIONAL_STALE_YELLOW_DAYS,
} from './data-quality-gate.js';

function parseDate(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'string' && v.trim()) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function ageHours(verifiedAt: unknown, now: Date): number | null {
  const d = parseDate(verifiedAt);
  if (!d) return null;
  return (now.getTime() - d.getTime()) / 3_600_000;
}

/** 与 evaluateDataQualityGate 中 freshness.staleFields 一致 */
export function pickStaleFieldLabels(
  marketData: MarketData,
  now: Date | string = new Date(),
): string[] {
  const ref = parseDate(now) ?? new Date();
  const staleFields: string[] = [];
  const checks = [
    { field: '伦敦金', verifiedAt: marketData.london?.price?.verifiedAt, critical: true },
    { field: '上海金', verifiedAt: marketData.shanghai?.price?.verifiedAt, critical: false },
    { field: '黄金ETF净值', verifiedAt: marketData.etf?.nav?.verifiedAt, critical: false },
    { field: '美元指数', verifiedAt: marketData.dollarIndex?.value?.verifiedAt, critical: false },
    { field: '10Y美债', verifiedAt: marketData.usTreasury?.yield10y?.verifiedAt, critical: false },
    { field: 'TIPS', verifiedAt: marketData.usTreasury?.tips?.verifiedAt, critical: false },
  ] as const;

  for (const c of checks) {
    const age = ageHours(c.verifiedAt, ref);
    if (age == null) continue;
    if (c.critical && age > GOLD_STALE_YELLOW_HOURS) {
      staleFields.push(`伦敦金 ~${Math.round(age)}h`);
    } else if (!c.critical && age > OPTIONAL_STALE_YELLOW_DAYS * 24) {
      staleFields.push(`${c.field} ~${Math.round(age / 24)}d`);
    }
  }
  return staleFields;
}

export { GOLD_STALE_RED_HOURS, GOLD_STALE_YELLOW_HOURS, OPTIONAL_STALE_YELLOW_DAYS };