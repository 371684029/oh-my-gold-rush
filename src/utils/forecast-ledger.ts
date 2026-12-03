// GoldRush v2.9 — 走势预测不可篡改封板账本、三类修正对比、零 LLM 归因与双轨四维对账引擎
// 单一权威源（TS），由 scripts/sync-web-cjs.mjs 自动同步生成 web/forecast-ledger.cjs。
// 铁律：1) 历史封板 Strict Append-Only 永不覆写；2) 所有对账、轨迹与经济回放严格零前视泄漏。

import fs from 'node:fs';
import path from 'node:path';
import { evaluateProbFanCalibration, isLowSnrNeutral, type ProbFanCalibrationReport, type QuantileForecastSample } from './prob-calibration.js';

export const LEDGER_ENGINE_VERSION = '3.1.0';
export const FORECAST_SNAPSHOTS_FILENAME = 'forecast-snapshots.jsonl';

export type SealType = 'daily_ai_seal' | 'daily_close_seal' | 'manual_seal' | 'intraday_revision';

export interface HorizonQuantileSnapshot {
  endP10Pct: number;
  endP25Pct: number;
  endP50Pct: number;
  endP75Pct: number;
  endP90Pct: number;
  endUsdP50?: number | null;
  endCnyP50?: number | null;
  upEndProb?: number | null;
}

export interface SnapshotHorizonPoint {
  h: number;
  date?: string;
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  usd?: { p10: number; p25: number; p50: number; p75: number; p90: number };
  cny?: { p10: number; p25: number; p50: number; p75: number; p90: number };
}

export interface SnapshotHorizonPayload {
  horizonKey: string;
  horizonDays: number | null;
  targetDate: string;
  raw: HorizonQuantileSnapshot;
  calibrated: HorizonQuantileSnapshot;
  baselineQuantiles?: { p10: number; p25: number; p50: number; p75: number; p90: number } | null;
  autoCalibration?: {
    applied: boolean;
    biasShiftPct: number;
    bandScale: number;
    lowerBandScale?: number;
    upperBandScale?: number;
    baselineBlendWeight: number;
    regimeAware?: boolean;
    regimeLabel?: string | null;
    badge?: string;
  } | null;
  points?: SnapshotHorizonPoint[];
}

export interface RevisionReason {
  code: 'price_jump' | 'vol_shift' | 'regime_switch' | 'autocal_update' | 'ai_report_update';
  label: string;
  detail: string;
}

export interface RevisionDiffSummary {
  comparedToAsOf: string;
  comparedToSealType: string;
  horizonKey: string;
  prevP50Pct: number;
  currP50Pct: number;
  deltaP50Pct: number;
  prevBandWidthPct: number;
  currBandWidthPct: number;
  bandWidthChangePct: number;
  directionFlipped: boolean;
  significant: boolean;
  major: boolean;
  reasons: RevisionReason[];
}

export interface ForecastSnapshotRecord {
  schemaVersion: number;
  snapshotId: string;
  asOfDate: string;
  sealedAt: string;
  sealType: SealType;
  engineVersion: string;
  hasAiReport: boolean;
  spotUsd: number;
  spotCny: number;
  usdCnyRate: number;
  volPct: number | null;
  regimeTag: string | null;
  regimeLabel: string | null;
  horizons: Record<string, SnapshotHorizonPayload>;
  revisionDiff: RevisionDiffSummary | null;
  revisionReasons: RevisionReason[];
}

export interface TargetDateTrailItem {
  asOfDate: string;
  sealedAt: string;
  sealType: string;
  horizonKey: string;
  stepsRemaining: number;
  p10Pct: number;
  p50Pct: number;
  p90Pct: number;
  p50Usd: number | null;
  p50Cny: number | null;
  deltaFromPrevP50Pct: number | null;
  sourceKind: 'sealed' | 'causal_replay';
}

export interface TargetDateRevisionTrail {
  targetDate: string;
  horizonKey: string;
  entries: TargetDateTrailItem[];
  actualCloseUsd: number | null;
  actualCloseCny: number | null;
  actualRetFromFirstPct: number | null;
  converged: boolean | null;
  convergenceSummary: string;
}

export interface EconomicBacktestSummary {
  sampleCount: number;
  paperReturnPct: number | null;
  paperMaxDdPct: number | null;
  buyHoldReturnPct: number | null;
  buyHoldMaxDdPct: number | null;
  ddReductionPct: number | null;
  calmarRatio: number | null;
  summaryText: string;
}

export interface RevisionImprovementSummary {
  totalCount: number;
  improvedCount: number;
  worsenedCount: number;
  unchangedCount: number;
  improvementRatePct: number | null;
  meanAbsErrorRawPct: number | null;
  meanAbsErrorCalPct: number | null;
}

export interface AlwaysBullishComparison {
  totalDirectional: number;
  modelHitRatePct: number | null;
  alwaysBullishHitRatePct: number | null;
  excessHitRatePct: number | null;
  summaryText: string;
}

export interface SealedReconciliationRow {
  asOfDate: string;
  sealedAt: string;
  sealType: string;
  horizonDays: number;
  targetDate: string;
  p10Pct: number;
  p50Pct: number;
  p90Pct: number;
  rawP50Pct: number;
  actualPct: number;
  errorPct: number;
  status: 'exact_hit' | 'in_band' | 'breach_low' | 'breach_high';
  statusLabel: string;
  calImproved: boolean | null;
}

