// CLI 命令：goldrush sync-market — 同步近 5 年黄金/宏观/资金流日线至本地 SQLite 与 Git 快照

import chalk from 'chalk';
import path from 'node:path';
import { createRequire } from 'node:module';
import { getDb, closeDb } from '../db/index.js';
import { reconcileGoldPrices } from '../utils/market-reconcile.js';
import { buildPredictionTrackStats, savePredictionTrackJson } from '../utils/prediction-track.js';
import { hydrateLedgers, exportLedgers } from '../utils/report-ledger.js';

const require = createRequire(import.meta.url);

interface SyncMarketMeta {
  dateRange?: { from?: string | null; to?: string | null };
  tradingDays?: number;
  liveQuotes?: {
    xauUsd?: number | null;
    shanghaiCny?: number | null;
    usdCny?: number | null;
  };
  obsDates?: {
    tips?: string | null;
    cftc?: string | null;
  };
}

interface SyncMarketResult {
  ok: boolean;
  refreshed: boolean;
  tradingDays?: number;
  latestDate?: string | null;
  message: string;
  meta?: SyncMarketMeta | null;
}

export interface SyncMarketOptions {
  full?: boolean;
  json?: boolean;
  check?: boolean;
  ledgerOnly?: boolean;
}

export async function syncMarketCommand(opts: SyncMarketOptions = {}): Promise<number> {
  const docsDir = path.resolve(process.cwd(), 'docs');

  if (opts.ledgerOnly) {
    // 纯本地：不拉网，只做「Git 账本 → SQLite」回灌与「SQLite → Git 账本」导出。
    // 用途：新机器初始化、账本格式升级后重排、CI 校验。
    try {
      const db = getDb();
      const hydrated = hydrateLedgers(db, docsDir);
      const exported = exportLedgers(db, docsDir);
      const result = { hydrated, exported };
      if (opts.json) {
        console.log(JSON.stringify(result, null, 2));
        return 0;
      }
      console.log(chalk.cyan(`🗂️ 账本同步完成（无出站网络）`));
      console.log(chalk.gray(`   回灌: 报告 ${hydrated.reports.inserted} 行（跳过 ${hydrated.reports.skipped}）· 主力 ${hydrated.flows.inserted} 行（跳过 ${hydrated.flows.skipped}）`));
      console.log(chalk.gray(`   导出: ${exported.reports.filePath}（${exported.reports.rows} 行）`));
      console.log(chalk.gray(`         ${exported.flows.filePath}（${exported.flows.rows} 行）`));
      return 0;
    } catch (err) {
      console.error(chalk.red(`❌ 账本同步失败: ${err instanceof Error ? err.message : err}`));
      return 1;
    } finally {
      try { closeDb(); } catch { /* ignore */ }
    }
  }

  if (opts.check) {
    const report = reconcileGoldPrices(getDb(), docsDir);
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2));
      return report.ok ? 0 : 1;
    }
    console.log(chalk.cyan(`📊 DB ↔ jsonl 伦敦金对账：重叠 ${report.compared} 日 · 最大偏差 ${report.maxDiffPct ?? '—'}%`));
    if (report.mismatchCount > 0) {
      for (const m of report.mismatches.slice(0, 8)) {
        console.log(chalk.yellow(`   ${m.date}: DB $${m.dbLondon} vs jsonl $${m.jsonlLondon}（Δ ${m.diffPct}%）`));
      }
      if (report.mismatches.length > 8) {
        console.log(chalk.gray(`   … 另有 ${report.mismatches.length - 8} 日`));
      }
      console.error(chalk.red(`❌ ${report.mismatchCount} 日超阈，请运行 sync-market 或检查数据源`));
      closeDb();
      return 1;
    }
    console.log(chalk.green('✅ 底表一致'));
    closeDb();
    return 0;
  }

  const modPath = path.resolve(process.cwd(), 'web', 'market-sync.cjs');
  const { syncMarketData } = require(modPath) as {
    syncMarketData: (o: { docsDir: string; mode: 'auto' | 'full' | 'incremental'; force: boolean }) => Promise<SyncMarketResult>;
  };

  const mode = opts.full ? 'full' : 'auto';
  if (!opts.json) {
    console.log(chalk.cyan(`⏳ 正在同步近 5 年黄金与宏观实盘数据（mode=${mode}）...`));
  }

  let res: SyncMarketResult;
  try {
    res = await syncMarketData({ docsDir, mode, force: true });
  } catch (err) {
    console.error(chalk.red(`❌ ${err instanceof Error ? err.message : err}`));
    return 1;
  }

  if (opts.json) {
    console.log(JSON.stringify(res, null, 2));
    return res.ok ? 0 : 1;
  }

  if (!res.ok) {
    console.error(chalk.red(`❌ ${res.message}`));
    return 1;
  }

  const q = res.meta?.liveQuotes;
  const dr = res.meta?.dateRange;
  console.log(chalk.green(`✅ ${res.message}`));
  if (dr?.from && dr?.to) {
    console.log(chalk.gray(`   区间: ${dr.from} ~ ${dr.to} · Git 快照: docs/market-data/gold-daily-5y.jsonl`));
  }
  if (q) {
    const parts: string[] = [];
    if (q.xauUsd != null) parts.push(`伦敦金 $${q.xauUsd}/oz`);
    if (q.shanghaiCny != null) parts.push(`上海金 ¥${q.shanghaiCny}/克`);
    if (q.usdCny != null) parts.push(`USD/CNY ${q.usdCny}`);
    if (parts.length) console.log(chalk.yellow(`   实时行情: ${parts.join(' · ')}`));
  }
  if (res.meta?.obsDates?.tips || res.meta?.obsDates?.cftc) {
    console.log(chalk.gray(`   观测日: FRED TIPS ${res.meta.obsDates.tips ?? '—'} · CFTC ${res.meta.obsDates.cftc ?? '—'}`));
  }

  // v3.1 C2: 行情同步完成后纯本地自动刷新 docs/goldrush-stats-latest.json（无需依赖 LLM）
  try {
    const db = getDb();
    // 先回灌 Git 账本，再算统计，否则新机器上「历史预测对错」永远为空
    const ledger = hydrateLedgers(db, docsDir);
    if (ledger.reports.inserted > 0 || ledger.flows.inserted > 0) {
      console.log(chalk.gray(`   🗂️ 账本回灌: 报告 ${ledger.reports.inserted} 行 · 主力 ${ledger.flows.inserted} 行`));
    }
    const stats = buildPredictionTrackStats(db, 90, 5);
    const statsPath = savePredictionTrackJson(stats, docsDir);
    console.log(chalk.gray(`   📊 预测对账统计已自动刷新: ${statsPath}（LLM 5D ${stats.llm.hitRate ?? '—'}% · 量化 5D ${stats.quant.hitRate ?? '—'}%）`));
    const exported = exportLedgers(db, docsDir);
    console.log(chalk.gray(`   🗂️ 数据账本已更新: ${exported.reports.rows} 条报告 · ${exported.flows.rows} 条主力周度`));
  } catch { /* non-blocking if DB absent */ } finally {
    try { closeDb(); } catch { /* ignore */ }
  }
  return 0;
}
