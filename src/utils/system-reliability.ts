// GoldRush — 当前系统可靠性评分 & 监测诊断改善引擎
// 单一权威源（TS），由 scripts/sync-web-cjs.mjs 自动同步生成 web/system-reliability.cjs。
// 原则：100% 基于真实运行监测数据打分，绝不编造虚高分数；遇到失准漂移或链路超时强制封顶并给出可执行提分方案。

import {
  RELIABILITY_CAP_COLD_START,
  RELIABILITY_CAP_DRIFT_ALERT,
  RELIABILITY_CAP_STALE_DEGRADED_REPORT,
  RELIABILITY_COLD_START_MIN_TRADING_DAYS,
} from './system-reliability-thresholds.js';

export type ReliabilityTier = 'high' | 'good' | 'caution' | 'alert';
export type RecommendationPriority = 'P0' | 'P1' | 'P2';
export type QuickActionKey = 'refresh_market' | 'seal_snapshot';

export type DimensionKey =
  | 'data_pipeline'
  | 'report_pipeline'
  | 'forecast_calibration'
  | 'track_record'
  | 'trust_feedback_loop';

export interface SourceHealthEntry {
  state?: string;
  consecutiveFailures?: number;
  lastError?: string | null;
  lastSuccessAt?: number | null;
  lastFailureAt?: number | null;
}

export interface RecentReportAuditItem {
  date: string;
  score: number | null;
  quantScore: number | null;
  quantCoverage: number | null;
  gateTier: string | null;
  gateActionable: boolean | null;
  overallConfidence: number | null;
  dualAlignment: string | null;
  degraded: boolean;
  degradedReasons: string[];
  /** v3.0 R2 — meta.snippetAudit 未匹配 */
  snippetMismatch?: boolean;
}

export interface ForecastHorizonTelemetry {
  sampleCount: number;
  coverage80Pct: number | null;
  coverage50Pct: number | null;
  directionHitRatePct: number | null;
  directionTotal: number;
  excessVsBullishPct: number | null;
  crpsPct: number | null;
  crpssPct: number | null;
  ddReductionPct: number | null;
}

export interface SystemReliabilityInput {
  /** 评估时间 ISO 字符串（可选，默认当前时间） */
  nowIso?: string;
  /** 最新行情交易日 YYYY-MM-DD */
  latestMarketDate?: string | null;
  tradingDays?: number;
  monthlyBars?: number;
  /** docs/market-data/sync-meta.json */
  syncMeta?: {
    lastSyncedAt?: string | null;
    sources?: Record<string, string>;
    liveQuotes?: {
      xauUsd?: number | null;
      hfGcUsd?: number | null;
      anchorDiffPct?: number | null;
      shanghaiCny?: number | null;
      usdCny?: number | null;
      etf518880?: number | null;
      updatedAt?: string | null;
    } | null;
    obsDates?: Record<string, string | null> | null;
  } | null;
  /** 实时熔断器健康快照 getSourceHealth() */
  sourceHealth?: Record<string, SourceHealthEntry> | null;
  /** 近 7–14 份日报 sidecar 健康审计（按日期降序，index 0 为最新） */
  recentReports?: RecentReportAuditItem[];
  /** 走势预测四维实测（5D / 20D） */
  forecast5d?: ForecastHorizonTelemetry | null;
  forecast20d?: ForecastHorizonTelemetry | null;
  /** 失准漂移监测 */
  driftAlert?: {
    level: 'healthy' | 'watch' | 'alert';
    triggered: boolean;
    consecMiss5d: number;
    consecMiss20d: number;
    coverage5d30d: number | null;
    coverage20d30d: number | null;
    triggers: string[];
  } | null;
  /** docs/goldrush-stats-latest.json 分析日报历史命中 */
  trackStats?: {
    asOf?: string | null;
    sampleEligible?: number;
    llm?: {
      hits: number;
      total: number;
      hitRate: number | null;
      beatsBaseline?: boolean;
      significant?: boolean;
    } | null;
    quant?: {
      hits: number;
      total: number;
      hitRate: number | null;
      beatsBaseline?: boolean;
      significant?: boolean;
    } | null;
    midTerm?: {
      hits: number;
      total: number;
      hitRate: number | null;
      beatsBaseline?: boolean;
      significant?: boolean;
    } | null;
    baselineUpRate?: number | null;
    recent?: Array<{
      date: string;
      status?: string;
      hit?: boolean | null;
      actual5dPct?: number | null;
    }>;
  } | null;
  /** 不可篡改实盘留底账本 */
  sealedLedger?: {
    totalSnapshots: number;
    matured5dCount: number;
    matured20dCount: number;
    pending5dCount: number;
    readyForPrimary: boolean;
    minRequiredSamples?: number;
  } | null;
  /** 跨日自学习反馈闭环（5D 主周期） */
  feedbackLoop5d?: {
    loopState: 'healthy' | 'tightening' | 'degraded';
    loopLabel?: string;
    totalEvents: number;
    verifiedTotalCount: number;
    verifiedImprovedCount: number;
    latestImprovementLine?: string;
  } | null;
  /** 舆情防钓鱼统计 */
  newsAuditCounts?: {
    totalAiDays: number;
    confirmed: number;
    baitSuspected: number;
    noiseFiltered: number;
    quiet: number;
  } | null;
}

export interface ReliabilityDimensionScore {
  key: DimensionKey;
  name: string;
  score: number;
  maxScore: number;
  pct: number;
  status: 'healthy' | 'watch' | 'alert';
  statusLabel: string;
  summary: string;
  metrics: Array<{ label: string; value: string; tone: 'good' | 'warn' | 'bad' | 'neutral' }>;
}

export interface ReliabilityRecommendation {
  id: string;
  priority: RecommendationPriority;
  priorityLabel: string;
  dimensionKey: DimensionKey;
  dimensionLabel: string;
  title: string;
  observation: string;
  rootCause: string;
  action: string;
  cliHint: string | null;
  expectedGainPts: number;
  quickAction: QuickActionKey | null;
  quickActionLabel: string | null;
}

export interface TelemetrySourceRow {
  key: string;
  label: string;
  status: 'ok' | 'degraded' | 'missing';
  statusLabel: string;
  obsDate: string | null;
  lagDays: number | null;
  breakerState: string;
  detail: string;
}