export interface EnhancedHorizonMetrics {
  calibration: ProbFanCalibrationReport;
  rawCalibration: ProbFanCalibrationReport;
  alwaysBullish: AlwaysBullishComparison;
  revisionSkill: RevisionImprovementSummary;
  economic: EconomicBacktestSummary;
}

export interface SealedLedgerScorecard {
  totalSnapshots: number;
  uniqueDates: number;
  latestSealedAt: string | null;
  latestSealedDate: string | null;
  matured5dCount: number;
  matured20dCount: number;
  readyForPrimary: boolean;
  minRequiredSamples: number;
  horizon5d: EnhancedHorizonMetrics;
  horizon20d: EnhancedHorizonMetrics;
  recentRows: SealedReconciliationRow[];
}

function round(v: number, digits = 2): number {
  const m = Math.pow(10, digits);
  return Math.round(v * m) / m;
}

/** 推算未来第 N 个工作日（跳过周六周日；已知真实交易日历时优先用真实日期） */
export function addTradingDays(dateStr: string, tradingDays: number): string {
  if (!dateStr || !Number.isFinite(tradingDays) || tradingDays <= 0) return dateStr;
  const d = new Date(dateStr + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return dateStr;
  let added = 0;
  while (added < tradingDays) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) added++;
  }
  return d.toISOString().slice(0, 10);
}

