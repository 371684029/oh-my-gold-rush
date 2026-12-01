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
        baselineBlendWeight: Number(h5.autoCalibration?.baselineBlendWeight ?? 0),
        regimeAware: Boolean(h5.autoCalibration?.regimeAware),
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
        baselineBlendWeight: Number(h20.autoCalibration?.baselineBlendWeight ?? 0),
        regimeAware: Boolean(h20.autoCalibration?.regimeAware),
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

function renderEnhancedTile(title, metrics, regimeAwareDays = 0) {
  const rep = metrics.calibration;
  const rawRep = metrics.rawCalibration;
  const bull = metrics.alwaysBullish;
  const rev = metrics.revisionSkill;
  const econ = metrics.economic;

  const covCls = rep.calibrationVerdict === 'well_calibrated'
    ? 'good'
    : rep.calibrationVerdict === 'insufficient'
      ? 'neutral'
      : 'warn';

  const covStr = rep.coverage80Pct != null ? `${rep.coverage80Pct}%` : '—';
  const tailStr = rep.lowerTailBreachPct != null && rep.upperTailBreachPct != null
    ? `下/上越界 ${rep.lowerTailBreachPct}% / ${rep.upperTailBreachPct}% · 核心带 ${rep.coverage50Pct ?? '—'}%`
    : `目标 75%–85% · 样本 ${rep.sampleCount}`;

  const dirStr = rep.directionHitRatePct != null
    ? `${rep.directionHitRatePct}% (${rep.directionHits}/${rep.directionTotal})`
    : '—';
  const bullSub = bull && bull.alwaysBullishHitRatePct != null
    ? `vs 永远看涨 ${bull.alwaysBullishHitRatePct}% (${fmtSigned(bull.excessHitRatePct, 1)})`
    : (rep.directionWilson95 ? `95%CI ${rep.directionWilson95.lowPct}%–${rep.directionWilson95.highPct}%` : '样本积累中');

  const crpsStr = rep.meanCrps != null ? `${rep.meanCrps.toFixed(2)}%` : '—';
  const crpssStr = rep.crpss != null ? fmtSigned(rep.crpss * 100, 1) : '—';
  const revSub = rev && rev.improvementRatePct != null
    ? `较基准 ${crpssStr} · 修正改善 ${rev.improvementRatePct}% (${rev.improvedCount}/${rev.totalCount})`
    : `较基准 ${crpssStr}`;

  const econVal = econ && econ.paperMaxDdPct != null
    ? `${econ.paperMaxDdPct.toFixed(1)}%`
    : '—';
  const econSub = econ && econ.buyHoldMaxDdPct != null
    ? `死拿回撤 ${econ.buyHoldMaxDdPct.toFixed(1)}% · 控仓收益 ${fmtSigned(econ.paperReturnPct, 1)}`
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
        ? `<span>· 下越界 <strong>${rawRep.lowerTailBreachPct}% → ${rep.lowerTailBreachPct}%</strong></span>`
        : '';
      const regPart = regimeAwareDays > 0
        ? `<span>· 分体制纠偏 <strong>${regimeAwareDays}/${rep.sampleCount}</strong> 天</span>`
        : '';
      autoDeltaHtml = `<div class="fc-cal-autocal ${tone}">
        <span>自动纠偏实测：</span>
        <span>覆盖 <strong>${rawRep.coverage80Pct}% → ${rep.coverage80Pct}%</strong></span>
        ${loPart}
        <span>· CRPS <strong>${rawRep.meanCrps.toFixed(2)}% → ${rep.meanCrps.toFixed(2)}%</strong></span>
        ${regPart}
      </div>`;
    }
  }

  return `<div class="fc-cal-card">
    <div class="fc-cal-head">
      <span class="fc-cal-title">${esc(title)}</span>
      <span class="fc-cal-badge ${covCls}">${esc(rep.calibrationLabel)} · 样本 ${rep.sampleCount}</span>
    </div>
    <div class="fc-cal-metrics fc-cal-metrics-4">
      <div class="fc-cal-m">
        <div class="fc-cal-k">1. 方向净胜率</div>
        <div class="fc-cal-v">${esc(dirStr)}</div>
        <div class="fc-cal-s">${esc(bullSub)}</div>
      </div>
      <div class="fc-cal-m">
        <div class="fc-cal-k">2. 区间与尾险校准</div>
        <div class="fc-cal-v">${esc(covStr)}</div>
        <div class="fc-cal-s">${esc(tailStr)}</div>
      </div>
      <div class="fc-cal-m">
        <div class="fc-cal-k">3. 概率技巧与修正改善</div>
        <div class="fc-cal-v">${esc(crpsStr)}</div>
        <div class="fc-cal-s">${esc(revSub)}</div>
      </div>
      <div class="fc-cal-m">
        <div class="fc-cal-k">4. 经济控仓最大回撤</div>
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
      ? '实盘封板已自动启用，首批封板快照将在满 5 个交易日收盘后自动核销并列出逐笔对账记录。'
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
    <summary class="fc-recon-summary">展开最近 ${rows.length} 笔 5 日预测逐日对账明细</summary>
    <div class="fc-audit-wrap">
      <table class="fc-ref-table">
        <thead>
          <tr>
            <th>预测基准日</th>
            <th>到期目标日</th>
            <th>当时预测 P50 (P10 ～ P90)</th>
            <th>5日实盘</th>
            <th>区间判定</th>
            <th>自动纠偏效果</th>
          </tr>
        </thead>
        <tbody>${bodyHtml}</tbody>
      </table>
    </div>
  </details>`;
}

