// goldrush analysis — 综合分析报告

import { DataCollectorAgent } from '../agents/data-collector.js';
import { ValidatorAgent } from '../agents/validator.js';
import { TechnicalAgent, FundamentalAgent, SentimentAgent, FundAgent, TECHNICAL_FALLBACK, FUNDAMENTAL_FALLBACK, SENTIMENT_FALLBACK, FUND_FALLBACK } from '../agents/analysis-agents.js';
import { RebuttalAgent, REBUTTAL_FALLBACK } from '../agents/rebuttal.js';
import { OrchestratorAgent } from '../agents/orchestrator.js';
import { AgentTimeoutError } from '../agents/base.js';
import chalk from 'chalk';
import { header, separator, directionMark, scoreBar, changeColor, riskLevel, valuationMark, sessionMark } from '../utils/format.js';
import { formatReportMarkdown } from '../utils/report-md.js';
import { saveAnalysisMarkdownBundle } from './analysis-md-export.js';
import { computeTailRiskIndex } from '../utils/tail-risk.js';
import { getConfig } from '../utils/config.js';
import { buildScoreBreakdown, extendBreakdownWithCalibration, formatScoreBreakdownConsole, formatScoreBreakdownOneLine } from '../utils/score-breakdown.js';
import { detectMacroRegime, formatMacroRegimeLine } from '../utils/macro-regime.js';
import { buildJudgeVerdict, formatJudgeVerdictConsole } from '../utils/judge-verdict.js';
import { buildLongTermOutlook, formatLongTermOutlookConsole } from '../utils/long-term-outlook.js';
import {
  buildMidTermOutlook,
  formatMidTermOutlookConsole,
  type MidTermOutlook,
} from '../utils/mid-term-outlook.js';
import { findSimilarPatterns } from '../utils/scenario-similarity.js';
import { buildRunManifest, saveRunManifest, wrapAnalysisOutputV1 } from '../utils/run-manifest.js';
import { getDb } from '../db/index.js';
import { hydrateLedgers, exportLedgers } from '../utils/report-ledger.js';
import { ScenarioFeaturesRepo } from '../db/scenario-features.js';
import { ReportsRepo } from '../db/reports.js';
import { forwardFillCloses, latestDeviationFromMA, pickMacroSeries } from '../utils/price-series.js';
import { GoldPricesRepo } from '../db/gold-prices.js';
import { ensureGoldPriceHistory, MIN_TRADING_ROWS_FOR_ANALYSIS } from '../utils/ensure-gold-history.js';
import { priceSeriesProxyNote, spotProxyDeviationWarning } from '../utils/price-semantics.js';
import { evaluateAnalysisGate } from '../utils/analysis-gate.js';
import { isCompleteAnalysisReport, parseReportJson } from '../utils/smart-analysis.js';
import { buildRecentReportsContext } from '../utils/report-history-context.js';
import { loadPreviousReflect } from './reflect.js';
import { formatReflectPromptContext } from '../utils/weekly-reflect.js';
import { resolveOverallScore } from '../utils/overall-score.js';
import { directionFromScore } from '../utils/calibration-adjust.js';
import { countConsecutiveDirectionDays } from '../utils/consecutive-direction.js';
import { buildScenarioFeatureDraft, draftToScenarioFeature } from '../utils/scenario-feature-builder.js';
import { computeScenarioProbabilities, DEFAULT_CLIMATE_UPSIDE_PCT } from '../utils/scenario-probability.js';
import { computeScenarioBrier } from '../utils/scenario-brier.js';
import { matchCausalChains, formatCausalChainsConsole } from '../utils/gold-causal-rules.js';
import {
  checkConsistency,
  consistencyEmoji,
  resolveOperationalAdvice,
} from '../utils/plain-advice.js';
import {
  buildReliabilityCard,
  formatReliabilityConsole,
  type ReliabilityCard,
} from '../utils/reliability-card.js';
import {
  buildDayDelta,
  formatDayDeltaConsole,
  type DayDelta,
} from '../utils/day-delta.js';
import {
  buildEventGoldTransmission,
  formatTransmissionConsole,
  type EventGoldTransmission,
} from '../utils/event-transmission.js';
import {
  buildReadingChecklist,
  formatReadingChecklistConsole,
  type ReadingChecklist,
} from '../utils/reading-checklist.js';
import type { OrchestrateOptions } from '../agents/orchestrator.js';
import { todayDate, formatNow } from '../utils/time.js';
import type { Horizon } from '../types/config.js';
import type { GoldAnalysisReport } from '../types/analysis.js';
import type { InstitutionalSignal } from '../types/institutional.js';
import { InstitutionalFlowsRepo } from '../db/institutional-flows.js';
import { ensureInstitutionalFlows } from '../utils/ensure-flows.js';
import { computeInstitutionalSignal } from '../indicators/flow-signal.js';
import { computeQuantScore, formatQuantScoreConsole, formatQuantScoreMarkdown, type QuantScoreResult } from '../indicators/quant-score.js';
import type { PatternMatch } from '../types/calibration.js';
import {
  evaluateDataQualityGate,
  formatDataQualityGateConsole,
  type DataQualityGate,
} from '../utils/data-quality-gate.js';
import {
  evaluateDualScore,
  formatDualScoreConsole,
  alignDualOverrideWithPosition,
  type DualScoreVerdict,
} from '../utils/dual-score.js';
import {
  recommendPosition,
  formatPositionConsole,
  extractPreviousTargetPct,
  type PositionRecommendation,
} from '../utils/position-recommend.js';
import {
  buildPredictionTrackStats,
  savePredictionTrackJson,
  formatPredictionTrackConsole,
  type PredictionTrackStats,
} from '../utils/prediction-track.js';
import {
  applyNonActionableOverlay,
  applyDualHoldOverlay,
} from './analysis-overlays.js';
import { printReport } from './analysis-console.js';
import { runSmartAnalysis } from './analysis-smart.js';
import { resolveOpencodeBin } from '../agents/base.js';
import { acquireRunLock } from '../utils/run-lock.js';
import fs from 'node:fs';
import path from 'node:path';