/** 根据预测日 + 未来月份推算目标年月末日期 */
export function addMonthsDate(dateStr: string, months: number): string {
  if (!dateStr || !Number.isFinite(months) || months <= 0) return dateStr;
  const d = new Date(dateStr + 'T12:00:00Z');
  if (Number.isNaN(d.getTime())) return dateStr;
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function directionSign(p50Pct: number, deadzone = 0.25): -1 | 0 | 1 {
  if (p50Pct > deadzone) return 1;
  if (p50Pct < -deadzone) return -1;
  return 0;
}

/** 从 forecast 对象提取不可篡改封板快照 */
export function buildForecastSnapshotRecord(
  forecast: any,
  sealType: SealType = 'daily_close_seal',
  sealedAt: string = new Date().toISOString(),
): ForecastSnapshotRecord | null {
  if (!forecast || !forecast.asOf || !forecast.horizons) return null;

  const asOfDate = String(forecast.asOf);
  const spotUsd = Number(forecast.spot?.usd ?? 0);
  const spotCny = Number(forecast.spot?.cny ?? 0);
  const usdCnyRate = Number(forecast.spot?.usdCnyRate ?? 7.2);
  const h5 = forecast.horizons['5'] || forecast.horizons[5] || null;
  const volPct = Number.isFinite(h5?.sampleStats?.currentVolPct)
    ? round(Number(h5.sampleStats.currentVolPct), 3)
    : null;
  const regimeTag = h5?.regimeKernel?.regime ?? null;
  const regimeLabel = h5?.regimeKernel?.label ?? null;

  const horizons: Record<string, SnapshotHorizonPayload> = {};
  const keys = ['5', '20', '60', '1y', '2y'];

  for (const key of keys) {
    const hData = forecast.horizons[key] || forecast.horizons[Number(key)];
    if (!hData?.summary) continue;

    const isLT = Boolean(hData.isLongTerm);
    const horizonDays = isLT ? null : Number(hData.horizon || key);
    const pts = Array.isArray(hData.points) ? hData.points : [];
    const lastPt = pts.length ? pts[pts.length - 1] : null;
    const replay = Array.isArray(hData.actualReplay) ? hData.actualReplay : [];
    const targetDate = isLT
      ? (lastPt?.ym ? `${lastPt.ym}-28` : addMonthsDate(asOfDate, Number(hData.months || 12)))
      : (replay.length >= (horizonDays || 0) && horizonDays
          ? replay[horizonDays - 1].date
          : (lastPt?.date || addTradingDays(asOfDate, horizonDays || 5)));

    const s = hData.summary;
    const rs = s.rawSummary || s;
    const rawUsdP50 = spotUsd > 0 ? round(spotUsd * (1 + Number(rs.endP50Pct || 0) / 100), 2) : null;
    const rawCnyP50 = spotCny > 0 ? round(spotCny * (1 + Number(rs.endP50Pct || 0) / 100), 2) : null;

    const ac = hData.autoCalibration || null;
    const compactPoints: SnapshotHorizonPoint[] | undefined = !isLT && pts.length > 0
      ? pts.map((p: any) => ({
          h: Number(p.h),
          date: p.date || addTradingDays(asOfDate, Number(p.h)),
          p10: round(Number(p.p10), 2),
          p25: round(Number(p.p25), 2),
          p50: round(Number(p.p50), 2),
          p75: round(Number(p.p75), 2),
          p90: round(Number(p.p90), 2),
          usd: p.usd ? {
            p10: round(Number(p.usd.p10), 1),
            p25: round(Number(p.usd.p25), 1),
            p50: round(Number(p.usd.p50), 1),
            p75: round(Number(p.usd.p75), 1),
            p90: round(Number(p.usd.p90), 1),
          } : undefined,
          cny: p.cny ? {
            p10: round(Number(p.cny.p10), 2),
            p25: round(Number(p.cny.p25), 2),
            p50: round(Number(p.cny.p50), 2),
            p75: round(Number(p.cny.p75), 2),
            p90: round(Number(p.cny.p90), 2),
          } : undefined,
        }))
      : undefined;

    horizons[key] = {
      horizonKey: key,
      horizonDays,
      targetDate,
      raw: {
        endP10Pct: round(Number(rs.endP10Pct ?? 0), 2),
        endP25Pct: round(Number(rs.endP25Pct ?? 0), 2),
        endP50Pct: round(Number(rs.endP50Pct ?? 0), 2),
        endP75Pct: round(Number(rs.endP75Pct ?? 0), 2),
        endP90Pct: round(Number(rs.endP90Pct ?? 0), 2),
        endUsdP50: rawUsdP50,
        endCnyP50: rawCnyP50,
        upEndProb: rs.upEndProb != null ? round(Number(rs.upEndProb), 1) : null,
      },
      calibrated: {
        endP10Pct: round(Number(s.endP10Pct ?? 0), 2),
        endP25Pct: round(Number(s.endP25Pct ?? 0), 2),
        endP50Pct: round(Number(s.endP50Pct ?? 0), 2),
        endP75Pct: round(Number(s.endP75Pct ?? 0), 2),
        endP90Pct: round(Number(s.endP90Pct ?? 0), 2),
        endUsdP50: s.endUsd?.p50 != null ? round(Number(s.endUsd.p50), 2) : null,
        endCnyP50: s.endCny?.p50 != null ? round(Number(s.endCny.p50), 2) : null,
        upEndProb: s.upEndProb != null ? round(Number(s.upEndProb), 1) : null,
      },
      baselineQuantiles: s.baselineQuantiles ? {
        p10: round(Number(s.baselineQuantiles.p10), 2),
        p25: round(Number(s.baselineQuantiles.p25), 2),
        p50: round(Number(s.baselineQuantiles.p50), 2),
        p75: round(Number(s.baselineQuantiles.p75), 2),
        p90: round(Number(s.baselineQuantiles.p90), 2),
      } : null,
      autoCalibration: ac ? {
        applied: Boolean(ac.applied),
        biasShiftPct: round(Number(ac.biasShiftPct ?? 0), 3),
        bandScale: round(Number(ac.bandScale ?? 1), 3),
        lowerBandScale: ac.lowerBandScale != null ? round(Number(ac.lowerBandScale), 3) : undefined,
        upperBandScale: ac.upperBandScale != null ? round(Number(ac.upperBandScale), 3) : undefined,
        baselineBlendWeight: round(Number(ac.baselineBlendWeight ?? 0), 3),
        regimeAware: Boolean(ac.regimeAware),
        regimeLabel: ac.regimeLabel ?? null,
        badge: ac.badge ?? undefined,
      } : null,
      points: compactPoints,
    };
  }

  const tsSlug = sealedAt.replace(/[^0-9]/g, '').slice(0, 14);
  const snapshotId = `${asOfDate}_${sealType}_${tsSlug}`;

  return {
    schemaVersion: 1,
    snapshotId,
    asOfDate,
    sealedAt,
    sealType,
    engineVersion: LEDGER_ENGINE_VERSION,
    hasAiReport: Boolean(forecast.hasAiReport),
    spotUsd: round(spotUsd, 2),
    spotCny: round(spotCny, 2),
    usdCnyRate: round(usdCnyRate, 4),
    volPct,
    regimeTag,
    regimeLabel,
    horizons,
    revisionDiff: null,
    revisionReasons: [],
  };
}

/**
 * 确定性零 LLM 预测修正对比与 5 类白话归因引擎：
 *   1. price_jump        现价跳变
 *   2. vol_shift         波动率放大/收敛
 *   3. regime_switch     宏观体制切换
 *   4. autocal_update    自动纠偏更新
 *   5. ai_report_update  AI 日报与消息面更新
 */
export function computeRevisionDiff(
  curr: ForecastSnapshotRecord,
  prev: ForecastSnapshotRecord | null,
  horizonKey = '5',
): RevisionDiffSummary | null {
  if (!curr || !prev) return null;
  const ch = curr.horizons?.[horizonKey];
  const ph = prev.horizons?.[horizonKey];
  if (!ch?.calibrated || !ph?.calibrated) return null;

  const prevP50 = Number(ph.calibrated.endP50Pct);
  const currP50 = Number(ch.calibrated.endP50Pct);
  const deltaP50 = round(currP50 - prevP50, 2);

  const prevWidth = Math.max(0.01, Number(ph.calibrated.endP90Pct) - Number(ph.calibrated.endP10Pct));
  const currWidth = Math.max(0.01, Number(ch.calibrated.endP90Pct) - Number(ch.calibrated.endP10Pct));
  const bandWidthChangePct = round(((currWidth - prevWidth) / prevWidth) * 100, 1);

  const prevDir = directionSign(prevP50);
  const currDir = directionSign(currP50);
  const directionFlipped = prevDir !== 0 && currDir !== 0 && prevDir !== currDir;

  const significant = Math.abs(deltaP50) >= 0.35 || Math.abs(bandWidthChangePct) >= 10 || directionFlipped;
  const major = Math.abs(deltaP50) >= 1.0 || directionFlipped;

  const reasons: RevisionReason[] = [];

  // 1) 现价跳变（按历史波动或 1.2% 阈值）
  if (prev.spotUsd > 0 && curr.spotUsd > 0) {
    const spotMovePct = ((curr.spotUsd - prev.spotUsd) / prev.spotUsd) * 100;
    const sigma = Math.max(0.8, Number(prev.volPct || curr.volPct || 1.0));
    if (Math.abs(spotMovePct) >= Math.max(1.2, sigma * 1.35)) {
      reasons.push({
        code: 'price_jump',
        label: '现价跳变',
        detail: `伦敦金基准价变动 ${spotMovePct >= 0 ? '+' : ''}${spotMovePct.toFixed(2)}%（$${prev.spotUsd.toFixed(1)} → $${curr.spotUsd.toFixed(1)}），触发结构位重估`,
      });
    }
  }

  // 2) 波动率放大/收敛（σ₀ 变动 ≥ 12%）
  if (prev.volPct != null && curr.volPct != null && prev.volPct > 0) {
    const volRel = ((curr.volPct - prev.volPct) / prev.volPct) * 100;
    if (Math.abs(volRel) >= 12) {
      reasons.push({
        code: 'vol_shift',
        label: volRel > 0 ? '波动率放大' : '波动率收敛',
        detail: `20 日实现波动率由 ${prev.volPct.toFixed(2)}% ${volRel > 0 ? '升至' : '降至'} ${curr.volPct.toFixed(2)}%（${volRel >= 0 ? '+' : ''}${volRel.toFixed(0)}%），同步调整预测带宽`,
      });
    }
  }

  // 3) 宏观体制切换
  if (prev.regimeTag && curr.regimeTag && prev.regimeTag !== curr.regimeTag) {
    reasons.push({
      code: 'regime_switch',
      label: '宏观体制切换',
      detail: `市场状态由「${prev.regimeLabel || prev.regimeTag}」切入「${curr.regimeLabel || curr.regimeTag}」，启用对应体制相似样本核`,
    });
  }

  // 4) 自动纠偏参数更新
  const prevAc = ph.autoCalibration;
  const currAc = ch.autoCalibration;
  if (prevAc && currAc) {
    const biasDiff = Math.abs((currAc.biasShiftPct || 0) - (prevAc.biasShiftPct || 0));
    const scaleDiff = Math.abs((currAc.bandScale || 1) - (prevAc.bandScale || 1));
    const blendDiff = Math.abs((currAc.baselineBlendWeight || 0) - (prevAc.baselineBlendWeight || 0));
    if (biasDiff >= 0.15 || scaleDiff >= 0.08 || blendDiff >= 0.08) {
      reasons.push({
        code: 'autocal_update',
        label: '自动纠偏更新',
        detail: `最新到期实盘纳入后，中心纠偏 ${prevAc.biasShiftPct.toFixed(2)}%→${currAc.biasShiftPct.toFixed(2)}%、带宽倍率 ×${prevAc.bandScale.toFixed(2)}→×${currAc.bandScale.toFixed(2)}`,
      });
    }
  }

  // 5) AI 日报 / 消息面更新
  if ((!prev.hasAiReport && curr.hasAiReport) || (prev.sealType !== 'daily_ai_seal' && curr.sealType === 'daily_ai_seal')) {
    reasons.push({
      code: 'ai_report_update',
      label: 'AI日报更新',
      detail: '当日 AI 投研日报与消息面传导审计已入库，同步刷新方向置信度与风险权重',
    });
  }

  // 若显著修正但尚未命中上述强条件，给出保底结构重算原因
  if (significant && reasons.length === 0) {
    reasons.push({
      code: 'price_jump',
      label: '最新收盘与样本滚动更新',
      detail: `随着最新交易日收盘入库，相似历史样本权重与波动路径完成例行滚动重算（P50 ${deltaP50 >= 0 ? '+' : ''}${deltaP50.toFixed(2)}%）`,
    });
  }

  return {
    comparedToAsOf: prev.asOfDate,
    comparedToSealType: prev.sealType,
    horizonKey,
    prevP50Pct: round(prevP50, 2),
    currP50Pct: round(currP50, 2),
    deltaP50Pct: deltaP50,
    prevBandWidthPct: round(prevWidth, 2),
    currBandWidthPct: round(currWidth, 2),
    bandWidthChangePct,
    directionFlipped,
    significant,
    major,
    reasons: reasons.slice(0, 3),
  };
}

export function getForecastLedgerPath(docsDir: string): string {
  return path.join(docsDir, 'market-data', FORECAST_SNAPSHOTS_FILENAME);
}

/** 读取不可篡改封板账本（JSONL） */
export function readSealedSnapshots(ledgerPath: string): ForecastSnapshotRecord[] {
  if (!ledgerPath || !fs.existsSync(ledgerPath)) return [];
  const raw = fs.readFileSync(ledgerPath, 'utf-8');
  const out: ForecastSnapshotRecord[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as ForecastSnapshotRecord;
      if (parsed && parsed.asOfDate && parsed.horizons) out.push(parsed);
    } catch { /* ignore malformed line */ }
  }
  return out.sort((a, b) => a.asOfDate.localeCompare(b.asOfDate) || a.sealedAt.localeCompare(b.sealedAt));
}

