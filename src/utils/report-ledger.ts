// v3.1 F1 —— 数据账本：把只存在于本机 SQLite 的两张表导出为 Git 纯文本快照，
// 新机器 / 清库后由 hydrate 回灌，calibrate / diff / dashboard 才不会一律显示「样本不足」。
//
//   docs/market-data/analysis-reports.jsonl    每日评分/方向/量化分/中期分 + report_json
//   docs/market-data/institutional-flows.jsonl  CFTC / GLD / 央行周度
//
// 为什么不用 .db 二进制：WAL 模式每次分析都变，git 无法 diff，`git pull --rebase` 经常冲突。
// 账本按行追加：analysis-reports 按 id 升序，institutional-flows 按 date 升序。
//
// 回灌一律 INSERT OR IGNORE：永不覆盖本机已有（可能更新）的行。
// reports 去重键是 id —— 只有本机 analysis 会写 id，AUTOINCREMENT 天然单调；
// 本机若已有同 id 行，说明账本只是它的副本，跳过即可。

import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';

export const LEDGER_SCHEMA_VERSION = 1;
export const REPORTS_LEDGER_FILENAME = 'analysis-reports.jsonl';
export const FLOWS_LEDGER_FILENAME = 'institutional-flows.jsonl';

export interface ReportLedgerRow {
  schemaVersion: number;
  id: number;
  date: string | null;
  horizon: string | null;
  overallScore: number | null;
  quantScore: number | null;
  midTermScore: number | null;
  direction: string | null;
  createdAt: string | null;
  reportJson: string;
}

export interface FlowLedgerRow {
  schemaVersion: number;
  date: string;
  cftcNcLong: number | null;
  cftcNcShort: number | null;
  cftcNcNet: number | null;
  cftcNcChange: number | null;
  cftcCommNet: number | null;
  cftcOpenInterest: number | null;
  cftcReportDate: string | null;
  gldHoldingsTons: number | null;
  gldHoldingsChange: number | null;
  gldAumMillion: number | null;
  iauHoldingsTons: number | null;
  cnEtf518880Shares: number | null;
  cnEtf518880Flow: number | null;
  cnEtf159934Shares: number | null;
  cnEtf159934Flow: number | null;
  cbPbocReserves: number | null;
  cbPbocChange: number | null;
  comexVolume: number | null;
  createdAt: string | null;
}

export interface LedgerTableStats {
  inserted: number;
  skipped: number;
  /** JSON 可解析但字段不合法（缺 id / 空 reportJson / 非法日期）的行数 */
  invalid: number;
  total: number;
}

export interface LedgerHydrateResult {
  reports: LedgerTableStats;
  flows: LedgerTableStats;
}

export interface LedgerExportResult {
  reports: { rows: number; filePath: string };
  flows: { rows: number; filePath: string };
}

export function defaultDocsDir(): string {
  return path.resolve(process.cwd(), 'docs');
}

export function ledgerFilePaths(docsDir: string = defaultDocsDir()): { reports: string; flows: string } {
  const dir = path.join(docsDir, 'market-data');
  return {
    reports: path.join(dir, REPORTS_LEDGER_FILENAME),
    flows: path.join(dir, FLOWS_LEDGER_FILENAME),
  };
}

function atomicWriteFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, content, 'utf-8');
  fs.renameSync(tmp, filePath);
}

function numOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function parseLedgerLines(filePath: string): unknown[] {
  if (!fs.existsSync(filePath)) return [];
  const rows: unknown[] = [];
  for (const line of fs.readFileSync(filePath, 'utf-8').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      rows.push(JSON.parse(trimmed));
    } catch { /* 单行损坏不影响其余行 */ }
  }
  return rows;
}

/** 校验并规范化一条 analysis-reports 账本行；非法行返回 null。 */
export function parseReportLedgerRow(raw: unknown): ReportLedgerRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'number' || !Number.isInteger(r.id) || r.id === 0) return null;
  if (typeof r.reportJson !== 'string' || r.reportJson.length === 0) return null;
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    id: r.id,
    date: strOrNull(r.date),
    horizon: strOrNull(r.horizon),
    overallScore: numOrNull(r.overallScore),
    quantScore: numOrNull(r.quantScore),
    midTermScore: numOrNull(r.midTermScore),
    direction: strOrNull(r.direction),
    createdAt: strOrNull(r.createdAt),
    reportJson: r.reportJson,
  };
}

