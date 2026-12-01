import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { reconcileGoldPrices } from '../src/utils/market-reconcile.js';

describe('market-reconcile', () => {
  let tmp: string;
  let db: Database.Database;

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gr-reconcile-'));
    const jsonlDir = path.join(tmp, 'market-data');
    fs.mkdirSync(jsonlDir, { recursive: true });
    fs.writeFileSync(
      path.join(jsonlDir, 'gold-daily-5y.jsonl'),
      [
        JSON.stringify({ date: '2026-11-01', londonClose: 2650.0, source: 'yahoo_gc' }),
        JSON.stringify({ date: '2026-11-02', londonClose: 2655.0, source: 'yahoo_gc' }),
      ].join('\n'),
      'utf-8',
    );
    db = new Database(':memory:');
    db.exec(`CREATE TABLE gold_prices (
      date TEXT PRIMARY KEY,
      london_close REAL
    )`);
    db.prepare('INSERT INTO gold_prices (date, london_close) VALUES (?, ?)').run('2026-11-01', 2650);
    db.prepare('INSERT INTO gold_prices (date, london_close) VALUES (?, ?)').run('2026-11-02', 2675);
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('flags pct diff above threshold', () => {
    const rep = reconcileGoldPrices(db, tmp, { maxDiffPct: 0.5 });
    expect(rep.compared).toBe(2);
    expect(rep.ok).toBe(false);
    expect(rep.mismatches.some(m => m.date === '2026-11-02')).toBe(true);
  });
});