/**
 * 严格 Append-Only 写入封板账本：
 *   - 同一 (asOfDate, sealType) 的 daily_ai_seal / daily_close_seal 一经写入永不覆写；
 *   - intraday_revision 仅当与当日最近一条快照存在显著差异时追加；
 *   - 自动计算相对上一封板的 revisionDiff 与 revisionReasons。
 */
export function appendSealedSnapshot(
  ledgerPath: string,
  snapshot: ForecastSnapshotRecord,
): { appended: boolean; reason: string; snapshot: ForecastSnapshotRecord } {
  const existing = readSealedSnapshots(ledgerPath);

  if (snapshot.sealType === 'daily_ai_seal' || snapshot.sealType === 'daily_close_seal') {
    const dup = existing.find(s => s.asOfDate === snapshot.asOfDate && s.sealType === snapshot.sealType);
    if (dup) {
      return { appended: false, reason: `${snapshot.asOfDate} 已存在不可篡改封板 (${snapshot.sealType})`, snapshot: dup };
    }
  }

  // 选择比较基准：优先同日较早封板，其次前一交易日收盘/AI封板
  const sameDay = existing.filter(s => s.asOfDate === snapshot.asOfDate);
  const priorDays = existing.filter(s => s.asOfDate < snapshot.asOfDate);
  const baseline = sameDay.length > 0
    ? sameDay[sameDay.length - 1]
    : (priorDays.length > 0 ? priorDays[priorDays.length - 1] : null);

  const diff = computeRevisionDiff(snapshot, baseline, '5');
  if (snapshot.sealType === 'intraday_revision' && sameDay.length > 0 && diff && !diff.significant) {
    return { appended: false, reason: '盘中变动未超过显著修正阈值，跳过重复记录', snapshot: sameDay[sameDay.length - 1] };
  }

  const enriched: ForecastSnapshotRecord = {
    ...snapshot,
    revisionDiff: diff,
    revisionReasons: diff?.reasons ?? [],
  };

  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  fs.appendFileSync(ledgerPath, JSON.stringify(enriched) + '\n', 'utf-8');
  return { appended: true, reason: `已不可篡改封板 ${enriched.asOfDate} (${enriched.sealType})`, snapshot: enriched };
}