/** 校验并规范化一条 institutional-flows 账本行；非法行返回 null。 */
export function parseFlowLedgerRow(raw: unknown): FlowLedgerRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const date = strOrNull(r.date);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    schemaVersion: LEDGER_SCHEMA_VERSION,
    date,
    cftcNcLong: numOrNull(r.cftcNcLong),
    cftcNcShort: numOrNull(r.cftcNcShort),
    cftcNcNet: numOrNull(r.cftcNcNet),
    cftcNcChange: numOrNull(r.cftcNcChange),
    cftcCommNet: numOrNull(r.cftcCommNet),
    cftcOpenInterest: numOrNull(r.cftcOpenInterest),
    cftcReportDate: strOrNull(r.cftcReportDate),
    gldHoldingsTons: numOrNull(r.gldHoldingsTons),
    gldHoldingsChange: numOrNull(r.gldHoldingsChange),
    gldAumMillion: numOrNull(r.gldAumMillion),
    iauHoldingsTons: numOrNull(r.iauHoldingsTons),
    cnEtf518880Shares: numOrNull(r.cnEtf518880Shares),
    cnEtf518880Flow: numOrNull(r.cnEtf518880Flow),
    cnEtf159934Shares: numOrNull(r.cnEtf159934Shares),
    cnEtf159934Flow: numOrNull(r.cnEtf159934Flow),
    cbPbocReserves: numOrNull(r.cbPbocReserves),
    cbPbocChange: numOrNull(r.cbPbocChange),
    comexVolume: numOrNull(r.comexVolume),
    createdAt: strOrNull(r.createdAt),
  };
}

export function serializeReportLedger(rows: readonly ReportLedgerRow[]): string {
  return rows.length === 0 ? '' : `${rows.map(r => JSON.stringify(r)).join('\n')}\n`;
}

export function serializeFlowLedger(rows: readonly FlowLedgerRow[]): string {
  return rows.length === 0 ? '' : `${rows.map(r => JSON.stringify(r)).join('\n')}\n`;
}

function hydrateReports(db: Database.Database, docsDir: string): LedgerTableStats {
  const rawRows = parseLedgerLines(ledgerFilePaths(docsDir).reports);
  const rows = rawRows
    .map(parseReportLedgerRow)
    .filter((r): r is ReportLedgerRow => r !== null);
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO analysis_reports
      (id, date, horizon, report_json, overall_score, quant_score, mid_term_score, direction, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let inserted = 0;
  const run = db.transaction(() => {
    for (const r of rows) {
      const info = stmt.run(
        r.id, r.date, r.horizon, r.reportJson,
        r.overallScore, r.quantScore, r.midTermScore, r.direction, r.createdAt,
      );
      inserted += info.changes;
    }
  });
  run();
  return { inserted, skipped: rows.length - inserted, invalid: rawRows.length - rows.length, total: rawRows.length };
}

function hydrateFlows(db: Database.Database, docsDir: string): LedgerTableStats {
  const rawRows = parseLedgerLines(ledgerFilePaths(docsDir).flows);
  const rows = rawRows
    .map(parseFlowLedgerRow)
    .filter((r): r is FlowLedgerRow => r !== null);
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO institutional_flows
      (date, cftc_nc_long, cftc_nc_short, cftc_nc_net, cftc_nc_change,
       cftc_comm_net, cftc_open_interest, cftc_report_date,
       gld_holdings_tons, gld_holdings_change, gld_aum_million, iau_holdings_tons,
       cn_etf_518880_shares, cn_etf_518880_flow, cn_etf_159934_shares, cn_etf_159934_flow,
       cb_pboc_reserves, cb_pboc_change, comex_volume, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  let inserted = 0;
  const run = db.transaction(() => {
    for (const r of rows) {
      const info = stmt.run(
        r.date, r.cftcNcLong, r.cftcNcShort, r.cftcNcNet, r.cftcNcChange,
        r.cftcCommNet, r.cftcOpenInterest, r.cftcReportDate,
        r.gldHoldingsTons, r.gldHoldingsChange, r.gldAumMillion, r.iauHoldingsTons,
        r.cnEtf518880Shares, r.cnEtf518880Flow, r.cnEtf159934Shares, r.cnEtf159934Flow,
        r.cbPbocReserves, r.cbPbocChange, r.comexVolume, r.createdAt,
      );
      inserted += info.changes;
    }
  });
  run();
  return { inserted, skipped: rows.length - inserted, invalid: rawRows.length - rows.length, total: rawRows.length };
}

/** 把 Git 账本回灌进 SQLite（只补缺失行，不覆盖本机已有数据）。账本不存在时静默返回 0。 */
export function hydrateLedgers(
  db: Database.Database,
  docsDir: string = defaultDocsDir(),
): LedgerHydrateResult {
  return {
    reports: hydrateReports(db, docsDir),
    flows: hydrateFlows(db, docsDir),
  };
}

function readReportRows(db: Database.Database): ReportLedgerRow[] {
  const raw = db.prepare(`
    SELECT id, date, horizon, report_json AS reportJson, overall_score AS overallScore,
           quant_score AS quantScore, mid_term_score AS midTermScore, direction, created_at AS createdAt
    FROM analysis_reports
    ORDER BY id ASC
  `).all() as unknown[];
  const rows = raw
    .map(parseReportLedgerRow)
    .filter((r): r is ReportLedgerRow => r !== null);
  const byDate = new Map<string, ReportLedgerRow>();
  const undated: ReportLedgerRow[] = [];
  for (const row of rows) {
    if (!row.date) {
      undated.push(row);
      continue;
    }
    const prev = byDate.get(row.date);
    if (!prev || row.id > prev.id) byDate.set(row.date, row);
  }
  return [...undated, ...byDate.values()].sort((a, b) => a.id - b.id);
}

/** 稳定的负 id，避免和本机 AUTOINCREMENT 正 id 抢 getByDate。 */
export function syntheticReportId(date: string): number {
  return -Number(date.replace(/-/g, ''));
}

function backfillMissingReportRows(docsDir: string, existing: ReportLedgerRow[]): ReportLedgerRow[] {
  const have = new Set(existing.map(r => r.date).filter((d): d is string => Boolean(d)));
  if (!fs.existsSync(docsDir)) return [];
  const extra: ReportLedgerRow[] = [];
  for (const name of fs.readdirSync(docsDir)) {
    const m = /^goldrush-analysis-(\d{4}-\d{2}-\d{2})\.meta\.json$/.exec(name);
    if (!m) continue;
    const date = m[1]!;
    if (have.has(date)) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(docsDir, name), 'utf-8')) as {
        date?: string;
        generatedAt?: string;
        score?: number;
        direction?: string;
        quantScore?: number | null;
        midTermScore?: number | null;
      };
      if (meta.date && meta.date !== date) continue;
      const score = typeof meta.score === 'number' && Number.isFinite(meta.score) ? meta.score : null;
      const reportJson = JSON.stringify({
        timestamp: meta.generatedAt ?? `${date}T00:00:00.000Z`,
        ledgerSource: 'meta-backfill',
        overall: {
          score,
          quantScore: meta.quantScore ?? null,
          direction: meta.direction ?? null,
        },
        midTermOutlook: meta.midTermScore != null ? { score: meta.midTermScore } : undefined,
      });
      extra.push({
        schemaVersion: LEDGER_SCHEMA_VERSION,
        id: syntheticReportId(date),
        date,
        horizon: 'all',
        overallScore: score,
        quantScore: typeof meta.quantScore === 'number' ? meta.quantScore : null,
        midTermScore: typeof meta.midTermScore === 'number' ? meta.midTermScore : null,
        direction: typeof meta.direction === 'string' ? meta.direction : null,
        createdAt: meta.generatedAt ?? null,
        reportJson,
      });
      have.add(date);
    } catch {
      /* 单份 meta 损坏不影响其余日期 */
    }
  }
  return extra;
}

