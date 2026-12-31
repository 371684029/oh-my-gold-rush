import { describe, it, expect } from 'vitest';
import Database from 'better-sqlite3';
import { initializeTables } from '../src/db/index.js';
import { ReportsRepo } from '../src/db/reports.js';
import { isCompleteAnalysisReport, parseReportJson } from '../src/utils/smart-analysis.js';
import type { GoldAnalysisReport } from '../src/types/analysis.js';

function completeReport(): GoldAnalysisReport {
  return {
    timestamp: '2026-12-30T00:00:00.000Z',
    marketData: {} as GoldAnalysisReport['marketData'],
    dataQuality: { overallConfidence: 80, warnings: [] },
    technical: { score: 50 } as GoldAnalysisReport['technical'],
    fundamental: { score: 50 } as GoldAnalysisReport['fundamental'],
    sentiment: { score: 50 } as GoldAnalysisReport['sentiment'],
    fund: {} as GoldAnalysisReport['fund'],
    rebuttal: { bearScore: 40 } as GoldAnalysisReport['rebuttal'],
    tailRisks: [],
    overall: { score: 44 } as GoldAnalysisReport['overall'],
  };
}

describe('账本补行不能当成完整日报', () => {
  it('只有分数的 meta 补行判定为不完整', () => {
    const stub = parseReportJson(JSON.stringify({
      ledgerSource: 'meta-backfill',
      overall: { score: 44, quantScore: 57, direction: 'neutral' },
    }));
    expect(stub).not.toBeNull();
    expect(isCompleteAnalysisReport(stub)).toBe(false);
    expect(isCompleteAnalysisReport(completeReport())).toBe(true);
  });
});

describe('评分区间按日期去重', () => {
  it('同一天的补行和正式报告只保留更大的 id', () => {
    const db = new Database(':memory:');
    initializeTables(db);
    const repo = new ReportsRepo(db);
    db.prepare(`
      INSERT INTO analysis_reports (id, date, horizon, report_json, overall_score, direction)
      VALUES (-20261231, '2026-12-31', 'all', '{"overall":{"score":44}}', 44, 'neutral')
    `).run();
    repo.insert({
      date: '2026-12-31',
      horizon: 'all',
      reportJson: JSON.stringify(completeReport()),
      overallScore: 44,
      quantScore: null,
      direction: 'neutral',
    });

    const rows = repo.getByScoreRange(40, 50);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBeGreaterThan(0);
    expect(rows[0]?.date).toBe('2026-12-31');
  });
});
