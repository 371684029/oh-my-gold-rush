#!/usr/bin/env node
// GoldRush — 黄金投资研究 Agent CLI 入口

import { Command } from 'commander';
import { priceCommand } from './commands/price.js';
import { analysisCommand } from './commands/analysis.js';
import { fundCommand } from './commands/fund.js';
import { calibrateCommand } from './commands/calibrate.js';
import { snapshotCommand, initHistoryCommand } from './commands/snapshot.js';
import { historyCommand } from './commands/history.js';
import { diffCommand } from './commands/diff.js';
import { digestCommand } from './commands/digest.js';
import { reflectCommand } from './commands/reflect.js';
import { notifyCommand } from './commands/notify.js';
import { outlookCommand } from './commands/outlook.js';
import { pathCommand } from './commands/path.js';
import { flowCommand } from './commands/flow.js';
import { dashboardCommand } from './commands/dashboard.js';
import { syncMarketCommand } from './commands/sync-market.js';
import { forecastCommand } from './commands/forecast.js';
import { closeDb } from './db/index.js';
import { getConfig, loadConfig } from './utils/config.js';
import { probeCommand } from './commands/probe.js';

// 加载 dotenv
try {
  const dotenv = await import('dotenv');
  dotenv.config();
} catch { /* ignore */ }

// 加载配置
loadConfig();

const program = new Command();

program
  .name('goldrush')
  .description('🥇 GoldRush — 黄金投资研究 Agent')
  .version('3.1.0');

// P0: 实时金价速查
program
  .command('price')
  .description('实时金价速查（自动存SQLite）')
  .option('--detail', '更详细的多市场数据')
  .action(async (opts) => {
    try {
      await priceCommand(opts.detail ?? false);
    } finally {
      closeDb();
    }
  });

// P1: 综合分析报告
program
  .command('analysis')
  .description('综合分析报告（默认输出双视角：短期 + 中长期）')
  .option('-H, --horizon <type>', '输出视角: short/mid/all', 'all')
  .option('--json', '输出 JSON（默认 schema v1，含 manifest）')
  .option('--json-legacy', 'JSON 仅输出报告本体，不含 manifest')
  .option('--save', '保存报告到文件 (JSON schema v1)')
  .option('--md', '保存报告为 Markdown 格式')
  .option('--smart', '推理门控：低波动日跳过 LLM，复用上一日研判')
  .option('--detail', '输出完整技术明细（默认精简 TL;DR + 仓位）')
  .option('--quant-fallback', 'LLM 不可用或≥2维超时时自动切换零-LLM 量化模式（默认开启）', true)
  .option('--no-quant-fallback', '禁用零-LLM 量化兜底模式')
  .action(async (opts) => {
    const horizon = opts.horizon as 'short' | 'mid' | 'all';
    if (!['short', 'mid', 'all'].includes(horizon)) {
      console.error('❌ --horizon 必须是 short, mid 或 all');
      process.exit(1);
    }
    try {
      const exitCode = await analysisCommand({
        horizon,
        json: opts.json ?? false,
        jsonLegacy: opts.jsonLegacy ?? false,
        save: opts.save ?? false,
        md: opts.md ?? false,
        smart: opts.smart ?? false,
        detail: opts.detail ?? false,
        quantFallback: opts.quantFallback !== false,
      });
      if (exitCode !== 0) process.exit(exitCode);
    } catch (err) {
      console.error(`❌ ${err instanceof Error ? err.message : err}`);
      process.exitCode = 1;
    } finally {
      closeDb();
    }
  });

// P1: 基金面专项
program
  .command('fund')
  .description('黄金基金对比分析（费率/溢价/定投信号）')
  .action(async () => {
    try {
      await fundCommand();
    } finally {
      closeDb();
    }
  });