/**
 * 提取针对「同一个未来目标日 targetDate」的跨日历次修正轨迹（严格零前视：仅取 asOfDate <= maxAsOfDate）
 */
export function buildTargetDateRevisionTrail(params: {
  targetDate: string;
  horizonKey: string;
  maxAsOfDate: string;
  snapshots: ForecastSnapshotRecord[];
  actualCloseByDate?: Map<string, { usd: number; cny: number | null }>;
  fallbackEntries?: TargetDateTrailItem[];
}): TargetDateRevisionTrail {
  const { targetDate, horizonKey, maxAsOfDate, snapshots, actualCloseByDate, fallbackEntries } = params;

  const byDate = new Map<string, TargetDateTrailItem>();

  // 1) 优先从真实封板快照提取（每个预测日取最新有效封板）
  const causalSnaps = (snapshots || []).filter(s => s.asOfDate <= maxAsOfDate);
  for (const snap of causalSnaps) {
    const h = snap.horizons?.[horizonKey];
    if (!h) continue;
    // 既支持终点等于 targetDate，也支持路径中某个中间点恰好落在 targetDate
    let matchedPt: SnapshotHorizonPoint | null = null;
    if (h.targetDate === targetDate) {
      matchedPt = {
        h: h.horizonDays || 5,
        date: targetDate,
        p10: h.calibrated.endP10Pct,
        p25: h.calibrated.endP25Pct,
        p50: h.calibrated.endP50Pct,
        p75: h.calibrated.endP75Pct,
        p90: h.calibrated.endP90Pct,
        usd: h.calibrated.endUsdP50 != null ? { p10: 0, p25: 0, p50: h.calibrated.endUsdP50, p75: 0, p90: 0 } : undefined,
        cny: h.calibrated.endCnyP50 != null ? { p10: 0, p25: 0, p50: h.calibrated.endCnyP50, p75: 0, p90: 0 } : undefined,
      };
    } else if (Array.isArray(h.points)) {
      const pt = h.points.find(p => p.date === targetDate);
      if (pt) matchedPt = pt;
    }
    if (!matchedPt) continue;

    byDate.set(snap.asOfDate, {
      asOfDate: snap.asOfDate,
      sealedAt: snap.sealedAt,
      sealType: snap.sealType,
      horizonKey,
      stepsRemaining: matchedPt.h,
      p10Pct: round(matchedPt.p10, 2),
      p50Pct: round(matchedPt.p50, 2),
      p90Pct: round(matchedPt.p90, 2),
      p50Usd: matchedPt.usd?.p50 != null ? round(matchedPt.usd.p50, 1) : (snap.spotUsd > 0 ? round(snap.spotUsd * (1 + matchedPt.p50 / 100), 1) : null),
      p50Cny: matchedPt.cny?.p50 != null ? round(matchedPt.cny.p50, 2) : (snap.spotCny > 0 ? round(snap.spotCny * (1 + matchedPt.p50 / 100), 2) : null),
      deltaFromPrevP50Pct: null,
      sourceKind: 'sealed',
    });
  }

  // 2) 若真实封板样本尚未积累多日，用严格因果回放条目补齐未封板的历史日（明确标注 sourceKind='causal_replay'）
  for (const fb of (fallbackEntries || [])) {
    if (fb.asOfDate > maxAsOfDate) continue;
    if (!byDate.has(fb.asOfDate)) {
      byDate.set(fb.asOfDate, { ...fb, sourceKind: 'causal_replay' });
    }
  }

  const entries = [...byDate.values()]
    .sort((a, b) => a.asOfDate.localeCompare(b.asOfDate))
    .slice(-6);

  for (let i = 1; i < entries.length; i++) {
    const prevUsd = entries[i - 1].p50Usd;
    const currUsd = entries[i].p50Usd;
    if (prevUsd != null && currUsd != null && prevUsd > 0) {
      entries[i].deltaFromPrevP50Pct = round(((currUsd - prevUsd) / prevUsd) * 100, 2);
    } else {
      entries[i].deltaFromPrevP50Pct = round(entries[i].p50Pct - entries[i - 1].p50Pct, 2);
    }
  }

  const actual = actualCloseByDate?.get(targetDate) ?? null;
  let converged: boolean | null = null;
  let convergenceSummary = entries.length >= 2
    ? `过去 ${entries.length} 个交易日对该目标日持续跟踪，待 ${targetDate} 收盘后自动检验修正收敛性`
    : '已记录首次预测点位，次日起将连续追踪对该目标日的历次修正';

  let actualRetFromFirstPct: number | null = null;
  const firstP50Usd = entries.length >= 1 ? entries[0].p50Usd : null;
  const lastP50Usd = entries.length >= 1 ? entries[entries.length - 1].p50Usd : null;
  if (actual && firstP50Usd != null && lastP50Usd != null) {
    const firstErr = Math.abs(actual.usd - firstP50Usd);
    const lastErr = Math.abs(actual.usd - lastP50Usd);
    if (entries.length >= 2) {
      converged = lastErr <= firstErr;
      convergenceSummary = converged
        ? `已到期核销（实盘 $${actual.usd.toFixed(1)}）：末次修正误差 $${lastErr.toFixed(1)} 小于初次 $${firstErr.toFixed(1)}，越修越准`
        : `已到期核销（实盘 $${actual.usd.toFixed(1)}）：末次修正误差 $${lastErr.toFixed(1)} 大于初次 $${firstErr.toFixed(1)}，后期受到突发波动干扰`;
    } else {
      convergenceSummary = `已到期核销（实盘 $${actual.usd.toFixed(1)}，预测偏差 $${firstErr.toFixed(1)}）`;
    }
    const baseUsd = firstP50Usd / (1 + entries[0].p50Pct / 100);
    if (baseUsd > 0) {
      actualRetFromFirstPct = round(((actual.usd - baseUsd) / baseUsd) * 100, 2);
    }
  }

  return {
    targetDate,
    horizonKey,
    entries,
    actualCloseUsd: actual ? round(actual.usd, 1) : null,
    actualCloseCny: actual?.cny != null ? round(actual.cny, 2) : null,
    actualRetFromFirstPct,
    converged,
    convergenceSummary,
  };
}

