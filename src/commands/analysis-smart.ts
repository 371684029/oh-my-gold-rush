// v2.9 E3 — Smart 平稳日复用路径

import { getDb } from '../db/index.js';
import { ReportsRepo } from '../db/reports.js';
import { GoldPricesRepo } from '../db/gold-prices.js';
import { forwardFillCloses, latestDeviationFromMA, pickMacroSeries } from '../utils/price-series.js';
import { detectMacroRegime } from '../utils/macro-regime.js';
import { buildSmartReport, parseReportJson } from '../utils/smart-analysis.js';
import { buildScoreBreakdown } from '../utils/score-breakdown.js';
import { buildJudgeVerdict } from '../utils/judge-verdict.js';
import { evaluateDataQualityGate } from '../utils/data-quality-gate.js';
import { checkConsistency } from '../utils/plain-advice.js';
import { evaluateDualScore, alignDualOverrideWithPosition } from '../utils/dual-score.js';
import { buildMidTermOutlook } from '../utils/mid-term-outlook.js';
import { recommendPosition, extractPreviousTargetPct, formatPositionConsole } from '../utils/position-recommend.js';
import {
  buildPredictionTrackStats,
  savePredictionTrackJson,
  formatPredictionTrackConsole,
  type PredictionTrackStats,
} from '../utils/prediction-track.js';
import { buildDayDelta, formatDayDeltaConsole } from '../utils/day-delta.js';
import { buildReliabilityCard, formatReliabilityConsole } from '../utils/reliability-card.js';
import { buildEventGoldTransmission, formatTransmissionConsole } from '../utils/event-transmission.js';
import { loadPreviousReflect } from './reflect.js';
import { buildReadingChecklist, formatReadingChecklistConsole } from '../utils/reading-checklist.js';
import { buildRunManifest, wrapAnalysisOutputV1 } from '../utils/run-manifest.js';
import { formatReportMarkdown } from '../utils/report-md.js';
import { buildReportMeta, saveReportMeta } from '../utils/report-meta.js';
import { attachProbPath } from '../utils/prob-path-attach.js';
import { todayDate } from '../utils/time.js';
import type { Horizon } from '../types/config.js';
import type { GoldAnalysisReport } from '../types/analysis.js';
import { applyNonActionableOverlay, applyDualHoldOverlay } from './analysis-overlays.js';
import { printReport } from './analysis-console.js';