// P1: 回测校准
program
  .command('calibrate')
  .description('回测校准（验证历史分析准确率）')
  .option('--days <n>', '回顾天数', '30')
  .option('--detail', '按评分区间细分校准')
  .option('--tearsheet', '输出区间收益分布与纸面权益回放（日频不重叠 + MaxDD）')
  .option('--md', '导出 Tearsheet 到 docs/')
  .option('--ic', '输出量化因子 Spearman IC（研究卫生，不自动改权重）')
  .option('--walk-forward', 'Walk-forward：前半训练 / 后半样本外 MAE')
  .option('--walk-forward-apply-offset', 'Walk-forward 测试窗应用训练窗分桶偏移后再记账命中')
  .option('--brier', '情景概率 Brier 校准（预报上行概率 vs 实际上涨频率）')
  .option('--crps', '概率扇面 CRPS + P10–P90 区间覆盖率实证校准（零前视）')
  .option('--news-audit', '消息面真伪与防钓鱼分桶事后审计（5D 收益与滤网提升）')
  .action(async (opts) => {
    try {
      await calibrateCommand({
        days: parseInt(opts.days, 10) || 30,
        detail: opts.detail ?? false,
        tearsheet: opts.tearsheet ?? false,
        md: opts.md ?? false,
        ic: opts.ic ?? false,
        walkForward: opts.walkForward ?? false,
        walkForwardApplyOffset: opts.walkForwardApplyOffset
          ?? getConfig().calibration?.walkForwardApplyOffset
          ?? false,
        brier: opts.brier ?? false,
        crps: opts.crps ?? false,
        newsAudit: opts.newsAudit ?? false,
      });
    } finally {
      closeDb();
    }
  });

// P1: 数据管理
program
  .command('snapshot')
  .description('手动保存当日数据快照到SQLite')
  .action(async () => {
    try {
      await snapshotCommand();
    } finally {
      closeDb();
    }
  });

program
  .command('init-history')
  .description('首次运行：回填缺失历史金价并采集当日')
  .option('--days <n>', '回溯日历天数', '60')
  .action(async (opts) => {
    try {
      await initHistoryCommand(parseInt(opts.days, 10) || 60);
    } finally {
      closeDb();
    }
  });

program
  .command('history')
  .description('查看本地历史数据和报告')
  .option('--type <type>', '查看类型: prices/reports/funds', 'prices')
  .option('--days <n>', '查看天数', '30')
  .action(async (opts) => {
    const type = opts.type as string;
    if (!['prices', 'reports', 'funds'].includes(type)) {
      console.error('❌ --type 必须是 prices、reports 或 funds');
      process.exit(1);
    }
    try {
      await historyCommand(type as 'prices' | 'reports' | 'funds', parseInt(opts.days, 10) || 30);
    } finally {
      closeDb();
    }
  });

program
  .command('digest')
  .description('周期摘要（均分、多空天数、最大跳变）')
  .option('--days <n>', '回顾天数', '7')
  .option('--md', '写入 docs/goldrush-digest-latest.md')
  .option('--json', 'JSON 输出')
  .action(async (opts) => {
    try {
      digestCommand(parseInt(opts.days, 10) || 7, opts.md ?? false, opts.json ?? false);
    } finally {
      closeDb();
    }
  });

program
  .command('reflect')
  .description('预测错因反思（周末归纳打脸原因，驱动下周读报告更准）')
  .option('--days <n>', '回顾天数', '14')
  .option('--md', '写入 docs/goldrush-reflect-latest.md + JSON')
  .option('--json', 'JSON 输出')
  .option('--refresh-stats', '强制刷新 goldrush-stats-latest.json')
  .action(async (opts) => {
    try {
      const code = reflectCommand({
        days: parseInt(opts.days, 10) || 14,
        md: opts.md ?? false,
        json: opts.json ?? false,
        refreshStats: opts.refreshStats ?? false,
      });
      if (code !== 0) process.exit(code);
    } finally {
      closeDb();
    }
  });

program
  .command('notify')
  .description('Webhook 告警（测试 / 每日任务结束）')
  .option('--test', '发送测试消息')
  .option('--daily', '每日分析结束后通知')
  .option('--exit <n>', '分析退出码（与 --daily 配合）', '0')
  .action(async (opts) => {
    try {
      await notifyCommand({
        test: opts.test ?? false,
        daily: opts.daily ?? false,
        exitCode: parseInt(opts.exit, 10) || 0,
      });
    } finally {
      closeDb();
    }
  });

