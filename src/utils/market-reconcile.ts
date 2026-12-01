// v3.0 D4 — SQLite gold_prices 与 docs/market-data/gold-daily-5y.jsonl 伦敦收盘价对账

import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';

export const DEFAULT_RECONCILE_MAX_DIFF_PCT = 0.5;

export interface ReconcileMismatch {
  date: string;
  dbLondon: number;
  jsonlLondon: number;
  diffPct: number;
  jsonlSource?: string | null;
  basisAdjusted?: boolean;
}

export interface ReconcileReport {
  compared: number;
  mismatchCount: number;
  maxDiffPct: number | null;
  mismatches: ReconcileMismatch[];
  ok: boolean;
}

function parseJsonlLondonByDate(jsonlPath: string): Map<string, { london: number; source?: string; basisAdjusted?: boolean }> {
  const map = new Map<string, { london: number; source?: string; basisAdjusted?: boolean }>();
  if (!fs.existsSync(jsonlPath)) return map;
  const text = fs.readFileSync(jsonlPath, 'utf-8');
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      const row = JSON.parse(t) as {
        date?: string;
        londonClose?: number;
        source?: string;
        basisAdjusted?: boolean;
      };
      if (!row.date || row.londonClose == null || !Number.isFinite(row.londonClose) || row.londonClose <= 0) {
        continue;
      }
      map.set(row.date, {
        london: row.londonClose,
        source: row.source ?? undefined,
        basisAdjusted: Boolean(row.basisAdjusted),
      });
    } catch {
      /* skip bad line */
    }
  }
  return map;
}

/** 对重叠交易日比较 DB london_close 与 jsonl londonClose */
export function reconcileGoldPrices(
  db: Database.Database,
  docsDir: string,
  opts: { maxDiffPct?: number } = {},
): ReconcileReport {
  const maxDiffPct = opts.maxDiffPct ?? DEFAULT_RECONCILE_MAX_DIFF_PCT;
  const jsonlPath = path.join(docsDir, 'market-data', 'gold-daily-5y.jsonl');
  const jsonl = parseJsonlLondonByDate(jsonlPath);

  const rows = db.prepare(
    `SELECT date, london_close AS londonClose FROM gold_prices WHERE london_close IS NOT NULL AND london_close > 0 ORDER BY date`,
  ).all() as Array<{ date: string; londonClose: number }>;

  const mismatches: ReconcileMismatch[] = [];
  let compared = 0;
  let worst: number | null = null;

  for (const row of rows) {
    const j = jsonl.get(row.date);
    if (!j) continue;
    compared++;
    const diffPct = Math.abs((row.londonClose - j.london) / j.london) * 100;
    if (worst == null || diffPct > worst) worst = diffPct;
    if (diffPct > maxDiffPct && !j.basisAdjusted) {
      mismatches.push({
        date: row.date,
        dbLondon: row.londonClose,
        jsonlLondon: j.london,
        diffPct: Math.round(diffPct * 100) / 100,
        jsonlSource: j.source ?? null,
        basisAdjusted: j.basisAdjusted,
      });
    }
  }

  return {
    compared,
    mismatchCount: mismatches.length,
    maxDiffPct: worst != null ? Math.round(worst * 100) / 100 : null,
    mismatches,
    ok: mismatches.length === 0,
  };
}