/** 计算：相对「永远看涨」基准的超额方向胜率、修正改善率、以及纸面无杠杆控仓最大回撤对照 */
export function computeFourDimMetrics(
  samples: QuantileForecastSample[],
  rawSamples: QuantileForecastSample[],
  horizonDays: number,
): EnhancedHorizonMetrics {
  const calibration = evaluateProbFanCalibration(samples, horizonDays);
  const rawCalibration = evaluateProbFanCalibration(rawSamples, horizonDays);

  // 1) vs 「永远看涨」基准（与 evaluateProbFanCalibration 严格同口径：通过 B3 波动自适应 SNR 门控且 |actual|>=0.1%，确保模型胜率 - 永远看涨 = 超额胜率分毫不差）
  let dirTotal = 0;
  let modelHits = 0;
  let bullHits = 0;
  for (const s of samples) {
    if (isLowSnrNeutral(s.p50, s.p10, s.p90) || Math.abs(s.actualPct) < 0.1) continue;
    dirTotal++;
    if ((s.p50 > 0 && s.actualPct > 0) || (s.p50 < 0 && s.actualPct < 0)) modelHits++;
    if (s.actualPct > 0) bullHits++;
  }
  const modelRate = dirTotal > 0 ? round((modelHits / dirTotal) * 100, 1) : null;
  const bullRate = dirTotal > 0 ? round((bullHits / dirTotal) * 100, 1) : null;
  const excessRate = modelRate != null && bullRate != null ? round(modelRate - bullRate, 1) : null;

  const alwaysBullish: AlwaysBullishComparison = {
    totalDirectional: dirTotal,
    modelHitRatePct: modelRate,
    alwaysBullishHitRatePct: bullRate,
    excessHitRatePct: excessRate,
    summaryText: modelRate != null && bullRate != null && excessRate != null
      ? `模型方向胜率 ${modelRate}% vs 永远看涨 ${bullRate}%（超额 ${excessRate >= 0 ? '+' : ''}${excessRate}%）`
      : '有效方向样本积累中',
  };

  // 2) 修正改善率（纠偏后 P50 离实盘更近的比例）
  const rawByDate = new Map(rawSamples.map(r => [r.date, r]));
  let revTotal = 0;
  let revImproved = 0;
  let revWorsened = 0;
  let revUnchanged = 0;
  let rawAbsSum = 0;
  let calAbsSum = 0;

  for (const s of samples) {
    const r = rawByDate.get(s.date);
    if (!r) continue;
    const rawErr = Math.abs(s.actualPct - r.p50);
    const calErr = Math.abs(s.actualPct - s.p50);
    rawAbsSum += rawErr;
    calAbsSum += calErr;
    if (Math.abs(s.p50 - r.p50) < 0.02) {
      revUnchanged++;
      continue;
    }
    revTotal++;
    if (calErr < rawErr - 0.01) revImproved++;
    else if (calErr > rawErr + 0.01) revWorsened++;
    else revUnchanged++;
  }

  const revisionSkill: RevisionImprovementSummary = {
    totalCount: revTotal,
    improvedCount: revImproved,
    worsenedCount: revWorsened,
    unchangedCount: revUnchanged,
    improvementRatePct: revTotal > 0 ? round((revImproved / revTotal) * 100, 1) : null,
    meanAbsErrorRawPct: samples.length > 0 ? round(rawAbsSum / samples.length, 2) : null,
    meanAbsErrorCalPct: samples.length > 0 ? round(calAbsSum / samples.length, 2) : null,
  };

  // 3) 经济有效性（无杠杆纸面控仓跟随 vs 始终满仓持有，按不重叠步长避免重复复利）
  const stepStride = Math.max(1, Math.round(horizonDays / (horizonDays <= 5 ? 2 : 3)));
  const nonOverlap: QuantileForecastSample[] = [];
  for (let i = 0; i < samples.length; i += stepStride) {
    nonOverlap.push(samples[i]);
  }

  let paperEq = 1.0;
  let paperPeak = 1.0;
  let paperMaxDd = 0;
  let bhEq = 1.0;
  let bhPeak = 1.0;
  let bhMaxDd = 0;

  for (const s of nonOverlap) {
    // 严格因果仓位映射 [0.25, 1.0]：偏多高胜率给标配/积极仓，偏弱或宽尾险自动降仓防大回撤
    const halfWidth = Math.max(0.5, (s.p90 - s.p10) / 2);
    const snr = s.p50 / halfWidth;
    let weight = 0.65;
    if (snr >= 0.25) weight = 0.90;
    else if (snr >= 0.05) weight = 0.72;
    else if (snr <= -0.25) weight = 0.25;
    else if (snr < -0.05) weight = 0.42;

    const r = Math.max(-0.35, Math.min(0.35, s.actualPct / 100));
    paperEq *= (1 + weight * r);
    if (paperEq > paperPeak) paperPeak = paperEq;
    const pDd = (paperEq - paperPeak) / paperPeak;
    if (pDd < paperMaxDd) paperMaxDd = pDd;

    bhEq *= (1 + r);
    if (bhEq > bhPeak) bhPeak = bhEq;
    const bDd = (bhEq - bhPeak) / bhPeak;
    if (bDd < bhMaxDd) bhMaxDd = bDd;
  }

  const paperReturnPct = nonOverlap.length >= 3 ? round((paperEq - 1) * 100, 2) : null;
  const paperMaxDdPct = nonOverlap.length >= 3 ? round(paperMaxDd * 100, 2) : null;
  const buyHoldReturnPct = nonOverlap.length >= 3 ? round((bhEq - 1) * 100, 2) : null;
  const buyHoldMaxDdPct = nonOverlap.length >= 3 ? round(bhMaxDd * 100, 2) : null;
  const ddReductionPct = paperMaxDdPct != null && buyHoldMaxDdPct != null
    ? round(Math.abs(buyHoldMaxDdPct) - Math.abs(paperMaxDdPct), 2)
    : null;
  const calmarRatio = paperReturnPct != null && paperMaxDdPct != null && Math.abs(paperMaxDdPct) >= 0.1
    ? round(paperReturnPct / Math.abs(paperMaxDdPct), 2)
    : null;

  const economic: EconomicBacktestSummary = {
    sampleCount: nonOverlap.length,
    paperReturnPct,
    paperMaxDdPct,
    buyHoldReturnPct,
    buyHoldMaxDdPct,
    ddReductionPct,
    calmarRatio,
    summaryText: paperMaxDdPct != null && buyHoldMaxDdPct != null
      ? `控仓最大回撤 ${paperMaxDdPct.toFixed(1)}% vs 满仓死拿 ${buyHoldMaxDdPct.toFixed(1)}%（回撤${ddReductionPct != null && ddReductionPct >= 0 ? '少亏 ' + ddReductionPct.toFixed(1) + '%' : '多承压 ' + Math.abs(ddReductionPct || 0).toFixed(1) + '%'}）`
      : '有效独立周期不足 3 轮，经济回撤积累中',
  };

  return {
    calibration,
    rawCalibration,
    alwaysBullish,
    revisionSkill,
    economic,
  };
}

