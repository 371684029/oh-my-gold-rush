// 分析完成后的通知逻辑

import fs from 'node:fs';
import path from 'node:path';
import { getConfig } from './config.js';
import { sendWebhook, type NotifyLevel } from './webhook-notify.js';
import type { RunManifest } from './run-manifest.js';
import { getDb } from '../db/index.js';
import { ReportsRepo } from '../db/reports.js';
import { GoldPricesRepo } from '../db/gold-prices.js';
import { forwardReturnPct } from './forward-return.js';
import { predictDirectionFromScore, isHit } from './decision-thresholds.js';
import { evaluateCalibrationDrift, type DriftReportSample } from './calibration-drift.js';
import { getForecastLedgerPath, readSealedSnapshots } from './forecast-ledger.js';
import { getFeedbackLedgerPath, readFeedbackLedgerFile } from './feedback-ledger.js';

export interface NotifyResult {
  sent: boolean;
  reason: string;
  level?: NotifyLevel;
}

/** 读取指定日期的 manifest */
export function loadManifestByDate(date: string): RunManifest | null {
  const file = path.resolve(process.cwd(), 'data', 'manifests', `goldrush-manifest-${date}.json`);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as RunManifest;
  } catch {
    return null;
  }
}

/** 找上一日 manifest（按文件名排序） */
export function loadPreviousManifest(beforeDate: string): RunManifest | null {
  const dir = path.resolve(process.cwd(), 'data', 'manifests');
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir)
    .filter(f => f.startsWith('goldrush-manifest-') && f.endsWith('.json'))
    .map(f => f.replace('goldrush-manifest-', '').replace('.json', ''))
    .filter(d => d < beforeDate)
    .sort();
  if (files.length === 0) return null;
  return loadManifestByDate(files[files.length - 1]);
}

