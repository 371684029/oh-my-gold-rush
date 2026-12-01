import { describe, expect, it } from 'vitest';
import {
  evaluateSystemReliability,
  detectDegradedReportMeta,
} from '../src/utils/system-reliability.js';
import { healthyBaseInput } from './system-reliability.test.js';
import {
  FORECAST_ENGINE_SHRINKAGE_K,
  PATH_FORECAST_P50_TOLERANCE_PCT,
} from '../src/utils/forecast-quantiles-shared.js';

describe('v3.0 wave 2 contracts', () => {
  it('snippet 未匹配标记 degraded（R2）', () => {
    const item = detectDegradedReportMeta({
      date: '2026-12-01',
      score: 60,
      quantScore: 58,
      snippetAudit: { allMatched: false, warnings: ['伦敦金 snippet 无数字'] },
    });
    expect(item?.snippetMismatch).toBe(true);
    expect(item?.degradedReasons.some(r => r.includes('Snippet'))).toBe(true);
  });

  it('snippet 未匹配连日压低数据管道维（R2）', () => {
    const base = healthyBaseInput();
    const healthy = evaluateSystemReliability(base);
    const reports = (base.recentReports ?? []).map((r, i) => ({
      ...r,
      snippetMismatch: i < 2,
      degraded: i < 2,
      degradedReasons: i < 2 ? ['搜索摘要对账未通过（Snippet）'] : [],
    }));
    const hit = evaluateSystemReliability({ ...base, recentReports: reports });
    const pipeScore = (rep: ReturnType<typeof evaluateSystemReliability>) =>
      rep.dimensions.find(d => d.key === 'data_pipeline')?.score ?? 0;
    expect(pipeScore(hit)).toBeLessThan(pipeScore(healthy));
  });

  it('F1a 分位契约常量与 /forecast 对齐', () => {
    expect(FORECAST_ENGINE_SHRINKAGE_K).toBe(24);
    expect(PATH_FORECAST_P50_TOLERANCE_PCT).toBe(0.3);
  });
});