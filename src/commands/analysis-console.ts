// v2.9 E3 — analysis CLI 控制台输出

import chalk from 'chalk';
import { header, separator, directionMark, scoreBar, valuationMark } from '../utils/format.js';
import { buildScoreBreakdown, formatScoreBreakdownConsole } from '../utils/score-breakdown.js';
import { formatMacroRegimeLine } from '../utils/macro-regime.js';
import { formatJudgeVerdictConsole } from '../utils/judge-verdict.js';
import { formatMidTermOutlookConsole, type MidTermOutlook } from '../utils/mid-term-outlook.js';
import { formatLongTermOutlookConsole } from '../utils/long-term-outlook.js';
import { formatCausalChainsConsole } from '../utils/gold-causal-rules.js';
import { checkConsistency, consistencyEmoji, resolveOperationalAdvice } from '../utils/plain-advice.js';
import { formatDataQualityGateConsole, type DataQualityGate } from '../utils/data-quality-gate.js';
import { formatDualScoreConsole, type DualScoreVerdict } from '../utils/dual-score.js';
import { formatPositionConsole, type PositionRecommendation } from '../utils/position-recommend.js';
import { formatPredictionTrackConsole, type PredictionTrackStats } from '../utils/prediction-track.js';
import { formatReliabilityConsole, type ReliabilityCard } from '../utils/reliability-card.js';
import { formatDayDeltaConsole, type DayDelta } from '../utils/day-delta.js';
import { directionFromScore } from '../utils/calibration-adjust.js';
import { formatQuantScoreConsole } from '../indicators/quant-score.js';
import { getConfig } from '../utils/config.js';
import { computeTailRiskIndex } from '../utils/tail-risk.js';
import { formatNow } from '../utils/time.js';
import type { Horizon } from '../types/config.js';
import type { GoldAnalysisReport } from '../types/analysis.js';
import type { PatternMatch } from '../types/calibration.js';

