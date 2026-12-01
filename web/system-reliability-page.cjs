'use strict';

// GoldRush — 系统可靠性评分与监测改善页（/reliability & /api/system-reliability）
// 采集本地真实运行监测数据（行情源/熔断器/近期日报契约/预测四维校准/历史命中/封板留底/反馈闭环），
// 调用单一权威源 web/system-reliability.cjs 打分并渲染可交互诊断与提分改善界面。

const fs = require('node:fs');
const path = require('node:path');
const { renderAppTabs } = require('./nav-tabs.cjs');
const {
  evaluateSystemReliability,
  detectDegradedReportMeta,
} = require('./system-reliability.cjs');

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function fmtBjTime(iso) {
  if (!iso) return '暂无';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d).replace(/\//g, '-') + ' 北京时间';
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
  }
}

/** 读取最近 N 份日报 .meta.json 并检测超时/缺量化降级 */
function readRecentReportAudits(docsDir, limit = 10) {
  try {
    const files = fs.readdirSync(docsDir)
      .filter(f => /^goldrush-analysis-\d{4}-\d{2}-\d{2}\.meta\.json$/.test(f))
      .sort()
      .reverse()
      .slice(0, limit);

    const out = [];
    for (const f of files) {
      try {
        const raw = fs.readFileSync(path.join(docsDir, f), 'utf-8');
        const meta = JSON.parse(raw);
        const item = detectDegradedReportMeta(meta);
        if (item) out.push(item);
      } catch {
        // 单个损坏 sidecar 跳过
      }
    }
    return out;
  } catch {
    return [];
  }
}

function readTrackStats(docsDir) {
  try {
    const p = path.join(docsDir, 'goldrush-stats-latest.json');
    if (!fs.existsSync(p)) return null;
    return JSON.parse(fs.readFileSync(p, 'utf-8'));
  } catch {
    return null;
  }
}

function mapFourDimToTelemetry(fourDim) {
  if (!fourDim || !fourDim.calibration) return null;
  const cal = fourDim.calibration;
  const crpssPct = cal.crpss != null && Number.isFinite(Number(cal.crpss))
    ? Math.round(Number(cal.crpss) * 1000) / 10
    : (cal.crpssPct ?? null);
  const crpsPct = cal.meanCrps != null && Number.isFinite(Number(cal.meanCrps))
    ? Math.round(Number(cal.meanCrps) * 100) / 100
    : (cal.crpsPct ?? null);
  return {
    sampleCount: Number(cal.sampleCount ?? 0),
    coverage80Pct: cal.coverage80Pct ?? null,
    coverage50Pct: cal.coverage50Pct ?? null,
    directionHitRatePct: cal.directionHitRatePct ?? null,
    directionTotal: Number(cal.directionTotal ?? 0),
    excessVsBullishPct: fourDim.alwaysBullish?.excessHitRatePct ?? null,
    crpsPct,
    crpssPct,
    ddReductionPct: fourDim.economic?.ddReductionPct ?? null,
  };
}

/**
 * 汇总当前真实监测数据并生成完整 SystemReliabilityReport
 */
function buildLiveSystemReliabilityReport(deps) {
  const {
    docsDir,
    loadDailyForecastDataset,
    loadMonthlyForecastDataset,
    buildDailyGoldForecast,
    readSyncMeta,
    getSourceHealth,
    buildForecastScorecard,
    noCache = false,
  } = deps;

  const records = loadDailyForecastDataset(docsDir) || [];
  const monthlyRecords = loadMonthlyForecastDataset(docsDir) || [];
  const syncMeta = readSyncMeta(docsDir) || null;
  const sourceHealth = typeof getSourceHealth === 'function' ? getSourceHealth() : {};
  const recentReports = readRecentReportAudits(docsDir, 10);
  const trackStats = readTrackStats(docsDir);

  let scorecard = null;
  try {
    if (records.length >= 30) {
      scorecard = buildForecastScorecard(records, buildDailyGoldForecast, {
        docsDir,
        noCache,
        persistFeedback: false,
      });
    }
  } catch {
    scorecard = null;
  }

  const latestMarketDate = records.length > 0 ? records[records.length - 1].date : (syncMeta?.obsDates?.gold || null);

  return evaluateSystemReliability({
    nowIso: new Date().toISOString(),
    latestMarketDate,
    tradingDays: records.length,
    monthlyBars: monthlyRecords.length,
    syncMeta,
    sourceHealth,
    recentReports,
    forecast5d: mapFourDimToTelemetry(scorecard?.replayFourDim5d),
    forecast20d: mapFourDimToTelemetry(scorecard?.replayFourDim20d),
    driftAlert: scorecard?.driftAlert || null,
    trackStats,
    sealedLedger: scorecard?.sealedLedger
      ? {
          totalSnapshots: scorecard.sealedLedger.totalSnapshots ?? 0,
          matured5dCount: scorecard.sealedLedger.matured5dCount ?? 0,
          matured20dCount: scorecard.sealedLedger.matured20dCount ?? 0,
          pending5dCount: scorecard.sealedLedger.pending5dCount ?? 0,
          readyForPrimary: Boolean(scorecard.sealedLedger.readyForPrimary),
          minRequiredSamples: scorecard.sealedLedger.minRequiredSamples ?? 10,
        }
      : {
          totalSnapshots: 0,
          matured5dCount: 0,
          matured20dCount: 0,
          pending5dCount: 0,
          readyForPrimary: false,
          minRequiredSamples: 10,
        },
    feedbackLoop5d: scorecard?.feedbackLoop?.[5] || null,
    newsAuditCounts: scorecard?.newsAuditCounts || null,
  });
}

