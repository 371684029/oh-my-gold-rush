'use strict';

/**
 * GoldRush v2.9 — 信任一致 & 成长一致核心视图与引擎：
 *   1. 双轨实盘成绩单（实盘封板对账 Live Sealed Ledger vs 近 90 日零前视因果回放 Causal Replay）
 *   2. 四维正交有效性体系（方向净胜率 vs 永远看涨 / 双带覆盖与尾险对称 / CRPS+CRPSS+修正改善率 / 经济回撤对照）
 *   3. 成长一致：跨日自学习反馈闭环台账、10/20 日药效验真时间线与纠偏前 vs 纠偏后滚动对比曲线
 */

const { auditDailyTransmissionVeracity } = require('./news-veracity.cjs');
const { evaluateCalibrationDrift } = require('./calibration-drift.cjs');
const {
  getForecastLedgerPath,
  readSealedSnapshots,
  computeFourDimMetrics,
  evaluateSealedLedgerScorecard,
} = require('./forecast-ledger.cjs');
const {
  buildFeedbackLoopSummary,
  getFeedbackLedgerPath,
  syncFeedbackLedgerFile,
} = require('./feedback-ledger.cjs');

let _scorecardCacheKey = null;
let _scorecardCacheVal = null;

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtSigned(v, digits = 1, suffix = '%') {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(digits)}${suffix}`;
}

function fmtSealTypeLabel(t) {
  if (t === 'daily_close_seal') return '收盘封板';
  if (t === 'daily_ai_seal') return 'AI日报封板';
  if (t === 'manual_seal') return '手动封板';
  return '盘中修正';
}

/**
 * 计算双轨实盘成绩单 + 跨日反馈闭环（带内存缓存，严格零前视泄漏）。
 * options: { lookbackTradingDays, docsDir, noCache, persistFeedback }
 */
function buildForecastScorecard(records, buildDailyGoldForecastFn, options = {}) {
  if (!Array.isArray(records) || records.length < 30) return null;

  const lookback = options.lookbackTradingDays ?? 90;
  const docsDir = options.docsDir || null;
  const latestDate = records[records.length - 1]?.date || '';

  const snapshots = docsDir ? readSealedSnapshots(getForecastLedgerPath(docsDir)) : [];
  const cacheKey = `${records.length}|${latestDate}|${lookback}|${snapshots.length}|${snapshots[snapshots.length - 1]?.snapshotId || ''}`;
  if (!options.noCache && _scorecardCacheKey === cacheKey && _scorecardCacheVal) {
    return _scorecardCacheVal;
  }

  const n = records.length;
  const startIdx = Math.max(25, n - lookback);
  const samples5d = [];
  const rawSamples5d = [];
  const replayPoints5d = [];
  const replayRecentRows = [];
  const samples20d = [];
  const rawSamples20d = [];
  const replayPoints20d = [];

  // 统计近 lookback 日内消息面防钓鱼与噪音拦截情况
  const newsAuditCounts = {
    totalAiDays: 0,
    confirmed: 0,
    baitSuspected: 0,
    noiseFiltered: 0,
    quiet: 0,
  };
  for (let i = startIdx; i < n; i++) {
    const rec = records[i];
    if (rec.hasAiReport) newsAuditCounts.totalAiDays++;
    const prev = i > 0 ? records[i - 1] : null;
    const audit = auditDailyTransmissionVeracity(rec, null, prev);
    if (audit.status === 'confirmed') newsAuditCounts.confirmed++;
    else if (audit.status === 'bait_suspected') newsAuditCounts.baitSuspected++;
    else if (audit.status === 'noise_filtered') newsAuditCounts.noiseFiltered++;
    else newsAuditCounts.quiet++;
  }

  const precomputed = typeof buildDailyGoldForecastFn?.prepareContext === 'function'
    ? buildDailyGoldForecastFn.prepareContext(records)
    : null;

  // 5D 已验证样本（步长 2，同时记录 raw / calibrated / 自动纠偏参数，用于四维校验与反馈闭环）
  const maxIdx5 = n - 6;
  let regimeAware5d = 0;
  for (let i = startIdx; i <= maxIdx5; i += 2) {
    const date = records[i].date;
    const fc = buildDailyGoldForecastFn(records, date, [], {
      precomputed,
      onlyHorizons: [5],
      lite: true,
    });
    const h5 = fc?.horizons?.[5];
    const replay = h5?.actualReplay;
    if (!h5?.summary || !Array.isArray(replay) || replay.length < 5) continue;
    if (h5.autoCalibration?.regimeAware) regimeAware5d++;
    const actualPct = replay[4].pct;
    const targetDate = replay[4].date;
    const bq = h5.summary.baselineQuantiles || null;
    const rs = h5.summary.rawSummary || h5.summary;

    samples5d.push({
      date,
      p10: h5.summary.endP10Pct,
      p25: h5.summary.endP25Pct,
      p50: h5.summary.endP50Pct,
      p75: h5.summary.endP75Pct,
      p90: h5.summary.endP90Pct,
      baselineP10: bq?.p10 ?? null,
      baselineP25: bq?.p25 ?? null,
      baselineP50: bq?.p50 ?? null,
      baselineP75: bq?.p75 ?? null,
      baselineP90: bq?.p90 ?? null,
      actualPct,
    });
    rawSamples5d.push({
      date,
      p10: rs.endP10Pct,
      p25: rs.endP25Pct,
      p50: rs.endP50Pct,
      p75: rs.endP75Pct,
      p90: rs.endP90Pct,
      baselineP10: bq?.p10 ?? null,
      baselineP25: bq?.p25 ?? null,
      baselineP50: bq?.p50 ?? null,
      baselineP75: bq?.p75 ?? null,
      baselineP90: bq?.p90 ?? null,
      actualPct,
    });
    replayPoints5d.push({
      date,
      maturedDate: targetDate,
      horizonDays: 5,
      regimeTag: h5.regimeKernel?.regime ?? null,
      regimeLabel: h5.regimeKernel?.label ?? null,
      raw: {
        p10: rs.endP10Pct,
        p25: rs.endP25Pct,
        p50: rs.endP50Pct,
        p75: rs.endP75Pct,
        p90: rs.endP90Pct,
      },
      calibrated: {
        p10: h5.summary.endP10Pct,
        p25: h5.summary.endP25Pct,
        p50: h5.summary.endP50Pct,
        p75: h5.summary.endP75Pct,
        p90: h5.summary.endP90Pct,
      },
      actualPct,
      autoCalibration: {
        applied: Boolean(h5.autoCalibration?.applied),
        biasShiftPct: Number(h5.autoCalibration?.biasShiftPct ?? 0),
        bandScale: Number(h5.autoCalibration?.bandScale ?? 1),
        lowerBandScale: h5.autoCalibration?.lowerBandScale,
        upperBandScale: h5.autoCalibration?.upperBandScale,
        baselineBlendWeight: Number(h5.autoCalibration?.baselineBlendAlpha ?? h5.autoCalibration?.baselineBlendWeight ?? 0),
        regimeAware: Boolean(h5.autoCalibration?.regimeAware),
        safeFallback: Boolean(h5.autoCalibration?.safeFallback),
      },
    });

    let status = 'in_band';
    let statusLabel = '落在带内';
    if (actualPct < h5.summary.endP10Pct) {
      status = 'breach_low';
      statusLabel = '跌穿下沿';
    } else if (actualPct > h5.summary.endP90Pct) {
      status = 'breach_high';
      statusLabel = '涨破上沿';
    } else if (actualPct >= h5.summary.endP25Pct && actualPct <= h5.summary.endP75Pct) {
      status = 'exact_hit';
      statusLabel = '核心带命中';
    }
    const rawErr = Math.abs(actualPct - rs.endP50Pct);
    const calErr = Math.abs(actualPct - h5.summary.endP50Pct);
    replayRecentRows.push({
      asOfDate: date,
      sealedAt: '',
      sealType: 'causal_replay',
      horizonDays: 5,
      targetDate,
      p10Pct: h5.summary.endP10Pct,
      p50Pct: h5.summary.endP50Pct,
      p90Pct: h5.summary.endP90Pct,
      rawP50Pct: rs.endP50Pct,
      actualPct,
      errorPct: Math.round((actualPct - h5.summary.endP50Pct) * 100) / 100,
      status,
      statusLabel,
      calImproved: Math.abs(h5.summary.endP50Pct - rs.endP50Pct) >= 0.02 ? calErr < rawErr : null,
    });
  }

  // 20D 已验证样本（步长 3）
  const maxIdx20 = n - 21;
  let regimeAware20d = 0;
  for (let i = Math.max(25, n - Math.max(lookback, 110)); i <= maxIdx20; i += 3) {
    const date = records[i].date;
    const fc = buildDailyGoldForecastFn(records, date, [], {
      precomputed,
      onlyHorizons: [20],
      lite: true,
    });
    const h20 = fc?.horizons?.[20];
    const replay = h20?.actualReplay;
    if (!h20?.summary || !Array.isArray(replay) || replay.length < 20) continue;
    if (h20.autoCalibration?.regimeAware) regimeAware20d++;
    const actualPct = replay[19].pct;
    const targetDate = replay[19].date;
    const bq = h20.summary.baselineQuantiles || null;
    const rs = h20.summary.rawSummary || h20.summary;

    samples20d.push({
      date,
      p10: h20.summary.endP10Pct,
      p25: h20.summary.endP25Pct,
      p50: h20.summary.endP50Pct,
      p75: h20.summary.endP75Pct,
      p90: h20.summary.endP90Pct,
      baselineP10: bq?.p10 ?? null,
      baselineP25: bq?.p25 ?? null,
      baselineP50: bq?.p50 ?? null,
      baselineP75: bq?.p75 ?? null,
      baselineP90: bq?.p90 ?? null,
      actualPct,
    });
    rawSamples20d.push({
      date,
      p10: rs.endP10Pct,
      p25: rs.endP25Pct,
      p50: rs.endP50Pct,
      p75: rs.endP75Pct,
      p90: rs.endP90Pct,
      baselineP10: bq?.p10 ?? null,
      baselineP25: bq?.p25 ?? null,
      baselineP50: bq?.p50 ?? null,
      baselineP75: bq?.p75 ?? null,
      baselineP90: bq?.p90 ?? null,
      actualPct,
    });
    replayPoints20d.push({
      date,
      maturedDate: targetDate,
      horizonDays: 20,
      regimeTag: h20.regimeKernel?.regime ?? null,
      regimeLabel: h20.regimeKernel?.label ?? null,
      raw: {
        p10: rs.endP10Pct,
        p25: rs.endP25Pct,
        p50: rs.endP50Pct,
        p75: rs.endP75Pct,
        p90: rs.endP90Pct,
      },
      calibrated: {
        p10: h20.summary.endP10Pct,
        p25: h20.summary.endP25Pct,
        p50: h20.summary.endP50Pct,
        p75: h20.summary.endP75Pct,
        p90: h20.summary.endP90Pct,
      },
      actualPct,
      autoCalibration: {
        applied: Boolean(h20.autoCalibration?.applied),
        biasShiftPct: Number(h20.autoCalibration?.biasShiftPct ?? 0),
        bandScale: Number(h20.autoCalibration?.bandScale ?? 1),
        lowerBandScale: h20.autoCalibration?.lowerBandScale,
        upperBandScale: h20.autoCalibration?.upperBandScale,
        baselineBlendWeight: Number(h20.autoCalibration?.baselineBlendAlpha ?? h20.autoCalibration?.baselineBlendWeight ?? 0),
        regimeAware: Boolean(h20.autoCalibration?.regimeAware),
        safeFallback: Boolean(h20.autoCalibration?.safeFallback),
      },
    });
  }

  const fourDim5d = computeFourDimMetrics(samples5d, rawSamples5d, 5);
  const fourDim20d = computeFourDimMetrics(samples20d, rawSamples20d, 20);
  const driftAlert = evaluateCalibrationDrift({
    samples5d,
    samples20d,
    windowSize: 30,
  });

  // 实盘封板对账单（Strict Append-Only Ledger）
  const sealedLedger = evaluateSealedLedgerScorecard(snapshots, records, { minRequiredSamples: 10 });
  const defaultTab = sealedLedger.readyForPrimary ? 'sealed' : 'replay';

  // 成长一致：跨日反馈闭环台账与 10/20 日药效验真
  const feedback5d = buildFeedbackLoopSummary({
    history: replayPoints5d,
    horizonDays: 5,
    maxAsOfDate: latestDate,
  });
  const feedback20d = buildFeedbackLoopSummary({
    history: replayPoints20d,
    horizonDays: 20,
    maxAsOfDate: latestDate,
  });

  if (docsDir && options.persistFeedback !== false) {
    try {
      const fbPath = getFeedbackLedgerPath(docsDir);
      syncFeedbackLedgerFile(fbPath, [...feedback5d.events, ...feedback20d.events]);
    } catch { /* non-blocking persistence */ }
  }

  const result = {
    windowTradingDays: lookback,
    asOfLatestDate: latestDate,
    defaultTab,
    // 兼容旧字段
    horizon5d: fourDim5d.calibration,
    rawHorizon5d: fourDim5d.rawCalibration,
    regimeAware5d,
    horizon20d: fourDim20d.calibration,
    rawHorizon20d: fourDim20d.rawCalibration,
    regimeAware20d,
    // v2.9 新增四维增强 & 双轨实盘 & 反馈闭环
    replayFourDim5d: fourDim5d,
    replayFourDim20d: fourDim20d,
    replayRecentRows: replayRecentRows.slice(-20).reverse(),
    sealedLedger,
    feedbackLoop: {
      5: feedback5d,
      20: feedback20d,
    },
    driftAlert,
    newsAuditCounts,
  };

  if (!options.noCache) {
    _scorecardCacheKey = cacheKey;
    _scorecardCacheVal = result;
  }
  return result;
}

function clearScorecardCache() {
  _scorecardCacheKey = null;
  _scorecardCacheVal = null;
}

function buildHonestVerdictBox(metrics5d, metrics20d, isSealed) {
  const m5 = metrics5d || {};
  const rep5 = m5.calibration || {};
  const bull5 = m5.alwaysBullish || {};
  const econ5 = m5.economic || {};
  const rep20 = metrics20d?.calibration || {};

  if (!rep5.sampleCount || rep5.sampleCount < 6) {
    return `<div class="fc-sc-honest neutral">
      <div class="fc-sc-honest-head"><strong>直白体检：</strong>${isSealed ? '实盘留底样本正在积累中' : '历史核对样本积累中'}</div>
      <div class="fc-sc-honest-body">系统已开启不可篡改每日留底。满 10 笔到期实盘后，这里会直接给出“哪里准、哪里不准、怎么用最划算”的大白话体检结论，绝不拿两三天的运气忽悠你。</div>
    </div>`;
  }

  const cov5 = rep5.coverage80Pct;
  const dir5 = rep5.directionHitRatePct;
  const dir20 = rep20.directionHitRatePct;
  const ddSaved = econ5.ddReductionPct;
  const covGood = cov5 != null && cov5 >= 72 && cov5 <= 88;
  const dirWeak = dir5 != null && rep5.directionTotal >= 8 && dir5 < 45;
  const dirStrong = dir5 != null && rep5.directionTotal >= 8 && dir5 >= 55 && (bull5.excessHitRatePct == null || bull5.excessHitRatePct >= 0);

  const strengths = [];
  const caveats = [];

  if (covGood) {
    strengths.push(`预测区间兜底靠谱（约 ${(cov5 / 10).toFixed(1)}/10 次实盘落在预测带内）`);
  } else if (cov5 != null && cov5 > 88) {
    caveats.push(`预测带目前画得偏宽（命中 ${cov5}%），安全余量大但范围较松`);
  } else if (cov5 != null) {
    caveats.push(`近期行情振幅超出预期，区间兜住率只有 ${cov5}%`);
  }

  if (ddSaved != null && ddSaved >= 1.0) {
    strengths.push(`按信号分批控仓比一直满仓死拿少亏 ${ddSaved.toFixed(1)}% 最大回撤`);
  }

  if (dirWeak) {
    caveats.push(`单猜 5 天短线涨跌方向偏弱（仅 ${dir5}%${dir20 != null ? `，20 天为 ${dir20}%` : ''}）`);
  } else if (dirStrong) {
    strengths.push(`5 天涨跌方向胜率 ${dir5}%，跑赢无脑看涨`);
  }

  let tone = 'good';
  let headline = '区间靠谱 · 方向与风控表现均衡';
  let advice = '可以同时参考中间走势线与上下波动带，分批执行即可。';

  if (!covGood && cov5 != null && cov5 < 68) {
    tone = 'warn';
    headline = '近期行情剧变 · 模型处于降级警戒期';
    advice = '当前市场波动超出历史规律，模型仅供参考，建议大幅降低仓位或先观望，等区间命中率回到 75% 以上再恢复正常使用。';
  } else if (covGood && dirWeak) {
    tone = 'caution';
    headline = '防大跌与画区间靠谱 · 但短线猜涨跌偏弱';
    advice = '说人话：这段时间别拿它重仓赌未来 5 天是涨还是跌，最值钱的用法是看清“最坏可能跌到哪（下沿）”并按提示控制仓位。';
  } else if (dirWeak) {
    tone = 'caution';
    headline = '短线方向把握偏弱 · 建议只看波动范围与仓位控制';
    advice = '近期拐点频发，建议用上下波动带做风险底线，不要因为中位线略微偏多就一把梭哈。';
  }

  const parts = [];
  if (strengths.length) parts.push(`<strong>强项：</strong>${strengths.join('；')}。`);
  if (caveats.length) parts.push(`<strong>短板：</strong>${caveats.join('；')}。`);
  parts.push(`<strong>怎么用最靠谱：</strong>${advice}`);

  return `<div class="fc-sc-honest ${tone}" id="fc-sc-honest-${isSealed ? 'sealed' : 'replay'}">
    <div class="fc-sc-honest-head"><strong>直白体检：</strong>${esc(headline)}</div>
    <div class="fc-sc-honest-body">${parts.join(' ')}</div>
  </div>`;
}

function renderEnhancedTile(title, metrics, regimeAwareDays = 0) {
  const rep = metrics.calibration;
  const rawRep = metrics.rawCalibration;
  const bull = metrics.alwaysBullish;
  const rev = metrics.revisionSkill;
  const econ = metrics.economic;

  const dirWeak = rep.directionTotal >= 8 && rep.directionHitRatePct != null && rep.directionHitRatePct < 45;
  let covCls = rep.calibrationVerdict === 'well_calibrated'
    ? 'good'
    : rep.calibrationVerdict === 'insufficient'
      ? 'neutral'
      : 'warn';
  let badgeLabel = rep.calibrationLabel;

  if (rep.calibrationVerdict === 'well_calibrated' && dirWeak) {
    covCls = 'caution';
    badgeLabel = '区间准 · 方向弱';
  } else if (rep.calibrationVerdict === 'well_calibrated') {
    badgeLabel = '区间校准正常';
  } else if (rep.calibrationVerdict === 'under_covered') {
    badgeLabel = '区间偏窄 · 易越界';
  } else if (rep.calibrationVerdict === 'over_covered') {
    badgeLabel = '区间偏宽 · 偏保守';
  }

  const covStr = rep.coverage80Pct != null ? `${rep.coverage80Pct}%` : '—';
  const tailStr = rep.lowerTailBreachPct != null && rep.upperTailBreachPct != null
    ? `跌穿下沿 ${rep.lowerTailBreachPct}% · 涨破上沿 ${rep.upperTailBreachPct}% · 常见区命中 ${rep.coverage50Pct ?? '—'}%`
    : `理想 75%–85% · 样本 ${rep.sampleCount}`;

  const dirStr = rep.directionHitRatePct != null
    ? `${rep.directionHitRatePct}% (${rep.directionHits}/${rep.directionTotal})`
    : '—';
  const callRateBit = rep.directionalCallRatePct != null ? ` · 出方向 ${rep.directionalCallRatePct}%` : '';
  const bullSub = bull && bull.alwaysBullishHitRatePct != null
    ? `对比无脑看涨 ${bull.alwaysBullishHitRatePct}%（差值 ${fmtSigned(bull.excessHitRatePct, 1)}）${callRateBit}`
    : (rep.directionWilson95 ? `95%置信区间 ${rep.directionWilson95.lowPct}%–${rep.directionWilson95.highPct}%${callRateBit}` : '有效方向样本积累中');

  const crpsStr = rep.meanCrps != null ? `${rep.meanCrps.toFixed(2)}%` : '—';
  const crpssStr = rep.crpss != null ? fmtSigned(rep.crpss * 100, 1) : '—';
  const revSub = rev && rev.improvementRatePct != null
    ? `比历史平均 ${crpssStr} · 纠偏更准 ${rev.improvementRatePct}% (${rev.improvedCount}/${rev.totalCount})`
    : `比历史平均 ${crpssStr}`;

  const econVal = econ && econ.paperMaxDdPct != null
    ? `${econ.paperMaxDdPct.toFixed(1)}%`
    : '—';
  const ddDeltaTxt = econ && econ.ddReductionPct != null
    ? (econ.ddReductionPct >= 0 ? `少亏 ${econ.ddReductionPct.toFixed(1)}%` : `多亏 ${Math.abs(econ.ddReductionPct).toFixed(1)}%`)
    : '';
  const econSub = econ && econ.buyHoldMaxDdPct != null
    ? `满仓死拿回撤 ${econ.buyHoldMaxDdPct.toFixed(1)}%（${ddDeltaTxt}）· 模拟收益 ${fmtSigned(econ.paperReturnPct, 1)}`
    : '独立周期积累中';

  let autoDeltaHtml = '';
  if (rawRep && rawRep.coverage80Pct != null && rep.coverage80Pct != null && rawRep.meanCrps != null && rep.meanCrps != null) {
    const covMoved = rawRep.coverage80Pct !== rep.coverage80Pct;
    const crpsMoved = Math.abs(rawRep.meanCrps - rep.meanCrps) >= 0.005;
    const loMoved = rawRep.lowerTailBreachPct != null && rep.lowerTailBreachPct != null && rawRep.lowerTailBreachPct !== rep.lowerTailBreachPct;
    if (covMoved || crpsMoved || loMoved) {
      const crpsBetter = rep.meanCrps <= rawRep.meanCrps;
      const covCloser = Math.abs(rep.coverage80Pct - 80) <= Math.abs(rawRep.coverage80Pct - 80);
      const tone = (covCloser || crpsBetter) ? 'improved' : 'neutral';
      const loPart = loMoved
        ? `<span>· 跌穿下沿 <strong>${rawRep.lowerTailBreachPct}% → ${rep.lowerTailBreachPct}%</strong></span>`
        : '';
      const regPart = regimeAwareDays > 0
        ? `<span>· 分环境纠偏 <strong>${regimeAwareDays}/${rep.sampleCount}</strong> 天</span>`
        : '';
      autoDeltaHtml = `<div class="fc-cal-autocal ${tone}">
        <span>自动纠偏效果：</span>
        <span>区间兜住 <strong>${rawRep.coverage80Pct}% → ${rep.coverage80Pct}%</strong></span>
        ${loPart}
        <span>· 综合误差 <strong>${rawRep.meanCrps.toFixed(2)}% → ${rep.meanCrps.toFixed(2)}%</strong></span>
        ${regPart}
      </div>`;
    }
  }

  return `<div class="fc-cal-card">
    <div class="fc-cal-head">
      <span class="fc-cal-title">${esc(title)}</span>
      <span class="fc-cal-badge ${covCls}">${esc(badgeLabel)} · ${rep.sampleCount} 笔</span>
    </div>
    <div class="fc-cal-metrics fc-cal-metrics-4">
      <div class="fc-cal-m" title="过滤掉涨跌幅不到 0.2% 的持平震荡日后，看模型猜涨跌的命中率，并与「永远看涨」笨办法对比">
        <div class="fc-cal-k">1. 猜涨跌准不准</div>
        <div class="fc-cal-v">${esc(dirStr)}</div>
        <div class="fc-cal-s">${esc(bullSub)}</div>
      </div>
      <div class="fc-cal-m" title="实盘收盘价落在 80% 预测波动带 (P10–P90) 内的比例，理想落在 75%–85% 之间（太低易踏空急跌，太高说明画得太松）">
        <div class="fc-cal-k">2. 预测区间兜不兜得住</div>
        <div class="fc-cal-v">${esc(covStr)}</div>
        <div class="fc-cal-s">${esc(tailStr)}</div>
      </div>
      <div class="fc-cal-m" title="CRPS 综合概率误差（越小越准），以及自动纠偏后的中位预测比原始模型更接近实盘的比例">
        <div class="fc-cal-k">3. 平均误差与纠偏效果</div>
        <div class="fc-cal-v">${esc(crpsStr)}</div>
        <div class="fc-cal-s">${esc(revSub)}</div>
      </div>
      <div class="fc-cal-m" title="严格无杠杆、无未来函数：按模型强弱动态调仓（25%–90%）的最大回撤 vs 始终 100% 满仓死拿的最大回撤">
        <div class="fc-cal-k">4. 按提示控仓少亏多少</div>
        <div class="fc-cal-v">${esc(econVal)}</div>
        <div class="fc-cal-s">${esc(econSub)}</div>
      </div>
    </div>
    ${autoDeltaHtml}
  </div>`;
}

function renderReconciliationTableHtml(rows, tableId, isSealed) {
  if (!rows || !rows.length) {
    return `<div class="fc-recon-empty">${isSealed
      ? '每日自动封存留底已启动：首批留底快照将在 5 个交易日收盘后自动核对，并在这里逐笔摊开晒单。'
      : '暂无已到期对账样本。'}</div>`;
  }
  const bodyHtml = rows.map(r => {
    const revCell = r.calImproved == null
      ? '<span style="color:var(--text-3)">未调中位</span>'
      : r.calImproved
        ? '<span class="tone-bull">纠偏更近 ✓</span>'
        : '<span style="color:var(--text-2)">原始更近</span>';
    return `<tr>
      <td>${esc(r.asOfDate)}${isSealed ? `<span class="fc-recon-sub"> · ${esc(fmtSealTypeLabel(r.sealType))}</span>` : ''}</td>
      <td>${esc(r.targetDate)}</td>
      <td>${fmtSigned(r.p50Pct, 2)} <span class="fc-recon-sub">(${fmtSigned(r.p10Pct, 1)} ～ ${fmtSigned(r.p90Pct, 1)})</span></td>
      <td class="${r.actualPct >= 0 ? 'tone-bull' : 'tone-bear'}">${fmtSigned(r.actualPct, 2)}</td>
      <td><span class="fc-ref-status ${esc(r.status)}">${esc(r.statusLabel)}</span></td>
      <td>${revCell}</td>
    </tr>`;
  }).join('');

  return `<details class="fc-recon-details" id="${esc(tableId)}">
    <summary class="fc-recon-summary">点开逐笔核对：最近 ${rows.length} 次 5 日预测 vs 真实收盘</summary>
    <div class="fc-audit-wrap">
      <table class="fc-ref-table">
        <thead>
          <tr>
            <th>哪天做的预测</th>
            <th>5 天后到期日</th>
            <th>当时预测涨跌 (波动带)</th>
            <th>实际涨跌</th>
            <th>区间兜住没</th>
            <th>自动纠偏帮上忙没</th>
          </tr>
        </thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    </div>
  </details>`;
}

/** 渲染 `/forecast` 页面的「预测准不准」双轨四维实盘成绩单 HTML */
function renderForecastScorecardHtml(scorecard, sourceHealth = []) {
  if (!scorecard) return '';

  const na = scorecard.newsAuditCounts || {};
  const openSources = (sourceHealth || []).filter(s => s.state === 'open');
  const healthText = openSources.length > 0
    ? `外部行情源临时保护中: ${openSources.map(s => `${s.source}(${s.cooldownRemainingSec}s)`).join(', ')}`
    : '外部数据源正常';

  const sl = scorecard.sealedLedger || {
    totalSnapshots: 0,
    uniqueDates: 0,
    matured5dCount: 0,
    matured20dCount: 0,
    readyForPrimary: false,
    minRequiredSamples: 10,
    horizon5d: scorecard.replayFourDim5d,
    horizon20d: scorecard.replayFourDim20d,
    recentRows: [],
  };

  const defaultTab = scorecard.defaultTab === 'sealed' ? 'sealed' : 'replay';
  const progressPct = Math.min(100, Math.round((sl.matured5dCount / Math.max(1, sl.minRequiredSamples)) * 100));

  const sealedNotice = sl.readyForPrimary
    ? `每日封存留底已积累 <strong>${sl.uniqueDates}</strong> 天（已到期摊牌：5 日 <strong>${sl.matured5dCount}</strong> 笔 · 20 日 <strong>${sl.matured20dCount}</strong> 笔），历史记录只增不改、绝不事后改卷。`
    : `实盘留底积累中（已到期 <strong>${sl.matured5dCount}/${sl.minRequiredSamples}</strong> 笔 · 已封存 <strong>${sl.uniqueDates}</strong> 天）：满 ${sl.minRequiredSamples} 笔前默认展示「近 ${scorecard.windowTradingDays} 天不偷看未来实测」，避免样本太少产生误导。`;

  return `<section class="fc-scorecard-panel glass-strong" id="fc-scorecard-panel" aria-label="预测准不准实盘对账成绩单">
    <div class="fc-cal-topbar">
      <div>
        <h3 class="fc-cal-main-title">预测准不准？实盘对账成绩单</h3>
        <div class="fc-cal-submeta">
          <span>假消息拦截：核实有效 ${na.confirmed || 0} 天 · 拦截诱多/诱空 ${na.baitSuspected || 0} 天 · 滤除杂音 ${na.noiseFiltered || 0} 天</span>
          <span aria-hidden="true">·</span>
          <span class="${openSources.length > 0 ? 'tone-bear' : 'tone-bull'}">${esc(healthText)}</span>
        </div>
      </div>
      <div class="fc-segmented fc-sc-tabs" role="tablist" aria-label="成绩单数据源切换">
        <button type="button" role="tab" class="fc-seg-btn ${defaultTab === 'sealed' ? 'active' : ''}" id="tab-sc-sealed" aria-selected="${defaultTab === 'sealed'}" onclick="setScorecardTab('sealed')">实盘留底对账 (${sl.matured5dCount})</button>
        <button type="button" role="tab" class="fc-seg-btn ${defaultTab === 'replay' ? 'active' : ''}" id="tab-sc-replay" aria-selected="${defaultTab === 'replay'}" onclick="setScorecardTab('replay')">近 ${scorecard.windowTradingDays} 天不偷看未来实测</button>
      </div>
    </div>

    <div class="fc-sc-progress-bar">
      <div class="fc-sc-progress-text">${sealedNotice}</div>
      ${!sl.readyForPrimary ? `<div class="fc-sc-meter" aria-label="实盘留底积累进度 ${progressPct}%"><div class="fc-sc-meter-fill" style="width:${progressPct}%"></div></div>` : ''}
    </div>

    <div id="fc-sc-pane-sealed" class="fc-sc-pane" ${defaultTab === 'sealed' ? '' : 'hidden'}>
      ${buildHonestVerdictBox(sl.horizon5d, sl.horizon20d, true)}
      <div class="fc-cal-grid">
        ${renderEnhancedTile('5 交易日实盘留底对账（锁死不可改）', sl.horizon5d, 0)}
        ${renderEnhancedTile('20 交易日实盘留底对账（锁死不可改）', sl.horizon20d, 0)}
      </div>
      ${renderReconciliationTableHtml(sl.recentRows, 'fc-recon-sealed', true)}
    </div>

    <div id="fc-sc-pane-replay" class="fc-sc-pane" ${defaultTab === 'replay' ? '' : 'hidden'}>
      ${buildHonestVerdictBox(scorecard.replayFourDim5d, scorecard.replayFourDim20d, false)}
      <div class="fc-cal-grid">
        ${renderEnhancedTile('5 交易日实测成绩（近 ' + scorecard.windowTradingDays + ' 天模拟）', scorecard.replayFourDim5d, scorecard.regimeAware5d || 0)}
        ${renderEnhancedTile('20 交易日实测成绩（近 ' + Math.max(scorecard.windowTradingDays, 110) + ' 天模拟）', scorecard.replayFourDim20d, scorecard.regimeAware20d || 0)}
      </div>
      ${renderReconciliationTableHtml(scorecard.replayRecentRows, 'fc-recon-replay', false)}
    </div>
  </section>`;
}

function renderRollingCurveSvg(series) {
  if (!Array.isArray(series) || series.length < 3) {
    return '<div class="fc-fb-empty">纠偏前后对比曲线样本积累中（至少需要 8 笔已到期实盘记录）</div>';
  }
  const W = 540;
  const H = 152;
  const padL = 42;
  const padR = 16;
  const padT = 18;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const toX = (i) => padL + (i / Math.max(1, series.length - 1)) * innerW;
  const toY = (pct) => {
    const clamped = Math.max(30, Math.min(100, pct));
    return padT + innerH - ((clamped - 30) / 70) * innerH;
  };

  const y75 = toY(75);
  const y85 = toY(85);
  const rawPts = series.map((p, i) => `${toX(i).toFixed(1)},${toY(p.rawCoverage80Pct).toFixed(1)}`).join(' ');
  const calPts = series.map((p, i) => `${toX(i).toFixed(1)},${toY(p.calCoverage80Pct).toFixed(1)}`).join(' ');
  const last = series[series.length - 1];
  const first = series[0];

  return `<div class="fc-fb-chart-wrap">
    <div class="fc-fb-chart-head">
      <span>不纠偏 vs 自动纠偏 · 预测区间兜住率变化（绿色带是 75%–85% 理想区）</span>
      <span class="fc-fb-chart-stat">最新：不纠偏 ${last.rawCoverage80Pct}% → 纠偏后 <strong>${last.calCoverage80Pct}%</strong> · 误差 ${last.rawCrpsPct.toFixed(2)}% → <strong>${last.calCrpsPct.toFixed(2)}%</strong></span>
    </div>
    <svg class="fc-fb-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="纠偏前后预测区间兜住率对比曲线">
      <rect x="${padL}" y="${y85.toFixed(1)}" width="${innerW}" height="${(y75 - y85).toFixed(1)}" fill="rgba(22,163,74,0.10)"/>
      ${[40, 60, 80, 100].map(v => {
        const y = toY(v);
        return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="rgba(15,23,42,0.08)" stroke-width="1"/>
          <text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="10" font-family="var(--mono)">${v}%</text>`;
      }).join('')}
      <polyline fill="none" stroke="#94a3b8" stroke-width="1.6" stroke-dasharray="4 3" points="${rawPts}"/>
      <polyline fill="none" stroke="#b8860b" stroke-width="2.4" stroke-linejoin="round" points="${calPts}"/>
      <circle cx="${toX(series.length - 1).toFixed(1)}" cy="${toY(last.calCoverage80Pct).toFixed(1)}" r="3.6" fill="#b8860b" stroke="#fff" stroke-width="1.4"/>
      <text x="${padL}" y="${H - 6}" fill="#64748b" font-size="10" font-family="var(--mono)">${esc(first.date.slice(5))}</text>
      <text x="${W - padR}" y="${H - 6}" text-anchor="end" fill="#64748b" font-size="10" font-family="var(--mono)">${esc(last.date.slice(5))}</text>
    </svg>
    <div class="fc-fb-chart-legend">
      <span><i style="border-top:2px dashed #94a3b8"></i>假如不自动纠偏（原始模型）</span>
      <span><i style="border-top:2.5px solid #b8860b"></i>开启自动纠偏（当前实盘）</span>
      <span><i style="background:rgba(22,163,74,0.18);height:8px"></i>75%–85% 理想区间</span>
    </div>
  </div>`;
}

function renderFeedbackPaneInner(fb) {
  if (!fb) {
    return '<div class="fc-fb-empty">暂无自学习调整记录</div>';
  }
  const stateCls = fb.loopState === 'healthy' ? 'good' : fb.loopState === 'tightening' ? 'caution' : 'warn';
  const eventsHtml = (fb.events && fb.events.length)
    ? fb.events.map(ev => {
        const stCls = ev.followupStatus === 'improved'
          ? 'good'
          : ev.followupStatus === 'degraded'
            ? 'warn'
            : 'neutral';
        const outcomeText = ev.followupMetrics
          ? ev.followupMetrics.summaryText
          : `调整后等待满 ${ev.followupHorizonSamples} 笔到期实盘，自动回填改得好不好`;
        return `<article class="fc-fb-event">
          <div class="fc-fb-ev-head">
            <span class="fc-fb-ev-date">${esc(ev.date)}</span>
            <strong class="fc-fb-ev-cat">${esc(ev.categoryLabel)}</strong>
            <span class="fc-fb-ev-status ${stCls}">${esc(ev.followupLabel)}</span>
          </div>
          <div class="fc-fb-steps">
            <div><span class="fc-fb-step-k">1. 发现偏差</span>${esc(ev.triggerSummary)}</div>
            <div><span class="fc-fb-step-k">2. 原因排查</span>${esc(ev.rootCause)}</div>
            <div><span class="fc-fb-step-k">3. 自动调参</span><code>${esc(ev.beforeParams)}</code> → <code>${esc(ev.afterParams)}</code></div>
            <div><span class="fc-fb-step-k">4. 后续实测</span>${esc(outcomeText)}</div>
          </div>
        </article>`;
      }).join('')
    : '<div class="fc-fb-empty">近 90 个交易日内模型运行平稳，没有触发大幅调参或失准警戒。</div>';

  return `<div class="fc-fb-summary-strip">
    <span class="fc-cal-badge ${stateCls}">${esc(fb.loopLabel)}</span>
    <span class="fc-fb-summary-txt">${esc(fb.loopSummary)}</span>
    <span class="fc-fb-verified-meta">累计调参 ${fb.totalEvents} 次 · 实测见效 ${fb.verifiedImprovedCount}/${fb.verifiedTotalCount}</span>
  </div>
  <div class="fc-fb-latest-line">${esc(fb.latestImprovementLine)}</div>
  ${renderRollingCurveSvg(fb.rollingSeries)}
  <div class="fc-fb-timeline">${eventsHtml}</div>`;
}

/** 渲染 `/forecast` 页面的「猜偏了怎么改」系统自学习与效果验证时间线 HTML */
function renderFeedbackLoopHtml(feedbackLoop) {
  if (!feedbackLoop || (!feedbackLoop[5] && !feedbackLoop[20])) return '';
  return `<section class="fc-feedback-panel glass-strong" id="fc-feedback-panel" aria-label="系统自学习与效果验证">
    <div class="fc-cal-topbar">
      <div>
        <h3 class="fc-cal-main-title">猜偏了怎么改？系统自学习与效果验证</h3>
        <div class="fc-cal-submeta">
          <span>四步公开留痕：到期发现偏差 → 自动找原因 → 调整参数留底 → 过 10/20 天看实盘检验改得管不管用</span>
        </div>
      </div>
      <div class="fc-segmented" role="tablist" aria-label="自学习记录周期切换">
        <button type="button" role="tab" class="fc-seg-btn active" id="tab-fb-5" aria-selected="true" onclick="setFeedbackHorizon('5')">5 日短线模型</button>
        <button type="button" role="tab" class="fc-seg-btn" id="tab-fb-20" aria-selected="false" onclick="setFeedbackHorizon('20')">20 日波段模型</button>
      </div>
    </div>
    <div id="fc-fb-pane-5" class="fc-fb-pane">${renderFeedbackPaneInner(feedbackLoop[5])}</div>
    <div id="fc-fb-pane-20" class="fc-fb-pane" hidden>${renderFeedbackPaneInner(feedbackLoop[20])}</div>
  </section>`;
}

/**
 * V28-03: 渲染全站统一的顶部失准漂移降级提示条（健康时不渲染任何多余横幅）。
 */
function renderDriftBannerHtml(driftAlert, actionHref = '/forecast#fc-scorecard-panel') {
  if (!driftAlert || !driftAlert.triggered) return '';
  const isAlert = driftAlert.level === 'alert';
  const cls = isAlert ? 'drift-banner drift-alert' : 'drift-banner drift-watch';
  const tag = isAlert ? '失准漂移警戒' : '校准漂移观察';
  return `<section class="${cls}" id="calibration-drift-banner" role="status" aria-live="polite">
    <div class="drift-banner-body">
      <div class="drift-banner-head">
        <span class="drift-banner-tag">${esc(tag)}</span>
        <strong class="drift-banner-title">${esc(driftAlert.bannerTitle)}</strong>
      </div>
      <p class="drift-banner-detail">${esc(driftAlert.bannerDetail)}</p>
    </div>
    <a class="drift-banner-link" href="${esc(actionHref)}">查看实盘校准 →</a>
  </section>`;
}

module.exports = {
  buildForecastScorecard,
  clearScorecardCache,
  renderForecastScorecardHtml,
  renderFeedbackLoopHtml,
  renderDriftBannerHtml,
};
