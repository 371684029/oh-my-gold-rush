/**
 * v2.9 E2 — analysis 契约测试（CI 无 opencode 可绿）
 * 与 test/v29-plan.test.ts 互补；`npm test -- analysis-contract` 单独跑本文件。
 */

import { describe, it, expect } from 'vitest';
import { shrinkScenarioProbabilitiesTowardClimate } from '../src/utils/scenario-probability.js';
import { buildReportMeta } from '../src/utils/report-meta.js';
import { resolveOperationalAdvice } from '../src/utils/plain-advice.js';
import type { Scenarios } from '../src/types/analysis.js';

const scenarios: Scenarios = {
  base: { probability: 50, description: 'b', goldPrice: '', action: '', confidence: 'moderate' },
  upside: { probability: 70, description: 'u', goldPrice: '', action: '', confidence: 'low', trigger: '' },
  downside: { probability: 15, description: 'd', goldPrice: '', action: '', confidence: 'low', trigger: '' },
};

describe('analysis-contract', () => {
  it('情景收缩后三概率之和为 100', () => {
    const r = shrinkScenarioProbabilitiesTowardClimate(scenarios, 46, 0.5);
    expect(r.scenarios.base.probability + r.scenarios.upside.probability + r.scenarios.downside.probability).toBe(100);
  });

  it('meta schemaVersion=1 且 gate.staleFields 可写', () => {
    const meta = buildReportMeta({
      report: {
        timestamp: '2026-12-01T00:00:00.000Z',
        marketData: {} as any,
        dataQuality: { overallConfidence: 70, warnings: [] },
        tailRisks: [],
        technical: { score: 55, direction: 'neutral', summary: '' } as any,
        fundamental: { score: 55, direction: 'neutral', summary: '' } as any,
        sentiment: { score: 55, direction: 'neutral', summary: '' } as any,
        fund: {} as any,
        rebuttal: {} as any,
        overall: { score: 55, direction: 'neutral', scenarios } as any,
      },
      dataQualityGate: {
        tier: 'green',
        actionable: true,
        overallConfidence: 70,
        staleFields: [],
        reasons: [],
        banners: [],
        goldOk: true,
        anchorDeviationPct: null,
        hasSingleSource: true,
        missingOptional: [],
      },
    });
    expect(meta.schemaVersion).toBe(1);
    expect(meta.score).toBe(55);
  });

  it('操作建议与仓位一致（resolveOperationalAdvice 单一出口）', () => {
    const advice = resolveOperationalAdvice({
      llmScore: 62,
      direction: 'bullish',
      dataActionable: true,
      position: {
        headline: '偏积极',
        action: '维持定投节奏',
        emoji: '📈',
        label: '偏积极',
        tilt: 'hold',
        targetPct: 65,
      },
    });
    expect(advice?.action).toContain('定投');
  });
});