function tierColor(tier) {
  if (tier === 'high') return '#1a7f37';
  if (tier === 'good') return '#0066cc';
  if (tier === 'caution') return '#9a6700';
  return '#c62828';
}

function statusClass(status) {
  if (status === 'healthy' || status === 'ok' || status === 'good') return 'tone-good';
  if (status === 'watch' || status === 'warn' || status === 'degraded') return 'tone-warn';
  if (status === 'alert' || status === 'bad' || status === 'missing') return 'tone-bad';
  return 'tone-neutral';
}

function macTitlebar(label) {
  return `<div class="mac-titlebar" aria-hidden="true">
    <div class="traffic"><span class="tl-close"></span><span class="tl-min"></span><span class="tl-max"></span></div>
    <div class="mac-titlebar-label">${esc(label)}</div>
  </div>`;
}

const RELIABILITY_CSS = `
.rel-page { max-width: 1120px; margin: 0 auto; padding-bottom: 48px; }
.rel-header {
  display: flex; align-items: flex-end; justify-content: space-between; gap: 16px;
  flex-wrap: wrap; margin: 8px 0 20px;
}
.rel-header h1 {
  margin: 0; font-size: clamp(1.5rem, 2.5vw, 2rem); font-weight: 700;
  letter-spacing: -0.02em; color: var(--text); text-wrap: balance;
}
.rel-meta-line {
  margin-top: 6px; font-size: 13px; color: var(--text-2);
  display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
  font-variant-numeric: tabular-nums;
}
.rel-actions { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.rel-btn {
  appearance: none; border: 1px solid var(--hairline);
  background: rgba(255, 255, 255, 0.86); color: var(--text);
  font-family: var(--font); font-size: 13px; font-weight: 600;
  padding: 8px 14px; border-radius: 10px; cursor: pointer;
  white-space: nowrap; flex-shrink: 0; min-height: 38px;
  transition: background 0.15s var(--ease), transform 0.15s var(--ease), border-color 0.15s var(--ease);
}
.rel-btn:hover { background: #ffffff; border-color: rgba(0, 0, 0, 0.16); transform: translateY(-1px); }
.rel-btn:disabled { opacity: 0.55; cursor: not-allowed; transform: none; }
.rel-btn-primary {
  background: #1d1d1f; color: #ffffff; border-color: #1d1d1f;
}
.rel-btn-primary:hover { background: #333336; border-color: #333336; color: #ffffff; }
.rel-action-toast {
  margin: 0 0 16px; padding: 10px 14px; border-radius: 10px;
  background: rgba(255, 255, 255, 0.85); border: 1px solid var(--hairline);
  font-size: 13px; color: var(--text); display: none;
}
.rel-action-toast.show { display: block; }

/* 主总览窗口 */
.rel-hero-window { margin-bottom: 24px; }
.rel-hero-body {
  padding: 20px 28px 26px;
  display: grid; grid-template-columns: 230px minmax(0, 1fr); gap: 28px; align-items: center;
}
.rel-gauge-wrap {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding-right: 20px; border-right: 1px solid var(--hairline);
}
.rel-gauge-svg { width: 176px; height: 112px; display: block; overflow: visible; }
.rel-gauge-score {
  font-family: var(--mono); font-size: 36px; font-weight: 700;
  font-variant-numeric: tabular-nums; fill: var(--text);
}
.rel-gauge-sub { font-size: 12px; fill: var(--text-2); }
.rel-tier-label {
  margin-top: 6px; font-size: 14px; font-weight: 700; text-align: center;
}
.rel-cap-note {
  margin-top: 6px; font-size: 12px; color: var(--red-text); text-align: center; line-height: 1.45;
}

.rel-summary-col { min-width: 0; }
.rel-summary-kicker { font-size: 12px; font-weight: 600; color: var(--text-2); margin-bottom: 6px; }
.rel-plain-summary {
  margin: 0 0 18px; font-size: 15px; line-height: 1.65; color: var(--text); font-weight: 500;
}
.rel-projection-bar {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px;
  padding-top: 16px; border-top: 1px solid var(--hairline);
}
.rel-proj-item { min-width: 0; }
.rel-proj-label { font-size: 12px; color: var(--text-2); margin-bottom: 4px; }
.rel-proj-val {
  font-family: var(--mono); font-size: 22px; font-weight: 700;
  font-variant-numeric: tabular-nums; color: var(--text); line-height: 1.2;
}
.rel-proj-sub { font-size: 12px; color: var(--text-2); margin-top: 3px; font-variant-numeric: tabular-nums; }

/* 分区窗口 */
.rel-section { margin-bottom: 24px; }
.rel-section-body { padding: 14px 24px 24px; }
.rel-section-head {
  display: flex; align-items: baseline; justify-content: space-between;
  gap: 12px; flex-wrap: wrap; margin-bottom: 14px;
}
.rel-section-head h2 { margin: 0; font-size: 16px; font-weight: 700; color: var(--text); }
.rel-section-desc { font-size: 13px; color: var(--text-2); }

/* 五维评分列表（无嵌套卡片，使用细分割线） */
.rel-dim-list { display: flex; flex-direction: column; }
.rel-dim-row {
  padding: 16px 0; border-top: 1px solid var(--hairline);
}
.rel-dim-row:first-child { border-top: none; padding-top: 4px; }
.rel-dim-top {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  flex-wrap: wrap; margin-bottom: 8px;
}
.rel-dim-title-group { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.rel-dim-name { font-size: 15px; font-weight: 700; color: var(--text); }
.rel-dim-status { font-size: 12px; font-weight: 600; }
.rel-dim-score {
  font-family: var(--mono); font-size: 15px; font-weight: 700;
  font-variant-numeric: tabular-nums; color: var(--text);
}
.rel-bar-track {
  width: 100%; height: 7px; border-radius: 99px; background: rgba(0, 0, 0, 0.07);
  overflow: hidden; margin-bottom: 10px;
}
.rel-bar-fill { height: 100%; border-radius: 99px; transition: transform 0.25s var(--ease); }
.rel-dim-metrics {
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 16px;
}
.rel-dim-metric-label { font-size: 12px; color: var(--text-2); }
.rel-dim-metric-val {
  font-family: var(--mono); font-size: 13px; font-weight: 600;
  font-variant-numeric: tabular-nums; margin-top: 2px;
}

/* 语义色（始终配文字） */
.tone-good { color: #1a7f37; }
.tone-warn { color: #9a6700; }
.tone-bad { color: #c62828; }
.tone-neutral { color: var(--text); }
.bar-good { background: #1a7f37; }
.bar-warn { background: #d97706; }
.bar-bad { background: #c62828; }

/* 筛选条与子 Tab */
.rel-seg {
  display: inline-flex; gap: 4px; padding: 3px; border-radius: 10px;
  background: rgba(0, 0, 0, 0.05); flex-wrap: wrap;
}
.rel-seg-btn {
  appearance: none; border: none; background: transparent;
  font-family: var(--font); font-size: 12.5px; font-weight: 600;
  color: var(--text-2); padding: 6px 12px; border-radius: 8px;
  cursor: pointer; white-space: nowrap; flex-shrink: 0; min-height: 32px;
  transition: background 0.15s var(--ease), color 0.15s var(--ease);
}
.rel-seg-btn:hover { color: var(--text); }
.rel-seg-btn.active {
  background: #ffffff; color: var(--text);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
}

/* 提分建议列表 */
.rel-rec-list { display: flex; flex-direction: column; margin-top: 6px; }
.rel-rec-item {
  padding: 16px 0; border-top: 1px solid var(--hairline);
}
.rel-rec-item:first-child { border-top: none; }
.rel-rec-head {
  display: flex; align-items: baseline; justify-content: space-between;
  gap: 12px; flex-wrap: wrap; margin-bottom: 6px;
}
.rel-rec-meta {
  font-size: 12px; font-weight: 600; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
.rel-rec-gain {
  font-family: var(--mono); font-size: 13px; font-weight: 700;
  color: #1a7f37; font-variant-numeric: tabular-nums; white-space: nowrap;
}
.rel-rec-title { margin: 0 0 8px; font-size: 15px; font-weight: 700; color: var(--text); }
.rel-rec-grid {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px;
  font-size: 13px; line-height: 1.55; color: var(--text-2);
}
.rel-rec-grid strong { display: block; color: var(--text); font-size: 12px; margin-bottom: 3px; }
.rel-rec-foot {
  margin-top: 12px; display: flex; align-items: center; justify-content: space-between;
  gap: 12px; flex-wrap: wrap;
}
.rel-cli-code {
  font-family: var(--mono); font-size: 12px; color: var(--text);
  background: rgba(0, 0, 0, 0.05); padding: 4px 8px; border-radius: 6px;
}
.rel-empty-state {
  padding: 24px 0 8px; text-align: center; color: var(--text-2); font-size: 14px;
}

/* 监测数据表格 */
.rel-table-wrap { overflow-x: auto; margin-top: 10px; }
.rel-table {
  width: 100%; border-collapse: collapse; font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.rel-table th {
  text-align: left; font-size: 12px; font-weight: 600; color: var(--text-2);
  padding: 10px 10px; border-bottom: 1px solid var(--hairline); white-space: nowrap;
}
.rel-table td {
  padding: 10px 10px; border-bottom: 1px solid rgba(0, 0, 0, 0.05);
  color: var(--text); vertical-align: top;
}
.rel-table tr:last-child td { border-bottom: none; }
.rel-table .num-col { text-align: right; font-family: var(--mono); white-space: nowrap; }
.rel-tab-panel { display: none; }
.rel-tab-panel.active { display: block; }

@media (max-width: 820px) {
  .rel-hero-body { grid-template-columns: 1fr; padding: 16px 18px 20px; gap: 18px; }
  .rel-gauge-wrap { border-right: none; border-bottom: 1px solid var(--hairline); padding-right: 0; padding-bottom: 16px; }
  .rel-projection-bar { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
  .rel-dim-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .rel-rec-grid { grid-template-columns: 1fr; gap: 10px; }
  .rel-section-body { padding: 12px 16px 18px; }
}
@media (max-width: 480px) {
  .rel-projection-bar { grid-template-columns: 1fr; gap: 12px; }
  .rel-actions { width: 100%; }
  .rel-btn { flex: 1 1 auto; text-align: center; min-height: 44px; }
}
`;