/** 渲染 `/forecast` 页面的「信任一致」双轨四维实盘成绩单 HTML */
function renderForecastScorecardHtml(scorecard, sourceHealth = []) {
  if (!scorecard) return '';

  const na = scorecard.newsAuditCounts || {};
  const openSources = (sourceHealth || []).filter(s => s.state === 'open');
  const healthText = openSources.length > 0
    ? `数据源熔断保护中: ${openSources.map(s => `${s.source}(${s.cooldownRemainingSec}s)`).join(', ')}`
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
    ? `不可篡改封板账本已累计 <strong>${sl.uniqueDates}</strong> 个交易日（已到期核销 5 日 <strong>${sl.matured5dCount}</strong> 笔 · 20 日 <strong>${sl.matured20dCount}</strong> 笔），绝不事后改写。`
    : `实盘封板积累中（已到期 <strong>${sl.matured5dCount}/${sl.minRequiredSamples}</strong> 笔 · 已封板 <strong>${sl.uniqueDates}</strong> 天）：满 ${sl.minRequiredSamples} 笔前默认参考「近 ${scorecard.windowTradingDays} 日因果回放」，杜绝小样本误导。`;

  return `<section class="fc-scorecard-panel glass-strong" id="fc-scorecard-panel" aria-label="双轨四维实盘校准成绩单">
    <div class="fc-cal-topbar">
      <div>
        <h3 class="fc-cal-main-title">信任一致 · 双轨四维预测校验成绩单</h3>
        <div class="fc-cal-submeta">
          <span>防钓鱼审计：实证 ${na.confirmed || 0} 天 · 拦截钓鱼 ${na.baitSuspected || 0} 天 · 滤除噪音 ${na.noiseFiltered || 0} 天</span>
          <span aria-hidden="true">·</span>
          <span class="${openSources.length > 0 ? 'tone-bear' : 'tone-bull'}">${esc(healthText)}</span>
        </div>
      </div>
      <div class="fc-segmented fc-sc-tabs" role="tablist" aria-label="成绩单数据源切换">
        <button type="button" role="tab" class="fc-seg-btn ${defaultTab === 'sealed' ? 'active' : ''}" id="tab-sc-sealed" aria-selected="${defaultTab === 'sealed'}" onclick="setScorecardTab('sealed')">实盘封板对账 (${sl.matured5dCount})</button>
        <button type="button" role="tab" class="fc-seg-btn ${defaultTab === 'replay' ? 'active' : ''}" id="tab-sc-replay" aria-selected="${defaultTab === 'replay'}" onclick="setScorecardTab('replay')">近 ${scorecard.windowTradingDays} 日因果回放</button>
      </div>
    </div>

    <div class="fc-sc-progress-bar">
      <div class="fc-sc-progress-text">${sealedNotice}</div>
      ${!sl.readyForPrimary ? `<div class="fc-sc-meter" aria-label="封板样本积累进度 ${progressPct}%"><div class="fc-sc-meter-fill" style="width:${progressPct}%"></div></div>` : ''}
    </div>

    <div id="fc-sc-pane-sealed" class="fc-sc-pane" ${defaultTab === 'sealed' ? '' : 'hidden'}>
      <div class="fc-cal-grid">
        ${renderEnhancedTile('5 交易日实盘封板对账（不可篡改）', sl.horizon5d, 0)}
        ${renderEnhancedTile('20 交易日实盘封板对账（不可篡改）', sl.horizon20d, 0)}
      </div>
      ${renderReconciliationTableHtml(sl.recentRows, 'fc-recon-sealed', true)}
    </div>

    <div id="fc-sc-pane-replay" class="fc-sc-pane" ${defaultTab === 'replay' ? '' : 'hidden'}>
      <div class="fc-cal-grid">
        ${renderEnhancedTile('5 交易日预测校验（近 ' + scorecard.windowTradingDays + ' 日零前视回放）', scorecard.replayFourDim5d, scorecard.regimeAware5d || 0)}
        ${renderEnhancedTile('20 交易日预测校验（近 ' + Math.max(scorecard.windowTradingDays, 110) + ' 日零前视回放）', scorecard.replayFourDim20d, scorecard.regimeAware20d || 0)}
      </div>
      ${renderReconciliationTableHtml(scorecard.replayRecentRows, 'fc-recon-replay', false)}
    </div>
  </section>`;
}

