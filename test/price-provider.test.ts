import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../src/data/live-anchors.js', () => ({
  fetchGoldApiLive: vi.fn(),
  fetchSinaHq: vi.fn(),
}));

import { fetchGoldApiLive, fetchSinaHq } from '../src/data/live-anchors.js';
import { fetchSpotQuote, listSpotProviders } from '../src/data/price-provider.js';

describe('price-provider', () => {
  afterEach(() => vi.clearAllMocks());

  it('瀑布：首源失败则落下一源', async () => {
    vi.mocked(fetchGoldApiLive).mockResolvedValue(null);
    vi.mocked(fetchSinaHq).mockResolvedValue({
      symbol: 'XAU',
      price: 2650,
      change: 0,
      timestamp: '2026-12-01T00:00:00.000Z',
      date: '2026-12-01',
      source: 'sina',
    });
    const q = await fetchSpotQuote('london');
    expect(q?.value).toBe(2650);
    expect(q?.source).toBe('sina');
    expect(fetchSinaHq).toHaveBeenCalledWith('hf_GC');
  });

  it('注册表列出 provider', () => {
    expect(listSpotProviders('etf518880').length).toBe(1);
  });
});