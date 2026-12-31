import { describe, it, expect } from 'vitest';
import {
  evaluateSystemReliability,
  detectDegradedReportMeta,
  type SystemReliabilityInput,
} from '../src/utils/system-reliability.js';

export function healthyBaseInput(): SystemReliabilityInput {
  return {
    nowIso: '2026-12-01T08:00:00Z',
    latestMarketDate: '2026-12-01',
    tradingDays: 1260,
    monthlyBars: 316,
    syncMeta: {
      lastSyncedAt: '2026-12-01T06:30:00Z',
      sources: {
        liveGold: 'ok',
        liveSina: 'ok',
        yahooGold: 'ok',
        yahooMacro: 'ok',
        fred: 'ok',
        cftc: 'ok',
        monthly25y: 'ok',
      },
      liveQuotes: {
        xauUsd: 3660.72,
        hfGcUsd: 3660.38,
        anchorDiffPct: 0.01,
      },
      obsDates: {
        gold: '2026-12-01',
        dxy: '2026-12-01',
        tips: '2026-11-30',
        us10y: '2026-11-30',
        cftc: '2026-11-27',
      },
    },
    sourceHealth: {
      yahoo: { state: 'closed', consecutiveFailures: 0 },
      fred: { state: 'closed', consecutiveFailures: 0 },
      cftc: { state: 'closed', consecutiveFailures: 0 },
    },
    recentReports: [
      {
        date: '2026-12-01',
        score: 62,
        quantScore: 60,
        quantCoverage: 1,
        gateTier: 'green',
        gateActionable: true,
        overallConfidence: 92,
        dualAlignment: 'aligned',
        degraded: false,
        degradedReasons: [],
      },
      {
        date: '2026-11-30',
        score: 58,
        quantScore: 56,
        quantCoverage: 1,
        gateTier: 'green',
        gateActionable: true,
        overallConfidence: 90,
        dualAlignment: 'aligned',
        degraded: false,
        degradedReasons: [],
      },
    ],
    forecast5d: {
      sampleCount: 40,
      coverage80Pct: 80.5,
      coverage50Pct: 50.0,
      directionHitRatePct: 62.5,
      directionTotal: 32,
      excessVsBullishPct: 8.2,
      crpsPct: 0.65,
      crpssPct: 7.4,
      ddReductionPct: 24.5,
    },
    forecast20d: {
      sampleCount: 30,
      coverage80Pct: 81.2,
      coverage50Pct: 48.0,
      directionHitRatePct: 66.7,
      directionTotal: 24,
      excessVsBullishPct: 9.1,
      crpsPct: 1.45,
      crpssPct: 8.0,
      ddReductionPct: 30.0,
    },
    driftAlert: {
      level: 'healthy',
      triggered: false,
      consecMiss5d: 0,
      consecMiss20d: 0,
      coverage5d30d: 80.5,
      coverage20d30d: 81.2,
      triggers: [],
    },
    trackStats: {
      asOf: '2026-12-01',
      sampleEligible: 60,
      llm: { hits: 14, total: 20, hitRate: 70, beatsBaseline: true, significant: true },
      quant: { hits: 13, total: 18, hitRate: 72.2, beatsBaseline: true, significant: true },
      midTerm: { hits: 13, total: 15, hitRate: 86.7, beatsBaseline: true, significant: true },
      baselineUpRate: 52,
      recent: [
        { date: '2026-11-24', status: 'hit', hit: true, actual5dPct: 1.2 },
        { date: '2026-11-21', status: 'hit', hit: true, actual5dPct: 0.9 },
      ],
    },
    sealedLedger: {
      totalSnapshots: 18,
      matured5dCount: 12,
      matured20dCount: 4,
      pending5dCount: 6,
      readyForPrimary: true,
      minRequiredSamples: 10,
    },
    feedbackLoop5d: {
      loopState: 'healthy',
      loopLabel: '稳健有效',
      totalEvents: 5,
      verifiedTotalCount: 4,
      verifiedImprovedCount: 3,
    },
    newsAuditCounts: {
      totalAiDays: 40,
      confirmed: 12,
      baitSuspected: 3,
      noiseFiltered: 5,
      quiet: 20,
    },
  };
}

