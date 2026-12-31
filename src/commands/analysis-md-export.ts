// v2.9 E3 — analysis --md / meta sidecar 写出（单一出口）

import fs from 'node:fs';
import { atomicWriteFile } from '../utils/atomic-write.js';
import type { Database } from 'better-sqlite3';
import { formatReportMarkdown } from '../utils/report-md.js';
import { buildReportMeta, saveReportMeta } from '../utils/report-meta.js';
import { attachProbPath } from '../utils/prob-path-attach.js';
import type { Horizon } from '../types/config.js';
import type { GoldAnalysisReport } from '../types/analysis.js';
import type { DataQualityGate } from '../utils/data-quality-gate.js';
import type { DualScoreVerdict } from '../utils/dual-score.js';
import type { PositionRecommendation } from '../utils/position-recommend.js';
import type { ReliabilityCard } from '../utils/reliability-card.js';
import type { SnippetPriceAuditResult } from '../utils/snippet-price-audit.js';
import {
  comparePathForecastP50,
  probPathEndP50,
} from '../utils/forecast-path-alignment.js';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export interface AnalysisMdExportInput {
  report: GoldAnalysisReport;
  horizon: Horizon;
  db: Database;
  dataQualityGate: DataQualityGate;
  dualVerdict?: DualScoreVerdict | null;
  positionRec?: PositionRecommendation | null;
  reliabilityCard?: ReliabilityCard | null;
  reportExtras?: Record<string, unknown>;
  docsDir?: string;
  snippetAudit?: SnippetPriceAuditResult | null;
  llmStatus?: 'ok' | 'partial_timeout' | 'quant_fallback' | null;
  timedOutDimensions?: number | null;
}

function resolvePathForecastMismatch(docsDir: string, asOf: string, attached: ReturnType<typeof attachProbPath>): boolean {
  if (!attached?.meta) return false;
  try {
    const forecastData = require(path.resolve(process.cwd(), 'web/forecast-data.cjs'));
    const forecastEngine = require(path.resolve(process.cwd(), 'web/forecast-engine.cjs'));
    const records = forecastData.loadDailyForecastDataset(path.resolve(process.cwd(), docsDir));
    const monthly = forecastData.loadMonthlyForecastDataset(path.resolve(process.cwd(), docsDir));
    const fc = forecastEngine.buildDailyGoldForecast(records, asOf, monthly);
    const forecastP50 = fc?.horizons?.['5']?.summary?.endP50Pct as number | undefined;
    const pathP50 = probPathEndP50(attached.meta, 5);
  return comparePathForecastP50(pathP50, forecastP50 ?? null).mismatch;
  } catch {
    return false;
  }
}

export function saveAnalysisMarkdownBundle(input: AnalysisMdExportInput): {
  mdPath: string;
  metaPath: string;
  probPathNote: string | null;
} {
  const docsDir = input.docsDir ?? 'docs';
  if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
  const day = input.report.timestamp.slice(0, 10);
  const filename = `${docsDir}/goldrush-analysis-${day}.md`;
  const attached = attachProbPath({
    db: input.db,
    asOf: day,
    score: input.report.overall.score,
    docsDir,
    dataQualityGate: input.dataQualityGate,
  });
  const mdContent = formatReportMarkdown(input.report, input.horizon, {
    ...(input.reportExtras ?? {}),
    dataQualityGate: input.dataQualityGate,
    dualVerdict: input.dualVerdict ?? undefined,
    probPath: attached?.meta ?? null,
    probPathSvgs: attached ? { svg5: attached.svg5, svg20: attached.svg20 } : undefined,
    llmStatus: input.llmStatus ?? undefined,
    timedOutDimensions: input.timedOutDimensions ?? undefined,
  });
  atomicWriteFile(filename, mdContent);
  const snippetAudit = input.snippetAudit
    ? { allMatched: input.snippetAudit.allMatched, warnings: input.snippetAudit.warnings }
    : null;
  const pathForecastMismatch = resolvePathForecastMismatch(docsDir, day, attached);
  const meta = buildReportMeta({
    report: input.report,
    dualVerdict: input.dualVerdict ?? undefined,
    dataQualityGate: input.dataQualityGate,
    positionRec: input.positionRec,
    reliabilityCard: input.reliabilityCard,
    probPath: attached?.meta ?? null,
    snippetAudit,
    pathForecastMismatch,
    llmStatus: input.llmStatus ?? null,
    timedOutDimensions: input.timedOutDimensions ?? null,
  });
  const metaPath = saveReportMeta(filename, meta);
  const probPathNote = attached?.meta
    ? `n=${attached.meta.sampleSize} (${attached.meta.degraded})`
    : null;
  return { mdPath: filename, metaPath, probPathNote };
}