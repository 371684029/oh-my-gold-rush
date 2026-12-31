// goldrush forecast — v2.9 走势预测不可篡改封板与双轨对账审计命令
// 用法：
//   goldrush forecast --seal [--type ai|close|manual] [--date YYYY-MM-DD]
//   goldrush forecast --audit [--json]

import path from 'node:path';
import { createRequire } from 'node:module';
import {
  appendSealedSnapshot,
  buildForecastSnapshotRecord,
  getForecastLedgerPath,
  readSealedSnapshots,
  type SealType,
} from '../utils/forecast-ledger.js';
import { acquireRunLock } from '../utils/run-lock.js';

const require = createRequire(import.meta.url);

export interface ForecastCliOptions {
  seal?: boolean;
  audit?: boolean;
  type?: string;
  date?: string;
  json?: boolean;
}

function resolveSealType(raw?: string): SealType {
  if (raw === 'ai' || raw === 'daily_ai_seal') return 'daily_ai_seal';
  if (raw === 'close' || raw === 'daily_close_seal') return 'daily_close_seal';
  if (raw === 'intraday' || raw === 'intraday_revision') return 'intraday_revision';
  return 'manual_seal';
}

export async function forecastCommand(options: ForecastCliOptions): Promise<number> {
  const docsDir = path.resolve(process.cwd(), 'docs');
  const forecastData = require(path.resolve(process.cwd(), 'web/forecast-data.cjs'));
  const forecastEngine = require(path.resolve(process.cwd(), 'web/forecast-engine.cjs'));
  const forecastScorecard = require(path.resolve(process.cwd(), 'web/forecast-scorecard.cjs'));

  const records = forecastData.loadDailyForecastDataset(docsDir);
  const monthlyRecords = forecastData.loadMonthlyForecastDataset(docsDir);
  if (!Array.isArray(records) || records.length < 15) {
    console.error('❌ 历史金价样本不足（至少需要 15 个交易日），请先运行 goldrush sync-market');
    return 1;
  }

  const ledgerPath = getForecastLedgerPath(docsDir);

  if (options.seal) {
    let releaseLock: () => void;
    try {
      releaseLock = acquireRunLock('forecast-seal');
    } catch (err) {
      console.error(`❌ ${err instanceof Error ? err.message : err}`);
      return 1;
    }
    try {
      return sealForecast(options, forecastEngine, records, monthlyRecords, ledgerPath);
    } finally {
      releaseLock();
    }
  }

  // 默认或 --audit：输出双轨对账成绩单 + 修正改善率 + 最近反馈闭环事件
  const sc = forecastScorecard.buildForecastScorecard(records, forecastEngine.buildDailyGoldForecast, {
    docsDir,
    noCache: true,
  });
  const snapshots = readSealedSnapshots(ledgerPath);
  if (!sc) {
    console.error('❌ 样本不足，无法生成对账审计');
    return 1;
  }

  if (options.json) {
    console.log(JSON.stringify({
      sealedSnapshots: snapshots.length,
      sealedLedger: sc.sealedLedger,
      replayFourDim5d: sc.replayFourDim5d,
      replayFourDim20d: sc.replayFourDim20d,
      feedbackLoop: sc.feedbackLoop,
    }, null, 2));
    return 0;
  }

  const sl = sc.sealedLedger;
  const r5 = sc.replayFourDim5d;
  const r20 = sc.replayFourDim20d;
  const fb5 = sc.feedbackLoop?.[5];

  console.log('🏅 GoldRush v2.9 走势预测双轨对账与反馈闭环审计');
  console.log('─'.repeat(58));
  console.log(`🔒 不可篡改封板账本：累计 ${sl.totalSnapshots} 条快照（覆盖 ${sl.uniqueDates} 个交易日）`);
  console.log(`   已到期实盘核销：5日 ${sl.matured5dCount}/${sl.minRequiredSamples} 笔 · 20日 ${sl.matured20dCount} 笔${sl.readyForPrimary ? '（已达主账单门槛）' : '（积累中）'}`);
  console.log('');
  console.log(`📊 近 ${sc.windowTradingDays} 日零前视回放 · 5 日预测四维校验：`);
  console.log(`   1) 方向净胜率：${r5.alwaysBullish.summaryText}`);
  console.log(`   2) 区间与尾险：P10–P90 覆盖 ${r5.calibration.coverage80Pct ?? '—'}% · 下/上越界 ${r5.calibration.lowerTailBreachPct ?? '—'}%/${r5.calibration.upperTailBreachPct ?? '—'}% · 核心带 ${r5.calibration.coverage50Pct ?? '—'}%`);
  console.log(`   3) 技巧与修正：CRPS ${r5.calibration.meanCrps?.toFixed(2) ?? '—'}% (CRPSS ${r5.calibration.crpss != null ? (r5.calibration.crpss >= 0 ? '+' : '') + (r5.calibration.crpss * 100).toFixed(1) + '%' : '—'}) · 修正改善率 ${r5.revisionSkill.improvementRatePct ?? '—'}% (${r5.revisionSkill.improvedCount}/${r5.revisionSkill.totalCount})`);
  console.log(`   4) 经济控仓：${r5.economic.summaryText}`);
  console.log('');
  console.log(`📊 20 日预测四维校验：覆盖 ${r20.calibration.coverage80Pct ?? '—'}% · CRPS ${r20.calibration.meanCrps?.toFixed(2) ?? '—'}% · ${r20.economic.summaryText}`);

  if (fb5) {
    console.log('');
    console.log(`🔄 成长一致 · 5 日模型反馈闭环：${fb5.loopLabel}（累计事件 ${fb5.totalEvents} 次 · 已验真见效 ${fb5.verifiedImprovedCount}/${fb5.verifiedTotalCount}）`);
    console.log(`   ${fb5.latestImprovementLine}`);
    for (const ev of (fb5.events || []).slice(0, 3)) {
      console.log(`   - [${ev.date}] ${ev.categoryLabel} (${ev.followupLabel})：${ev.beforeParams} → ${ev.afterParams}`);
    }
  }
  return 0;
}