describe('System Reliability Scoring & Diagnostic Recommendations', () => {
  it('Yahoo 金价失败但序列已兜底时，fallback_ok 计为正常', () => {
    const input = healthyBaseInput();
    input.syncMeta!.sources!.yahooGold = 'fallback_ok';
    const rep = evaluateSystemReliability(input);
    const row = rep.telemetry.sources.find(s => s.key === 'yahooGold');
    expect(row?.status).toBe('ok');
    expect(row?.statusLabel).toBe('兜底可用');
  });

  it('fallback_ok 但黄金序列滞后超过阈值时记为降级', () => {
    const input = healthyBaseInput();
    input.latestMarketDate = '2026-12-31';
    input.syncMeta!.sources!.yahooGold = 'fallback_ok';
    input.syncMeta!.obsDates!.gold = '2026-12-01';
    const rep = evaluateSystemReliability(input);
    const row = rep.telemetry.sources.find(s => s.key === 'yahooGold');
    expect(row?.status).toBe('degraded');
    expect(row?.statusLabel).toBe('滞后 30 天');
  });

  it('scores a fully healthy system >= 90 with zero P0 issues', () => {
    const rep = evaluateSystemReliability(healthyBaseInput());
    expect(rep.score).toBeGreaterThanOrEqual(90);
    expect(rep.tier).toBe('high');
    expect(rep.capApplied).toBe(false);
    expect(rep.dimensions).toHaveLength(5);
    expect(rep.dimensions.reduce((s, d) => s + d.maxScore, 0)).toBe(100);
    expect(rep.projection.p0Count).toBe(0);
    expect(rep.projection.afterAll).toBeLessThanOrEqual(100);
  });

  it('detects degraded/timeout report metadata accurately (2026-11-06 pattern)', () => {
    const audit = detectDegradedReportMeta({
      date: '2026-11-06',
      score: 50,
      quantScore: null,
      quantCoverage: null,
      gate: { tier: 'green', actionable: true, overallConfidence: 95 },
      dual: { alignment: 'quant_missing', delta: null },
      longTerm: {
        horizons: [
          {
            drivers: ['美元/利率逻辑：未知（分析异常）'],
            risks: ['反驳分析超时，无法生成看空论据'],
          },
        ],
      },
    });
    expect(audit).not.toBeNull();
    expect(audit!.degraded).toBe(true);
    expect(audit!.degradedReasons.length).toBeGreaterThanOrEqual(2);
    expect(audit!.degradedReasons.some(r => r.includes('量化打分'))).toBe(true);
    expect(audit!.degradedReasons.some(r => r.includes('超时'))).toBe(true);
  });

  it('deducts points accurately and emits actionable P0/P1 recommendations on real degraded telemetry', () => {
    const base = healthyBaseInput();
    base.syncMeta!.sources!.cftc = 'cached_or_degraded';
    base.syncMeta!.obsDates!.cftc = null;
    base.recentReports = [
      {
        date: '2026-11-06',
        score: 50,
        quantScore: null,
        quantCoverage: null,
        gateTier: 'green',
        gateActionable: true,
        overallConfidence: 95,
        dualAlignment: 'quant_missing',
        degraded: true,
        degradedReasons: ['缺少量化打分（仅 LLM 单轨）', 'AI 维度分析超时/异常，退化为默认 50 分'],
      },
    ];
    base.trackStats = {
      asOf: '2026-11-06',
      sampleEligible: 64,
      llm: { hits: 5, total: 11, hitRate: 45.5, beatsBaseline: false, significant: true },
      quant: { hits: 6, total: 9, hitRate: 66.7, beatsBaseline: false, significant: false },
      midTerm: { hits: 13, total: 15, hitRate: 86.7, beatsBaseline: true, significant: true },
      baselineUpRate: 45,
      recent: [
        { date: '2026-11-05', status: 'pending', hit: null },
        { date: '2026-11-03', status: 'miss', hit: false },
        { date: '2026-11-02', status: 'miss', hit: false },
        { date: '2026-11-01', status: 'miss', hit: false },
        { date: '2026-10-31', status: 'miss', hit: false },
      ],
    };
    base.sealedLedger = {
      totalSnapshots: 0,
      matured5dCount: 0,
      matured20dCount: 0,
      pending5dCount: 0,
      readyForPrimary: false,
      minRequiredSamples: 10,
    };

    const rep = evaluateSystemReliability(base);
    expect(rep.score).toBeLessThan(75);
    expect(rep.telemetry.llmConsecMiss).toBe(4);
    expect(rep.telemetry.reportLagDays).toBe(25);
    expect(rep.projection.p0Count).toBeGreaterThanOrEqual(3);
    expect(rep.projection.afterP0).toBeGreaterThan(rep.score);
    expect(rep.projection.afterAll).toBeGreaterThanOrEqual(rep.projection.afterP0);
    expect(rep.projection.afterAll).toBeLessThanOrEqual(100);

    const ids = rep.recommendations.map(r => r.id);
    expect(ids).toContain('fix_report_staleness');
    expect(ids).toContain('fix_report_timeout_degradation');
    expect(ids).toContain('build_sealed_ledger_samples');
    expect(ids).toContain('calibrate_llm_short_bias');
    expect(ids).toContain('fix_degraded_sources');
  });

  it('enforces honesty cap <= 64 when drift alert is active', () => {
    const base = healthyBaseInput();
    base.driftAlert = {
      level: 'alert',
      triggered: true,
      consecMiss5d: 5,
      consecMiss20d: 1,
      coverage5d30d: 58.0,
      coverage20d30d: 78.0,
      triggers: ['近 30 日 5D 覆盖率 58.0% < 65%'],
    };

    const rep = evaluateSystemReliability(base);
    expect(rep.capApplied).toBe(true);
    expect(rep.score).toBeLessThanOrEqual(64);
    expect(rep.capReason).toContain('64');
    expect(rep.recommendations.some(r => r.id === 'fix_calibration_drift' && r.priority === 'P0')).toBe(true);
  });

  it('degrades gracefully with empty/minimal input without NaN', () => {
    const rep = evaluateSystemReliability({});
    expect(Number.isFinite(rep.score)).toBe(true);
    expect(rep.score).toBeGreaterThanOrEqual(0);
    expect(rep.score).toBeLessThanOrEqual(40);
    expect(rep.dimensions).toHaveLength(5);
    expect(rep.recommendations.length).toBeGreaterThan(0);
  });
});