program
  .command('outlook')
  .description('长期方向预期（1/3/5 年，基于最新分析报告）')
  .option('--json', 'JSON 输出')
  .option('--md', '写入 docs/goldrush-outlook-latest.md')
  .action(async (opts) => {
    try {
      const code = outlookCommand({ json: opts.json ?? false, md: opts.md ?? false });
      if (code !== 0) process.exit(code);
    } finally {
      closeDb();
    }
  });

program
  .command('diff <dateA> <dateB>')
  .description('对比两日分析报告（评分/维度/情景概率变化）')
  .option('--json', '输出 JSON')
  .action(async (dateA: string, dateB: string, opts) => {
    try {
      diffCommand(dateA, dateB, opts.json ?? false);
    } finally {
      closeDb();
    }
  });

program
  .command('path')
  .description('概率路径扇形图（分桶→相似日→P10/P50/P90，纯本地 SVG）')
  .option('--date <YYYY-MM-DD>', '决策日（默认今日或最近报告日）')
  .option('--json', '输出 probPath JSON')
  .action(async (opts) => {
    try {
      const code = pathCommand({ date: opts.date, json: opts.json ?? false });
      if (code !== 0) process.exit(code);
    } finally {
      closeDb();
    }
  });

program
  .command('flow')
  .description('主力动向监测（CFTC 持仓 + ETF 资金流 + 央行购金 + 背离检测）')
  .option('--json', 'JSON 格式输出')
  .option('--md', '保存为 Markdown 到 docs/')
  .option('--cftc', '仅显示 CFTC 持仓')
  .option('--etf', '仅显示 ETF 资金流')
  .option('--init', '首次回填全部历史数据')
  .action(async (opts) => {
    try {
      await flowCommand({
        json: opts.json ?? false,
        md: opts.md ?? false,
        cftcOnly: opts.cftc ?? false,
        etfOnly: opts.etf ?? false,
        init: opts.init ?? false,
      });
    } finally {
      closeDb();
    }
  });

program
  .command('probe')
  .description('现货锚定源探针（v3.0 D6，零 LLM）')
  .option('--anchors', '探测伦敦/沪/518880 锚定瀑布（默认行为）')
  .option('--json', 'JSON 输出')
  .action(async (opts) => {
    const code = await probeCommand({ json: opts.json ?? false });
    if (code !== 0) process.exit(code);
  });

program
  .command('sync-market')
  .description('同步近 5 年黄金/宏观/CFTC 实盘日线（双写 SQLite + Git 快照）')
  .option('--full', '强制全量拉取近 5 年历史日线')
  .option('--check', '仅对账 SQLite 与 gold-daily-5y.jsonl 伦敦金（不拉网）')
  .option('--ledger-only', '仅回灌并导出数据账本（历史报告/主力周度），不拉网')
  .option('--json', 'JSON 格式输出')
  .action(async (opts) => {
    try {
      const code = await syncMarketCommand({
        full: opts.full ?? false,
        json: opts.json ?? false,
        check: opts.check ?? false,
        ledgerOnly: opts.ledgerOnly ?? false,
      });
      if (code !== 0) process.exit(code);
    } finally {
      closeDb();
    }
  });

program
  .command('forecast')
  .description('走势预测不可篡改封板与双轨对账反馈审计（v2.9）')
  .option('--seal', '将指定日期或最新交易日预测不可篡改封板写入账本')
  .option('--type <type>', '封板类型: ai | close | manual', 'manual')
  .option('--date <YYYY-MM-DD>', '指定封板基准日（默认最新交易日）')
  .option('--audit', '输出双轨对账成绩单、修正改善率与反馈闭环验真摘要')
  .option('--json', 'JSON 格式输出')
  .action(async (opts) => {
    try {
      const code = await forecastCommand({
        seal: opts.seal ?? false,
        audit: opts.audit ?? (!opts.seal),
        type: opts.type,
        date: opts.date,
        json: opts.json ?? false,
      });
      if (code !== 0) process.exit(code);
    } finally {
      closeDb();
    }
  });

// 默认：无参数时显示仪表盘
if (process.argv.length <= 2) {
  try {
    await dashboardCommand();
  } finally {
    closeDb();
  }
} else {
  program.parse();
}