function yesterdayOf(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** 每日任务结束通知（由 daily-analysis.sh 或 analysis 调用） */
export async function notifyDailyResult(exitCode: number): Promise<NotifyResult> {
  const cfg = getConfig();
  const alerts = cfg.alerts;
  const url = alerts.webhookUrl;
  const type = alerts.webhookType;

  if (!url) {
    return { sent: false, reason: '未配置 alerts.webhookUrl 或 GOLDRUSH_WEBHOOK_URL' };
  }

  const today = new Date().toISOString().slice(0, 10);

  if (exitCode !== 0) {
    if (!alerts.notifyOnFailure) {
      return { sent: false, reason: 'notifyOnFailure 已关闭' };
    }
    const r = await sendWebhook(url, type, {
      title: 'GoldRush 每日分析失败',
      body: `日期 ${today}\n退出码 ${exitCode}\n请查看 logs/daily-${today}.log`,
      level: 'error',
    });
    return { sent: r.sent, reason: r.sent ? '已发送失败告警' : (r.error ?? '发送失败'), level: 'error' };
  }

  const manifest = loadManifestByDate(today);
  const prev = loadPreviousManifest(today) ?? loadManifestByDate(yesterdayOf(today));

  const score = manifest?.scoreBreakdown?.finalScore;
  const prevScore = prev?.scoreBreakdown?.finalScore;
  const delta = score != null && prevScore != null ? score - prevScore : null;

  const db = getDb();
  const reportRow = new ReportsRepo(db).getByDate(today);
  const direction = reportRow?.direction ?? 'neutral';

  let level: NotifyLevel = 'info';
  let title = 'GoldRush 每日分析完成';
  const lines: string[] = [`日期 ${today}`];

  if (score != null) {
    lines.push(`综合分 **${score}**（${dirCn(direction)}）`);
  }
  if (manifest?.macroRegime?.label) {
    lines.push(`宏观 ${manifest.macroRegime.label}`);
  }
  if (delta != null) {
    lines.push(`较上一日 ${delta > 0 ? '+' : ''}${delta} 分`);
    if (Math.abs(delta) >= alerts.scoreSwingThreshold) {
      level = 'warn';
      title = 'GoldRush 评分显著变化';
      lines.push(`⚠️ 超过阈值 ${alerts.scoreSwingThreshold} 分，建议 goldrush diff`);
    }
  }
  if (manifest?.judgeVerdict?.summary) {
    lines.push(manifest.judgeVerdict.summary.slice(0, 120));
  }

  // v3.0 D5: sync-meta 锚定/宏观滞后一行摘要
  try {
    const syncPath = path.resolve(process.cwd(), 'docs/market-data/sync-meta.json');
    if (fs.existsSync(syncPath)) {
      const syncMeta = JSON.parse(fs.readFileSync(syncPath, 'utf-8')) as {
        liveQuotes?: { anchorDiffPct?: number | null };
        obsDates?: { tips?: string | null };
      };
      const anchorDiff = syncMeta.liveQuotes?.anchorDiffPct;
      if (anchorDiff != null && Number.isFinite(anchorDiff) && anchorDiff > 1.5) {
        lines.push(`⚠️ 双锚价差 ${anchorDiff.toFixed(2)}%（>1.5%）`);
        if (level === 'info') level = 'warn';
      }
      const tipsObs = syncMeta.obsDates?.tips;
      if (tipsObs) {
        const lagDays = Math.round((Date.now() - Date.parse(`${tipsObs}T00:00:00Z`)) / 86_400_000);
        if (lagDays > 10) {
          lines.push(`⚠️ TIPS 观测滞后 ${lagDays} 天`);
        }
      }
    }
  } catch { /* non-blocking */ }

  // V28-03: 每日巡检校准漂移，命中红线时主动升档 warn 并推送 Webhook 告警
  let driftTriggered = false;
  try {
    const reportsRepo = new ReportsRepo(db);
    const pricesRepo = new GoldPricesRepo(db);
    const recentRows = [...reportsRepo.getRecent(45)]
      .filter(r => r.date < today)
      .sort((a, b) => a.date.localeCompare(b.date));
    const reportSamples: DriftReportSample[] = [];
    for (const r of recentRows) {
      const fwd = forwardReturnPct(pricesRepo, r.date, 5, { allowPartial: false });
      if (fwd == null) continue;
      reportSamples.push({ date: r.date, hit: isHit(predictDirectionFromScore(r.overallScore), fwd) });
    }
    const drift = evaluateCalibrationDrift({ reportSamples });
    if (drift.triggered) {
      driftTriggered = true;
      level = 'warn';
      if (title === 'GoldRush 每日分析完成') {
        title = 'GoldRush 校准漂移告警';
      }
      lines.push('');
      lines.push(...drift.webhookLines);
    }
  } catch { /* ignore drift check failure so main notification never breaks */ }

  // V29-06: 若最新封板触发重大走势修正（方向翻转或 |ΔP50| ≥ 1.0%）或反馈闭环刚解除/开启漂移警戒，附带一行摘要
  let forecastMajorRevision = false;
  try {
    const docsDir = path.resolve(process.cwd(), 'docs');
    const snaps = readSealedSnapshots(getForecastLedgerPath(docsDir));
    const latestSnap = snaps.length ? snaps[snaps.length - 1] : null;
    if (snaps.length > 0) {
      const uniqueSealDays = new Set(snaps.map(s => s.asOfDate)).size;
      lines.push(`🔐 实盘封板台账：累计 ${snaps.length} 笔（覆盖 ${uniqueSealDays} 个交易日，达 10 笔到期即自动启用实盘硬验收）`);
    }
    if (latestSnap && latestSnap.asOfDate === today && latestSnap.revisionDiff?.major) {
      forecastMajorRevision = true;
      const rd = latestSnap.revisionDiff;
      const reasonTxt = rd.reasons.map(r => r.label).join(' / ') || '最新收盘重算';
      lines.push(`📐 走势预测重大修正（5日）：${rd.prevP50Pct >= 0 ? '+' : ''}${rd.prevP50Pct}% → ${rd.currP50Pct >= 0 ? '+' : ''}${rd.currP50Pct}%（Δ ${rd.deltaP50Pct >= 0 ? '+' : ''}${rd.deltaP50Pct}%${rd.directionFlipped ? ' · 方向翻转' : ''} · ${reasonTxt}）`);
    }
    const fbEvents = readFeedbackLedgerFile(getFeedbackLedgerPath(docsDir));
    const todayFb = [...fbEvents].reverse().find(e => e.date === today && (e.category === 'drift_resolved' || e.category === 'drift_alert' || e.category === 'auto_rollback'));
    if (todayFb) {
      lines.push(`🔄 反馈闭环状态变更：${todayFb.categoryLabel}（${todayFb.triggerSummary}）`);
    }
  } catch { /* ignore non-critical forecast ledger read error */ }

  const shouldSend =
    level === 'warn'
    || driftTriggered
    || forecastMajorRevision
    || alerts.notifyOnSuccess
    || (delta != null && Math.abs(delta) >= alerts.scoreSwingThreshold);

  if (!shouldSend) {
    return { sent: false, reason: '未达通知条件（可开启 notifyOnSuccess 或等待评分跳变）' };
  }

  const r = await sendWebhook(url, type, { title, body: lines.join('\n'), level });
  return { sent: r.sent, reason: r.sent ? '已发送' : (r.error ?? '发送失败'), level };
}

/** 测试 webhook 连通性 */
export async function notifyTest(): Promise<NotifyResult> {
  const cfg = getConfig();
  const url = cfg.alerts.webhookUrl;
  if (!url) {
    return { sent: false, reason: '未配置 webhook URL' };
  }
  const r = await sendWebhook(url, cfg.alerts.webhookType, {
    title: 'GoldRush 通知测试',
    body: `时间 ${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })}\n配置正常，可接收每日分析告警。`,
    level: 'info',
  });
  return { sent: r.sent, reason: r.sent ? '测试消息已发送' : (r.error ?? '发送失败') };
}

function dirCn(d: string): string {
  if (d === 'bullish') return '偏多';
  if (d === 'bearish') return '偏空';
  return '中性';
}