/** 评估「实盘封板账本」中已到期的真实对账成绩单（严格零前视，按预测日去重优先收盘封板） */
export function evaluateSealedLedgerScorecard(
  snapshots: ForecastSnapshotRecord[],
  records: Array<{ date: string; londonClose: number }>,
  options: { minRequiredSamples?: number } = {},
): SealedLedgerScorecard {
  const minRequired = options.minRequiredSamples ?? 10;
  const idxByDate = new Map<string, number>();
  for (let i = 0; i < records.length; i++) {
    idxByDate.set(records[i].date, i);
  }

  // 每个预测日只取 1 条权威封板（优先 daily_close_seal > daily_ai_seal > manual_seal > intraday_revision）
  const priority: Record<string, number> = {
    daily_close_seal: 4,
    daily_ai_seal: 3,
    manual_seal: 2,
    intraday_revision: 1,
  };
  const bestByDate = new Map<string, ForecastSnapshotRecord>();
  for (const s of snapshots) {
    const prev = bestByDate.get(s.asOfDate);
    if (!prev || (priority[s.sealType] || 0) >= (priority[prev.sealType] || 0)) {
      bestByDate.set(s.asOfDate, s);
    }
  }
  const canonical = [...bestByDate.values()].sort((a, b) => a.asOfDate.localeCompare(b.asOfDate));

  const samples5d: QuantileForecastSample[] = [];
  const rawSamples5d: QuantileForecastSample[] = [];
  const samples20d: QuantileForecastSample[] = [];
  const rawSamples20d: QuantileForecastSample[] = [];
  const recentRows: SealedReconciliationRow[] = [];

  for (const snap of canonical) {
    const idx = idxByDate.get(snap.asOfDate);
    if (idx == null) continue;
    const baseClose = records[idx].londonClose;
    if (!Number.isFinite(baseClose) || baseClose <= 0) continue;

    const evalHorizon = (hKey: '5' | '20', hDays: number, targetArr: QuantileForecastSample[], rawArr: QuantileForecastSample[]) => {
      const h = snap.horizons?.[hKey];
      if (!h?.calibrated) return;
      const futIdx = idx + hDays;
      if (futIdx >= records.length) return;
      const futClose = records[futIdx].londonClose;
      if (!Number.isFinite(futClose) || futClose <= 0) return;

      const actualPct = round(((futClose - baseClose) / baseClose) * 100, 2);
      const bq = h.baselineQuantiles || null;

      targetArr.push({
        date: snap.asOfDate,
        p10: h.calibrated.endP10Pct,
        p25: h.calibrated.endP25Pct,
        p50: h.calibrated.endP50Pct,
        p75: h.calibrated.endP75Pct,
        p90: h.calibrated.endP90Pct,
        baselineP10: bq?.p10 ?? null,
        baselineP25: bq?.p25 ?? null,
        baselineP50: bq?.p50 ?? null,
        baselineP75: bq?.p75 ?? null,
        baselineP90: bq?.p90 ?? null,
        actualPct,
      });
      rawArr.push({
        date: snap.asOfDate,
        p10: h.raw.endP10Pct,
        p25: h.raw.endP25Pct,
        p50: h.raw.endP50Pct,
        p75: h.raw.endP75Pct,
        p90: h.raw.endP90Pct,
        baselineP10: bq?.p10 ?? null,
        baselineP25: bq?.p25 ?? null,
        baselineP50: bq?.p50 ?? null,
        baselineP75: bq?.p75 ?? null,
        baselineP90: bq?.p90 ?? null,
        actualPct,
      });

      if (hDays === 5) {
        let status: SealedReconciliationRow['status'] = 'in_band';
        let statusLabel = '落在带内';
        if (actualPct < h.calibrated.endP10Pct) {
          status = 'breach_low';
          statusLabel = '跌穿下沿';
        } else if (actualPct > h.calibrated.endP90Pct) {
          status = 'breach_high';
          statusLabel = '涨破上沿';
        } else if (actualPct >= h.calibrated.endP25Pct && actualPct <= h.calibrated.endP75Pct) {
          status = 'exact_hit';
          statusLabel = '核心带命中';
        }
        const rawErr = Math.abs(actualPct - h.raw.endP50Pct);
        const calErr = Math.abs(actualPct - h.calibrated.endP50Pct);
        const calImproved = Math.abs(h.calibrated.endP50Pct - h.raw.endP50Pct) >= 0.02
          ? calErr < rawErr
          : null;

        recentRows.push({
          asOfDate: snap.asOfDate,
          sealedAt: snap.sealedAt,
          sealType: snap.sealType,
          horizonDays: hDays,
          targetDate: records[futIdx].date,
          p10Pct: h.calibrated.endP10Pct,
          p50Pct: h.calibrated.endP50Pct,
          p90Pct: h.calibrated.endP90Pct,
          rawP50Pct: h.raw.endP50Pct,
          actualPct,
          errorPct: round(actualPct - h.calibrated.endP50Pct, 2),
          status,
          statusLabel,
          calImproved,
        });
      }
    };

    evalHorizon('5', 5, samples5d, rawSamples5d);
    evalHorizon('20', 20, samples20d, rawSamples20d);
  }

  const latestSnap = snapshots.length ? snapshots[snapshots.length - 1] : null;
  const horizon5d = computeFourDimMetrics(samples5d, rawSamples5d, 5);
  const horizon20d = computeFourDimMetrics(samples20d, rawSamples20d, 20);

  return {
    totalSnapshots: snapshots.length,
    uniqueDates: canonical.length,
    latestSealedAt: latestSnap?.sealedAt ?? null,
    latestSealedDate: latestSnap?.asOfDate ?? null,
    matured5dCount: samples5d.length,
    matured20dCount: samples20d.length,
    readyForPrimary: samples5d.length >= minRequired,
    minRequiredSamples: minRequired,
    horizon5d,
    horizon20d,
    recentRows: recentRows.slice(-20).reverse(),
  };
}