export function printReport(
  report: GoldAnalysisReport,
  horizon: Horizon,
  scoreBreakdown?: ReturnType<typeof buildScoreBreakdown>,
  extras?: {
    macroRegime?: import('../utils/macro-regime.js').MacroRegime;
    judgeVerdict?: import('../utils/judge-verdict.js').JudgeVerdict;
    similarPatterns?: PatternMatch[];
    longTermOutlook?: import('../types/analysis.js').LongTermOutlook;
    midTermOutlook?: MidTermOutlook;
    dataQualityGate?: DataQualityGate;
    dualVerdict?: DualScoreVerdict;
    positionRec?: PositionRecommendation;
    predictionTrack?: PredictionTrackStats;
    reliabilityCard?: ReliabilityCard;
    dayDelta?: DayDelta;
    detail?: boolean;
  },
): void {
  const showDetail = extras?.detail === true;
  const { overall, technical, fundamental, sentiment, fund: fundAnalysis, rebuttal, tailRisks } = report;

  console.log(header('🎯 GoldRush 综合分析报告', formatNow()));

  if (extras?.dayDelta) {
    console.log('\n' + formatDayDeltaConsole(extras.dayDelta));
  }
  if (extras?.reliabilityCard) {
    console.log('\n' + formatReliabilityConsole(extras.reliabilityCard));
  }
  if (extras?.dataQualityGate) {
    console.log('\n' + formatDataQualityGateConsole(extras.dataQualityGate));
  }
  if (extras?.dualVerdict) {
    console.log('\n' + formatDualScoreConsole(extras.dualVerdict));
  }
  if (extras?.positionRec) {
    console.log('\n' + formatPositionConsole(extras.positionRec));
  }
  if (extras?.predictionTrack) {
    console.log('\n' + formatPredictionTrackConsole(extras.predictionTrack));
  }

  const bd = scoreBreakdown ?? buildScoreBreakdown(technical, fundamental, sentiment, rebuttal);
  console.log('\n' + formatScoreBreakdownConsole(bd, '  '));

  if (extras?.macroRegime) {
    console.log(`\n  🌐 宏观阶段: ${formatMacroRegimeLine(extras.macroRegime)}`);
  }
  if (report.causalChains?.length) {
    console.log('\n' + formatCausalChainsConsole(report.causalChains, '  '));
  }
  if (extras?.judgeVerdict) {
    console.log('\n' + formatJudgeVerdictConsole(extras.judgeVerdict, '  '));
  }
  if (extras?.similarPatterns && extras.similarPatterns.length > 0) {
    console.log(`\n  📜 历史相似日（Top ${Math.min(3, extras.similarPatterns.length)}）`);
    for (const p of extras.similarPatterns.slice(0, 3)) {
      const ret = p.actual5dReturn != null ? `${p.actual5dReturn > 0 ? '+' : ''}${p.actual5dReturn.toFixed(2)}%` : '待回填';
      console.log(`  · ${p.date} 相似 ${(p.similarity * 100).toFixed(0)}% | 5日后 ${ret} | 当时评分 ${p.score}`);
    }
  }

  if (extras?.midTermOutlook) {
    console.log('\n' + formatMidTermOutlookConsole(extras.midTermOutlook));
  }

  if (extras?.longTermOutlook) {
    console.log('\n' + formatLongTermOutlookConsole(extras.longTermOutlook));
  }

  // 综合研判 + 统一操作建议（resolveOperationalAdvice 单一出口）
  const scoreDisplay = overall?.score ?? 'N/A';
  const directionDisplay = overall?.direction ?? 'neutral';
  const gate = extras?.dataQualityGate;
  const dual = extras?.dualVerdict;
  const advice = resolveOperationalAdvice({
    llmScore: overall?.score,
    direction: overall?.direction,
    dataActionable: gate?.actionable,
    dualActionOverride: dual?.actionOverride ?? null,
    dualPolicy: dual?.actionPolicy ?? null,
    position: extras?.positionRec
      ? {
          headline: extras.positionRec.headline,
          action: extras.positionRec.action,
          emoji: extras.positionRec.emoji,
          label: extras.positionRec.label,
          tilt: extras.positionRec.tilt,
          targetPct: extras.positionRec.targetPct,
        }
      : null,
  });
  console.log(`\n  综合研判(LLM): ${directionMark(directionDisplay)} ${scoreDisplay}/100`);
  if (overall?.score) {
    console.log(`  ${scoreBar(overall.score)}`);
  }
  if (!showDetail) {
    console.log('\n  💡 精简模式：已隐藏因子表/情景/维度明细；完整输出请加 `analysis --detail`');
    console.log(separator('═', 55));
    return;
  }

  // 双打分：始终并排
  if (overall?.quantScore != null) {
    const delta = overall.score - overall.quantScore;
    const deltaStr = delta > 0 ? `LLM偏高 +${delta}` : delta < 0 ? `LLM偏低 ${delta}` : '一致';
    const quantDir = directionFromScore(overall.quantScore);
    console.log(`  🔢 量化评分: ${scoreBar(overall.quantScore)}`);
    console.log(`     量化=${overall.quantScore} ${directionMark(quantDir)} | LLM=${overall.score} | 偏差=${deltaStr} | 策略=${dual?.actionPolicy ?? 'n/a'}`);
    if (overall.quantFactors) {
      console.log(formatQuantScoreConsole({
        score: overall.quantScore,
        direction: quantDir,
        factors: overall.quantFactors,
        coverage: overall.quantCoverage ?? 1,
        missingFactors: overall.quantMissingFactors ?? [],
        staleFactors: overall.quantStaleFactors ?? [],
      }, '  '));
    }
  }
  if (advice) {
    console.log(`  💡 ${advice.emoji} ${advice.action}`);
    console.log(`     [${advice.source}] ${advice.headline}`);
    if (advice.source === 'data_gate') {
      console.log(chalk.red(`  ⛔ ${advice.headline}`));
    } else if (advice.source === 'dual_conflict') {
      console.log(chalk.yellow(`  ⚖️ ${advice.headline}`));
    }
  }

  // 四维度一致性检查
  const consistency = checkConsistency([
    { name: '技术面', score: technical.score },
    { name: '基本面', score: fundamental.score },
    { name: '情绪面', score: sentiment.score },
    { name: '基金面', score: fundAnalysis.valuation?.level === 'low' ? 70 : fundAnalysis.valuation?.level === 'high' ? 25 : 50 },
  ]);
  console.log(`  📊  ${consistencyEmoji(consistency.level)} 维度一致性: ${consistency.summary}`);

  // 校准上下文（评分区间 + 可信度）
  if (overall?.calibration?.historicalAccuracy != null) {
    const cal = overall.calibration;
    const pct5 = Math.round(cal.historicalAccuracy! * 100);
    const pct20 = cal.historicalAccuracy20d != null ? Math.round(cal.historicalAccuracy20d * 100) : null;
    const t20 = pct20 != null ? `，20日${pct20}%` : '';
    const sampleNote = (cal.sampleSize ?? 0) < 5
      ? chalk.yellow(` ⚠️ 样本仅${cal.sampleSize}次，仅供参考`)
      : (cal.sampleSize ?? 0) < 20
        ? chalk.yellow(` (样本${cal.sampleSize}次，波动较大)`)
        : '';
    console.log(`  📊 校准: ${cal.scoreRange}区间 5日涨概率${pct5}%${t20} (${cal.systematicBias})${sampleNote}`);
    if (cal.calibrationApplied && cal.calibrationOffset != null && cal.calibrationOffset !== 0) {
      console.log(`  📐 数值校准: 反驳后${cal.rawScore}分 → 偏移${cal.calibrationOffset > 0 ? '+' : ''}${cal.calibrationOffset} → 展示${overall.score}分`);
    }
  } else if (overall?.score) {
    console.log(`  📊 校准: 样本积累中（需≥5次），评分仅供参考`);
  }

  // 情景分析
  console.log(`\n  ⚡ 情景分析`);
  const scenarios = overall?.scenarios;
  if (scenarios) {
    const { base, upside, downside } = scenarios;
    console.log(`  基准 (${base.probability}%): ${base.description} → ${base.action}`);
    console.log(`  上行 (${upside.probability}%): ${upside.description} (触发: ${upside.trigger})`);
    console.log(`  下行 (${downside.probability}%): ${downside.description} (触发: ${downside.trigger})`);
  } else {
    console.log(`  (情景数据暂不可用)`);
  };

  // 四维度摘要
  console.log(`\n  📈 四维度摘要`);
  console.log(`  技术面: ${technical.score}/100 ${directionMark(technical.direction)} — ${technical.summary}`);
  console.log(`  基本面: ${fundamental.score}/100 ${directionMark(fundamental.direction)} — ${fundamental.summary}`);
  console.log(`  情绪面: ${sentiment.score}/100 ${directionMark(sentiment.direction)} — ${sentiment.summary}`);
  console.log(`  基金面: 估值${valuationMark(fundAnalysis.valuation.level)}`);

  // 反驳摘要
  console.log(`\n  🔴 强制反驳摘要`);
  console.log(`  反驳强度: ${rebuttal.rebuttalStrength} | 看空力度: ${rebuttal.bearScore}/100`);
  for (const point of (rebuttal.bearPoints ?? []).slice(0, 3)) {
    console.log(`  · ${point.point} (${point.probability}%概率)`);
  }
  for (const vul of (rebuttal.bullVulnerabilities ?? []).slice(0, 2)) {
    console.log(`  · 看多漏洞: ${vul.vulnerability}`);
  }
  if (rebuttal.adjustedScore) {
    console.log(`  → 详见上方「评分构成」明细`);
  }

  // 双轨策略
  if (horizon !== 'mid' && overall?.shortTerm) {
    console.log(`\n  ⏱️ 短期策略 (日线级别)`);
    console.log(`  操作: ${overall.shortTerm.action ?? 'N/A'}`);
    console.log(`  入场: ${overall.shortTerm.entryZone ?? 'N/A'}`);
    console.log(`  目标: ${overall.shortTerm.target ?? 'N/A'}`);
    console.log(`  止损: ${overall.shortTerm.stopLoss ?? 'N/A'}`);
    console.log(`  品种: ${overall.shortTerm.recommendedProduct ?? 'N/A'}`);
    console.log(`  ⚠️ ${overall.shortTerm.riskWarning ?? 'N/A'}`);
  }

  if (horizon !== 'short' && overall?.midTerm) {
    console.log(`\n  📅 中长期策略 (周线级别)`);
    const mid = overall.midTerm;
    console.log(`  定投: ${mid.investAdvice?.dipInvest === 'increase' ? '加码' : mid.investAdvice?.dipInvest === 'pause' ? '暂停' : '继续'}`);
    console.log(`  仓位: ${mid.investAdvice?.positionAdjust === 'add' ? '加仓' : mid.investAdvice?.positionAdjust === 'reduce' ? '减仓' : '维持'}`);
    console.log(`  推荐基金: ${mid.investAdvice?.recommendedFund ?? 'N/A'}`);
    console.log(`  支撑区: ${mid.keyLevels?.supportZone ?? 'N/A'}`);
    console.log(`  阻力区: ${mid.keyLevels?.resistanceZone ?? 'N/A'}`);
    console.log(`  ⚠️ ${mid.riskWarning ?? 'N/A'}`);
  }

  // 尾部风险
  const tailRiskList = tailRisks ?? [];
  if (tailRiskList.length > 0) {
    console.log(`\n  ⚠️ 尾部风险`);
    for (const risk of tailRiskList) {
      console.log(`  ${risk.probability}% → ${risk.risk}: ${risk.impact} (触发: ${risk.trigger})`);
      console.log(`    对冲: ${risk.mitigation}`);
    }

    // 尾部风险指数（互斥修正，避免虚高）
    const maxCap = getConfig().investment.maxTailRiskIndex * 2.5;
    const { index, rawUnion } = computeTailRiskIndex(tailRiskList, maxCap);
    console.log(`  综合尾部风险指数: ${index.toFixed(1)}%`);
    if (rawUnion - index > 5) {
      console.log(`  （朴素并概率 ${rawUnion.toFixed(1)}%，已做互斥修正）`);
    }
  }

  console.log(separator('═', 55));
}
