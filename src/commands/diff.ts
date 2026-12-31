// goldrush diff — 对比两日分析报告

import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db/index.js';
import { ReportsRepo } from '../db/reports.js';
import { diffReports, formatReportDiffConsole } from '../utils/report-diff.js';
import { isCompleteAnalysisReport, parseReportJson } from '../utils/smart-analysis.js';
import type { GoldAnalysisReport } from '../types/analysis.js';

function loadReportByDate(date: string): { report: GoldAnalysisReport | null; incomplete: boolean } {
  const db = getDb();
  const row = new ReportsRepo(db).getByDate(date);
  if (row) {
    const parsed = parseReportJson(row.reportJson);
    if (isCompleteAnalysisReport(parsed)) return { report: parsed, incomplete: false };
    return { report: null, incomplete: parsed != null };
  }

  const jsonPath = path.resolve(process.cwd(), `goldrush-analysis-${date}.json`);
  if (fs.existsSync(jsonPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as GoldAnalysisReport | { report: GoldAnalysisReport };
      const candidate = 'report' in raw && raw.report ? raw.report : raw as GoldAnalysisReport;
      if (isCompleteAnalysisReport(candidate)) return { report: candidate, incomplete: false };
      return { report: null, incomplete: candidate != null };
    } catch {
      return { report: null, incomplete: false };
    }
  }

  return { report: null, incomplete: false };
}

export function diffCommand(dateA: string, dateB: string, json: boolean): void {
  const loadedA = loadReportByDate(dateA);
  const loadedB = loadReportByDate(dateB);

  if (!loadedA.report) {
    console.error(loadedA.incomplete
      ? `❌ ${dateA} 只有账本摘要，缺少完整研判，无法对比。请重跑 analysis --md`
      : `❌ 未找到 ${dateA} 的报告（请先运行 analysis 或检查 SQLite）`);
    process.exit(1);
  }
  if (!loadedB.report) {
    console.error(loadedB.incomplete
      ? `❌ ${dateB} 只有账本摘要，缺少完整研判，无法对比。请重跑 analysis --md`
      : `❌ 未找到 ${dateB} 的报告（请先运行 analysis 或检查 SQLite）`);
    process.exit(1);
  }

  const diff = diffReports(dateA, dateB, loadedA.report, loadedB.report);

  if (json) {
    console.log(JSON.stringify(diff, null, 2));
  } else {
    console.log(formatReportDiffConsole(diff));
  }
}