export async function analysisCommand(options: {
  horizon: Horizon;
  json: boolean;
  jsonLegacy: boolean;
  save: boolean;
  md: boolean;
  smart: boolean;
  detail: boolean;
  quantFallback?: boolean;
}): Promise<number> {
  let releaseLock: () => void;
  try {
    releaseLock = acquireRunLock('analysis');
  } catch (err) {
    console.error(`❌ ${err instanceof Error ? err.message : err}`);
    return 1;
  }
  try {
    return await analysisCommandLocked(options);
  } finally {
    releaseLock();
  }
}

async function analysisCommandLocked(options: {
  horizon: Horizon;
  json: boolean;
  jsonLegacy: boolean;
  save: boolean;
  md: boolean;
  smart: boolean;
  detail: boolean;
  quantFallback?: boolean;
}): Promise<number> {
  const startedAt = new Date().toISOString();
  console.log('\n🔬 GoldRush 综合分析启动...\n');
  console.log(`  🤖 LLM 后端: ${resolveOpencodeBin()}`);

  // Step 0: 自动补齐历史金价（Yahoo GC=F，无需 Tavily）
  console.log('  📜 Step 0: 补齐历史金价 (60 天)...');
  const priceRepo = new GoldPricesRepo(getDb());
  // 新机器 / 清库后：先用 Git 账本回灌历史报告与主力周度，昨日 Δ 与历史统计才有样本
  try {
    const ledger = hydrateLedgers(getDb());
    if (ledger.reports.inserted > 0 || ledger.flows.inserted > 0) {
      console.log(`  🗂️ 已从 Git 账本回灌 ${ledger.reports.inserted} 条历史报告 / ${ledger.flows.inserted} 条主力周度`);
    }
  } catch (err) {
    console.warn(`  ⚠️ 账本回灌失败: ${err instanceof Error ? err.message : err}`);
  }
  try {
    const hist = await ensureGoldPriceHistory(priceRepo, 60);
    if (hist.filled > 0) {
      console.log(`  ✅ Yahoo 已补 ${hist.filled} 个交易日（共 ${hist.tradingRows} 行，可算 MA/RSI/MACD）`);
    } else if (hist.readyForAnalysis) {
      console.log(`  ✅ 历史金价就绪（${hist.tradingRows} 个交易日）`);
    } else {
      console.log(`  ⚠️ 历史仅 ${hist.tradingRows} 行（需 ≥${MIN_TRADING_ROWS_FOR_ANALYSIS}），指标可能不完整`);
      console.log('  💡 可先运行: goldrush init-history --days 60');
    }
  } catch (err) {
    console.warn('  ⚠️ 历史自动补齐失败:', err instanceof Error ? err.message : err);
    console.warn('  💡 请运行 goldrush init-history --days 60 或检查 Yahoo Finance 网络');
  }

  if (options.smart) {
    const gate = evaluateAnalysisGate(priceRepo.getRecent(5));
    if (gate.mode === 'calm') {
      console.log(`  🧠 Smart 门控：${gate.reason}`);
      const smartExit = await runSmartAnalysis(options, gate, priceRepo, startedAt);
      if (smartExit != null) return smartExit;
      console.log('  ⚡ Smart：无可用上一日报告，转完整分析');
    } else {
      console.log(`  ⚡ Smart：${gate.reason}，运行完整分析`);
    }
  }

  // Step 1: 数据采集 + 验证
  console.log('  📡 Step 1: 采集市场数据...');
  const collector = new DataCollectorAgent();
  let marketData;
  try {
    marketData = await collector.collectMarketData();
  } catch (err) {
    console.error('数据采集失败:', err instanceof Error ? err.message : err);
    await collector.cleanup();
    return 1;
  }

  const validator = new ValidatorAgent();
  const validation = await validator.validate(marketData);
  console.log(`  ✅ 数据采集完成 (置信度: ${validation.overallConfidence}%)`);

  const priceWarnings: string[] = [...validation.warnings];
  if (marketData.snippetAudit?.warnings.length) {
    priceWarnings.push(...marketData.snippetAudit.warnings.map(w => `Snippet: ${w}`));
  }
  priceWarnings.push(priceSeriesProxyNote());
  const latestProxy = priceRepo.getRecent(1)[0]?.londonClose ?? null;
  const spotWarn = spotProxyDeviationWarning(marketData.london?.price?.value, latestProxy);
  if (spotWarn) priceWarnings.push(spotWarn);

  const dataQualityGate = evaluateDataQualityGate({
    marketData,
    overallConfidence: validation.overallConfidence,
    validations: validation.validations,
    warnings: priceWarnings,
    anchorGoldPrice: validation.anchorGoldPrice,
  });
  console.log(formatDataQualityGateConsole(dataQualityGate));
  for (const b of dataQualityGate.banners) {
    if (!priceWarnings.some(w => w.includes(b.trim().slice(0, 12)))) {
      priceWarnings.push(b.trim());
    }
  }

  // Step 1.5: 加载历史数据 + 本地指标已在 TechnicalAgent 中处理

  // Step 1.8: 补齐主力数据 + 计算本地主力信号（注入 SentimentAgent）
  console.log('  📡 Step 1.8: 补齐主力动向数据...');
  const flowsRepo = new InstitutionalFlowsRepo(getDb());
  let flowSignal: InstitutionalSignal | undefined;
  try {
    await ensureInstitutionalFlows(flowsRepo);
    flowSignal = computeInstitutionalSignal(marketData.london?.price?.value ?? null);
    console.log(`  ✅ 主力信号: ${flowSignal.overallScore}/100 ${flowSignal.overallDirection}`);
  } catch (err) {
    console.warn('  ⚠️ 主力数据补齐失败（不影响分析继续）:', err instanceof Error ? err.message : err);
  }

  // Step 1.9 (v3.1 A2): 前置计算本地量化分（零 LLM，100% 稳定），彻底杜绝 LLM 超时导致 quantScore 丢失
  let goldDeviation: number | null = null;
  let preQuantResult: QuantScoreResult | null = null;
  try {
    const recent120 = priceRepo.getRecent(120);
    const closes = forwardFillCloses(recent120);
    goldDeviation = latestDeviationFromMA(closes, 20);
    const prelimRegime = detectMacroRegime(marketData, goldDeviation);
    const dxyPicked = pickMacroSeries(recent120, r => r.dollarIndex);
    const us10yPicked = pickMacroSeries(recent120, r => r.us10yYield);
    const tipsPicked = pickMacroSeries(recent120, r => r.tipsYield);
    if (closes.length >= 20) {
      preQuantResult = computeQuantScore({
        closes,
        dxy: dxyPicked.values,
        us10y: us10yPicked.values,
        tips: tipsPicked.values,
        macroAgeDays: {
          dxy: dxyPicked.ageDays,
          us10y: us10yPicked.ageDays,
          tips: tipsPicked.ageDays,
        },
        flowSignal: flowSignal ?? undefined,
        regimeTag: prelimRegime.tag,
      });
      console.log(`  🔢 前置量化评分就绪: ${preQuantResult.score}/100（覆盖度 ${Math.round(preQuantResult.coverage * 100)}%）`);
    }
  } catch (err) {
    console.warn('  ⚠️ 前置量化计算失败（稍后由编排器重算）:', err instanceof Error ? err.message : err);
  }

  /** 包裹 agent 调用，超时 or 异常时使用回落值并记录超时计数 */
  async function analyzeWithFallback<T>(
    label: string,
    fn: () => Promise<T>,
    fallback: T,
  ): Promise<{ value: T; timedOut: boolean }> {
    try {
      const value = await fn();
      return { value, timedOut: false };
    } catch (err) {
      const isTimeout = err instanceof AgentTimeoutError;
      const reason = isTimeout ? '超时' : (err instanceof Error ? err.message : String(err));
      console.warn(`  ⚠️ ${label} 分析异常 (${reason})，降级为中性估值`);
      return { value: fallback, timedOut: true };
    }
  }

  // Step 2: 四维度分析（两批：技术+基本面 并行，情绪+基金 并行）
  console.log('  🧠 Step 2: 四维度分析...');
  console.log('  📊 分析中: 技术面 & 基本面...');
  const [techRes, fundmRes] = await Promise.all([
    analyzeWithFallback('技术面', () => new TechnicalAgent().analyze(marketData), TECHNICAL_FALLBACK),
    analyzeWithFallback('基本面', () => new FundamentalAgent().analyze(marketData), FUNDAMENTAL_FALLBACK),
  ]);
  const technical = techRes.value;
  const fundamental = fundmRes.value;
  console.log(`  ✅ 技术面 ${technical.score}/100 | 基本面 ${fundamental.score}/100`);

  let sentRes: { value: typeof SENTIMENT_FALLBACK; timedOut: boolean };
  let fundRes: { value: typeof FUND_FALLBACK; timedOut: boolean };
  const allowQuantFallback = options.quantFallback !== false;
  if (techRes.timedOut && fundmRes.timedOut && allowQuantFallback && preQuantResult) {
    console.warn('  ⚡ [v3.1 A1] 首轮两维均超时，直接启用零-LLM 量化兜底模式，跳过后续 LLM 等待');
    sentRes = { value: SENTIMENT_FALLBACK, timedOut: true };
    fundRes = { value: FUND_FALLBACK, timedOut: true };
  } else {
    console.log('  📊 分析中: 情绪面 & 基金面...');
    [sentRes, fundRes] = await Promise.all([
      analyzeWithFallback('情绪面', () => new SentimentAgent().analyze(marketData, flowSignal), SENTIMENT_FALLBACK),
      analyzeWithFallback('基金面', () => new FundAgent().analyze(marketData), FUND_FALLBACK),
    ]);
  }
  const sentiment = sentRes.value;
  const fund = fundRes.value;
  console.log(`  ✅ 情绪面 ${sentiment.score}/100 | 基金面 ${fund.valuation.level}`);

  const timedOutDimensions =
    (techRes.timedOut ? 1 : 0)
    + (fundmRes.timedOut ? 1 : 0)
    + (sentRes.timedOut ? 1 : 0)
    + (fundRes.timedOut ? 1 : 0);
  const useQuantFallbackMode = timedOutDimensions >= 2 && allowQuantFallback && preQuantResult != null;
  const llmStatus: 'ok' | 'partial_timeout' | 'quant_fallback' = useQuantFallbackMode
    ? 'quant_fallback'
    : timedOutDimensions >= 1
      ? 'partial_timeout'
      : 'ok';

  // Step 2.5: 强制反驳（quant_fallback 模式下跳过慢 LLM 调用）
  console.log('  ⚔️ Step 2.5: 强制反驳...');
  const rebuttalAgent = new RebuttalAgent();
  const rebuttal = useQuantFallbackMode
    ? REBUTTAL_FALLBACK
    : (await analyzeWithFallback(
      '反驳',
      () => rebuttalAgent.rebut(technical, fundamental, sentiment, fund, marketData),
      REBUTTAL_FALLBACK,
    )).value;
  let scoreBreakdown = buildScoreBreakdown(technical, fundamental, sentiment, rebuttal);
  console.log(`  ✅ 反驳完成 (看空力度: ${rebuttal.bearScore}/100, 强度: ${rebuttal.rebuttalStrength})`);
  console.log(`  📈 ${formatScoreBreakdownOneLine(scoreBreakdown)}`);
  console.log(formatScoreBreakdownConsole(scoreBreakdown));

  const macroRegime = detectMacroRegime(marketData, goldDeviation);
  const causalChains = matchCausalChains(marketData, macroRegime, goldDeviation);
  console.log(formatCausalChainsConsole(causalChains));

  const db = getDb();
  const reportsRepo = new ReportsRepo(db);
  const today = todayDate();
  let reflectBlock: string | null = null;
  try {
    const prevReflect = loadPreviousReflect();
    if (prevReflect) reflectBlock = formatReflectPromptContext(prevReflect);
  } catch { /* ignore */ }
  const recentReportsContext = buildRecentReportsContext(
    reportsRepo.getRecent(30),
    today,
    3,
    reflectBlock,
  );

  const prelimScore = resolveOverallScore(rebuttal, {
    technical: technical.score,
    fundamental: fundamental.score,
    sentiment: sentiment.score,
  });
  const prelimDirection = directionFromScore(prelimScore);

  let scenarioProbs = computeScenarioProbabilities([]);
  let preSimilar: PatternMatch[] = [];
  try {
    const featRepo = new ScenarioFeaturesRepo(db);
    const consecutiveDays = countConsecutiveDirectionDays(
      reportsRepo.getRecent(30).map(r => ({ date: r.date, direction: r.direction })),
      prelimDirection,
      today,
    );
    const draft = buildScenarioFeatureDraft(
      {
        timestamp: new Date().toISOString(),
        marketData,
        technical,
        fundamental,
        sentiment,
        overall: { direction: prelimDirection },
      },
      goldDeviation ?? 0,
      consecutiveDays,
      flowSignal ? {
        cftcPercentile: flowSignal.cftc.percentile,
        etfFlow5d: flowSignal.etfFlow.change5d,
        flowScore: flowSignal.overallScore,
      } : undefined,
    );
    const history = featRepo.listForSimilarity(200);
    const scoreMap = new Map(reportsRepo.getRecent(365).map(r => [r.id, { score: r.overallScore, direction: r.direction }]));
    preSimilar = findSimilarPatterns(draftToScenarioFeature(draft), history, scoreMap, {
      excludeDate: today,
      topK: 8,
      filledOnly: true,
    });
    scenarioProbs = computeScenarioProbabilities(preSimilar);
    if (scenarioProbs.source === 'historical') {
      console.log(`  📊 ${scenarioProbs.note}`);
    }
  } catch { /* ignore */ }

  let climateUpPct = DEFAULT_CLIMATE_UPSIDE_PCT;
  try {
    const brierSnap = computeScenarioBrier(reportsRepo.getRecent(120), priceRepo, 5);
    if (brierSnap.upRatePct != null) climateUpPct = brierSnap.upRatePct;
  } catch { /* ignore */ }

  const orchestrateOpts: OrchestrateOptions = {
    macroRegime,
    recentReportsContext,
    scenarioProbs,
    causalChains,
    climateUpPct,
  };

  // Step 3: 综合编排（quant_fallback 模式下直接基于前置量化分生成完整可用报告）
  console.log(useQuantFallbackMode ? '  ⚡ Step 3: 零-LLM 量化兜底编排...' : '  🎯 Step 3: 综合编排...');
  const orchestrator = new OrchestratorAgent();
  let report: GoldAnalysisReport;
  if (useQuantFallbackMode && preQuantResult) {
    const qScore = preQuantResult.score;
    const qDir = directionFromScore(qScore);
    report = {
      timestamp: new Date().toISOString(),
      marketData,
      technical,
      fundamental,
      sentiment,
      fund,
      rebuttal,
      tailRisks: rebuttal.tailRisks ?? [],
      dataQuality: {
        overallConfidence: validation.overallConfidence,
        warnings: priceWarnings,
      },
      overall: {
        score: qScore,
        direction: qDir,
        quantScore: qScore,
        quantFactors: preQuantResult.factors,
        quantCoverage: preQuantResult.coverage,
        quantMissingFactors: preQuantResult.missingFactors,
        quantStaleFactors: preQuantResult.staleFactors,
        calibration: {
          scoreRange: 'N/A',
          historicalAccuracy: null,
          historicalAccuracy20d: null,
          systematicBias: '零-LLM 量化兜底模式（未套用 LLM 分桶校准）',
          sampleSize: 0,
        },
        scenarios: {
          base: {
            probability: scenarioProbs.base,
            description: `零-LLM 量化兜底模式（LLM 超时 ${timedOutDimensions}/4 维）：按 11 维纯本地量化结构（${qScore}/100）维持中性偏克制研判。`,
            goldPrice: marketData.london?.price?.value != null ? `$${Math.round(marketData.london.price.value)}/oz 附近震荡` : '参考最新现货锚定价',
            action: '以纪律定投为主，暂不因单日叙事追涨杀跌',
            confidence: 'low',
          },
          upside: {
            probability: scenarioProbs.upside,
            description: '实际利率回落或避险升温推动金价上破近期阻力带。',
            goldPrice: '突破近 20 日上沿',
            trigger: '美债实际利率 TIPS 走低或美元指数跌破支撑',
            action: '保持既有定投，不盲目高位加杠杆',
            confidence: 'low',
          },
          downside: {
            probability: scenarioProbs.downside,
            description: '实际利率偏高或美元走强导致阶段性回踩。',
            goldPrice: '回踩近 20 日均线下方',
            trigger: '通胀超预期引发加息预期或美元强势抽水',
            action: '控制总仓位上限（≤40%），逢急跌分批执行定投',
            confidence: 'low',
          },
        },
        shortTerm: {
          horizon: 'short-term',
          action: 'LLM 降级兜底中，维持定投骨架、暂停主动激进波段',
          entryZone: '分批定投，不追高',
          target: '参考走势预测页 5日/20日区间',
          stopLoss: '单笔波段不超过 3%–5%',
          recommendedProduct: '黄金ETF (518880) / 支付宝黄金积存金',
          riskWarning: `本期为纯量化兜底模式（LLM ${timedOutDimensions}/4 维超时），仓位已硬封顶且不高于上一日目标。`,
        },
        midTerm: {
          horizon: 'medium-term',
          investAdvice: {
            dipInvest: 'continue',
            positionAdjust: 'hold',
            recommendedFund: '低费率黄金ETF联接 C/A 类（按持有期选择）',
          },
          keyLevels: {
            supportZone: '参考 MA20/MA60 均线支撑',
            resistanceZone: '参考近期阶段前高',
          },
          riskWarning: '宏观利率与汇率波动仍高，避免一次性满仓。',
        },
      },
    };
    try {
      const rowId = reportsRepo.insert({
        date: today,
        horizon: options.horizon,
        reportJson: JSON.stringify(report),
        overallScore: qScore,
        quantScore: qScore,
        direction: qDir,
      });
      report.reportRowId = rowId;
    } catch { /* non-blocking */ }
  } else {
    try {
      report = await orchestrator.orchestrate(
        marketData,
        technical,
        fundamental,
        sentiment,
        fund,
        rebuttal,
        options.horizon,
        orchestrateOpts,
      );
    } catch (err) {
      const reason = err instanceof AgentTimeoutError ? '超时' : (err instanceof Error ? err.message : String(err));
      console.warn(`  ⚠️ 编排 Agent 异常 (${reason})，使用前置量化/回落报告`);
      const fallbackScore = preQuantResult?.score ?? Math.round((technical.score + fundamental.score + sentiment.score) / 3);
      report = {
        timestamp: new Date().toISOString(),
        marketData,
        technical,
        fundamental,
        sentiment,
        fund,
        rebuttal,
        tailRisks: rebuttal.tailRisks ?? [],
        overall: {
          score: fallbackScore,
          direction: directionFromScore(fallbackScore),
          quantScore: preQuantResult?.score,
          quantFactors: preQuantResult?.factors,
          quantCoverage: preQuantResult?.coverage,
          quantMissingFactors: preQuantResult?.missingFactors,
          quantStaleFactors: preQuantResult?.staleFactors,
          scenarios: {} as any,
        } as any,
      } as GoldAnalysisReport;
    }
  }
  // 确保前置量化结果绝不丢失
  if (preQuantResult && report.overall.quantScore == null) {
    report.overall.quantScore = preQuantResult.score;
    report.overall.quantFactors = preQuantResult.factors;
    report.overall.quantCoverage = preQuantResult.coverage;
    report.overall.quantMissingFactors = preQuantResult.missingFactors;
    report.overall.quantStaleFactors = preQuantResult.staleFactors;
  }
  scoreBreakdown = extendBreakdownWithCalibration(
    scoreBreakdown,
    report.overall.calibration,
    report.overall.score,
  );
  report.dataQuality = {
    overallConfidence: validation.overallConfidence,
    warnings: priceWarnings,
  };

  // 四维度一致性 + 双打分冲突规则
  const dimConsistency = checkConsistency([
    { name: '技术面', score: technical.score },
    { name: '基本面', score: fundamental.score },
    { name: '情绪面', score: sentiment.score },
    { name: '基金面', score: fund.valuation?.level === 'low' ? 70 : fund.valuation?.level === 'high' ? 25 : 50 },
  ]);
  const dualVerdict = evaluateDualScore(
    report.overall.score,
    report.overall.quantScore,
    {
      consistencyWeak: dimConsistency.level === 'weak',
      dataActionable: dataQualityGate.actionable,
    },
  );

  // 红档：覆盖操作结论。双分冲突等仓位算完后再对齐文案并覆盖，避免两套说法
  if (!dataQualityGate.actionable) {
    applyNonActionableOverlay(report, dataQualityGate);
  }
  console.log('  ✅ 编排完成');
  console.log(formatDualScoreConsole(dualVerdict));

  const judgeVerdict = buildJudgeVerdict(technical, fundamental, sentiment, rebuttal, scoreBreakdown);
  console.log(formatJudgeVerdictConsole(judgeVerdict));

  console.log(`  🌐 宏观阶段: ${formatMacroRegimeLine(macroRegime)}`);

  const priceHistory = priceRepo.getRecent(800);
  // 读取最近报告的长期档，用于平滑防日度乱翻
  let previousOutlook: import('../types/analysis.js').LongTermOutlook | null = null;
  try {
    for (const row of reportsRepo.getRecent(21)) {
      if (row.date >= today) continue;
      const prev = parseReportJson(row.reportJson);
      if (prev?.longTermOutlook?.horizons?.length === 3) {
        previousOutlook = prev.longTermOutlook;
        break;
      }
    }
  } catch { /* ignore */ }

  const longTermOutlook = buildLongTermOutlook({
    technical: report.technical,
    fundamental: report.fundamental,
    sentiment: report.sentiment,
    rebuttal: report.rebuttal,
    overallScore: report.overall.score,
    overallDirection: report.overall.direction,
    macroRegime,
    priceHistory,
    previousOutlook,
  });
  report.longTermOutlook = longTermOutlook;
  report.macroRegime = macroRegime;
  report.causalChains = causalChains;

  // 中期方向（1～3 个月）：补上短期 5 日与长期 1/3/5 年之间的断档
  let previousMidTerm: MidTermOutlook | null = null;
  try {
    for (const row of reportsRepo.getRecent(21)) {
      if (row.date >= today) continue;
      const prev = parseReportJson(row.reportJson);
      if (prev?.midTermOutlook?.horizons?.length) {
        previousMidTerm = prev.midTermOutlook;
        break;
      }
    }
  } catch { /* ignore */ }

  const midTermOutlook = buildMidTermOutlook({
    closes: forwardFillCloses(priceHistory),
    dxy: pickMacroSeries(priceHistory, r => r.dollarIndex).values,
    tips: pickMacroSeries(priceHistory, r => r.tipsYield).values,
    cftcNetPercentile: flowSignal?.cftc?.percentile ?? null,
    flowSignal: flowSignal ?? undefined,
    macroRegime,
    previous: previousMidTerm,
  });
  report.midTermOutlook = midTermOutlook;

  // 当前仓位推荐（相对计划黄金仓 · 风险约束 v2：波动/回撤/日平滑）
  const primaryHorizon = longTermOutlook?.horizons?.find(h => h.years === 3)
    ?? longTermOutlook?.horizons?.[0];
  const closesForRisk = forwardFillCloses(priceHistory);
  let previousTargetPct: number | null = null;
  try {
    for (const row of reportsRepo.getRecent(21)) {
      if (row.date >= today) continue;
      const prev = parseReportJson(row.reportJson);
      if (!prev) continue;
      previousTargetPct = extractPreviousTargetPct(prev)
        ?? (typeof prev.overall?.positionTargetPct === 'number' ? prev.overall.positionTargetPct : null);
      if (previousTargetPct != null) break;
    }
  } catch { /* ignore */ }
  const positionRec = recommendPosition({
    llmScore: report.overall.score,
    quantScore: report.overall.quantScore ?? null,
    dataActionable: dataQualityGate.actionable,
    dualPolicy: dualVerdict.actionPolicy,
    flowScore: flowSignal?.overallScore ?? null,
    longTermStance: primaryHorizon?.allocationStance ?? null,
    consistencyLevel: dimConsistency.level,
    direction: report.overall.direction,
    closes: closesForRisk,
    previousTargetPct,
    timedOutDimensions,
  });
  report.overall.positionTargetPct = positionRec.targetPct;
  // 双分冲突：仓位结论与 actionOverride / 策略风险提示共用同一套文案
  if (dataQualityGate.actionable && dualVerdict.actionOverride) {
    alignDualOverrideWithPosition(dualVerdict, positionRec);
    applyDualHoldOverlay(report, dualVerdict);
  }
  console.log(formatPositionConsole(positionRec));

  // 历史预测对错统计 → docs/goldrush-stats-latest.json（Web 首页/文章页）
  let predictionTrack: PredictionTrackStats | null = null;
  try {
    predictionTrack = buildPredictionTrackStats(db, 90, 5);
    const statsPath = savePredictionTrackJson(predictionTrack);
    console.log(formatPredictionTrackConsole(predictionTrack));
    console.log(`  💾 预测对错统计已写入: ${statsPath}`);
  } catch (err) {
    console.warn('  ⚠️ 预测对错统计失败:', err instanceof Error ? err.message : err);
  }

  // 较昨日差分 + 驱动归因
  let previousReport: GoldAnalysisReport | null = null;
  let prevDate = '';
  try {
    for (const row of reportsRepo.getRecent(21)) {
      if (row.date >= today) continue;
      const parsed = parseReportJson(row.reportJson);
      if (isCompleteAnalysisReport(parsed)) {
        previousReport = parsed;
        prevDate = row.date;
        break;
      }
    }
  } catch { /* ignore */ }
  const currPriceRow = priceRepo.getByDate(today) ?? priceHistory[0] ?? null;
  const prevPriceRow = prevDate ? (priceRepo.getByDate(prevDate) ?? null) : null;
  const prevFlow = previousReport?.overall?.quantFactors?.flow?.normalizedScore ?? null;
  const currFlow = flowSignal?.overallScore
    ?? report.overall.quantFactors?.flow?.normalizedScore
    ?? null;
  const dayDelta = buildDayDelta({
    prevDate,
    currDate: today,
    previous: previousReport,
    current: report,
    currPositionPct: positionRec.targetPct,
    dual: dualVerdict,
    prevPrice: prevPriceRow,
    currPrice: currPriceRow,
    prevFlowScore: prevFlow,
    currFlowScore: currFlow,
    llmHitRate: predictionTrack?.llm.hitRate ?? null,
    quantHitRate: predictionTrack?.quant.hitRate ?? null,
  });
  console.log(formatDayDeltaConsole(dayDelta));

  // 可信度一览：门禁+双分+一致+校准+滚动命中 → 评分区间 + TL;DR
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
    timedOutDimensions,
    llmStatus,
  });
  console.log(formatReliabilityConsole(reliabilityCard));

  const tipsDelta =
    prevPriceRow?.tipsYield != null && currPriceRow?.tipsYield != null
      ? currPriceRow.tipsYield - prevPriceRow.tipsYield
      : null;
  const transmission = buildEventGoldTransmission({
    marketData: report.marketData,
    sentiment: report.sentiment,
    macroRegime,
    tailRisks: report.tailRisks ?? report.rebuttal?.tailRisks,
    causalChains,
    tipsDelta,
  });
  console.log(formatTransmissionConsole(transmission));

  // v3.1 X1: 过滤过期或与当前实盘命中严重矛盾的旧反思标题，防止出现“近14日100%”与“当前45.5%”同屏打架
  let reflectOneLiner: string | null = null;
  try {
    const prevReflect = loadPreviousReflect();
    if (prevReflect?.headline) {
      const genMs = prevReflect.generatedAt ? Date.parse(prevReflect.generatedAt) : NaN;
      const ageDays = Number.isFinite(genMs) ? (Date.now() - genMs) / 86_400_000 : 999;
      const liveHit = predictionTrack?.llm?.hitRate ?? null;
      const reflectHit = prevReflect.totals?.hitRate ?? null;
      const contradictsLive = liveHit != null && reflectHit != null && Math.abs(reflectHit - liveHit) > 35;
      if (ageDays <= 14 && !contradictsLive) {
        reflectOneLiner = prevReflect.headline;
      }
    }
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

  let similarPatterns: PatternMatch[] = preSimilar;
  if (similarPatterns.length > 0) {
    console.log('  📜 历史相似日（已回填 5 日收益）:');
    for (const p of similarPatterns.slice(0, 3)) {
      const ret = p.actual5dReturn != null ? `${p.actual5dReturn > 0 ? '+' : ''}${p.actual5dReturn.toFixed(2)}%` : 'N/A';
      console.log(`     ${p.date} 相似度 ${(p.similarity * 100).toFixed(0)}% → 5日后 ${ret}（当时 ${p.score} 分）`);
    }
  } else {
    console.log('  📜 历史相似日: 样本不足（需更多已回填的 scenario_features）');
  }

  const manifest = buildRunManifest({
    horizon: options.horizon,
    startedAt,
    report,
    scoreBreakdown,
    macroRegime,
    judgeVerdict,
    similarPatterns,
    longTermOutlook: report.longTermOutlook,
  });
  const manifestPath = saveRunManifest(manifest);
  console.log(`  📦 审计包已保存: ${manifestPath}`);

  // 回写富化后的报告：orchestrator 在 LLM 合成后就落库，此时长期/中期展望、
  // 仓位、门禁覆盖尚未产出，不回写会让 history / diff / calibrate 读到半成品
  if (report.reportRowId != null) {
    try {
      reportsRepo.updateFinal(report.reportRowId, {
        reportJson: JSON.stringify(report),
        midTermScore: midTermOutlook?.score ?? null,
      });
    } catch { /* 落库失败不应中断报告输出 */ }
  }

  // 数据账本：把本机评分/主力周度导出为 Git 快照（新机器回灌后 calibrate / diff 才有样本）
  try {
    const ledger = exportLedgers(db);
    console.log(`  🗂️ 数据账本已更新: ${ledger.reports.rows} 条报告 · ${ledger.flows.rows} 条主力周度`);
  } catch (err) {
    console.warn(`  ⚠️ 账本导出失败: ${err instanceof Error ? err.message : err}`);
  }

  const reportExtras = {
    macroRegime,
    judgeVerdict,
    similarPatterns,
    scoreBreakdown,
    longTermOutlook,
    midTermOutlook,
    dataQualityGate,
    dualVerdict,
    positionRec,
    predictionTrack: predictionTrack ?? undefined,
    reliabilityCard,
    consistency: dimConsistency,
    dayDelta,
    transmission,
    readingChecklist,
    cftcMissing: (() => {
      try {
        const metaPath = path.resolve(process.cwd(), 'docs', 'market-data', 'sync-meta.json');
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8')) as { sources?: { cftc?: string }; obsDates?: { cftc?: string | null } };
        return meta.sources?.cftc !== 'ok' || !meta.obsDates?.cftc;
      } catch {
        return false;
      }
    })(),
  };

  // 输出报告
  if (options.json) {
    if (options.jsonLegacy) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      console.log(JSON.stringify(wrapAnalysisOutputV1(manifest, report), null, 2));
    }
  } else {
    printReport(report, options.horizon, scoreBreakdown, { ...reportExtras, detail: options.detail });
  }

  // 保存到文件 (JSON schema v1)
  if (options.save) {
    const filename = `goldrush-analysis-${new Date().toISOString().slice(0, 10)}.json`;
    const fs = await import('node:fs');
    fs.writeFileSync(filename, JSON.stringify(wrapAnalysisOutputV1(manifest, report), null, 2), 'utf-8');
    console.log(`\n💾 报告已保存到 ${filename}（schema v1）`);
  }

  // 保存为 Markdown 格式
  if (options.md) {
    const { mdPath, metaPath, probPathNote } = saveAnalysisMarkdownBundle({
      report,
      horizon: options.horizon,
      db: getDb(),
      dataQualityGate,
      dualVerdict,
      positionRec,
      reliabilityCard,
      reportExtras,
      snippetAudit: marketData.snippetAudit ?? null,
      llmStatus,
      timedOutDimensions,
    });
    console.log(`\n📝 报告已保存为 Markdown: ${mdPath}`);
    console.log(`   结构化 sidecar: ${metaPath}`);
    if (probPathNote) console.log(`   概率路径: ${probPathNote}`);
  }

  // 清理
  await collector.cleanup();
  await validator.cleanup();
  await rebuttalAgent.cleanup();
  await orchestrator.cleanup();
  return 0;
}

/** 渲染报告为 Markdown 格式 */
// 委托 report-md.ts 中的规范渲染函数，消除重复实现
const renderReportMarkdown = formatReportMarkdown;