export interface SystemReliabilityReport {
  score: number;
  rawScore: number;
  capApplied: boolean;
  capReason: string | null;
  tier: ReliabilityTier;
  tierLabel: string;
  headline: string;
  plainSummary: string;
  evaluatedAt: string;
  latestMarketDate: string | null;
  latestReportDate: string | null;
  dimensions: ReliabilityDimensionScore[];
  recommendations: ReliabilityRecommendation[];
  projection: {
    current: number;
    afterP0: number;
    afterAll: number;
    p0Count: number;
    p1Count: number;
    p2Count: number;
  };
  telemetry: {
    sources: TelemetrySourceRow[];
    anchorDiffPct: number | null;
    lastSyncedAt: string | null;
    syncAgeHours: number | null;
    tradingDays: number;
    monthlyBars: number;
    recentReports: RecentReportAuditItem[];
    reportLagDays: number | null;
    degradedReportCount: number;
    forecast5d: ForecastHorizonTelemetry | null;
    forecast20d: ForecastHorizonTelemetry | null;
    driftLevel: 'healthy' | 'watch' | 'alert';
    driftTriggers: string[];
    sealedSnapshots: number;
    matured5dCount: number;
    minSealedTarget: number;
    feedbackLoopState: string;
    feedbackVerifiedText: string;
    llmConsecMiss: number;
  };
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, n));
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function daysBetweenIso(earlierDate?: string | null, laterDate?: string | null): number | null {
  if (!earlierDate || !laterDate) return null;
  const a = Date.parse(earlierDate.slice(0, 10) + 'T00:00:00Z');
  const b = Date.parse(laterDate.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

function hoursBetweenIso(earlierIso?: string | null, laterIso?: string | null): number | null {
  if (!earlierIso || !laterIso) return null;
  const a = Date.parse(earlierIso);
  const b = Date.parse(laterIso);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, round1((b - a) / 3_600_000));
}

/**
 * 从日报 *.meta.json 检测是否属于 AI 超时/降级/缺失量化分的不完整报告
 */
export function detectDegradedReportMeta(meta: Record<string, unknown> | null | undefined): RecentReportAuditItem | null {
  if (!meta || typeof meta !== 'object') return null;
  const date = typeof meta.date === 'string' ? meta.date : '';
  if (!date) return null;

  const score = typeof meta.score === 'number' && Number.isFinite(meta.score) ? meta.score : null;
  const quantScore = typeof meta.quantScore === 'number' && Number.isFinite(meta.quantScore) ? meta.quantScore : null;
  const quantCoverage = typeof meta.quantCoverage === 'number' && Number.isFinite(meta.quantCoverage) ? meta.quantCoverage : null;

  const gate = (meta.gate && typeof meta.gate === 'object' ? meta.gate : null) as Record<string, unknown> | null;
  const dual = (meta.dual && typeof meta.dual === 'object' ? meta.dual : null) as Record<string, unknown> | null;
  const longTerm = (meta.longTerm && typeof meta.longTerm === 'object' ? meta.longTerm : null) as Record<string, unknown> | null;

  const gateTier = typeof gate?.tier === 'string' ? gate.tier : null;
  const gateActionable = typeof gate?.actionable === 'boolean' ? gate.actionable : null;
  const overallConfidence = typeof gate?.overallConfidence === 'number' ? gate.overallConfidence : null;
  const dualAlignment = typeof dual?.alignment === 'string' ? dual.alignment : null;

  const degradedReasons: string[] = [];

  if (dualAlignment === 'quant_missing' || quantScore == null) {
    degradedReasons.push('缺少量化打分（仅 LLM 单轨）');
  } else if (quantCoverage != null && quantCoverage < 0.75) {
    degradedReasons.push(`量化因子覆盖率偏低（${Math.round(quantCoverage * 100)}%）`);
  }

  if (gateTier === 'red' || gateActionable === false) {
    degradedReasons.push('触发数据质量红档门禁');
  }

  // 检测长期/反驳文本中的超时或分析异常痕迹
  let hasTimeoutText = false;
  if (longTerm && Array.isArray(longTerm.horizons)) {
    for (const h of longTerm.horizons) {
      if (!h || typeof h !== 'object') continue;
      const hObj = h as Record<string, unknown>;
      const texts = [
        ...(Array.isArray(hObj.drivers) ? hObj.drivers : []),
        ...(Array.isArray(hObj.risks) ? hObj.risks : []),
      ];
      if (texts.some(t => typeof t === 'string' && /分析异常|分析超时|超时，无法/.test(t))) {
        hasTimeoutText = true;
        break;
      }
    }
  }
  if (hasTimeoutText) {
    degradedReasons.push('AI 维度分析超时/异常，退化为默认 50 分');
  }

  const snippetAudit = (meta as { snippetAudit?: { allMatched?: boolean } }).snippetAudit;
  const snippetMismatch = snippetAudit != null && snippetAudit.allMatched === false;
  if (snippetMismatch) {
    degradedReasons.push('搜索摘要对账未通过（Snippet）');
  }

  return {
    date,
    score,
    quantScore,
    quantCoverage,
    gateTier,
    gateActionable,
    overallConfidence,
    dualAlignment,
    degraded: degradedReasons.length > 0,
    degradedReasons,
    snippetMismatch,
  };
}

const SOURCE_DISPLAY_META: Array<{
  key: string;
  label: string;
  obsKey?: string;
  breakerKey: string;
  maxLagDays: number;
  freqNote: string;
}> = [
  { key: 'liveGold', label: '伦敦金现货直连（gold-api）', obsKey: 'gold', breakerKey: 'gold_api', maxLagDays: 3, freqNote: '日频现货' },
  { key: 'liveSina', label: '国内金/ETF 锚定（新浪）', obsKey: 'gold', breakerKey: 'sina', maxLagDays: 3, freqNote: '日频现货' },
  { key: 'yahooGold', label: '黄金历史日线（Yahoo GC=F）', obsKey: 'gold', breakerKey: 'yahoo', maxLagDays: 4, freqNote: '交易日线' },
  { key: 'yahooMacro', label: '美元/汇率序列（Yahoo Macro）', obsKey: 'dxy', breakerKey: 'yahoo', maxLagDays: 4, freqNote: '交易日线' },
  { key: 'fred', label: '美债/实际利率（FRED TIPS/10Y）', obsKey: 'tips', breakerKey: 'fred', maxLagDays: 7, freqNote: '滞后 1–3 交易日' },
  { key: 'cftc', label: '机构持仓（CFTC COT）', obsKey: 'cftc', breakerKey: 'cftc', maxLagDays: 12, freqNote: '周度披露' },
  { key: 'monthly25y', label: '25 年长期月线底座', obsKey: 'gold', breakerKey: 'yahoo', maxLagDays: 35, freqNote: '月度基准' },
];

function dimStatus(score: number, maxScore: number): { status: 'healthy' | 'watch' | 'alert'; statusLabel: string } {
  const pct = maxScore > 0 ? (score / maxScore) * 100 : 0;
  if (pct >= 80) return { status: 'healthy', statusLabel: '运行稳健' };
  if (pct >= 60) return { status: 'watch', statusLabel: '存在短板' };
  return { status: 'alert', statusLabel: '急需改善' };
}

function calcConsecutiveMiss(recent?: Array<{ status?: string; hit?: boolean | null }>): number {
  if (!Array.isArray(recent) || recent.length === 0) return 0;
  let streak = 0;
  for (const r of recent) {
    if (r.status === 'pending' || r.status === 'flat' || r.hit == null) continue;
    if (r.hit === false || r.status === 'miss') streak++;
    else break;
  }
  return streak;
}

/**
 * 主评估函数：计算当前系统可靠性 0–100 综合评分、五维得分、监测底账与提分改善建议。
 */
export function evaluateSystemReliability(input: SystemReliabilityInput): SystemReliabilityReport {
  const nowIso = input.nowIso || new Date().toISOString();
  const refDate = input.latestMarketDate || input.syncMeta?.obsDates?.gold || nowIso.slice(0, 10);
  const recommendations: ReliabilityRecommendation[] = [];

  // =========================================================================
  // 维度 1：数据源与行情新鲜度（满分 20 分）
  // =========================================================================
  const sourcesMap = input.syncMeta?.sources || {};
  const obsDates = input.syncMeta?.obsDates || {};
  const breakerMap = input.sourceHealth || {};
  const anchorDiffPct = input.syncMeta?.liveQuotes?.anchorDiffPct ?? null;
  const lastSyncedAt = input.syncMeta?.lastSyncedAt || null;
  const syncAgeHours = hoursBetweenIso(lastSyncedAt, nowIso);

  const sourceRows: TelemetrySourceRow[] = SOURCE_DISPLAY_META.map(meta => {
    const rawStatus = sourcesMap[meta.key];
    const obsDate = meta.obsKey ? (obsDates[meta.obsKey] ?? null) : null;
    const lagDays = obsDate ? daysBetweenIso(obsDate, refDate) : null;
    const br = breakerMap[meta.breakerKey];
    const breakerState = br?.state || 'closed';

    let status: 'ok' | 'degraded' | 'missing' = 'ok';
    let statusLabel = '正常在线';
    let detail = meta.freqNote;

    if (!rawStatus) {
      status = 'missing';
      statusLabel = '暂无同步记录';
      detail = '尚未完成首次同步或元数据缺失';
    } else if (rawStatus === 'fallback_ok') {
      if (lagDays != null && lagDays > meta.maxLagDays) {
        status = 'degraded';
        statusLabel = `滞后 ${lagDays} 天`;
        detail = `主源未更新，兜底序列停在 ${obsDate}（超过 ${meta.maxLagDays} 天阈值）`;
      } else {
        status = 'ok';
        statusLabel = '兜底可用';
        detail = obsDate ? `主源未更新，序列已由兜底补到 ${obsDate}` : '主源未更新，序列已由兜底补齐';
      }
    } else if (rawStatus !== 'ok') {
      status = 'degraded';
      statusLabel = rawStatus === 'cached_or_degraded' ? '降级/沿用缓存' : `异常（${rawStatus}）`;
      detail = obsDate ? `最新观测 ${obsDate}` : '未抓到最新观测日，已走降级兜底';
    } else if (breakerState === 'open') {
      status = 'degraded';
      statusLabel = '熔断冷却中';
      detail = br?.lastError ? `近期失败：${br.lastError}` : '连续请求失败，已自动触发熔断保护';
    } else if (lagDays != null && lagDays > meta.maxLagDays) {
      status = 'degraded';
      statusLabel = `滞后 ${lagDays} 天`;
      detail = `最新观测 ${obsDate}（超过 ${meta.maxLagDays} 天阈值）`;
    } else {
      detail = obsDate ? `最新观测 ${obsDate}（${meta.freqNote}）` : meta.freqNote;
    }

    return {
      key: meta.key,
      label: meta.label,
      status,
      statusLabel,
      obsDate,
      lagDays,
      breakerState,
      detail,
    };
  });

  const okSourceCount = sourceRows.filter(s => s.status === 'ok').length;
  const degradedSources = sourceRows.filter(s => s.status !== 'ok');
  const openBreakers = Object.entries(breakerMap).filter(([, v]) => v?.state === 'open');

  let dim1Score = 0;
  // 1a) 7 路数据源健康占比（10 分）
  dim1Score += Math.round((okSourceCount / sourceRows.length) * 10);
  // 1b) 实时双锚价差一致度（4 分）
  if (anchorDiffPct == null) {
    dim1Score += 2;
  } else if (anchorDiffPct <= 0.5) {
    dim1Score += 4;
  } else if (anchorDiffPct <= 1.5) {
    dim1Score += 2;
  } else {
    dim1Score += 0;
  }
  // 1c) 同步新鲜度（4 分）
  if (syncAgeHours == null) {
    dim1Score += 1;
  } else if (syncAgeHours <= 24) {
    dim1Score += 4;
  } else if (syncAgeHours <= 72) {
    dim1Score += 3;
  } else if (syncAgeHours <= 168) {
    dim1Score += 1;
  }
  // 1d) 历史样本底座深度（2 分）
  const tradingDays = input.tradingDays ?? 0;
  const monthlyBars = input.monthlyBars ?? 0;
  if (tradingDays >= 1000 && monthlyBars >= 240) dim1Score += 2;
  else if (tradingDays >= 250) dim1Score += 1;

  if (openBreakers.length > 0) {
    dim1Score = Math.max(0, dim1Score - openBreakers.length * 2);
  }
  const snippetMissDays = (input.recentReports ?? []).filter(r => r.snippetMismatch).length;
  if (snippetMissDays >= 2) {
    dim1Score = Math.max(0, dim1Score - 2);
  }
  const redGateDays = (input.recentReports ?? []).filter(r => r.gateTier === 'red').length;
  if (redGateDays >= 2) {
    dim1Score = Math.max(0, dim1Score - 1);
  }
  dim1Score = clamp(dim1Score, 0, 20);
  const dim1St = dimStatus(dim1Score, 20);

  if (degradedSources.length > 0) {
    const names = degradedSources.map(s => s.label.split('（')[0]).join('、');
    const cftcMissing = degradedSources.some(s => s.key === 'cftc');
    const gain = clamp(20 - dim1Score, 1, 5);
    recommendations.push({
      id: 'fix_degraded_sources',
      priority: degradedSources.length >= 2 || openBreakers.length > 0 ? 'P0' : 'P1',
      priorityLabel: degradedSources.length >= 2 || openBreakers.length > 0 ? 'P0 优先修复' : 'P1 重点优化',
      dimensionKey: 'data_pipeline',
      dimensionLabel: '数据源与行情新鲜度',
      title: `恢复降级/滞后数据源（${names}）`,
      observation: `7 路数据源中当前 ${okSourceCount}/7 正常；异常项：${degradedSources.map(s => `${s.label.split('（')[0]}（${s.statusLabel}）`).join('，')}。`,
      rootCause: cftcMissing
        ? 'CFTC 机构持仓或宏观源缺失时，主力拥挤度与中期慢变量只能按中性兜底，削弱极端顶底预警能力。'
        : '部分行情/宏观抓取超时或触发熔断，导致底层输入只能使用旧缓存。',
      action: '点击下方按钮执行增量行情同步；若 CFTC 持续降级，请检查出站访问 cftc.gov 并执行 CLI 补拉。',
      cliHint: cftcMissing ? 'npm run cli -- flow --init' : null,
      expectedGainPts: gain,
      quickAction: 'refresh_market',
      quickActionLabel: '立即同步最新行情',
    });
  }

  if (syncAgeHours != null && syncAgeHours > 24) {
    recommendations.push({
      id: 'refresh_stale_market',
      priority: syncAgeHours > 72 ? 'P0' : 'P1',
      priorityLabel: syncAgeHours > 72 ? 'P0 优先修复' : 'P1 重点优化',
      dimensionKey: 'data_pipeline',
      dimensionLabel: '数据源与行情新鲜度',
      title: '行情快照已超 24 小时未刷新',
      observation: `上次同步距今约 ${syncAgeHours} 小时（${lastSyncedAt || '未知'}），可能遗漏最新收盘与宏观利率变动。`,
      rootCause: '行情与利率序列过旧会让当日波动率与分位判断滞后于真实市场。',
      action: '立即触发一次增量同步，并确认后台定时同步任务保持常驻运行。',
      cliHint: null,
      expectedGainPts: clamp(4 - (syncAgeHours <= 72 ? 3 : 1), 1, 3),
      quickAction: 'refresh_market',
      quickActionLabel: '立即同步最新行情',
    });
  }

  if (anchorDiffPct != null && anchorDiffPct > 1.0) {
    recommendations.push({
      id: 'check_anchor_spread',
      priority: 'P0',
      priorityLabel: 'P0 优先修复',
      dimensionKey: 'data_pipeline',
      dimensionLabel: '数据源与行情新鲜度',
      title: '伦敦现货与期货锚定偏差偏大',
      observation: `gold-api 现货与新浪期货实时价差达到 ${anchorDiffPct.toFixed(2)}%（健康线 ≤ 0.50%）。`,
      rootCause: '双源价差拉大通常由主力合约换月跳空或某一方接口延迟卡顿引起，易导致支撑阻力位失真。',
      action: '重新同步最新行情核对双源报价，并核查期现基差复权比例是否超限。',
      cliHint: null,
      expectedGainPts: 2,
      quickAction: 'refresh_market',
      quickActionLabel: '立即同步最新行情',
    });
  }

  const dim1: ReliabilityDimensionScore = {
    key: 'data_pipeline',
    name: '数据源与行情新鲜度',
    score: dim1Score,
    maxScore: 20,
    pct: Math.round((dim1Score / 20) * 100),
    ...dim1St,
    summary: `7 路源 ${okSourceCount}/7 正常 · 双锚价差 ${anchorDiffPct != null ? `${anchorDiffPct.toFixed(2)}%` : '暂无'} · 底座 ${tradingDays} 交易日`,
    metrics: [
      { label: '在线数据源', value: `${okSourceCount} / ${sourceRows.length}`, tone: okSourceCount === sourceRows.length ? 'good' : okSourceCount >= 5 ? 'warn' : 'bad' },
      { label: '双锚价差', value: anchorDiffPct != null ? `${anchorDiffPct.toFixed(2)}%` : '暂无', tone: anchorDiffPct != null && anchorDiffPct <= 0.5 ? 'good' : 'warn' },
      { label: '距上次同步', value: syncAgeHours != null ? (syncAgeHours < 1 ? '< 1 小时' : `${syncAgeHours} 小时前`) : '未记录', tone: syncAgeHours != null && syncAgeHours <= 24 ? 'good' : 'warn' },
      { label: '历史样本底座', value: `${tradingDays} 日 / ${monthlyBars} 月`, tone: tradingDays >= 1000 ? 'good' : 'warn' },
    ],
  };

  // =========================================================================
  // 维度 2：AI 日报链路与双打分完备度（满分 20 分）
  // =========================================================================
  const recentReports = Array.isArray(input.recentReports) ? input.recentReports : [];
  const latestReport = recentReports[0] || null;
  const reportLagDays = latestReport ? daysBetweenIso(latestReport.date, refDate) : null;
  const degradedReports = recentReports.filter(r => r.degraded);
  const degradedRate = recentReports.length > 0 ? degradedReports.length / recentReports.length : 1;

  let dim2Score = 0;
  if (latestReport) {
    // 2a) 最新日报新鲜度（7 分）
    if (reportLagDays != null && reportLagDays <= 2) dim2Score += 7;
    else if (reportLagDays != null && reportLagDays <= 5) dim2Score += 5;
    else if (reportLagDays != null && reportLagDays <= 14) dim2Score += 2;
    else dim2Score += 0;

    // 2b) 最新一份日报是否健康（无超时、双轨齐全）（7 分）
    if (!latestReport.degraded) {
      dim2Score += 7;
    } else {
      const hasTimeout = latestReport.degradedReasons.some(r => r.includes('超时'));
      const missingQuant = latestReport.quantScore == null || latestReport.dualAlignment === 'quant_missing';
      dim2Score += hasTimeout ? 1 : missingQuant ? 3 : 4;
    }

    // 2c) 近期日报稳定率（近 N 份中完整无降级比例）（6 分）
    dim2Score += Math.round((1 - degradedRate) * 6);
  }
  dim2Score = clamp(dim2Score, 0, 20);
  const dim2St = dimStatus(dim2Score, 20);

  if (!latestReport || (reportLagDays != null && reportLagDays > 3)) {
    recommendations.push({
      id: 'fix_report_staleness',
      priority: !latestReport || (reportLagDays != null && reportLagDays > 7) ? 'P0' : 'P1',
      priorityLabel: !latestReport || (reportLagDays != null && reportLagDays > 7) ? 'P0 优先修复' : 'P1 重点优化',
      dimensionKey: 'report_pipeline',
      dimensionLabel: 'AI 日报链路与双打分',
      title: latestReport ? `AI 日报已断更 ${reportLagDays} 天，需恢复每日调度` : '尚未生成任何分析日报',
      observation: latestReport
        ? `最新分析日报停留在 ${latestReport.date}，而最新行情已更新至 ${refDate}（滞后 ${reportLagDays} 天）。`
        : 'docs/ 目录下未检测到带 .meta.json 契约的每日分析报告。',
      rootCause: '日报生成依赖本地 opencode LLM 服务定时任务；服务离线或定时任务中断会导致首页决策面停留在旧行情。',
      action: '检查 opencode 服务与每日 cron 任务状态，补跑一次完整日报生成并同步更新历史统计。',
      cliHint: 'npm run cli -- analysis --md',
      expectedGainPts: clamp(7 - (reportLagDays != null && reportLagDays <= 14 ? 2 : 0), 2, 7),
      quickAction: null,
      quickActionLabel: null,
    });
  }

  if (latestReport?.degraded || degradedReports.length > 0) {
    const latestIsBad = Boolean(latestReport?.degraded);
    recommendations.push({
      id: 'fix_report_timeout_degradation',
      priority: latestIsBad ? 'P0' : 'P1',
      priorityLabel: latestIsBad ? 'P0 优先修复' : 'P1 重点优化',
      dimensionKey: 'report_pipeline',
      dimensionLabel: 'AI 日报链路与双打分',
      title: latestIsBad
        ? `最新日报（${latestReport!.date}）发生超时/缺量化分降级`
        : `近 ${recentReports.length} 份日报中有 ${degradedReports.length} 份出现降级`,
      observation: latestIsBad
        ? `${latestReport!.date} 日报检测到：${latestReport!.degradedReasons.join('；')}。`
        : `异常日期：${degradedReports.slice(0, 3).map(r => r.date).join('、')}。`,
      rootCause: 'LLM 推理超时会回填默认 50 分，且当量化打分未写入时系统退化为单轨，甚至可能误拉高单日报告可信度。',
      action: '为 LLM 调用增加超时自动重试与降级硬封顶（超时日禁止计入高可信），并确保零 LLM 量化打分始终独立写入不随 LLM 超时一起丢失。',
      cliHint: 'npm run cli -- analysis --md',
      expectedGainPts: clamp(latestIsBad ? 6 : 3, 2, 20 - dim2Score || 2),
      quickAction: null,
      quickActionLabel: null,
    });
  }

  const dim2: ReliabilityDimensionScore = {
    key: 'report_pipeline',
    name: 'AI 日报链路与双打分',
    score: dim2Score,
    maxScore: 20,
    pct: Math.round((dim2Score / 20) * 100),
    ...dim2St,
    summary: latestReport
      ? `最新日报 ${latestReport.date}（滞后 ${reportLagDays ?? 0} 天）· 近 ${recentReports.length} 份降级 ${degradedReports.length} 份`
      : '暂无日报元数据',
    metrics: [
      { label: '最新日报日期', value: latestReport ? latestReport.date : '暂无', tone: reportLagDays != null && reportLagDays <= 2 ? 'good' : 'bad' },
      { label: '相对行情滞后', value: reportLagDays != null ? `${reportLagDays} 天` : '—', tone: reportLagDays != null && reportLagDays <= 2 ? 'good' : reportLagDays != null && reportLagDays <= 5 ? 'warn' : 'bad' },
      { label: '最新双轨状态', value: latestReport ? (latestReport.degraded ? '降级/异常' : 'LLM + 量化齐全') : '—', tone: latestReport && !latestReport.degraded ? 'good' : 'bad' },
      { label: `近 ${recentReports.length} 份完整率`, value: recentReports.length ? `${Math.round((1 - degradedRate) * 100)}%` : '—', tone: degradedRate === 0 ? 'good' : degradedRate <= 0.2 ? 'warn' : 'bad' },
    ],
  };

  // =========================================================================
  // 维度 3：概率走势预测校准精度（满分 25 分）
  // =========================================================================
  const f5 = input.forecast5d || null;
  const f20 = input.forecast20d || null;
  const drift = input.driftAlert || null;

  let dim3Score = 0;
  if (f5 && f5.sampleCount >= 6) {
    // 3a) 5D P10–P90 区间覆盖贴合度（目标 80%，满分 8 分）
    const cov5 = f5.coverage80Pct;
    if (cov5 != null) {
      const err5 = Math.abs(cov5 - 80);
      if (err5 <= 5) dim3Score += 8;
      else if (err5 <= 10) dim3Score += 6.5;
      else if (err5 <= 15) dim3Score += 4.5;
      else dim3Score += 2;
    }

    // 3b) 20D P10–P90 区间覆盖贴合度（满分 5 分）
    const cov20 = f20?.coverage80Pct ?? null;
    if (cov20 != null && (f20?.sampleCount ?? 0) >= 6) {
      const err20 = Math.abs(cov20 - 80);
      if (err20 <= 6) dim3Score += 5;
      else if (err20 <= 12) dim3Score += 3.5;
      else dim3Score += 1.5;
    } else {
      dim3Score += 2.5;
    }

    // 3c) 方向净胜率与基准比较（5D + 20D，满分 6 分）
    const dir5 = f5.directionHitRatePct;
    const dir20 = f20?.directionHitRatePct ?? null;
    if (dir5 != null && f5.directionTotal >= 6) {
      if (dir5 >= 58) dim3Score += 3.5;
      else if (dir5 >= 50) dim3Score += 2.5;
      else if (dir5 >= 42) dim3Score += 1.5;
      else dim3Score += 0.5;
    } else {
      dim3Score += 1.5;
    }
    if (dir20 != null && (f20?.directionTotal ?? 0) >= 6) {
      if (dir20 >= 58) dim3Score += 2.5;
      else if (dir20 >= 50) dim3Score += 1.8;
      else if (dir20 >= 42) dim3Score += 1;
      else dim3Score += 0.5;
    } else {
      dim3Score += 1;
    }

    // 3d) CRPSS 概率技能增益（满分 3 分）
    const crpss5 = f5.crpssPct;
    if (crpss5 != null) {
      if (crpss5 >= 5) dim3Score += 3;
      else if (crpss5 >= 0) dim3Score += 2;
      else if (crpss5 >= -5) dim3Score += 1;
      else dim3Score += 0;
    } else {
      dim3Score += 1;
    }

    // 3e) 失准漂移门禁状态（满分 3 分）
    if (!drift || drift.level === 'healthy') dim3Score += 3;
    else if (drift.level === 'watch') dim3Score += 1;
    else dim3Score += 0;
  } else {
    dim3Score = 10; // 样本不足默认保守分
  }
  dim3Score = clamp(Math.round(dim3Score), 0, 25);
  const dim3St = dimStatus(dim3Score, 25);

  if (drift && drift.level !== 'healthy') {
    recommendations.push({
      id: 'fix_calibration_drift',
      priority: drift.level === 'alert' ? 'P0' : 'P1',
      priorityLabel: drift.level === 'alert' ? 'P0 优先修复' : 'P1 重点优化',
      dimensionKey: 'forecast_calibration',
      dimensionLabel: '概率走势预测校准精度',
      title: drift.level === 'alert' ? '触发模型失准红灯告警，需收紧预测使用边界' : '模型进入漂移观察期，关注区间外溢与连错',
      observation: drift.triggers.length > 0
        ? drift.triggers.join('；')
        : `5D 近 30 日覆盖 ${drift.coverage5d30d ?? '—'}%，连错 ${drift.consecMiss5d} 次。`,
      rootCause: '行情在趋势与震荡体制间快速切换时，短期方向漂移或单边尾险容易突破历史波动带宽。',
      action: '降低短期 5D 单边方向权重，优先参考 P10–P90 波动区间与 20D 中期趋势；等待自校准放宽安全垫并恢复覆盖率 ≥ 72%。',
      cliHint: 'npm run cli -- forecast --audit',
      expectedGainPts: clamp(drift.level === 'alert' ? 5 : 3, 2, 25 - dim3Score || 2),
      quickAction: null,
      quickActionLabel: null,
    });
  }

  if (f5 && f5.directionTotal >= 8 && f5.directionHitRatePct != null && f5.directionHitRatePct < 50) {
    recommendations.push({
      id: 'improve_5d_direction_signal',
      priority: f5.directionHitRatePct < 42 ? 'P0' : 'P1',
      priorityLabel: f5.directionHitRatePct < 42 ? 'P0 优先修复' : 'P1 重点优化',
      dimensionKey: 'forecast_calibration',
      dimensionLabel: '概率走势预测校准精度',
      title: `5 日短期方向胜率偏弱（${f5.directionHitRatePct.toFixed(1)}%），建议强化“区间为主、方向保守”策略`,
      observation: `近 90 日零前视回放中，5D 方向命中 ${f5.directionHitRatePct.toFixed(1)}%（n=${f5.directionTotal}）${f5.excessVsBullishPct != null ? `，相对“永远看涨”基准 ${f5.excessVsBullishPct >= 0 ? '+' : ''}${f5.excessVsBullishPct.toFixed(1)}%` : ''}；但 5D 区间覆盖为 ${f5.coverage80Pct ?? '—'}%。`,
      rootCause: '黄金 5 交易日内受突发消息与美元日内扰动极强，均值回归与动量切换频繁，单纯猜 5 日涨跌信噪比远低于波动区间估计。',
      action: '在波动率放大阶段提高 5D 方向持平死区门槛（如 ±0.35%），将 5D 核心用途定位为“仓位止损/分批挂单区间”，方向决策主要锚定 20D 中期慢变量。',
      cliHint: 'npm run cli -- calibrate --walk-forward',
      expectedGainPts: clamp(3, 1, Math.max(1, 25 - dim3Score)),
      quickAction: null,
      quickActionLabel: null,
    });
  }

  if (f5 && f5.coverage80Pct != null && Math.abs(f5.coverage80Pct - 80) > 10) {
    const tooNarrow = f5.coverage80Pct < 70;
    recommendations.push({
      id: 'retune_band_coverage',
      priority: 'P1',
      priorityLabel: 'P1 重点优化',
      dimensionKey: 'forecast_calibration',
      dimensionLabel: '概率走势预测校准精度',
      title: tooNarrow ? `5D 预测带偏窄（覆盖 ${f5.coverage80Pct}% < 70%），需加宽尾险安全垫` : `5D 预测带偏宽（覆盖 ${f5.coverage80Pct}% > 90%），区间过保守`,
      observation: `理想 P10–P90 实盘覆盖应在 75%–85% 之间，当前 5D 为 ${f5.coverage80Pct}%。`,
      rootCause: tooNarrow
        ? '近期极端波动超出历史滚动窗口估计，导致实盘频繁击穿 P10 或 P90 边界。'
        : '自校准保形缩放系数偏保守，导致带宽冗余、降低了挂单区间精细度。',
      action: tooNarrow
        ? '检查 regime-kernel 波动缩放上下限，允许高波动体制下更快放宽对称/非对称安全垫。'
        : '逐步回落保形安全垫上限，使覆盖率向 80% 名义水平收敛以提升 CRPS 评分。',
      cliHint: null,
      expectedGainPts: 3,
      quickAction: null,
      quickActionLabel: null,
    });
  }

  const dim3: ReliabilityDimensionScore = {
    key: 'forecast_calibration',
    name: '概率走势预测校准精度',
    score: dim3Score,
    maxScore: 25,
    pct: Math.round((dim3Score / 25) * 100),
    ...dim3St,
    summary: f5
      ? `5D 区间覆盖 ${f5.coverage80Pct ?? '—'}% · 5D 方向 ${f5.directionHitRatePct ?? '—'}% · 20D 方向 ${f20?.directionHitRatePct ?? '—'}% · 漂移 ${drift?.level === 'alert' ? '红灯' : drift?.level === 'watch' ? '观察' : '健康'}`
      : '暂无预测回放统计',
    metrics: [
      { label: '5D 80%带覆盖', value: f5?.coverage80Pct != null ? `${f5.coverage80Pct.toFixed(1)}%` : '—', tone: f5?.coverage80Pct != null && Math.abs(f5.coverage80Pct - 80) <= 8 ? 'good' : 'warn' },
      { label: '5D 方向命中', value: f5?.directionHitRatePct != null ? `${f5.directionHitRatePct.toFixed(1)}% (n=${f5.directionTotal})` : '—', tone: f5?.directionHitRatePct != null && f5.directionHitRatePct >= 52 ? 'good' : f5?.directionHitRatePct != null && f5.directionHitRatePct < 45 ? 'bad' : 'warn' },
      { label: '20D 方向命中', value: f20?.directionHitRatePct != null ? `${f20.directionHitRatePct.toFixed(1)}% (n=${f20.directionTotal})` : '—', tone: f20?.directionHitRatePct != null && f20.directionHitRatePct >= 55 ? 'good' : 'warn' },
      { label: '5D CRPSS 增益', value: f5?.crpssPct != null ? `${f5.crpssPct >= 0 ? '+' : ''}${f5.crpssPct.toFixed(1)}%` : '—', tone: f5?.crpssPct != null && f5.crpssPct > 0 ? 'good' : 'warn' },
    ],
  };

  // =========================================================================
  // 维度 4：多周期分析实战表现（满分 20 分）
  // =========================================================================
  const ts = input.trackStats || null;
  const llmHr = ts?.llm?.hitRate ?? null;
  const llmTotal = ts?.llm?.total ?? 0;
  const quantHr = ts?.quant?.hitRate ?? null;
  const quantTotal = ts?.quant?.total ?? 0;
  const midHr = ts?.midTerm?.hitRate ?? null;
  const midTotal = ts?.midTerm?.total ?? 0;
  const baselineUp = ts?.baselineUpRate ?? null;
  const llmConsecMiss = calcConsecutiveMiss(ts?.recent);

  let dim4Score = 0;
  if (ts) {
    // 4a) 短期 LLM 5D 实战命中（7 分）
    if (llmHr != null && llmTotal >= 5) {
      if (llmHr >= 62 && ts.llm?.beatsBaseline) dim4Score += 7;
      else if (llmHr >= 55) dim4Score += 5.5;
      else if (llmHr >= 48) dim4Score += 4;
      else dim4Score += 2;
    } else {
      dim4Score += 3;
    }

    // 4b) 短期量化 5D 实战命中（6 分）
    if (quantHr != null && quantTotal >= 5) {
      if (quantHr >= 65) dim4Score += 6;
      else if (quantHr >= 55) dim4Score += 4.5;
      else if (quantHr >= 48) dim4Score += 3;
      else dim4Score += 1.5;
    } else {
      dim4Score += 2.5;
    }

    // 4c) 中期 20D 慢变量实战命中（7 分）
    if (midHr != null && midTotal >= 5) {
      if (midHr >= 70 && ts.midTerm?.beatsBaseline) dim4Score += 7;
      else if (midHr >= 60) dim4Score += 5.5;
      else if (midHr >= 50) dim4Score += 4;
      else dim4Score += 2;
    } else {
      dim4Score += 3;
    }

    // 4d) 连续打脸惩罚（近期连错 >= 3 次扣分）
    if (llmConsecMiss >= 4) dim4Score = Math.max(2, dim4Score - 4);
    else if (llmConsecMiss >= 3) dim4Score = Math.max(2, dim4Score - 2);
  } else {
    dim4Score = 8;
  }
  dim4Score = clamp(Math.round(dim4Score), 0, 20);
  const dim4St = dimStatus(dim4Score, 20);

  if ((llmHr != null && llmTotal >= 8 && llmHr < 50) || llmConsecMiss >= 3) {
    recommendations.push({
      id: 'calibrate_llm_short_bias',
      priority: llmConsecMiss >= 4 ? 'P0' : 'P1',
      priorityLabel: llmConsecMiss >= 4 ? 'P0 优先修复' : 'P1 重点优化',
      dimensionKey: 'track_record',
      dimensionLabel: '多周期分析实战表现',
      title: `短期 LLM 5 日命中偏低（${llmHr ?? '—'}%）且近期连错 ${llmConsecMiss} 次`,
      observation: `历史统计显示 LLM 5D 命中 ${llmHr ?? '—'}%（${ts?.llm?.hits ?? 0}/${llmTotal}，未跑赢“永远看涨”基准），同期量化 5D 为 ${quantHr ?? '—'}%、中期 20D 慢变量高达 ${midHr ?? '—'}%。`,
      rootCause: 'LLM 在高实际利率背景下容易持续看空（低分段 0–30 实盘反而上涨），在趋势反弹阶段易连续踏空/打脸。',
      action: '执行周度错因反思与分桶校准，短期双打分冲突时优先参考零 LLM 量化分与中期慢变量，避免单凭 LLM 偏空情绪过度降仓。',
      cliHint: 'npm run cli -- calibrate --ic && npm run cli -- reflect --md',
      expectedGainPts: clamp(20 - dim4Score, 2, 6),
      quickAction: null,
      quickActionLabel: null,
    });
  }

  if (quantTotal > 0 && quantTotal < 10) {
    recommendations.push({
      id: 'grow_quant_sample_size',
      priority: 'P2',
      priorityLabel: 'P2 持续巩固',
      dimensionKey: 'track_record',
      dimensionLabel: '多周期分析实战表现',
      title: `量化 5 日有效样本仅 ${quantTotal} 笔（未满 10 笔统计门槛）`,
      observation: `当前量化命中 ${quantHr ?? '—'}%（n=${quantTotal}），样本量尚不足以形成窄 Wilson 置信区间。`,
      rootCause: '早期日报或超时日未写入 quantScore，导致量化对账样本增长缓慢。',
      action: '保持每日分析稳定写入 quantScore（不因 LLM 超时跳过），并运行历史统计刷新扩充样本。',
      cliHint: 'npm run cli -- calibrate',
      expectedGainPts: 1,
      quickAction: null,
      quickActionLabel: null,
    });
  }

  const dim4: ReliabilityDimensionScore = {
    key: 'track_record',
    name: '多周期分析实战表现',
    score: dim4Score,
    maxScore: 20,
    pct: Math.round((dim4Score / 20) * 100),
    ...dim4St,
    summary: ts
      ? `LLM 5D ${llmHr ?? '—'}% · 量化 5D ${quantHr ?? '—'}% · 中期 20D ${midHr ?? '—'}%${llmConsecMiss >= 3 ? ` · 近连错 ${llmConsecMiss} 笔` : ''}`
      : '暂无历史实战统计',
    metrics: [
      { label: 'LLM 5D 命中', value: llmHr != null ? `${llmHr}% (${ts?.llm?.hits}/${llmTotal})` : '—', tone: llmHr != null && llmHr >= 55 ? 'good' : llmHr != null && llmHr < 48 ? 'bad' : 'warn' },
      { label: '量化 5D 命中', value: quantHr != null ? `${quantHr}% (${ts?.quant?.hits}/${quantTotal})` : '—', tone: quantHr != null && quantHr >= 60 ? 'good' : 'warn' },
      { label: '中期 20D 命中', value: midHr != null ? `${midHr}% (${ts?.midTerm?.hits}/${midTotal})` : '—', tone: midHr != null && midHr >= 65 ? 'good' : 'warn' },
      { label: '基准涨率 / 连错', value: `${baselineUp != null ? `${baselineUp}%` : '—'} / 连错 ${llmConsecMiss}`, tone: llmConsecMiss >= 3 ? 'bad' : 'neutral' },
    ],
  };

  // =========================================================================
  // 维度 5：留底审计与自学习闭环（满分 15 分）
  // =========================================================================
  const sealed = input.sealedLedger || null;
  const fb5 = input.feedbackLoop5d || null;
  const newsAudit = input.newsAuditCounts || null;

  const totalSnapshots = sealed?.totalSnapshots ?? 0;
  const matured5dCount = sealed?.matured5dCount ?? 0;
  const minSealedTarget = sealed?.minRequiredSamples ?? 10;

  let dim5Score = 0;
  // 5a) 不可篡改实盘留底账本进度（7 分）
  if (matured5dCount >= minSealedTarget) {
    dim5Score += 7;
  } else if (matured5dCount >= 5) {
    dim5Score += 5;
  } else if (totalSnapshots >= 3) {
    dim5Score += 3;
  } else if (totalSnapshots >= 1) {
    dim5Score += 2;
  } else {
    dim5Score += 0;
  }

  // 5b) 跨日自学习反馈闭环药效（6 分）
  if (fb5) {
    if (fb5.loopState === 'healthy') {
      dim5Score += fb5.verifiedTotalCount > 0 && fb5.verifiedImprovedCount >= Math.ceil(fb5.verifiedTotalCount * 0.5) ? 6 : 5;
    } else if (fb5.loopState === 'tightening') {
      dim5Score += 3.5;
    } else {
      dim5Score += 1.5;
    }
  } else {
    dim5Score += 2;
  }

  // 5c) 防钓鱼舆情校验机制在岗（2 分）
  if (newsAudit && (newsAudit.totalAiDays > 0 || newsAudit.confirmed + newsAudit.baitSuspected + newsAudit.noiseFiltered > 0)) {
    dim5Score += 2;
  } else {
    dim5Score += 1;
  }
  dim5Score = clamp(Math.round(dim5Score), 0, 15);
  const dim5St = dimStatus(dim5Score, 15);

  if (matured5dCount < minSealedTarget) {
    const gap = Math.max(1, minSealedTarget - matured5dCount);
    recommendations.push({
      id: 'build_sealed_ledger_samples',
      priority: totalSnapshots === 0 ? 'P0' : 'P1',
      priorityLabel: totalSnapshots === 0 ? 'P0 优先修复' : 'P1 重点优化',
      dimensionKey: 'trust_feedback_loop',
      dimensionLabel: '留底审计与自学习闭环',
      title: totalSnapshots === 0
        ? '实盘留底账本为空，尚未开始积累不可篡改预测证据'
        : `实盘留底到期样本 ${matured5dCount}/${minSealedTarget} 笔，尚差 ${gap} 笔解锁主成绩单`,
      observation: `当前已封板快照 ${totalSnapshots} 笔，已走完 5 日验真 ${matured5dCount} 笔（需满 ${minSealedTarget} 笔才可替代历史回放作为主对账依据）。`,
      rootCause: '缺少事前封板留底时，外部读者无法区分模型是“事前真预测”还是“事后回放”，直接影响信任一致性。',
      action: '点击下方按钮立即封板今日预测快照，并保持每日收盘自动封板（Strict Append-Only）连续运行两周以上。',
      cliHint: 'npm run cli -- forecast --seal',
      expectedGainPts: clamp(7 - (totalSnapshots === 0 ? 0 : totalSnapshots >= 3 ? 3 : 2), 2, 7),
      quickAction: 'seal_snapshot',
      quickActionLabel: '立即留底当前预测',
    });
  }

  if (fb5 && fb5.loopState === 'degraded') {
    recommendations.push({
      id: 'review_feedback_loop_efficacy',
      priority: 'P1',
      priorityLabel: 'P1 重点优化',
      dimensionKey: 'trust_feedback_loop',
      dimensionLabel: '留底审计与自学习闭环',
      title: '自校准反馈闭环药效偏弱，纠偏后未稳定优于纠偏前',
      observation: `5D 反馈闭环当前状态为“${fb5.loopLabel || '待优化'}”，已验真事件改善 ${fb5.verifiedImprovedCount}/${fb5.verifiedTotalCount} 次。`,
      rootCause: '当市场风格突变时，基于过去 20 日残差的纠偏步长可能滞后，出现“追着昨天改今天”的过拟合。',
      action: '降低单次纠偏步长（收紧 biasShift 阻尼系数）并保持与历史无偏基线的收缩融合权重。',
      cliHint: 'npm run cli -- forecast --audit',
      expectedGainPts: 3,
      quickAction: null,
      quickActionLabel: null,
    });
  }

  const fbVerifiedText = fb5
    ? `${fb5.verifiedImprovedCount}/${fb5.verifiedTotalCount} 次有效改善（总 ${fb5.totalEvents} 次调整）`
    : '暂无闭环记录';

  const dim5: ReliabilityDimensionScore = {
    key: 'trust_feedback_loop',
    name: '留底审计与自学习闭环',
    score: dim5Score,
    maxScore: 15,
    pct: Math.round((dim5Score / 15) * 100),
    ...dim5St,
    summary: `实盘留底 ${totalSnapshots} 笔（到期 ${matured5dCount}/${minSealedTarget}）· 自学习闭环 ${fb5?.loopLabel || '运行中'}`,
    metrics: [
      { label: '已封板快照', value: `${totalSnapshots} 笔`, tone: totalSnapshots >= 5 ? 'good' : totalSnapshots >= 1 ? 'warn' : 'bad' },
      { label: '5D 到期验真', value: `${matured5dCount} / ${minSealedTarget}`, tone: matured5dCount >= minSealedTarget ? 'good' : 'warn' },
      { label: '自校准闭环', value: fb5 ? `${fb5.verifiedImprovedCount}/${fb5.verifiedTotalCount} 改善` : '—', tone: fb5?.loopState === 'healthy' ? 'good' : fb5?.loopState === 'degraded' ? 'bad' : 'warn' },
      { label: '防钓鱼拦截', value: newsAudit ? `拦截 ${newsAudit.baitSuspected + newsAudit.noiseFiltered} 次` : '—', tone: 'neutral' },
    ],
  };

  // =========================================================================
  // 综合总分、诚实门禁封顶与提分预测
  // =========================================================================
  const dimensions = [dim1, dim2, dim3, dim4, dim5];
  const rawScore = clamp(
    dimensions.reduce((acc, d) => acc + d.score, 0),
    0,
    100,
  );

  let score = rawScore;
  let capApplied = false;
  let capReason: string | null = null;

  const tradingDaysInput = input.tradingDays ?? 0;
  const recentReportCount = input.recentReports?.length ?? 0;
  if (tradingDaysInput < RELIABILITY_COLD_START_MIN_TRADING_DAYS && recentReportCount < 2) {
    if (score > RELIABILITY_CAP_COLD_START) {
      score = RELIABILITY_CAP_COLD_START;
      capApplied = true;
      capReason = `行情底表或日报样本不足（交易日 ${tradingDaysInput}、近端日报 ${recentReportCount} 篇），评分封顶至 ${RELIABILITY_CAP_COLD_START} 分`;
    }
  }
  if (!capApplied && drift?.level === 'alert' && score > RELIABILITY_CAP_DRIFT_ALERT) {
    score = RELIABILITY_CAP_DRIFT_ALERT;
    capApplied = true;
    capReason = `当前处于模型失准红灯告警期，系统可靠性评分已诚实封顶至 ${RELIABILITY_CAP_DRIFT_ALERT} 分`;
  } else if (!capApplied && latestReport?.degraded && (reportLagDays ?? 0) > 7 && score > RELIABILITY_CAP_STALE_DEGRADED_REPORT) {
    score = RELIABILITY_CAP_STALE_DEGRADED_REPORT;
    capApplied = true;
    capReason = `最新 AI 日报滞后超 7 天且含超时/降级，评分已封顶至 ${RELIABILITY_CAP_STALE_DEGRADED_REPORT} 分`;
  }

  let tier: ReliabilityTier = 'caution';
  let tierLabel = '谨慎参考（存在短板）';
  if (score >= 85) {
    tier = 'high';
    tierLabel = '高可靠（稳健运行）';
  } else if (score >= 70) {
    tier = 'good';
    tierLabel = '良好可用（局部待修）';
  } else if (score >= 55) {
    tier = 'caution';
    tierLabel = '谨慎参考（存在短板）';
  } else {
    tier = 'alert';
    tierLabel = '警戒降级（建议先修补）';
  }

  // 按优先级 P0 -> P1 -> P2，同优先级按预计提分降序排列
  const prioRank: Record<RecommendationPriority, number> = { P0: 0, P1: 1, P2: 2 };
  recommendations.sort((a, b) => {
    const dp = prioRank[a.priority] - prioRank[b.priority];
    if (dp !== 0) return dp;
    return b.expectedGainPts - a.expectedGainPts;
  });

  // 按每个维度实际剩余提分空间计算预估得分（严格防溢出 > 100）
  const computeProjected = (recs: ReliabilityRecommendation[], liftCap: boolean): number => {
    const headroom = new Map<DimensionKey, number>();
    for (const d of dimensions) {
      headroom.set(d.key, d.maxScore - d.score);
    }
    const addedByDim = new Map<DimensionKey, number>();
    for (const r of recs) {
      const cap = headroom.get(r.dimensionKey) ?? 0;
      const cur = addedByDim.get(r.dimensionKey) ?? 0;
      addedByDim.set(r.dimensionKey, Math.min(cap, cur + r.expectedGainPts));
    }
    let totalGain = 0;
    for (const v of addedByDim.values()) totalGain += v;
    const base = liftCap ? rawScore : score;
    return clamp(base + totalGain, score, 100);
  };

  const p0Recs = recommendations.filter(r => r.priority === 'P0');
  const p1Recs = recommendations.filter(r => r.priority === 'P1');
  const p2Recs = recommendations.filter(r => r.priority === 'P2');

  const afterP0 = computeProjected(p0Recs, p0Recs.length > 0);
  const afterAll = computeProjected(recommendations, true);

  // 生成一句大白话体检结论
  const strongest = [...dimensions].sort((a, b) => b.pct - a.pct)[0];
  const weakest = [...dimensions].sort((a, b) => a.pct - b.pct)[0];

  let headline = `当前系统综合可靠性 ${score}/100（${tierLabel}）`;
  let plainSummary: string;
  if (recommendations.length === 0) {
    plainSummary = `五项核心链路均处于健康区间，其中「${strongest.name}」表现最佳（${strongest.score}/${strongest.maxScore}）。继续保持每日收盘自动留底与周期校准即可。`;
  } else {
    const topIssue = recommendations[0];
    plainSummary = `最强项是「${strongest.name}」（${strongest.score}/${strongest.maxScore}），当前主要拖分项是「${weakest.name}」（${weakest.score}/${weakest.maxScore}）。首要改善建议：${topIssue.title}。完成 ${p0Recs.length} 项 P0 修复后，预计可提升至 ${afterP0} 分。`;
  }

  return {
    score,
    rawScore,
    capApplied,
    capReason,
    tier,
    tierLabel,
    headline,
    plainSummary,
    evaluatedAt: nowIso,
    latestMarketDate: refDate || null,
    latestReportDate: latestReport?.date || null,
    dimensions,
    recommendations,
    projection: {
      current: score,
      afterP0,
      afterAll,
      p0Count: p0Recs.length,
      p1Count: p1Recs.length,
      p2Count: p2Recs.length,
    },
    telemetry: {
      sources: sourceRows,
      anchorDiffPct,
      lastSyncedAt,
      syncAgeHours,
      tradingDays,
      monthlyBars,
      recentReports: recentReports.slice(0, 10),
      reportLagDays,
      degradedReportCount: degradedReports.length,
      forecast5d: f5,
      forecast20d: f20,
      driftLevel: drift?.level || 'healthy',
      driftTriggers: drift?.triggers || [],
      sealedSnapshots: totalSnapshots,
      matured5dCount,
      minSealedTarget,
      feedbackLoopState: fb5?.loopState || 'healthy',
      feedbackVerifiedText: fbVerifiedText,
      llmConsecMiss,
    },
  };
}