function renderGaugeSvg(score, tier) {
  const clamped = Math.max(0, Math.min(100, Number(score) || 0));
  const r = 68;
  const cx = 88;
  const cy = 88;
  const circumference = Math.PI * r; // 半圆弧长
  const dashOffset = circumference * (1 - clamped / 100);
  const stroke = tierColor(tier);
  return `<svg class="rel-gauge-svg" viewBox="0 0 176 108" role="img" aria-label="系统可靠性评分 ${clamped} 分（满分 100 分）">
    <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="rgba(0,0,0,0.08)" stroke-width="12" stroke-linecap="round" />
    <path d="M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}" fill="none" stroke="${stroke}" stroke-width="12" stroke-linecap="round"
      stroke-dasharray="${circumference.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}" />
    <text x="${cx}" y="${cy - 14}" text-anchor="middle" class="rel-gauge-score">${clamped}</text>
    <text x="${cx}" y="${cy + 8}" text-anchor="middle" class="rel-gauge-sub">满分 100 分</text>
  </svg>`;
}

function renderDimensionsHtml(dimensions) {
  return `<div class="rel-dim-list">${dimensions.map(d => {
    const barCls = d.status === 'healthy' ? 'bar-good' : d.status === 'watch' ? 'bar-warn' : 'bar-bad';
    return `<div class="rel-dim-row">
      <div class="rel-dim-top">
        <div class="rel-dim-title-group">
          <span class="rel-dim-name">${esc(d.name)}</span>
          <span class="rel-dim-status ${statusClass(d.status)}">${esc(d.statusLabel)}</span>
          <span class="rel-section-desc">· ${esc(d.summary)}</span>
        </div>
        <div class="rel-dim-score">${d.score} / ${d.maxScore}</div>
      </div>
      <div class="rel-bar-track" aria-hidden="true">
        <div class="rel-bar-fill ${barCls}" style="width:${Math.max(4, Math.min(100, d.pct))}%"></div>
      </div>
      <div class="rel-dim-metrics">
        ${d.metrics.map(m => `<div>
          <div class="rel-dim-metric-label">${esc(m.label)}</div>
          <div class="rel-dim-metric-val ${statusClass(m.tone)}">${esc(m.value)}</div>
        </div>`).join('')}
      </div>
    </div>`;
  }).join('')}</div>`;
}

