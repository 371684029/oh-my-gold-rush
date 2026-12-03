// goldrush digest — 周期摘要（周报）

import fs from 'node:fs';
import { getDb } from '../db/index.js';
import { ReportsRepo } from '../db/reports.js';
import {
  buildWeeklyDigest,
  enrichDigestWithDiff,
  formatDigestConsole,
  formatDigestMarkdown,
} from '../utils/weekly-digest.js';
import { GoldPricesRepo } from '../db/gold-prices.js';
import { buildDigestPaperEquityLines } from '../utils/digest-paper-equity.js';
import type { GoldAnalysisReport } from '../types/analysis.js';

function parseReport(json: string): GoldAnalysisReport | null {
  try {
    return JSON.parse(json) as GoldAnalysisReport;
  } catch {
    return null;
  }
}

export function digestCommand(days: number, md: boolean, json: boolean): void {
  const db = getDb();
  const reports = new ReportsRepo(db).getRecent(days);

  let digest = buildWeeklyDigest(reports, days);

  const priceRepo = new GoldPricesRepo(db);
  if (reports.length >= 2) {
    const sorted = [...reports].sort((a, b) => a.date.localeCompare(b.date));
    const first = parseReport(sorted[0].reportJson);
    const last = parseReport(sorted[sorted.length - 1].reportJson);
    digest = enrichDigestWithDiff(digest, first, last);

    // v3.1 X1: 补充区间实盘金价涨跌 vs 期初判断复盘
    const startRow = priceRepo.getByDate(sorted[0].date);
    const endRow = priceRepo.getByDate(sorted[sorted.length - 1].date);
    const pStart = startRow?.londonClose ?? first?.marketData?.london?.price?.value ?? null;
    const pEnd = endRow?.londonClose ?? last?.marketData?.london?.price?.value ?? null;
    if (pStart != null && pEnd != null && pStart > 0) {
      const retPct = Math.round(((pEnd - pStart) / pStart) * 1000) / 10;
      const startDirZh = sorted[0].direction === 'bullish' ? '偏多' : sorted[0].direction === 'bearish' ? '偏空' : '中性';
      const aligned =
        (sorted[0].direction === 'bullish' && retPct > 0.2)
        || (sorted[0].direction === 'bearish' && retPct < -0.2)
        || (sorted[0].direction === 'neutral' && Math.abs(retPct) <= 1.5);
      const verdictTxt = aligned ? '与期初判断方向一致' : '与期初判断偏离（建议复盘）';
      digest = {
        ...digest,
        bullets: [
          ...digest.bullets,
          `区间金价复盘：$${pStart.toFixed(1)} → $${pEnd.toFixed(1)}（${retPct >= 0 ? '+' : ''}${retPct}%）；期初 ${sorted[0].date} 判「${startDirZh}」，${verdictTxt}`,
        ],
      };
    }
  }

  const paperLines = buildDigestPaperEquityLines(reports, priceRepo, Math.min(days, 90));
  digest = {
    ...digest,
    bullets: [...digest.bullets, ...paperLines],
  };

  if (json) {
    console.log(JSON.stringify(digest, null, 2));
    return;
  }

  console.log(formatDigestConsole(digest));

  if (md) {
    const docsDir = 'docs';
    if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
    const date = new Date().toISOString().slice(0, 10);
    const filename = `${docsDir}/goldrush-digest-${date}.md`;
    const latest = `${docsDir}/goldrush-digest-latest.md`;
    const content = formatDigestMarkdown(digest);
    fs.writeFileSync(filename, content, 'utf-8');
    fs.writeFileSync(latest, content, 'utf-8');
    console.log(`  📝 摘要已写入 ${filename}`);
    console.log(`  📝 最新链结 ${latest}`);
  }
}
