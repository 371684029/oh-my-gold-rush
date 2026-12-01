import { describe, it, expect, vi } from 'vitest';
import {
  shrinkScenarioProbabilitiesTowardClimate,
  DEFAULT_CLIMATE_UPSIDE_PCT,
} from '../src/utils/scenario-probability.js';
import { applyTrainBucketOffsetScore, computeOosHitStats } from '../src/utils/walk-forward.js';
import { auditSnippetPrice } from '../src/utils/snippet-price-audit.js';
import { resolveOpencodeBin, MockLlmBackend, setLlmBackend } from '../src/agents/llm-backend.js';
import { listSpotProviders } from '../src/data/price-provider.js';
import { buildReportMeta } from '../src/utils/report-meta.js';
import type { Scenarios } from '../src/types/analysis.js';
import type { CalibrationReport } from '../src/types/calibration.js';

const scenarios: Scenarios = {
  base: { probability: 50, description: 'b', goldPrice: '', action: '', confidence: 'moderate' },
  upside: { probability: 70, description: 'u', goldPrice: '', action: '', confidence: 'low', trigger: '' },
  downside: { probability: 15, description: 'd', goldPrice: '', action: '', confidence: 'low', trigger: '' },
};

describe('v2.9 scenario climate shrink', () => {
  it('向气候基率收缩且总和 100、下行≥15', () => {
    const r = shrinkScenarioProbabilitiesTowardClimate(scenarios, DEFAULT_CLIMATE_UPSIDE_PCT, 0.5);
    const s = r.scenarios;
    expect(s.upside.probability).toBeLessThan(70);
    expect(s.downside.probability).toBeGreaterThanOrEqual(15);
    expect(s.base.probability + s.upside.probability + s.downside.probability).toBe(100);
  });
});

describe('v2.9 walk-forward train offset', () => {
  it('训练窗分桶可改变 OOS 所用分', () => {
    const train: CalibrationReport = {
      period: { days: 30, from: '2026-01-01', to: '2026-01-30' },
      totalReports: 10,
      validReports: 10,
      buckets: [{
        scoreRange: '60-70',
        sampleSize: 8,
        predictedDirection: 'bullish',
        actualUpCount: 2,
        actualUpProbability: 0.25,
        avgReturn: -0.2,
        calibrationError: 12,
        systematicBias: 'optimistic',
      }],
      overallBias: 5,
      riskAlertQuality: { redAlertCount: 0, redAlertHitCount: 0, redAlertHitRate: 0, missedAlerts: 0, missedRate: 0 },
      recommendations: [],
    };
    const adj = applyTrainBucketOffsetScore(65, train);
    expect(adj).not.toBe(65);
    expect(adj).toBeGreaterThanOrEqual(0);
    expect(adj).toBeLessThanOrEqual(100);
  });
});

describe('v2.9 snippet audit', () => {
  it('snippet 含价则 matched', () => {
    const item = auditSnippetPrice('london', 2650, [
      { title: 'XAU', url: 'https://x', snippet: 'gold spot $2,650 per oz', sourceGrade: 'B', engine: 'tavily' },
    ]);
    expect(item?.matched).toBe(true);
  });
});

describe('v2.9 llm backend', () => {
  it('MockLlmBackend 可注入', async () => {
    setLlmBackend(new MockLlmBackend(() => 'ok'));
    const { getLlmBackend } = await import('../src/agents/llm-backend.js');
    await expect(getLlmBackend().prompt('hi')).resolves.toBe('ok');
    setLlmBackend(null);
  });

  it('resolveOpencodeBin 尊重环境变量', () => {
    vi.stubEnv('GOLDRUSH_OPENCODE_BIN', '/custom/opencode');
    expect(resolveOpencodeBin()).toBe('/custom/opencode');
    vi.unstubAllEnvs();
  });
});

describe('v2.9 price provider registry', () => {
  it('列出伦敦瀑布 provider', () => {
    const names = listSpotProviders('london');
    expect(names.length).toBeGreaterThanOrEqual(2);
  });
});

describe('v2.9 analysis contract meta', () => {
  it('buildReportMeta gate 含 staleFields', () => {
    const meta = buildReportMeta({
      report: {
        timestamp: '2026-12-01T00:00:00.000Z',
        marketData: {} as any,
        dataQuality: { overallConfidence: 60, warnings: [] },
        tailRisks: [],
        technical: { score: 55, direction: 'neutral', summary: '' } as any,
        fundamental: { score: 55, direction: 'neutral', summary: '' } as any,
        sentiment: { score: 55, direction: 'neutral', summary: '' } as any,
        fund: {} as any,
        rebuttal: {} as any,
        overall: { score: 55, direction: 'neutral', scenarios: scenarios as any } as any,
      },
      dataQualityGate: {
        tier: 'yellow',
        actionable: true,
        overallConfidence: 60,
        staleFields: ['伦敦金 ~50h'],
        reasons: [],
        banners: [],
        goldOk: true,
        anchorDeviationPct: null,
        hasSingleSource: false,
        missingOptional: [],
      },
    });
    expect(meta.gate?.staleFields).toContain('伦敦金 ~50h');
  });
});