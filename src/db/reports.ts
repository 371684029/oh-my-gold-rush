// 分析报告存档 CRUD
import Database from 'better-sqlite3';
import type { Direction } from '../types/analysis.js';

export interface AnalysisReportRow {
  id: number;
  date: string;
  horizon: string;
  reportJson: string;
  overallScore: number;
  quantScore: number | null;
  /** 中期（1～3 个月）方向分；命中标签为 20 个交易日 */
  midTermScore: number | null;
  direction: Direction;
  createdAt: string;
}

export class ReportsRepo {
  constructor(private db: Database.Database) {}

  /**
   * 用富化后的最终报告覆盖已存的行。
   *
   * orchestrator 在 LLM 合成后就写库，而长期/中期展望、仓位、门禁覆盖等
   * 都是之后才补上的，导致 SQLite 里的 report_json 比 docs/*.md 少一截，
   * history / diff / calibrate 读到的是半成品。分析流程末尾调用本方法补齐。
   */
  updateFinal(id: number, patch: { reportJson: string; midTermScore?: number | null }): void {
    this.db.prepare(`
      UPDATE analysis_reports
      SET report_json = ?, mid_term_score = COALESCE(?, mid_term_score)
      WHERE id = ?
    `).run(patch.reportJson, patch.midTermScore ?? null, id);
  }

  /** 插入分析报告 */
  insert(report: Omit<AnalysisReportRow, 'id' | 'createdAt' | 'midTermScore'> & { midTermScore?: number | null }): number {
    const result = this.db.prepare(`
      INSERT INTO analysis_reports (date, horizon, report_json, overall_score, quant_score, mid_term_score, direction)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      report.date, report.horizon, report.reportJson, report.overallScore,
      report.quantScore ?? null, report.midTermScore ?? null, report.direction,
    );
    return Number(result.lastInsertRowid);
  }

  /** 获取最近 N 天的报告 */
  getRecent(days: number): AnalysisReportRow[] {
    const rows = this.db.prepare(`
      SELECT * FROM analysis_reports
      WHERE date >= date('now', '-' || ? || ' days')
      ORDER BY date DESC, id DESC
    `).all(days) as Record<string, unknown>[];
    const seen = new Set<string>();
    const deduped: AnalysisReportRow[] = [];
    for (const row of rows.map(mapRow)) {
      if (seen.has(row.date)) continue;
      seen.add(row.date);
      deduped.push(row);
    }
    return deduped;
  }

  /**
   * 获取指定评分区间的报告。
   * 区间为左闭右开 [min, max)；当 max 为 100（最高区间）时右端取闭区间，
   * 使满分 100 的报告也能被纳入，与校准分桶逻辑保持一致。
   */
  getByScoreRange(minScore: number, maxScore: number, days?: number): AnalysisReportRow[] {
    const upperOp = maxScore >= 100 ? '<=' : '<';
    if (days) {
      const rows = this.db.prepare(`
        SELECT * FROM analysis_reports
        WHERE overall_score >= ? AND overall_score ${upperOp} ?
        AND date >= date('now', '-' || ? || ' days')
        ORDER BY date ASC
      `).all(minScore, maxScore, days) as Record<string, unknown>[];
      return dedupeReportsByDate(rows.map(mapRow));
    }
    const rows = this.db.prepare(`
      SELECT * FROM analysis_reports
      WHERE overall_score >= ? AND overall_score ${upperOp} ?
      ORDER BY date ASC
    `).all(minScore, maxScore) as Record<string, unknown>[];
    return dedupeReportsByDate(rows.map(mapRow));
  }

  /** 获取指定日期的报告 */
  getByDate(date: string): AnalysisReportRow | undefined {
    const row = this.db.prepare(`SELECT * FROM analysis_reports WHERE date = ? ORDER BY id DESC LIMIT 1`).get(date) as Record<string, unknown> | undefined;
    return row ? mapRow(row) : undefined;
  }

  /** 获取总报告数 */
  count(): number {
    const row = this.db.prepare(`SELECT COUNT(*) as cnt FROM analysis_reports`).get() as { cnt: number };
    return row.cnt;
  }
}

/** 同一日期只保留 id 最大的一行，避免账本补行和正式报告被校准重复计数。 */
function dedupeReportsByDate(rows: AnalysisReportRow[]): AnalysisReportRow[] {
  const byDate = new Map<string, AnalysisReportRow>();
  for (const row of rows) {
    const prev = byDate.get(row.date);
    if (!prev || row.id > prev.id) byDate.set(row.date, row);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
}

function mapRow(row: Record<string, unknown>): AnalysisReportRow {
  return {
    id: row.id as number,
    date: row.date as string,
    horizon: row.horizon as string,
    reportJson: row.report_json as string,
    overallScore: row.overall_score as number,
    quantScore: row.quant_score as number | null,
    midTermScore: (row.mid_term_score ?? null) as number | null,
    direction: row.direction as Direction,
    createdAt: row.created_at as string,
  };
}