function renderRecommendationsHtml(recommendations) {
  if (!recommendations.length) {
    return `<div class="rel-empty-state">当前所有监测指标均无明显短板，暂无需紧急修复项。</div>`;
  }
  return `<div class="rel-rec-list" id="rel-rec-list">${recommendations.map(r => {
    const prioTone = r.priority === 'P0' ? 'tone-bad' : r.priority === 'P1' ? 'tone-warn' : 'tone-neutral';
    return `<article class="rel-rec-item" data-priority="${esc(r.priority)}">
      <div class="rel-rec-head">
        <div class="rel-rec-meta">
          <span class="${prioTone}">${esc(r.priorityLabel)}</span>
          <span aria-hidden="true">·</span>
          <span style="color:var(--text-2)">${esc(r.dimensionLabel)}</span>
        </div>
        <div class="rel-rec-gain">预计提分 +${r.expectedGainPts} 分</div>
      </div>
      <h3 class="rel-rec-title">${esc(r.title)}</h3>
      <div class="rel-rec-grid">
        <div><strong>监测数据发现</strong>${esc(r.observation)}</div>
        <div><strong>为何拉低可靠性</strong>${esc(r.rootCause)}</div>
        <div><strong>具体改善建议</strong>${esc(r.action)}</div>
      </div>
      ${(r.cliHint || r.quickAction) ? `<div class="rel-rec-foot">
        <div>${r.cliHint ? `<code class="rel-cli-code">${esc(r.cliHint)}</code>` : ''}</div>
        <div>${r.quickAction ? `<button type="button" class="rel-btn" data-quick-action="${esc(r.quickAction)}">${esc(r.quickActionLabel || '立即执行')}</button>` : ''}</div>
      </div>` : ''}
    </article>`;
  }).join('')}</div>`;
}

