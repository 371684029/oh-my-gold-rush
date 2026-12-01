// v2.9 D1 — 锚定价是否在搜索 snippet 中出现（容差内）

import type { SearchResult } from '../types/market.js';
import { extractLondonPricesFromSearch, extractShanghaiPricesFromSearch } from './spot-verify.js';

export interface SnippetPriceAuditItem {
  field: 'london' | 'shanghai';
  price: number;
  matched: boolean;
  bestSnippetDeltaPct: number | null;
  note: string;
}

export interface SnippetPriceAuditResult {
  items: SnippetPriceAuditItem[];
  allMatched: boolean;
  warnings: string[];
}

function nearestDeltaPct(price: number, candidates: number[]): number | null {
  if (!candidates.length) return null;
  let best = Infinity;
  for (const c of candidates) {
    const d = Math.abs((c - price) / price) * 100;
    if (d < best) best = d;
  }
  return Math.round(best * 100) / 100;
}

function priceInSnippetText(text: string, price: number, tolerancePct: number): boolean {
  const patterns = [
    /\$?\s*([\d,]+\.?\d*)/g,
    /([\d,]+\.?\d*)\s*(?:USD|usd|元)/gi,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) != null) {
      const val = parseFloat(m[1].replace(/,/g, ''));
      if (!Number.isFinite(val)) continue;
      const d = Math.abs((val - price) / price) * 100;
      if (d <= tolerancePct) return true;
    }
  }
  return false;
}

/** 核对单个报价是否出现在任意 snippet（或启发式抽价候选）内 */
export function auditSnippetPrice(
  field: 'london' | 'shanghai',
  price: number | null | undefined,
  searchResults: SearchResult[],
  tolerancePct = 1.5,
): SnippetPriceAuditItem | null {
  if (price == null || !Number.isFinite(price) || price <= 0) return null;
  const extract = field === 'london' ? extractLondonPricesFromSearch : extractShanghaiPricesFromSearch;
  const candidates = extract(searchResults).map(v => v.value as number);
  const texts = searchResults.map(r => `${r.title} ${r.snippet}`);

  let matched = candidates.some(c => Math.abs((c - price) / price) * 100 <= tolerancePct);
  if (!matched) {
    matched = texts.some(t => priceInSnippetText(t, price, tolerancePct));
  }
  const best = nearestDeltaPct(price, candidates);

  return {
    field,
    price,
    matched,
    bestSnippetDeltaPct: best,
    note: matched
      ? '报价与搜索摘要一致（容差内）'
      : `报价未在搜索摘要中核对到（最近候选偏差 ${best ?? '—'}%）`,
  };
}

export function auditMarketSnippetPrices(
  london: number | null | undefined,
  shanghai: number | null | undefined,
  searchResults: SearchResult[],
): SnippetPriceAuditResult {
  const items: SnippetPriceAuditItem[] = [];
  const londonItem = auditSnippetPrice('london', london, searchResults);
  if (londonItem) items.push(londonItem);
  const shItem = auditSnippetPrice('shanghai', shanghai, searchResults);
  if (shItem) items.push(shItem);

  const warnings = items.filter(i => !i.matched).map(i => `${i.field === 'london' ? '伦敦金' : '沪金'}: ${i.note}`);
  return {
    items,
    allMatched: warnings.length === 0,
    warnings,
  };
}