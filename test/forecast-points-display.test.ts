import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  renderForecastPage,
  selectChartLabelIndices,
  selectTableMilestoneIndices,
} = require('../web/forecast-page.cjs');

describe('forecast chart point labels & milestone list helpers', () => {
  it('selects all 5 nodes for 5D chart labels and key milestones for longer horizons', () => {
    expect(selectChartLabelIndices('5', 5)).toEqual([0, 1, 2, 3, 4]);
    expect(selectChartLabelIndices('20', 20)).toEqual([4, 9, 14, 19]);
    expect(selectChartLabelIndices('60', 60)).toEqual([9, 19, 39, 59]);
    expect(selectChartLabelIndices('1y', 12)).toEqual([2, 5, 8, 11]);
    expect(selectChartLabelIndices('2y', 24)).toEqual([5, 11, 17, 23]);
    expect(selectChartLabelIndices('5y', 60)).toEqual([11, 23, 35, 47, 59]);
    expect(selectChartLabelIndices('5', 0)).toEqual([]);
  });

  it('always includes endpoint and handles short/custom lengths safely', () => {
    const res = selectChartLabelIndices('custom', 9);
    expect(res[res.length - 1]).toBe(8);
    expect(new Set(res).size).toBe(res.length);
    for (let i = 1; i < res.length; i++) {
      expect(res[i]).toBeGreaterThan(res[i - 1]);
    }
  });

  it('lists all rows for <=6 points and supports milestone/expanded modes for longer horizons', () => {
    expect(selectTableMilestoneIndices('5', 5, false)).toEqual([0, 1, 2, 3, 4]);
    expect(selectTableMilestoneIndices('20', 20, false)).toEqual([0, 4, 9, 14, 19]);
    expect(selectTableMilestoneIndices('20', 20, true)).toHaveLength(20);
    expect(selectTableMilestoneIndices('1y', 12, false)).toEqual([0, 2, 5, 8, 11]);
    expect(selectTableMilestoneIndices('1y', 12, true)).toHaveLength(12);
    expect(selectTableMilestoneIndices('5y', 60, false)).toEqual([2, 5, 11, 23, 35, 47, 59]);
    expect(selectTableMilestoneIndices('5y', 60, true)).toHaveLength(60);
    expect(selectTableMilestoneIndices('5y', 0, false)).toEqual([]);
  });

  it('renders forecast page HTML containing chart point labels and points detail container', () => {
    const html = renderForecastPage({
      forecast: {
        asOf: '2026-11-27',
        spot: { usd: 3705.2, cny: 840.5, usdCnyRate: 7.2 },
        disclaimer: 'test',
        horizons: {},
        pillarsByHorizon: {},
        history: [],
      },
      allDates: ['2026-11-27'],
      archive: [],
      syncMeta: null,
      scorecard: null,
      sourceHealth: null,
      baseCss: '',
    });
    expect(html).toContain('id="fc-points-card"');
    expect(html).toContain('function renderPointsTable(');
    expect(html).toContain('data-forecast-label=');
    expect(html).toContain('data-forecast-h=');
    expect(html).toContain('selectChartLabelIndices');
    expect(html).toContain('selectTableMilestoneIndices');
  });
});
