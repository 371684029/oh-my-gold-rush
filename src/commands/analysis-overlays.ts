// v2.9 E3 — analysis 命令覆盖层（红档 / 双分冲突）

import type { GoldAnalysisReport } from '../types/analysis.js';
import type { DataQualityGate } from '../utils/data-quality-gate.js';
import { nonActionableAdvice } from '../utils/data-quality-gate.js';
import type { DualScoreVerdict } from '../utils/dual-score.js';

export function applyNonActionableOverlay(report: GoldAnalysisReport, gate: DataQualityGate): void {
  const na = nonActionableAdvice();
  if (report.overall?.shortTerm) {
    report.overall.shortTerm.action = na.action;
    report.overall.shortTerm.riskWarning = `${na.headline}；原因：${gate.reasons.join('；')}`;
  }
  if (report.overall?.midTerm) {
    report.overall.midTerm.investAdvice = {
      ...report.overall.midTerm.investAdvice,
      dipInvest: 'pause',
      positionAdjust: 'hold',
      recommendedFund: report.overall.midTerm.investAdvice?.recommendedFund ?? 'N/A',
    };
    report.overall.midTerm.riskWarning = `${na.headline}；原因：${gate.reasons.join('；')}`;
  }
}

export function applyDualHoldOverlay(report: GoldAnalysisReport, dual: DualScoreVerdict): void {
  const ov = dual.actionOverride;
  if (!ov) return;
  if (report.overall?.shortTerm) {
    report.overall.shortTerm.action = ov.action;
    report.overall.shortTerm.riskWarning = ov.headline;
  }
  if (report.overall?.midTerm) {
    report.overall.midTerm.investAdvice = {
      ...report.overall.midTerm.investAdvice,
      dipInvest: 'continue',
      positionAdjust: 'hold',
      recommendedFund: report.overall.midTerm.investAdvice?.recommendedFund ?? 'N/A',
    };
    report.overall.midTerm.riskWarning = ov.headline;
  }
}