function renderRollingCurveSvg(series) {
  if (!Array.isArray(series) || series.length < 3) {
    return '<div class="fc-fb-empty">滚动对比曲线样本积累中（至少需要 8 笔已到期实盘观测）</div>';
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
      <span>纠偏前 vs 纠偏后 · 滚动 P10–P90 覆盖率演化（绿色阴影为 75%–85% 健康目标带）</span>
      <span class="fc-fb-chart-stat">最新：原始 ${last.rawCoverage80Pct}% → 纠偏后 <strong>${last.calCoverage80Pct}%</strong> · CRPS ${last.rawCrpsPct.toFixed(2)}% → <strong>${last.calCrpsPct.toFixed(2)}%</strong></span>
    </div>
    <svg class="fc-fb-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="纠偏前后滚动覆盖率对比曲线">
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
      <span><i style="border-top:2px dashed #94a3b8"></i>假如不自动纠偏（原始）</span>
      <span><i style="border-top:2.5px solid #b8860b"></i>开启自动纠偏（实盘）</span>
      <span><i style="background:rgba(22,163,74,0.18);height:8px"></i>75%–85% 理想覆盖带</span>
    </div>
  </div>`;
}

function renderFeedbackPaneInner(fb) {
  if (!fb) {
    return '<div class="fc-fb-empty">暂无反馈闭环记录</div>';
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
          : `调整后等待满 ${ev.followupHorizonSamples} 笔到期实盘自动回填药效`;
        return `<article class="fc-fb-event">
          <div class="fc-fb-ev-head">
            <span class="fc-fb-ev-date">${esc(ev.date)}</span>
            <strong class="fc-fb-ev-cat">${esc(ev.categoryLabel)}</strong>
            <span class="fc-fb-ev-status ${stCls}">${esc(ev.followupLabel)}</span>
          </div>
          <div class="fc-fb-steps">
            <div><span class="fc-fb-step-k">1. 触发误差</span>${esc(ev.triggerSummary)}</div>
            <div><span class="fc-fb-step-k">2. 自动归因</span>${esc(ev.rootCause)}</div>
            <div><span class="fc-fb-step-k">3. 参数调整</span><code>${esc(ev.beforeParams)}</code> → <code>${esc(ev.afterParams)}</code></div>
            <div><span class="fc-fb-step-k">4. 药效验真</span>${esc(outcomeText)}</div>
          </div>
        </article>`;
      }).join('')
    : '<div class="fc-fb-empty">近 90 个交易日内模型运行平稳，未触发显著参数跳变或漂移警戒。</div>';

  return `<div class="fc-fb-summary-strip">
    <span class="fc-cal-badge ${stateCls}">${esc(fb.loopLabel)}</span>
    <span class="fc-fb-summary-txt">${esc(fb.loopSummary)}</span>
    <span class="fc-fb-verified-meta">累计反馈 ${fb.totalEvents} 次 · 已验真见效 ${fb.verifiedImprovedCount}/${fb.verifiedTotalCount}</span>
  </div>
  <div class="fc-fb-latest-line">${esc(fb.latestImprovementLine)}</div>
  ${renderRollingCurveSvg(fb.rollingSeries)}
  <div class="fc-fb-timeline">${eventsHtml}</div>`;
}

/** 渲染 `/forecast` 页面的「成长一致」系统自学习与药效验真时间线 HTML */
function renderFeedbackLoopHtml(feedbackLoop) {
  if (!feedbackLoop || (!feedbackLoop[5] && !feedbackLoop[20])) return '';
  return `<section class="fc-feedback-panel glass-strong" id="fc-feedback-panel" aria-label="系统自学习与药效验真闭环">
    <div class="fc-cal-topbar">
      <div>
        <h3 class="fc-cal-main-title">成长一致 · 系统自学习与 10/20 日药效验真</h3>
        <div class="fc-cal-submeta">
          <span>完整四步闭环：到期发现误差 → 零 LLM 自动归因 → 调参留痕 → 10/20 交易日后自动回填药效</span>
        </div>
      </div>
      <div class="fc-segmented" role="tablist" aria-label="反馈闭环周期切换">
        <button type="button" role="tab" class="fc-seg-btn active" id="tab-fb-5" aria-selected="true" onclick="setFeedbackHorizon('5')">5 日模型闭环</button>
        <button type="button" role="tab" class="fc-seg-btn" id="tab-fb-20" aria-selected="false" onclick="setFeedbackHorizon('20')">20 日模型闭环</button>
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
