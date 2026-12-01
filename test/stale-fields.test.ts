import { describe, expect, it } from 'vitest';
import { pickStaleFieldLabels } from '../src/utils/stale-fields.js';
import type { MarketData } from '../src/types/market.js';

function md(partial: Partial<MarketData>): MarketData {
  return partial as MarketData;
}

describe('pickStaleFieldLabels', () => {
  it('伦敦金超 48h 黄提示标签', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const verifiedAt = new Date(now.getTime() - 50 * 3_600_000).toISOString();
    const labels = pickStaleFieldLabels(
      md({
        london: {
          price: {
            value: 2650,
            verifiedAt,
            change: 0,
            source: 'test',
            sourceGrade: 'A',
          },
        },
      }),
      now,
    );
    expect(labels.some(l => l.startsWith('伦敦金'))).toBe(true);
  });
});