function readFlowRows(db: Database.Database): FlowLedgerRow[] {
  const raw = db.prepare(`
    SELECT date, cftc_nc_long AS cftcNcLong, cftc_nc_short AS cftcNcShort,
           cftc_nc_net AS cftcNcNet, cftc_nc_change AS cftcNcChange,
           cftc_comm_net AS cftcCommNet, cftc_open_interest AS cftcOpenInterest,
           cftc_report_date AS cftcReportDate, gld_holdings_tons AS gldHoldingsTons,
           gld_holdings_change AS gldHoldingsChange, gld_aum_million AS gldAumMillion,
           iau_holdings_tons AS iauHoldingsTons,
           cn_etf_518880_shares AS cnEtf518880Shares, cn_etf_518880_flow AS cnEtf518880Flow,
           cn_etf_159934_shares AS cnEtf159934Shares, cn_etf_159934_flow AS cnEtf159934Flow,
           cb_pboc_reserves AS cbPbocReserves, cb_pboc_change AS cbPbocChange,
           comex_volume AS comexVolume, created_at AS createdAt
    FROM institutional_flows
    ORDER BY date ASC
  `).all() as unknown[];
  return raw
    .map(parseFlowLedgerRow)
    .filter((r): r is FlowLedgerRow => r !== null);
}

/** 把 SQLite 两张表整体导出为 Git 账本（原子写，内容稳定可 diff）。 */
export function exportLedgers(
  db: Database.Database,
  docsDir: string = defaultDocsDir(),
): LedgerExportResult {
  const paths = ledgerFilePaths(docsDir);
  const reportRows = [...readReportRows(db), ...backfillMissingReportRows(docsDir, readReportRows(db))]
    .sort((a, b) => a.id - b.id);
  const flowRows = readFlowRows(db);
  atomicWriteFile(paths.reports, serializeReportLedger(reportRows));
  atomicWriteFile(paths.flows, serializeFlowLedger(flowRows));
  return {
    reports: { rows: reportRows.length, filePath: paths.reports },
    flows: { rows: flowRows.length, filePath: paths.flows },
  };
}