export async function runSmartAnalysis(
  options: {
    horizon: Horizon;
    json: boolean;
    jsonLegacy: boolean;
    save: boolean;
    md: boolean;
    detail: boolean;
  },
  gate: import('../utils/analysis-gate.js').AnalysisGateResult,
  priceRepo: GoldPricesRepo,
  startedAt: string,
): Promise<number | null> {
  const db = getDb();
  const reportsRepo = new ReportsRepo(db);
  const today = todayDate();
  const prevRow = reportsRepo.getRecent(14).find(r => r.date < today);
  if (!prevRow) return null;

  const previous = parseReportJson(prevRow.reportJson);
  if (!previous) return null;

  let goldDeviation: number | null = null;
  try {
    goldDeviation = latestDeviationFromMA(forwardFillCloses(priceRepo.getRecent(60)), 20);
  } catch { /* ignore */ }

  const macroRegime = detectMacroRegime(previous.marketData, goldDeviation);
  const report = buildSmartReport(previous, macroRegime, gate, prevRow.date);
  report.macroRegime = macroRegime;

  const scoreBreakdown = buildScoreBreakdown(
    report.technical,
    report.fundamental,
    report.sentiment,
    report.rebuttal,
  );
  const judgeVerdict = buildJudgeVerdict(
    report.technical,
    report.fundamental,
    report.sentiment,
    report.rebuttal,
    scoreBreakdown,
  );

  // Smart 也补齐：门禁 / 双分 / 一致性 / 仓位 / 可信度 / 预测对错（零 LLM，本地规则）
  const conf = report.dataQuality?.overallConfidence ?? 70;
  const dataQualityGate = evaluateDataQualityGate({
    marketData: report.marketData,
    overallConfidence: conf,
    warnings: report.dataQuality?.warnings ?? [],
  });
  const dimConsistency = checkConsistency([
    { name: '技术面', score: report.technical.score },
    { name: '基本面', score: report.fundamental.score },
    { name: '情绪面', score: report.sentiment.score },
    {
      name: '基金面',
      score: report.fund?.valuation?.level === 'low' ? 70
        : report.fund?.valuation?.level === 'high' ? 25 : 50,
    },
  ]);
  const dualVerdict = evaluateDualScore(
    report.overall.score,
    report.overall.quantScore,
    {
      consistencyWeak: dimConsistency.level === 'weak',
      dataActionable: dataQualityGate.actionable,
    },
  );
  if (!dataQualityGate.actionable) {
    applyNonActionableOverlay(report, dataQualityGate);
  }

  // 中期档纯本地慢变量，Smart 路径同样可以算，不必等完整 LLM 分析
  const smartHistory = priceRepo.getRecent(800);
  report.midTermOutlook = buildMidTermOutlook({
    closes: forwardFillCloses(smartHistory),
    dxy: pickMacroSeries(smartHistory, r => r.dollarIndex).values,
    tips: pickMacroSeries(smartHistory, r => r.tipsYield).values,
    previous: previous.midTermOutlook ?? null,
  });

  const primaryHorizon = report.longTermOutlook?.horizons?.find(h => h.years === 3)
    ?? report.longTermOutlook?.horizons?.[0];
  const closesForRisk = forwardFillCloses(priceRepo.getRecent(120));
  const previousTargetPct = extractPreviousTargetPct(previous)
    ?? (typeof previous.overall?.positionTargetPct === 'number' ? previous.overall.positionTargetPct : null);
  const positionRec = recommendPosition({
    llmScore: report.overall.score,
    quantScore: report.overall.quantScore ?? null,
    dataActionable: dataQualityGate.actionable,
    dualPolicy: dualVerdict.actionPolicy,
    flowScore: null,
    longTermStance: primaryHorizon?.allocationStance ?? null,
    consistencyLevel: dimConsistency.level,
    direction: report.overall.direction,
    closes: closesForRisk,
    previousTargetPct,
  });
  report.overall.positionTargetPct = positionRec.targetPct;
  if (dataQualityGate.actionable && dualVerdict.actionOverride) {
    alignDualOverrideWithPosition(dualVerdict, positionRec);
    applyDualHoldOverlay(report, dualVerdict);
  }

  let predictionTrack: PredictionTrackStats | null = null;
  try {
    predictionTrack = buildPredictionTrackStats(db, 90, 5);
    savePredictionTrackJson(predictionTrack);
  } catch (err) {
    console.warn('  ⚠️ Smart 预测对错统计失败:', err instanceof Error ? err.message : err);
  }

  const currPriceRow = priceRepo.getByDate(today) ?? null;
  const prevPriceRow = priceRepo.getByDate(prevRow.date) ?? null;
  const dayDelta = buildDayDelta({
    prevDate: prevRow.date,
    currDate: today,
    previous,
    current: report,
    currPositionPct: positionRec.targetPct,
    dual: dualVerdict,
    prevPrice: prevPriceRow,
    currPrice: currPriceRow,
    prevFlowScore: previous.overall?.quantFactors?.flow?.normalizedScore ?? null,
    currFlowScore: report.overall.quantFactors?.flow?.normalizedScore ?? null,
    llmHitRate: predictionTrack?.llm.hitRate ?? null,
    quantHitRate: predictionTrack?.quant.hitRate ?? null,
  });
  console.log(formatDayDeltaConsole(dayDelta));

  const calCtx = report.overall.calibration;
  const reliabilityCard = buildReliabilityCard({
    llmScore: report.overall.score,
    direction: report.overall.direction,
    quantScore: report.overall.quantScore ?? null,
    dataGate: dataQualityGate,
    dual: dualVerdict,
    consistency: dimConsistency,
    calibrationSampleSize: calCtx?.sampleSize ?? null,
    calibrationBias: calCtx?.systematicBias ?? null,
    position: positionRec,
    trackHitRate: predictionTrack?.llm.hitRate ?? null,
    trackSampleSize: predictionTrack?.llm.total ?? null,
    dayDelta,
  });

  const tipsDeltaSmart =
    prevPriceRow?.tipsYield != null && currPriceRow?.tipsYield != null
      ? currPriceRow.tipsYield - prevPriceRow.tipsYield
      : null;
  const transmission = buildEventGoldTransmission({
    marketData: report.marketData,
    sentiment: report.sentiment,
    macroRegime,
    tailRisks: report.tailRisks ?? report.rebuttal?.tailRisks,
    causalChains: report.causalChains,
    tipsDelta: tipsDeltaSmart,
  });
  console.log(formatTransmissionConsole(transmission));

  let reflectOneLiner: string | null = null;
  try {
    const prevReflect = loadPreviousReflect();
    if (prevReflect?.headline) reflectOneLiner = prevReflect.headline;
  } catch { /* ignore */ }
  const readingChecklist = buildReadingChecklist({
    reliability: reliabilityCard,
    position: positionRec,
    dayDelta,
    dual: dualVerdict,
    dataGate: dataQualityGate,
    transmission,
    reflectOneLiner,
  });
  console.log(formatReadingChecklistConsole(readingChecklist));

  const reportExtras = {
    macroRegime,
    judgeVerdict,
    scoreBreakdown,
    longTermOutlook: report.longTermOutlook,
    midTermOutlook: report.midTermOutlook,
    dataQualityGate,
    dualVerdict,
    positionRec,
    predictionTrack: predictionTrack ?? undefined,
    reliabilityCard,
    consistency: dimConsistency,
    dayDelta,
    transmission,
    readingChecklist,
  };

  reportsRepo.insert({
    date: today,
    horizon: options.horizon,
    reportJson: JSON.stringify(report),
    overallScore: report.overall.score,
    quantScore: report.overall.quantScore ?? null,
    midTermScore: report.midTermOutlook?.score ?? null,
    direction: report.overall.direction,
  });

  const manifest = buildRunManifest({
    horizon: options.horizon,
    startedAt,
    report,
    scoreBreakdown,
    macroRegime,
    judgeVerdict,
    similarPatterns: [],
    longTermOutlook: report.longTermOutlook,
  });

  console.log('  ✅ Smart 简版报告已生成（零 LLM，已补仓位/可信度/对错统计）');
  console.log(formatReliabilityConsole(reliabilityCard));
  console.log(formatPositionConsole(positionRec));

  if (options.json) {
    console.log(JSON.stringify(wrapAnalysisOutputV1(manifest, report), null, 2));
  } else {
    printReport(report, options.horizon, scoreBreakdown, { ...reportExtras, detail: options.detail });
  }

  if (options.save) {
    const fs = await import('node:fs');
    const filename = `goldrush-analysis-${today}.json`;
    fs.writeFileSync(filename, JSON.stringify(wrapAnalysisOutputV1(manifest, report), null, 2), 'utf-8');
    console.log(`\n💾 报告已保存到 ${filename}`);
  }

  if (options.md) {
    const fs = await import('node:fs');
    const docsDir = 'docs';
    if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });
    const filename = `${docsDir}/goldrush-analysis-${today}.md`;
    const attached = attachProbPath({
      db,
      asOf: today,
      score: report.overall.score,
      docsDir,
      dataQualityGate,
    });
    fs.writeFileSync(
      filename,
      formatReportMarkdown(report, options.horizon, {
        ...reportExtras,
        probPath: attached?.meta ?? null,
        probPathSvgs: attached ? { svg5: attached.svg5, svg20: attached.svg20 } : undefined,
      }),
      'utf-8',
    );
    const meta = buildReportMeta({
      report,
      dualVerdict,
      dataQualityGate,
      positionRec,
      reliabilityCard,
      probPath: attached?.meta ?? null,
    });
    const metaPath = saveReportMeta(filename, meta);
    console.log(`\n📝 报告已保存为 Markdown: ${filename}`);
    console.log(`   结构化 sidecar: ${metaPath}`);
    if (attached?.meta) {
      console.log(`   概率路径: n=${attached.meta.sampleSize} (${attached.meta.degraded})`);
    }
  }

  return 0;
}