function renderTelemetryHtml(telemetry) {
  const f5 = telemetry.forecast5d;
  const f20 = telemetry.forecast20d;
  const fmtPct = (v, signed = false) => {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    return `${signed && n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
  };

  const sourcesRows = telemetry.sources.map(s => `<tr>
    <td><strong>${esc(s.label)}</strong></td>
    <td class="${statusClass(s.status)}"><strong>${esc(s.statusLabel)}</strong></td>
    <td class="num-col">${esc(s.obsDate || '—')}</td>
    <td class="num-col">${s.lagDays != null ? `${s.lagDays} 天` : '—'}</td>
    <td>${esc(s.breakerState === 'open' ? '熔断中' : s.breakerState === 'half_open' ? '试探恢复' : '正常闭合')}</td>
    <td style="color:var(--text-2)">${esc(s.detail)}</td>
  </tr>`).join('');

  const calRows = [
    {
      name: '5 日走势预测（零前视回放）',
      n: f5?.sampleCount ?? 0,
      cov80: fmtPct(f5?.coverage80Pct),
      cov50: fmtPct(f5?.coverage50Pct),
      dir: f5?.directionHitRatePct != null ? `${f5.directionHitRatePct.toFixed(1)}% (n=${f5.directionTotal})` : '—',
      excess: fmtPct(f5?.excessVsBullishPct, true),
      crpss: fmtPct(f5?.crpssPct, true),
    },
    {
      name: '20 日走势预测（零前视回放）',
      n: f20?.sampleCount ?? 0,
      cov80: fmtPct(f20?.coverage80Pct),
      cov50: fmtPct(f20?.coverage50Pct),
      dir: f20?.directionHitRatePct != null ? `${f20.directionHitRatePct.toFixed(1)}% (n=${f20.directionTotal})` : '—',
      excess: fmtPct(f20?.excessVsBullishPct, true),
      crpss: fmtPct(f20?.crpssPct, true),
    },
  ].map(r => `<tr>
    <td><strong>${esc(r.name)}</strong></td>
    <td class="num-col">${r.n}</td>
    <td class="num-col">${esc(r.cov80)}</td>
    <td class="num-col">${esc(r.cov50)}</td>
    <td class="num-col">${esc(r.dir)}</td>
    <td class="num-col">${esc(r.excess)}</td>
    <td class="num-col">${esc(r.crpss)}</td>
  </tr>`).join('');

  const reportRows = telemetry.recentReports.length
    ? telemetry.recentReports.map(r => `<tr>
      <td class="num-col" style="text-align:left"><a href="/goldrush-analysis-${esc(r.date)}.md">${esc(r.date)}</a></td>
      <td class="num-col">${r.score != null ? r.score : '—'}</td>
      <td class="num-col">${r.quantScore != null ? r.quantScore : '缺失'}</td>
      <td class="num-col">${r.quantCoverage != null ? `${Math.round(r.quantCoverage * 100)}%` : '—'}</td>
      <td>${esc(r.gateTier || '—')}${r.overallConfidence != null ? ` (${r.overallConfidence}%)` : ''}</td>
      <td class="${r.degraded ? 'tone-bad' : 'tone-good'}"><strong>${r.degraded ? '降级/异常' : '完整健康'}</strong></td>
      <td style="color:var(--text-2)">${r.degradedReasons.length ? esc(r.degradedReasons.join('；')) : '双轨齐全，无超时异常'}</td>
    </tr>`).join('')
    : `<tr><td colspan="7" style="text-align:center;color:var(--text-2);padding:18px">暂无日报 sidecar 记录</td></tr>`;

  return `
    <div class="rel-tab-panel active" id="panel-sources" role="tabpanel">
      <div class="rel-table-wrap">
        <table class="rel-table">
          <thead>
            <tr>
              <th>数据源</th>
              <th>当前状态</th>
              <th class="num-col">最新观测日</th>
              <th class="num-col">滞后天数</th>
              <th>熔断器</th>
              <th>监测说明</th>
            </tr>
          </thead>
          <tbody>${sourcesRows}</tbody>
        </table>
      </div>
    </div>
    <div class="rel-tab-panel" id="panel-calibration" role="tabpanel">
      <div class="rel-table-wrap">
        <table class="rel-table">
          <thead>
            <tr>
              <th>周期轨道</th>
              <th class="num-col">样本数</th>
              <th class="num-col">80%带覆盖</th>
              <th class="num-col">50%核心覆盖</th>
              <th class="num-col">方向命中率</th>
              <th class="num-col">相对永远看涨</th>
              <th class="num-col">CRPSS 增益</th>
            </tr>
          </thead>
          <tbody>${calRows}</tbody>
        </table>
      </div>
      <div class="rel-meta-line" style="margin-top:12px">
        <span>漂移监测：<strong class="${telemetry.driftLevel === 'alert' ? 'tone-bad' : telemetry.driftLevel === 'watch' ? 'tone-warn' : 'tone-good'}">${telemetry.driftLevel === 'alert' ? '红灯告警' : telemetry.driftLevel === 'watch' ? '观察期' : '健康稳定'}</strong></span>
        <span aria-hidden="true">·</span>
        <span>实盘封板留底：<strong>${telemetry.sealedSnapshots} 笔</strong>（5D 到期 ${telemetry.matured5dCount}/${telemetry.minSealedTarget}）</span>
        <span aria-hidden="true">·</span>
        <span>自学习反馈闭环：<strong>${esc(telemetry.feedbackVerifiedText)}</strong></span>
      </div>
    </div>
    <div class="rel-tab-panel" id="panel-reports" role="tabpanel">
      <div class="rel-table-wrap">
        <table class="rel-table">
          <thead>
            <tr>
              <th>日报日期</th>
              <th class="num-col">LLM 分</th>
              <th class="num-col">量化分</th>
              <th class="num-col">因子覆盖</th>
              <th>数据门禁</th>
              <th>链路状态</th>
              <th>诊断说明</th>
            </tr>
          </thead>
          <tbody>${reportRows}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderSystemReliabilityPage({ report, baseCss }) {
  const r = report;
  const p = r.projection;
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>系统可靠性评分与监测改善 — GoldRush</title>
  <style>${baseCss}${RELIABILITY_CSS}</style>
</head>
<body>
  <div class="container rel-page">
    ${renderAppTabs('reliability')}

    <header class="rel-header">
      <div>
        <h1>系统可靠性评分与监测诊断</h1>
        <div class="rel-meta-line">
          <span>评估时间：<strong id="rel-eval-time">${esc(fmtBjTime(r.evaluatedAt))}</strong></span>
          <span aria-hidden="true">·</span>
          <span>最新行情：<strong id="rel-market-date">${esc(r.latestMarketDate || '暂无')}</strong></span>
          <span aria-hidden="true">·</span>
          <span>最新日报：<strong id="rel-report-date">${esc(r.latestReportDate || '暂无')}</strong></span>
        </div>
      </div>
      <div class="rel-actions">
        <button type="button" class="rel-btn" id="btn-reeval">重新体检</button>
        <button type="button" class="rel-btn" id="btn-sync-market" data-quick-action="refresh_market">同步最新行情</button>
        <button type="button" class="rel-btn rel-btn-primary" id="btn-seal-now" data-quick-action="seal_snapshot">立即留底当前预测</button>
      </div>
    </header>

    <div class="rel-action-toast" id="rel-toast" role="status" aria-live="polite"></div>

    <main id="rel-root">
      <section class="mac-window glass-strong rel-hero-window" aria-label="系统可靠性总评">
        ${macTitlebar('系统可靠性总评 · 实测监测驱动')}
        <div class="rel-hero-body" id="rel-hero-body">
          <div class="rel-gauge-wrap">
            ${renderGaugeSvg(r.score, r.tier)}
            <div class="rel-tier-label" style="color:${tierColor(r.tier)}">${esc(r.tierLabel)}</div>
            ${r.capApplied && r.capReason ? `<div class="rel-cap-note">${esc(r.capReason)}</div>` : ''}
          </div>
          <div class="rel-summary-col">
            <div class="rel-summary-kicker">直白体检结论</div>
            <p class="rel-plain-summary">${esc(r.plainSummary)}</p>
            <div class="rel-projection-bar">
              <div class="rel-proj-item">
                <div class="rel-proj-label">当前实测得分</div>
                <div class="rel-proj-val" style="color:${tierColor(r.tier)}">${p.current}<span style="font-size:13px;font-weight:500;color:var(--text-2)"> / 100</span></div>
                <div class="rel-proj-sub">原始分 ${r.rawScore}${r.capApplied ? '（触发门禁封顶）' : '（无门禁封顶）'}</div>
              </div>
              <div class="rel-proj-item">
                <div class="rel-proj-label">完成 P0 修复后预估</div>
                <div class="rel-proj-val tone-good">${p.afterP0}<span style="font-size:13px;font-weight:500;color:var(--text-2)"> / 100</span></div>
                <div class="rel-proj-sub">${p.p0Count} 项优先修复（预计 +${Math.max(0, p.afterP0 - p.current)} 分）</div>
              </div>
              <div class="rel-proj-item">
                <div class="rel-proj-label">全部改善落实后预估</div>
                <div class="rel-proj-val tone-good">${p.afterAll}<span style="font-size:13px;font-weight:500;color:var(--text-2)"> / 100</span></div>
                <div class="rel-proj-sub">共 ${r.recommendations.length} 项建议（预计 +${Math.max(0, p.afterAll - p.current)} 分）</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="mac-window glass-strong rel-section" aria-label="五维可靠性评分拆解">
        ${macTitlebar('五维可靠性拆解（总分 100 分）')}
        <div class="rel-section-body" id="rel-dimensions-box">
          ${renderDimensionsHtml(r.dimensions)}
        </div>
      </section>

      <section class="mac-window glass-strong rel-section" aria-label="提高可靠性评分的改善建议">
        ${macTitlebar('监测诊断与提分改善清单')}
        <div class="rel-section-body">
          <div class="rel-section-head">
            <div>
              <h2>针对当前短板的改善路线图</h2>
              <div class="rel-section-desc">每条建议均由实时监测数据触发，并标注预计提分空间与可执行入口</div>
            </div>
            <div class="rel-seg" role="group" aria-label="按优先级筛选改善建议" id="rel-prio-filters">
              <button type="button" class="rel-seg-btn active" data-filter="all" aria-pressed="true">全部 (${r.recommendations.length})</button>
              <button type="button" class="rel-seg-btn" data-filter="P0" aria-pressed="false">P0 优先修复 (${p.p0Count})</button>
              <button type="button" class="rel-seg-btn" data-filter="P1" aria-pressed="false">P1 重点优化 (${p.p1Count})</button>
              <button type="button" class="rel-seg-btn" data-filter="P2" aria-pressed="false">P2 持续巩固 (${p.p2Count})</button>
            </div>
          </div>
          <div id="rel-recs-box">${renderRecommendationsHtml(r.recommendations)}</div>
        </div>
      </section>

      <section class="mac-window glass-strong rel-section" aria-label="实时监测数据底账">
        ${macTitlebar('实时监测数据底账（所有扣分项可逐条核验）')}
        <div class="rel-section-body">
          <div class="rel-section-head">
            <div>
              <h2>底层运行观测明细</h2>
              <div class="rel-section-desc">直接读取本地行情元数据、预测零前视回放与日报 sidecar 契约</div>
            </div>
            <div class="rel-seg" role="tablist" aria-label="监测明细分类" id="rel-telemetry-tabs">
              <button type="button" class="rel-seg-btn active" role="tab" aria-selected="true" data-tab="panel-sources">数据源与行情 (${r.telemetry.sources.length})</button>
              <button type="button" class="rel-seg-btn" role="tab" aria-selected="false" data-tab="panel-calibration">预测校准与闭环</button>
              <button type="button" class="rel-seg-btn" role="tab" aria-selected="false" data-tab="panel-reports">近期日报健康 (${r.telemetry.recentReports.length})</button>
            </div>
          </div>
          <div id="rel-telemetry-box">${renderTelemetryHtml(r.telemetry)}</div>
        </div>
      </section>
    </main>

    <footer>
      <p>评分由 <a href="/">GoldRush</a> 实时监测数据自动计算 · <a href="/api/system-reliability">查看 JSON 接口</a> · <a href="/forecast">前往走势预测</a></p>
    </footer>
  </div>

  <script>
    window.__REL_INITIAL__ = ${safeJsonForScript(r)};

    (function () {
      let activeFilter = 'all';
      let activeTab = 'panel-sources';

      function showToast(msg, isErr) {
        const el = document.getElementById('rel-toast');
        if (!el) return;
        el.textContent = msg;
        el.style.color = isErr ? '#c62828' : 'var(--text)';
        el.classList.add('show');
      }

      function applyRecFilter(prio) {
        activeFilter = prio || 'all';
        document.querySelectorAll('#rel-prio-filters .rel-seg-btn').forEach(btn => {
          const on = btn.getAttribute('data-filter') === activeFilter;
          btn.classList.toggle('active', on);
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        let visible = 0;
        document.querySelectorAll('#rel-rec-list .rel-rec-item').forEach(item => {
          const p = item.getAttribute('data-priority');
          const show = activeFilter === 'all' || p === activeFilter;
          item.style.display = show ? '' : 'none';
          if (show) visible++;
        });
        let emptyEl = document.getElementById('rel-filter-empty');
        if (visible === 0 && document.getElementById('rel-rec-list')) {
          if (!emptyEl) {
            emptyEl = document.createElement('div');
            emptyEl.id = 'rel-filter-empty';
            emptyEl.className = 'rel-empty-state';
            document.getElementById('rel-recs-box').appendChild(emptyEl);
          }
          emptyEl.textContent = '当前筛选优先级下暂无待改善项。';
          emptyEl.style.display = '';
        } else if (emptyEl) {
          emptyEl.style.display = 'none';
        }
      }

      function applyTelemetryTab(panelId) {
        activeTab = panelId || 'panel-sources';
        document.querySelectorAll('#rel-telemetry-tabs .rel-seg-btn').forEach(btn => {
          const on = btn.getAttribute('data-tab') === activeTab;
          btn.classList.toggle('active', on);
          btn.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        document.querySelectorAll('#rel-telemetry-box .rel-tab-panel').forEach(p => {
          p.classList.toggle('active', p.id === activeTab);
        });
      }

      document.getElementById('rel-prio-filters')?.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-filter]');
        if (btn) applyRecFilter(btn.getAttribute('data-filter'));
      });

      document.getElementById('rel-telemetry-tabs')?.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-tab]');
        if (btn) applyTelemetryTab(btn.getAttribute('data-tab'));
      });

      async function reloadPageFresh(notice) {
        try {
          const res = await fetch('/api/system-reliability?fresh=1', { cache: 'no-store' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const data = await res.json();
          if (data && data.ok && data.report) {
            showToast((notice ? notice + ' · ' : '') + '已完成最新体检：当前系统可靠性 ' + data.report.score + '/100（' + data.report.tierLabel + '），正在刷新视图…', false);
            setTimeout(() => window.location.reload(), 350);
            return;
          }
          throw new Error('返回数据异常');
        } catch (err) {
          showToast('重新体检失败：' + (err && err.message ? err.message : err), true);
        }
      }

      document.getElementById('btn-reeval')?.addEventListener('click', async function () {
        this.disabled = true;
        showToast('正在读取最新行情、日报与校准数据重新体检…', false);
        await reloadPageFresh('');
        this.disabled = false;
      });

      document.addEventListener('click', async (e) => {
        const btn = e.target.closest('button[data-quick-action]');
        if (!btn) return;
        const action = btn.getAttribute('data-quick-action');
        btn.disabled = true;
        try {
          if (action === 'refresh_market') {
            showToast('正在执行多源增量行情同步（约 3–10 秒）…', false);
            const res = await fetch('/api/forecast/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
            const json = await res.json();
            if (!res.ok || json.ok === false) throw new Error(json.message || ('HTTP ' + res.status));
            await reloadPageFresh('行情同步完成');
          } else if (action === 'seal_snapshot') {
            showToast('正在封板今日预测快照至不可篡改账本…', false);
            const res = await fetch('/api/forecast/seal', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sealType: 'manual_seal' }),
            });
            const json = await res.json();
            if (!res.ok || json.ok === false) throw new Error(json.message || ('HTTP ' + res.status));
            await reloadPageFresh(json.message || '预测快照留底完成');
          }
        } catch (err) {
          showToast('操作未能完成：' + (err && err.message ? err.message : err), true);
        } finally {
          btn.disabled = false;
        }
      });
    })();
  </script>
</body>
</html>`;
}

module.exports = {
  buildLiveSystemReliabilityReport,
  renderSystemReliabilityPage,
  readRecentReportAudits,
};
