import { describe, it, expect } from 'vitest';
import {
  comparePathForecastP50,
  PATH_FORECAST_P50_TOLERANCE_PCT,
  probPathEndP50,
} from '../src/utils/forecast-path-alignment.js';
import type { ProbPathMeta } from '../src/utils/prob-path-types.js';

describe('forecast-path-alignment', () => {
  it('detects mismatch beyond tolerance', () => {
    const r = comparePathForecastP50(1.2, 0.5);
    expect(r.mismatch).toBe(true);
    expect(r.deltaPct).toBeCloseTo(0.7, 3);
  });

  it('allows within tolerance', () => {
    const r = comparePathForecastP50(0.5, 0.4);
    expect(r.mismatch).toBe(false);
  });

  it('reads prob path end P50', () => {
    const meta = {
      horizons: {
        5: {
          h: 5,
          futureFan: true,
          points: [{ h: 5, p10: -2, p50: 0.8, p90: 3 }],
        },
      },
    } as unknown as ProbPathMeta;
    expect(probPathEndP50(meta, 5)).toBe(0.8);
  });

  it('exports tolerance', () => {
    expect(PATH_FORECAST_P50_TOLERANCE_PCT).toBe(0.3);
  });
});