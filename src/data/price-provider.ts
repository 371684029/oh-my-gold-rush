// v2.9 D2 — 现货锚定瀑布（窄接口，单一注册表）

import { fetchGoldApiLive, fetchSinaHq, type LiveAnchorPrice } from './live-anchors.js';

export interface PriceQuote {
  value: number;
  observedAt: string;
  source: string;
  tier: 'A' | 'B' | 'C';
}

export type SpotField = 'london' | 'shanghai' | 'etf518880';

type ProviderFn = () => Promise<LiveAnchorPrice | null>;

function toQuote(anchor: LiveAnchorPrice | null, tier: PriceQuote['tier']): PriceQuote | null {
  if (!anchor?.price || !Number.isFinite(anchor.price) || anchor.price <= 0) return null;
  return {
    value: anchor.price,
    observedAt: anchor.timestamp || `${anchor.date}T00:00:00.000Z`,
    source: anchor.source,
    tier,
  };
}

const REGISTRY: Record<SpotField, ProviderFn[]> = {
  london: [fetchGoldApiLive, () => fetchSinaHq('hf_GC')],
  shanghai: [() => fetchSinaHq('gds_AU9999')],
  etf518880: [() => fetchSinaHq('sh518880')],
};

/** 按字段顺序尝试瀑布，首个有效报价胜出 */
export async function fetchSpotQuote(field: SpotField): Promise<PriceQuote | null> {
  const providers = REGISTRY[field] ?? [];
  for (let i = 0; i < providers.length; i++) {
    const tier: PriceQuote['tier'] = i === 0 ? 'A' : 'B';
    const anchor = await providers[i]();
    const q = toQuote(anchor, tier);
    if (q) return q;
  }
  return null;
}

export function listSpotProviders(field: SpotField): string[] {
  return (REGISTRY[field] ?? []).map(fn => fn.name);
}