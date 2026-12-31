import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { initializeTables } from '../src/db/index.js';
import {
  exportLedgers,
  hydrateLedgers,
  ledgerFilePaths,
  parseFlowLedgerRow,
  parseReportLedgerRow,
} from '../src/utils/report-ledger.js';

function makeDb(): Database.Database {
  const db = new Database(':memory:');
  initializeTables(db);
  return db;
}

function tmpDocsDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'goldrush-ledger-'));
}

function insertReport(
  db: Database.Database,
  id: number,
  date: string,
  score: number | null,
  reportJson: string,
): void {
  db.prepare(`
    INSERT INTO analysis_reports
      (id, date, horizon, report_json, overall_score, quant_score, mid_term_score, direction, created_at)
    VALUES (?, ?, '5d', ?, ?, NULL, NULL, 'bullish', ?)
  `).run(id, date, reportJson, score, `${date} 10:00:00`);
}

function insertFlow(db: Database.Database, date: string, pbocReserves: number | null): void {
  db.prepare(`
    INSERT INTO institutional_flows (date, cb_pboc_reserves)
    VALUES (?, ?)
  `).run(date, pbocReserves);
}

describe('数据账本 export → hydrate', () => {
  it('回灌到空库后报告与主力周度逐字段保真，且二次回灌不再插入', () => {
    const docsDir = tmpDocsDir();
    const source = makeDb();
    insertReport(source, 1, '2026-06-16', 61, '{"overall":{"score":61}}');
    insertReport(source, 2, '2026-06-17', 55, '{"overall":{"score":55}}');
    insertFlow(source, '2026-06-12', 2280.1);

    const exported = exportLedgers(source, docsDir);
    expect(exported.reports.rows).toBe(2);
    expect(exported.flows.rows).toBe(1);

    const target = makeDb();
    const hydrated = hydrateLedgers(target, docsDir);
    expect(hydrated.reports).toEqual({ inserted: 2, skipped: 0, invalid: 0, total: 2 });
    expect(hydrated.flows).toEqual({ inserted: 1, skipped: 0, invalid: 0, total: 1 });

    const reports = target.prepare(
      'SELECT id, date, overall_score, report_json FROM analysis_reports ORDER BY id ASC',
    ).all();
    expect(reports).toEqual([
      { id: 1, date: '2026-06-16', overall_score: 61, report_json: '{"overall":{"score":61}}' },
      { id: 2, date: '2026-06-17', overall_score: 55, report_json: '{"overall":{"score":55}}' },
    ]);
    const flow = target.prepare(
      'SELECT date, cb_pboc_reserves FROM institutional_flows',
    ).get();
    expect(flow).toEqual({ date: '2026-06-12', cb_pboc_reserves: 2280.1 });

    const again = hydrateLedgers(target, docsDir);
    expect(again.reports.inserted).toBe(0);
    expect(again.flows.inserted).toBe(0);
  });

  it('本机已有同 id 行时不被账本覆盖', () => {
    const docsDir = tmpDocsDir();
    const source = makeDb();
    insertReport(source, 1, '2026-06-16', 61, '{"v":"ledger"}');
    insertReport(source, 2, '2026-06-17', 55, '{"v":"ledger"}');
    exportLedgers(source, docsDir);

    const target = makeDb();
    insertReport(target, 1, '2026-06-16', 99, '{"v":"local"}');

    const hydrated = hydrateLedgers(target, docsDir);
    expect(hydrated.reports).toEqual({ inserted: 1, skipped: 1, invalid: 0, total: 2 });
    const kept = target.prepare(
      'SELECT overall_score, report_json FROM analysis_reports WHERE id = 1',
    ).get();
    expect(kept).toEqual({ overall_score: 99, report_json: '{"v":"local"}' });
  });

  it('主力周度按 date 主键去重，不覆盖本机更完整的一行', () => {
    const docsDir = tmpDocsDir();
    const source = makeDb();
    insertFlow(source, '2026-06-12', 2280.1);
    exportLedgers(source, docsDir);

    const target = makeDb();
    insertFlow(target, '2026-06-12', 9999);

    const hydrated = hydrateLedgers(target, docsDir);
    expect(hydrated.flows).toEqual({ inserted: 0, skipped: 1, invalid: 0, total: 1 });
    expect(target.prepare('SELECT cb_pboc_reserves FROM institutional_flows').get())
      .toEqual({ cb_pboc_reserves: 9999 });
  });

  it('账本行损坏时跳过该行，其余行正常回灌', () => {
    const docsDir = tmpDocsDir();
    const paths = ledgerFilePaths(docsDir);
    fs.mkdirSync(path.dirname(paths.reports), { recursive: true });
    fs.writeFileSync(paths.reports, [
      '{"id":1,"date":"2026-06-16","reportJson":"{}"}',
      'not-json-at-all',
      '{"id":"bad","reportJson":"{}"}',
      '{"id":2,"date":"2026-06-17","reportJson":""}',
      '',
    ].join('\n'), 'utf-8');

    const db = makeDb();
    const hydrated = hydrateLedgers(db, docsDir);
    expect(hydrated.reports).toEqual({ inserted: 1, skipped: 0, invalid: 2, total: 3 });
  });

  it('账本不存在时静默返回 0，导出结果稳定可 diff', () => {
    const docsDir = tmpDocsDir();
    const db = makeDb();
    expect(hydrateLedgers(db, docsDir).reports.inserted).toBe(0);

    insertReport(db, 1, '2026-06-16', 61, '{"a":1}');
    exportLedgers(db, docsDir);
    const first = fs.readFileSync(ledgerFilePaths(docsDir).reports, 'utf-8');
    exportLedgers(db, docsDir);
    const second = fs.readFileSync(ledgerFilePaths(docsDir).reports, 'utf-8');
    expect(second).toBe(first);
    expect(first.endsWith('\n')).toBe(true);
  });

  it('导出时同一日期只留最大 id，并从 meta 补上账本缺失日', () => {
    const docsDir = tmpDocsDir();
    const db = makeDb();
    insertReport(db, 1, '2026-06-16', 61, '{"v":"old"}');
    insertReport(db, 2, '2026-06-16', 70, '{"v":"new"}');
    fs.writeFileSync(path.join(docsDir, 'goldrush-analysis-2026-12-31.meta.json'), JSON.stringify({
      date: '2026-12-31',
      generatedAt: '2026-12-31T02:08:02.810Z',
      score: 44,
      direction: 'neutral',
      quantScore: 57,
      midTermScore: 41,
    }));
    const exported = exportLedgers(db, docsDir);
    expect(exported.reports.rows).toBe(2);
    const lines = fs.readFileSync(ledgerFilePaths(docsDir).reports, 'utf-8').trim().split('\n').map(l => JSON.parse(l));
    expect(lines.map((r: { date: string }) => r.date).sort()).toEqual(['2026-06-16', '2026-12-31']);
    expect(lines.find((r: { date: string }) => r.date === '2026-06-16').id).toBe(2);
    expect(lines.find((r: { date: string }) => r.date === '2026-12-31').id).toBeLessThan(0);
  });

  it('解析器拒绝缺 id / 空 reportJson / 非法日期的行', () => {
    expect(parseReportLedgerRow({ id: 0, reportJson: '{}' })).toBeNull();
    expect(parseReportLedgerRow({ id: 1, reportJson: '' })).toBeNull();
    expect(parseReportLedgerRow({ id: 1, reportJson: '{}' })).not.toBeNull();
    expect(parseFlowLedgerRow({ date: '2026-6-1' })).toBeNull();
    expect(parseFlowLedgerRow({ date: '2026-06-01' })).not.toBeNull();
  });
});