function sealForecast(
  options: ForecastCliOptions,
  forecastEngine: { buildDailyGoldForecast: (records: unknown, date: string | undefined, monthly: unknown) => unknown },
  records: unknown,
  monthlyRecords: unknown,
  ledgerPath: string,
): number {
  const sealType = resolveSealType(options.type);
  const forecast = forecastEngine.buildDailyGoldForecast(records, options.date || undefined, monthlyRecords);
  if (!forecast) {
    console.error('❌ 未能生成走势预测');
    return 1;
  }
  const snap = buildForecastSnapshotRecord(forecast, sealType);
  if (!snap) {
    console.error('❌ 快照构建失败');
    return 1;
  }
  const res = appendSealedSnapshot(ledgerPath, snap);
  if (options.json) {
    console.log(JSON.stringify(res, null, 2));
    return 0;
  }
  const icon = res.appended ? '🔒' : 'ℹ️';
  console.log(`${icon} ${res.reason}`);
  const h5 = res.snapshot.horizons?.['5'];
  if (h5) {
    console.log(`   基准日 ${res.snapshot.asOfDate} · 现价 $${res.snapshot.spotUsd.toFixed(1)} · 5日主预测 ${h5.calibrated.endP50Pct >= 0 ? '+' : ''}${h5.calibrated.endP50Pct}% (P10–P90: ${h5.calibrated.endP10Pct}% ～ ${h5.calibrated.endP90Pct}%)`);
  }
  if (res.snapshot.revisionDiff?.significant) {
    const d = res.snapshot.revisionDiff;
    console.log(`   较上次修正：ΔP50 ${d.deltaP50Pct >= 0 ? '+' : ''}${d.deltaP50Pct}% · 归因：${d.reasons.map(r => r.label).join(' / ')}`);
  }
  return 0;
}
