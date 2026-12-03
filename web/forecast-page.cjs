'use strict';

// GoldRush 黄金走势预测 Tab 页（/forecast）
// 一键切换：伦敦金($/oz) / 国内金(¥/克) / 涨跌幅(%) · 5/20/60交易日 · 每日一图切换与历史复盘对照

const { renderAppTabs } = require('./nav-tabs.cjs');
const { renderForecastScorecardHtml, renderFeedbackLoopHtml, renderDriftBannerHtml } = require('./forecast-scorecard.cjs');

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

function selectChartLabelIndices(horizonKey, totalPoints) {
  if (!Number.isFinite(totalPoints) || totalPoints <= 0) return [];
  const key = String(horizonKey);
  let raw;
  if (totalPoints <= 5) {
    raw = [];
    for (let i = 0; i < totalPoints; i++) raw.push(i);
  } else if (key === '20') {
    raw = [4, 9, 14, 19];
  } else if (key === '60') {
    raw = [9, 19, 39, 59];
  } else if (key === '1y') {
    raw = [2, 5, 8, 11];
  } else if (key === '2y') {
    raw = [5, 11, 17, 23];
  } else if (key === '5y') {
    raw = [11, 23, 35, 47, 59];
  } else {
    const step = Math.max(1, Math.round(totalPoints / 4));
    raw = [];
    for (let i = step - 1; i < totalPoints - 1; i += step) raw.push(i);
    raw.push(totalPoints - 1);
  }
  const seen = new Set();
  const out = [];
  for (const idx of raw) {
    if (idx >= 0 && idx < totalPoints && !seen.has(idx)) {
      seen.add(idx);
      out.push(idx);
    }
  }
  if (!seen.has(totalPoints - 1)) out.push(totalPoints - 1);
  return out.sort((a, b) => a - b);
}

function selectTableMilestoneIndices(horizonKey, totalPoints, expanded) {
  if (!Number.isFinite(totalPoints) || totalPoints <= 0) return [];
  if (expanded || totalPoints <= 6) {
    const all = [];
    for (let i = 0; i < totalPoints; i++) all.push(i);
    return all;
  }
  const key = String(horizonKey);
  let raw;
  if (key === '20') {
    raw = [0, 4, 9, 14, 19];
  } else if (key === '60') {
    raw = [0, 4, 9, 19, 39, 59];
  } else if (key === '1y') {
    raw = [0, 2, 5, 8, 11];
  } else if (key === '2y') {
    raw = [0, 2, 5, 11, 17, 23];
  } else if (key === '5y') {
    raw = [2, 5, 11, 23, 35, 47, 59];
  } else {
    const step = Math.max(1, Math.round(totalPoints / 5));
    raw = [0];
    for (let i = step - 1; i < totalPoints - 1; i += step) raw.push(i);
    raw.push(totalPoints - 1);
  }
  const seen = new Set();
  const out = [];
  for (const idx of raw) {
    if (idx >= 0 && idx < totalPoints && !seen.has(idx)) {
      seen.add(idx);
      out.push(idx);
    }
  }
  if (!seen.has(totalPoints - 1)) out.push(totalPoints - 1);
  return out.sort((a, b) => a - b);
}

function renderForecastPage({ forecast, allDates, archive, syncMeta, scorecard, sourceHealth, alignmentContext, baseCss }) {
  if (!forecast) {
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>黄金走势预测 — GoldRush</title>
  <style>${baseCss}</style>
</head>
<body>
  <div class="container">
    ${renderAppTabs('forecast')}
    <div class="empty glass-strong" style="margin-top:24px">
      <div class="icon">📉</div>
      <p>暂无足够的历史金价数据（至少需要 10 个有效交易日）</p>
    </div>
  </div>
</body>
</html>`;
  }

  const dateOptions = allDates
    .slice()
    .reverse()
    .map(d => `<option value="${esc(d)}" ${d === forecast.asOf ? 'selected' : ''}>${esc(d)}</option>`)
    .join('');

  const archiveHtml = (archive || []).map(item => {
    const isActive = item.date === forecast.asOf;
    const p50Color = item.p50_5d > 0.3 ? 'up' : item.p50_5d < -0.3 ? 'down' : 'flat';
    const replayBadge = item.actual5dPct != null
      ? `<span class="fc-arch-replay ${item.inBand5 ? 'hit' : 'miss'}">5日实盘 ${item.actual5dPct >= 0 ? '+' : ''}${item.actual5dPct}% ${item.inBand5 ? '· 区间内 ✓' : '· 越界'}</span>`
      : `<span class="fc-arch-replay pending">待 5 日验证</span>`;
    const srcTag = item.hasAiReport
      ? `<span class="fc-arch-src ai">AI</span>`
      : `<span class="fc-arch-src live">实盘</span>`;
    return `<button type="button" class="fc-arch-card ${isActive ? 'active' : ''}" data-date="${esc(item.date)}" onclick="loadForecastDate(this.dataset.date)">
      <div class="fc-arch-top">
        <span class="fc-arch-date">${esc(item.date)} ${srcTag}</span>
        <span class="fc-arch-verdict dir-${esc(item.verdict5.code)}">${esc(item.verdict5.label)}</span>
      </div>
      <div class="fc-arch-price" data-usd="${item.spotUsd}" data-cny="${item.spotCny}">$${item.spotUsd.toFixed(1)}/oz</div>
      <div class="fc-arch-metrics">
        <span class="${p50Color}">5日 ${item.p50_5d >= 0 ? '+' : ''}${item.p50_5d}%</span>
        <span>20日 ${item.p50_20d >= 0 ? '+' : ''}${item.p50_20d}%</span>
      </div>
      <div class="fc-arch-foot">${replayBadge}</div>
    </button>`;
  }).join('');

  const pageCss = `
${baseCss}

/* —— 走势预测 Tab 专属样式 —— */
.fc-wrap {
  max-width: 1120px;
  margin: 0 auto;
  padding: 20px 20px 56px;
}
.fc-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 18px;
}
.fc-title-group h1 {
  margin: 0;
  font-size: 26px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: var(--text);
}
.fc-title-group p {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--text-2);
}
.fc-date-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  background: var(--glass-strong);
  border: 0.5px solid var(--hairline-light);
  padding: 6px 8px;
  border-radius: 12px;
  box-shadow: var(--shadow-card);
}
.fc-date-btn {
  border: 0;
  background: rgba(0, 0, 0, 0.04);
  color: var(--text);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
  transition: background 0.15s var(--ease);
}
.fc-date-btn:hover:not(:disabled) { background: rgba(0, 122, 255, 0.12); color: var(--accent); }
.fc-date-btn:disabled { opacity: 0.35; cursor: not-allowed; }
.fc-date-select {
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.8);
  color: var(--text);
  font-family: var(--mono);
  font-size: 13px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 8px;
  cursor: pointer;
}
.fc-report-link {
  font-size: 12px;
  font-weight: 600;
  padding: 6px 11px;
  border-radius: 8px;
  background: var(--accent-soft);
  color: var(--accent);
  white-space: nowrap;
}
.fc-report-link:hover { text-decoration: none; background: rgba(0, 122, 255, 0.2); }
.fc-report-link.disabled {
  background: rgba(0, 0, 0, 0.045);
  color: var(--text-3);
  pointer-events: none;
  cursor: default;
}

/* v2.6 历史实盘校准成绩单样式（独立命名空间 .fc-cal-*，避免与长期情景卡 .fc-sc-* 冲突） */
.fc-scorecard-panel {
  margin: 18px 0 6px;
  padding: 16px 18px;
  border-radius: 16px;
  border: 0.5px solid var(--hairline-light);
  box-shadow: var(--shadow-card);
  max-width: 100%;
  box-sizing: border-box;
  overflow: hidden;
}
.fc-cal-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
}
.fc-cal-main-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
}
.fc-cal-main-title small {
  font-weight: 500;
  font-size: 12px;
  color: var(--text-2);
  margin-left: 6px;
}
.fc-cal-right-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  font-size: 11.5px;
}
.fc-cal-news-pill {
  padding: 3px 9px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.05);
  color: var(--text-2);
  font-weight: 500;
}
.fc-cal-health {
  padding: 3px 9px;
  border-radius: 8px;
  font-weight: 600;
}
.fc-cal-health.ok { background: rgba(22, 163, 74, 0.10); color: #15803d; }
.fc-cal-health.warn { background: rgba(234, 88, 12, 0.12); color: #c2410c; }
.fc-cal-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
@media (max-width: 720px) {
  .fc-cal-grid { grid-template-columns: 1fr; }
}
.fc-cal-card {
  background: rgba(255, 255, 255, 0.65);
  border: 0.5px solid var(--hairline);
  border-radius: 12px;
  padding: 12px 14px;
  min-width: 0;
}
.fc-cal-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
}
.fc-cal-title { font-size: 13px; font-weight: 700; color: var(--text); }
.fc-cal-badge {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 6px;
}
.fc-cal-badge.good { background: rgba(22, 163, 74, 0.12); color: #15803d; }
.fc-cal-badge.warn { background: rgba(217, 119, 6, 0.14); color: #b45309; }
.fc-cal-badge.neutral { background: rgba(100, 116, 139, 0.12); color: #475569; }
.fc-cal-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 560px) {
  .fc-cal-metrics { grid-template-columns: 1fr; gap: 10px; }
}
.fc-cal-m { min-width: 0; }
.fc-cal-k { font-size: 11px; color: var(--text-2); margin-bottom: 2px; }
.fc-cal-v { font-family: var(--mono); font-size: 16px; font-weight: 700; color: var(--text); font-variant-numeric: tabular-nums; }
.fc-cal-s { font-size: 10.5px; color: var(--text-3); margin-top: 2px; }
.fc-cal-autocal {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 0.5px solid var(--hairline);
  font-size: 11.5px;
  color: var(--text-2);
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  font-variant-numeric: tabular-nums;
}
.fc-cal-autocal.improved { color: #166534; }
.fc-cal-autocal strong { font-family: var(--mono); font-weight: 700; }
.fc-regime-chip {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(184, 134, 11, 0.12);
  color: #8a6400;
  font-weight: 600;
}
.fc-autocal-chip {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(22, 163, 74, 0.10);
  color: #166534;
  font-weight: 600;
}

/* 数据新鲜度与一键刷新条 */
.fc-fresh-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
  border-radius: 12px;
  margin-bottom: 14px;
  font-size: 12px;
  color: var(--text-2);
}
.fc-fresh-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.fc-source-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 7px;
  font-size: 11.5px;
  font-weight: 600;
  white-space: nowrap;
}
.fc-source-badge.ai {
  background: rgba(26, 127, 55, 0.12);
  color: var(--green-text);
}
.fc-source-badge.live {
  background: rgba(0, 122, 255, 0.12);
  color: var(--accent);
}
.fc-fresh-meta {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text-2);
}
.fc-fresh-right {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-left: auto;
}
.fc-refresh-toast {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--green-text);
  display: none;
}
.fc-refresh-toast.warn { color: var(--yellow-text); }
.fc-refresh-toast.err { color: var(--red-text); }
.fc-refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: 0.5px solid rgba(0, 122, 255, 0.28);
  background: rgba(0, 122, 255, 0.1);
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
  padding: 6px 12px;
  border-radius: 9px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s var(--ease);
}
.fc-refresh-btn:hover:not(:disabled) {
  background: rgba(0, 122, 255, 0.18);
}
.fc-refresh-btn:disabled {
  opacity: 0.6;
  cursor: wait;
}
.fc-arch-src {
  display: inline-block;
  font-family: var(--font);
  font-size: 9.5px;
  font-weight: 700;
  padding: 1px 4px;
  border-radius: 4px;
  vertical-align: middle;
  margin-left: 3px;
}
.fc-arch-src.ai { background: rgba(26, 127, 55, 0.12); color: var(--green-text); }
.fc-arch-src.live { background: rgba(0, 122, 255, 0.1); color: var(--accent); }

/* 主图玻璃窗口 */
.fc-main-card {
  border-radius: var(--radius-lg);
  padding: 18px 20px 20px;
  margin-bottom: 18px;
}
.fc-controls-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding-bottom: 14px;
  border-bottom: 0.5px solid var(--hairline);
  margin-bottom: 14px;
}
.fc-seg-group {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.fc-seg-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}
.fc-segmented {
  display: inline-flex;
  background: rgba(0, 0, 0, 0.055);
  border-radius: 10px;
  padding: 3px;
  gap: 2px;
}
.fc-seg-btn {
  border: 0;
  background: transparent;
  color: var(--text-2);
  font-size: 12.5px;
  font-weight: 600;
  padding: 6px 12px;
  border-radius: 7.5px;
  cursor: pointer;
  transition: all 0.16s var(--ease);
  white-space: nowrap;
}
.fc-seg-btn:hover { color: var(--text); }
.fc-seg-btn.active {
  background: #fff;
  color: var(--text);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
}
.fc-seg-divider {
  width: 1px;
  align-self: stretch;
  margin: 4px 3px;
  background: rgba(15, 23, 42, 0.14);
}
.fc-seg-btn.lt-btn {
  color: #8a6200;
}
.fc-seg-btn.lt-btn.active {
  background: linear-gradient(180deg, #fffdf7 0%, #fff7e0 100%);
  color: #7a5200;
  box-shadow: 0 1px 4px rgba(184, 134, 11, 0.22);
}
.fc-toggle-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.65);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 600;
  padding: 6px 11px;
  border-radius: 9px;
  cursor: pointer;
  transition: all 0.16s var(--ease);
}
.fc-toggle-chip.active {
  background: rgba(26, 127, 55, 0.12);
  border-color: rgba(26, 127, 55, 0.35);
  color: var(--green-text);
}
.fc-toggle-chip:disabled { opacity: 0.4; cursor: not-allowed; }

/* KPI 摘要条 */
.fc-kpi-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
  margin-bottom: 14px;
}
.fc-kpi {
  background: rgba(255, 255, 255, 0.64);
  border: 0.5px solid var(--hairline);
  border-radius: 12px;
  padding: 11px 13px;
}
.fc-kpi-label {
  font-size: 11px;
  color: var(--text-2);
  margin-bottom: 4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  white-space: nowrap;
}
.fc-kpi-label span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
}
.fc-kpi-label span:last-child {
  flex-shrink: 0;
  font-size: 10.5px;
  opacity: 0.9;
}
.fc-kpi-val {
  font-size: 18px;
  font-weight: 700;
  font-family: var(--mono);
  letter-spacing: -0.02em;
  color: var(--text);
}
.fc-kpi-sub {
  font-size: 11.5px;
  color: var(--text-2);
  margin-top: 2px;
  font-family: var(--mono);
}
.tone-bull { color: var(--green-text) !important; }
.tone-bear { color: var(--red-text) !important; }
.tone-gold { color: var(--gold) !important; }

/* 门禁警示条 */
.fc-gate-banner {
  background: rgba(255, 69, 58, 0.1);
  border: 0.5px solid rgba(255, 69, 58, 0.3);
  color: var(--red-text);
  border-radius: 10px;
  padding: 8px 12px;
  font-size: 12.5px;
  font-weight: 500;
  margin-bottom: 12px;
}
.fc-gate-banner.yellow {
  background: rgba(255, 159, 10, 0.12);
  border-color: rgba(255, 159, 10, 0.35);
  color: var(--yellow-text);
}
.fc-info-banner {
  background: rgba(15, 23, 42, 0.045);
  border: 0.5px solid rgba(15, 23, 42, 0.12);
  color: var(--text-2);
  border-radius: 10px;
  padding: 8px 12px;
  font-size: 12px;
  line-height: 1.5;
  margin-bottom: 12px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.fc-info-banner.anchor {
  background: rgba(184, 134, 11, 0.08);
  border-color: rgba(184, 134, 11, 0.24);
  color: #6b4b00;
}
.fc-info-banner strong { color: var(--text); }
.fc-info-banner.anchor strong { color: #5c3f00; }

/* 交互式预测图表容器 */
.fc-chart-stage {
  position: relative;
  background: rgba(255, 255, 255, 0.78);
  border: 0.5px solid var(--hairline);
  border-radius: 14px;
  padding: 12px 10px 8px;
  overflow: hidden;
}
.fc-chart-svg {
  width: 100%;
  height: auto;
  display: block;
  user-select: none;
  touch-action: pan-y;
}
.fc-legend-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 6px 2px;
  font-size: 11.5px;
  color: var(--text-2);
}
.fc-legend-items {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
}
.fc-leg {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.fc-swatch {
  width: 14px;
  height: 3px;
  border-radius: 2px;
  display: inline-block;
}
.fc-swatch.band {
  height: 10px;
  border-radius: 3px;
}
.fc-tooltip {
  position: absolute;
  pointer-events: none;
  z-index: 20;
  min-width: 196px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
  border: 0.5px solid rgba(0, 0, 0, 0.12);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.14);
  border-radius: 11px;
  padding: 10px 12px;
  font-size: 12px;
  color: var(--text);
  display: none;
}
.fc-tooltip-head {
  font-weight: 700;
  font-family: var(--mono);
  margin-bottom: 6px;
  padding-bottom: 5px;
  border-bottom: 0.5px solid var(--hairline);
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.fc-tooltip-row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 3px;
  font-family: var(--mono);
  font-size: 11.5px;
}
.fc-tooltip-row span:first-child { color: var(--text-2); font-family: var(--font); }

/* V28-03 顶部失准漂移降级提示条（发丝细线、无粗左条、单层语义色） */
.drift-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 14px;
  padding: 12px 16px;
  border-radius: var(--radius-md);
  border: 1px solid rgba(217, 119, 6, 0.28);
  background: rgba(254, 243, 199, 0.78);
  color: #78350f;
}
.drift-banner.drift-alert {
  border-color: rgba(220, 38, 38, 0.28);
  background: rgba(254, 226, 226, 0.78);
  color: #7f1d1d;
}
.drift-banner-body { min-width: 0; flex: 1; }
.drift-banner-head { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 3px; }
.drift-banner-tag {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 5px;
  background: rgba(217, 119, 6, 0.16);
  color: #92400e;
}
.drift-banner.drift-alert .drift-banner-tag {
  background: rgba(220, 38, 38, 0.14);
  color: #991b1b;
}
.drift-banner-title { font-size: 13.5px; font-weight: 700; }
.drift-banner-detail {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  font-variant-numeric: tabular-nums;
}
.drift-banner-link {
  flex-shrink: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: inherit;
  padding: 6px 11px;
  border-radius: 8px;
  border: 0.5px solid currentColor;
  white-space: nowrap;
}
@media (max-width: 680px) {
  .drift-banner { flex-direction: column; align-items: flex-start; }
}

/* 预测点位明细表（紧贴主折线图下方，与图表数值一一对应） */
.fc-points-card {
  margin-top: 14px;
  padding: 14px 16px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.78);
  border: 0.5px solid var(--hairline);
}
.fc-pts-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 10px;
}
.fc-pts-title-wrap {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}
.fc-pts-title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
  color: var(--text);
  letter-spacing: -0.01em;
}
.fc-pts-sub {
  font-size: 12px;
  color: var(--text-2);
}
.fc-pts-toggle {
  appearance: none;
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.85);
  color: var(--text);
  font-size: 12px;
  font-weight: 600;
  padding: 4px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.fc-pts-toggle:hover {
  background: rgba(184, 134, 11, 0.08);
  border-color: rgba(184, 134, 11, 0.35);
}
.fc-pts-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
  font-variant-numeric: tabular-nums;
}
.fc-pts-table th {
  text-align: right;
  font-weight: 600;
  color: var(--text-2);
  padding: 7px 8px;
  border-bottom: 0.5px solid var(--hairline);
  white-space: nowrap;
  font-size: 11.5px;
}
.fc-pts-table th:first-child { text-align: left; }
.fc-pts-table td {
  text-align: right;
  padding: 8px 8px;
  border-bottom: 0.5px solid rgba(15, 23, 42, 0.06);
  font-family: var(--mono);
  color: var(--text);
  white-space: nowrap;
}
.fc-pts-table td:first-child {
  text-align: left;
  font-family: var(--font);
  font-weight: 600;
}
.fc-pts-table tbody tr {
  transition: background 0.12s ease;
  cursor: pointer;
}
.fc-pts-table tbody tr:hover {
  background: rgba(184, 134, 11, 0.07);
}
.fc-pts-table tbody tr.is-endpoint {
  background: rgba(184, 134, 11, 0.06);
}
.fc-pts-table tbody tr:last-child td { border-bottom: none; }
.fc-pts-node-sub {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--text-3);
  margin-left: 5px;
}
.fc-pts-end-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 700;
  color: #854d0e;
  background: rgba(184, 134, 11, 0.14);
}
.fc-pts-p50-main { font-weight: 700; }
.fc-pts-p50-pct {
  font-size: 11.5px;
  margin-left: 5px;
  font-weight: 600;
}
.fc-pts-range { color: var(--text-2); font-size: 12px; }
.fc-pts-replay-hit { color: var(--green-text); font-weight: 600; }
.fc-pts-replay-miss { color: #c2410c; font-weight: 600; }
@media (max-width: 640px) {
  .fc-points-card { padding: 12px 12px; }
  .fc-pts-table th, .fc-pts-table td { padding: 7px 6px; font-size: 11.5px; }
}

/* v2.7 非金融友好：白话解读面板（位于主折线图正下方，低噪声排布） */
.fc-plain-explain {
  margin-top: 14px;
  padding: 16px 18px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.74);
  border: 0.5px solid var(--hairline);
}
.fc-pe-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 10px;
}
.fc-pe-title {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
  letter-spacing: -0.01em;
}
.fc-pe-badge {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-2);
  font-family: var(--mono);
  padding: 2px 8px;
  border-radius: 6px;
  border: 0.5px solid var(--hairline);
  background: rgba(15, 23, 42, 0.03);
}
.fc-pe-badge.active {
  color: #166534;
  border-color: rgba(22, 163, 74, 0.25);
  background: rgba(22, 163, 74, 0.07);
}
.fc-pe-headline {
  margin: 0 0 12px;
  font-size: 14px;
  line-height: 1.65;
  color: var(--text);
  font-weight: 500;
}
.fc-pe-guide {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px 16px;
  padding: 10px 0 12px;
  border-top: 0.5px solid var(--hairline);
  border-bottom: 0.5px solid var(--hairline);
  margin-bottom: 14px;
}
.fc-pe-guide-item {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
}
.fc-pe-guide-k {
  display: block;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 2px;
}
.fc-pe-cols {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px 22px;
  margin-bottom: 14px;
}
.fc-pe-col-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
  color: var(--text);
  margin: 0 0 8px;
}
.fc-pe-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex-shrink: 0;
}
.fc-pe-dot.bull { background: #16a34a; }
.fc-pe-dot.bear { background: #dc2626; }
.fc-pe-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
.fc-pe-item-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 2px;
}
.fc-pe-item-desc {
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
}
.fc-pe-wallet {
  padding: 11px 14px;
  border-radius: 10px;
  background: rgba(184, 134, 11, 0.065);
  border: 0.5px solid rgba(184, 134, 11, 0.20);
  margin-bottom: 12px;
}
.fc-pe-wallet-title {
  font-size: 12.5px;
  font-weight: 700;
  color: #6b4b00;
  margin-bottom: 6px;
}
.fc-pe-wallet-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 14px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.fc-pe-foot {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 20px;
  padding-top: 10px;
  border-top: 0.5px solid var(--hairline);
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
}
.fc-pe-foot strong {
  color: var(--text);
  font-weight: 700;
}
.fc-pe-watch-list {
  margin: 3px 0 0;
  padding-left: 16px;
}
.fc-pe-watch-list li { margin-bottom: 2px; }
@media (max-width: 760px) {
  .fc-pe-guide,
  .fc-pe-cols,
  .fc-pe-wallet-grid,
  .fc-pe-foot {
    grid-template-columns: 1fr;
  }
}

/* 模型自省：近期错因复盘与本次纠偏（单层发丝边框、等宽数值、零粗左条） */
.fc-reflect-card {
  margin-top: 14px;
  padding: 16px 18px;
  border-radius: 14px;
  background: rgba(255, 255, 255, 0.72);
  border: 0.5px solid var(--hairline);
}
.fc-ref-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}
.fc-ref-title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
  color: var(--text);
}
.fc-ref-grade {
  font-size: 11.5px;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 7px;
  font-variant-numeric: tabular-nums;
}
.fc-ref-grade.high { background: rgba(22, 163, 74, 0.11); color: #15803d; }
.fc-ref-grade.caution { background: rgba(180, 83, 9, 0.12); color: #9a3412; }
.fc-ref-grade.degraded { background: rgba(198, 40, 40, 0.11); color: #b91c1c; }
.fc-ref-summary {
  margin: 0 0 8px;
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.fc-ref-boundary {
  margin: 0 0 12px;
  padding: 8px 11px;
  border-radius: 9px;
  background: rgba(15, 23, 42, 0.035);
  border: 0.5px solid var(--hairline);
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-2);
}
.fc-ref-boundary strong { color: var(--text); font-weight: 700; }
.fc-ref-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
  gap: 14px;
  margin-bottom: 12px;
}
.fc-ref-box {
  background: rgba(255, 255, 255, 0.62);
  border: 0.5px solid var(--hairline);
  border-radius: 10px;
  padding: 11px 13px;
  min-width: 0;
}
.fc-ref-subhead {
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
  margin: 0 0 8px;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 2px 8px;
}
.fc-ref-subhead small {
  font-weight: 500;
  font-size: 11px;
  color: var(--text-3);
}
.fc-ref-causes {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fc-ref-cause-item {
  padding-bottom: 8px;
  border-bottom: 0.5px solid var(--hairline);
}
.fc-ref-cause-item:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}
.fc-ref-cause-t {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text);
  margin-bottom: 2px;
}
.fc-ref-cause-t.sev-high { color: #b91c1c; }
.fc-ref-cause-t.sev-medium { color: #9a3412; }
.fc-ref-cause-t.sev-ok { color: #15803d; }
.fc-ref-cause-d {
  font-size: 11.8px;
  line-height: 1.5;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.fc-ref-adj-list {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.fc-ref-adj-row {
  padding-bottom: 7px;
  border-bottom: 0.5px solid var(--hairline);
}
.fc-ref-adj-row:last-child {
  padding-bottom: 0;
  border-bottom: 0;
}
.fc-ref-adj-top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 2px 8px;
  font-size: 12px;
}
.fc-ref-adj-k { font-weight: 600; color: var(--text); }
.fc-ref-adj-v {
  font-family: var(--mono);
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text);
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.fc-ref-adj-note {
  font-size: 11px;
  color: var(--text-2);
  margin-top: 2px;
  line-height: 1.45;
}
.fc-ref-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.fc-ref-table th {
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-2);
  padding: 6px 8px;
  border-bottom: 0.5px solid var(--hairline);
  white-space: nowrap;
}
.fc-ref-table td {
  padding: 6px 8px;
  border-bottom: 0.5px solid rgba(15, 23, 42, 0.06);
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text);
  white-space: nowrap;
}
.fc-ref-table tbody tr:last-child td { border-bottom: 0; }
.fc-ref-status {
  font-family: var(--font);
  font-size: 11px;
  font-weight: 600;
}
.fc-ref-status.exact_hit { color: #15803d; }
.fc-ref-status.in_band { color: #475569; }
.fc-ref-status.breach_low { color: #b91c1c; }
.fc-ref-status.breach_high { color: #b45309; }
@media (max-width: 820px) {
  .fc-ref-grid { grid-template-columns: 1fr; }
}

/* v2.9 瞬时一致：顶部运行节拍与今日修正状态条（无胶囊纯文本 + 展开抽屉） */
.fc-cadence-bar {
  margin-bottom: 12px;
  padding: 10px 14px;
  border-radius: 12px;
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.72);
  font-size: 12px;
  color: var(--text-2);
}
.fc-cadence-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 14px;
}
.fc-cadence-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  font-variant-numeric: tabular-nums;
  line-height: 1.45;
}
.fc-cadence-meta strong { color: var(--text); font-weight: 600; }
.fc-cadence-sep { color: var(--text-3); }
.fc-cadence-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.fc-cadence-btn {
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.88);
  color: var(--text);
  border-radius: 8px;
  padding: 5px 11px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  min-height: 32px;
  transition: background 160ms ease, border-color 160ms ease;
}
.fc-cadence-btn:hover { background: #fff; border-color: rgba(184, 134, 11, 0.45); }
.fc-cadence-btn.warn { color: #b45309; border-color: rgba(217, 119, 6, 0.35); background: rgba(254, 243, 199, 0.45); }
.fc-cadence-btn:disabled { opacity: 0.55; cursor: not-allowed; }
.fc-cadence-drawer {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 0.5px solid var(--hairline);
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.fc-cadence-diff-line {
  font-size: 12.5px;
  color: var(--text);
  font-family: var(--mono);
  font-variant-numeric: tabular-nums;
}
.fc-cadence-reasons {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.fc-cadence-reasons li {
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.5;
}
.fc-cadence-reasons strong { color: var(--text); margin-right: 6px; }

/* v2.9 目标日修正轨迹内联展开 */
.fc-pts-table tbody tr.has-trail { cursor: pointer; }
.fc-pts-trail-cue {
  display: inline-block;
  margin-left: 6px;
  font-size: 11px;
  color: #92400e;
  font-weight: 600;
}
.fc-trail-row td {
  padding: 0 !important;
  background: rgba(248, 250, 252, 0.85);
}
.fc-trail-panel {
  padding: 12px 14px;
  border-top: 0.5px solid var(--hairline);
  border-bottom: 0.5px solid var(--hairline);
}
.fc-trail-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
  margin-bottom: 8px;
}
.fc-trail-title {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text);
}
.fc-trail-summary {
  font-size: 11.5px;
  color: var(--text-2);
}
.fc-trail-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
}
.fc-trail-table th {
  text-align: left;
  padding: 4px 8px;
  font-size: 11px;
  color: var(--text-2);
  border-bottom: 0.5px solid var(--hairline);
}
.fc-trail-table td {
  padding: 5px 8px;
  font-family: var(--mono);
  color: var(--text);
  border-bottom: 0.5px solid rgba(15, 23, 42, 0.05);
}
.fc-trail-table tbody tr:last-child td { border-bottom: 0; }

/* v2.9 信任一致：双轨四维实盘成绩单增强 */
.fc-cal-submeta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-top: 4px;
  font-size: 12px;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.fc-sc-tabs { flex-shrink: 0; }
.fc-sc-progress-bar {
  margin: 10px 0 12px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.55);
  font-size: 12px;
  color: var(--text-2);
}
.fc-sc-progress-text strong { color: var(--text); font-variant-numeric: tabular-nums; }
.fc-sc-meter {
  margin-top: 7px;
  height: 5px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.08);
  overflow: hidden;
}
.fc-sc-meter-fill {
  height: 100%;
  background: #b8860b;
  border-radius: 999px;
}
.fc-sc-honest {
  margin-bottom: 12px;
  padding: 11px 14px;
  border-radius: 10px;
  border: 0.5px solid var(--hairline);
  border-left: 3.5px solid #94a3b8;
  background: rgba(255, 255, 255, 0.78);
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-2);
}
.fc-sc-honest.good { border-left-color: #16a34a; background: rgba(240, 253, 244, 0.72); }
.fc-sc-honest.caution { border-left-color: #d97706; background: rgba(255, 251, 235, 0.82); }
.fc-sc-honest.warn { border-left-color: #dc2626; background: rgba(254, 242, 242, 0.78); }
.fc-sc-honest-head {
  font-size: 13px;
  color: var(--text);
  margin-bottom: 4px;
}
.fc-sc-honest-body strong { color: var(--text); font-weight: 600; }
.fc-cal-metrics-4 {
  grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
  gap: 10px 14px;
}
.fc-recon-details {
  margin-top: 12px;
  border-top: 0.5px solid var(--hairline);
  padding-top: 10px;
}
.fc-recon-summary {
  cursor: pointer;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  user-select: none;
  padding: 4px 0;
}
.fc-recon-sub {
  font-family: var(--font);
  font-size: 11px;
  color: var(--text-3);
}
.fc-recon-empty {
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.5);
  font-size: 12px;
  color: var(--text-2);
}

/* v2.9 成长一致：跨日反馈闭环与药效验真面板 */
.fc-feedback-panel {
  margin-top: 16px;
  padding: 18px 20px;
  border-radius: 16px;
}
.fc-fb-summary-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin-top: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.55);
  font-size: 12.5px;
}
.fc-fb-summary-txt { color: var(--text); flex: 1; min-width: 200px; }
.fc-fb-verified-meta {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.fc-fb-latest-line {
  margin-top: 8px;
  font-size: 12px;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.fc-fb-chart-wrap {
  margin-top: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.65);
}
.fc-fb-chart-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 12px;
  font-size: 12px;
  color: var(--text-2);
  margin-bottom: 6px;
}
.fc-fb-chart-stat {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.fc-fb-svg {
  width: 100%;
  height: auto;
  display: block;
}
.fc-fb-chart-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 16px;
  margin-top: 6px;
  font-size: 11px;
  color: var(--text-2);
}
.fc-fb-chart-legend i {
  display: inline-block;
  width: 14px;
  height: 0;
  vertical-align: middle;
  margin-right: 5px;
}
.fc-fb-timeline {
  margin-top: 12px;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.fc-fb-event {
  padding: 12px 14px;
  border-radius: 12px;
  border: 0.5px solid var(--hairline);
  background: rgba(255, 255, 255, 0.68);
}
.fc-fb-ev-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 6px 10px;
  margin-bottom: 8px;
  padding-bottom: 6px;
  border-bottom: 0.5px solid var(--hairline);
}
.fc-fb-ev-date {
  font-family: var(--mono);
  font-size: 11.5px;
  color: var(--text-2);
  font-variant-numeric: tabular-nums;
}
.fc-fb-ev-cat { font-size: 12.5px; color: var(--text); }
.fc-fb-ev-status {
  margin-left: auto;
  font-size: 11.5px;
  font-weight: 600;
}
.fc-fb-ev-status.good { color: #15803d; }
.fc-fb-ev-status.warn { color: #b91c1c; }
.fc-fb-ev-status.neutral { color: #64748b; }
.fc-fb-steps {
  display: flex;
  flex-direction: column;
  gap: 5px;
  font-size: 12px;
  color: var(--text-2);
  line-height: 1.48;
}
.fc-fb-step-k {
  display: inline-block;
  min-width: 74px;
  font-weight: 600;
  color: var(--text);
}
.fc-fb-steps code {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--text);
  background: rgba(15, 23, 42, 0.05);
  padding: 1px 5px;
  border-radius: 4px;
}
.fc-fb-empty {
  margin-top: 10px;
  padding: 12px;
  border-radius: 10px;
  border: 0.5px solid var(--hairline);
  font-size: 12px;
  color: var(--text-2);
}
.fc-cal-badge.caution { color: #b45309; background: rgba(254, 243, 199, 0.7); }
@media (max-width: 820px) {
  .fc-fb-timeline { grid-template-columns: 1fr; }
  .fc-cal-metrics-4 { grid-template-columns: 1fr !important; }
}

/* 三面依据区 */
.fc-sec-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin: 22px 0 10px;
}
.fc-sec-head h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
  color: var(--text);
}
.fc-sec-head span {
  font-size: 12px;
  color: var(--text-2);
}
.fc-pillars-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}
.fc-pillar-card {
  border-radius: var(--radius-md);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.fc-pillar-top {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}
.fc-pillar-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text);
}
.fc-pillar-sub {
  font-size: 11.5px;
  color: var(--text-2);
  margin-top: 2px;
}
.fc-pillar-score-box {
  text-align: right;
  flex-shrink: 0;
}
.fc-pillar-score {
  font-size: 20px;
  font-weight: 700;
  font-family: var(--mono);
  line-height: 1.1;
}
.fc-pillar-weight {
  font-size: 11px;
  color: var(--text-2);
  margin-top: 2px;
}
.fc-pillar-bar {
  height: 5px;
  border-radius: 99px;
  background: rgba(0, 0, 0, 0.07);
  overflow: hidden;
}
.fc-pillar-bar-fill {
  height: 100%;
  border-radius: 99px;
  transition: width 0.25s var(--ease);
}
.fc-pillar-metrics {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.fc-pm-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  padding: 4px 8px;
  border-radius: 7px;
  background: rgba(255, 255, 255, 0.56);
}
.fc-pm-k { color: var(--text-2); }
.fc-pm-v { font-weight: 600; font-family: var(--mono); text-align: right; }
.fc-pillar-summary {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-2);
  border-top: 0.5px solid var(--hairline);
  padding-top: 8px;
}

/* 八维全景矩阵（三基 + 五专） */
.fc-8d-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.fc-8d-code {
  display: inline-block;
  font-family: var(--mono);
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: 5px;
  margin-right: 6px;
  vertical-align: middle;
}
.fc-8d-code.base {
  background: rgba(30, 64, 175, 0.10);
  color: #1e3a8a;
}
.fc-8d-code.spec {
  background: rgba(184, 134, 11, 0.14);
  color: #7a5200;
}
.fc-8d-warn {
  font-size: 11.5px;
  color: #9a3412;
  background: rgba(234, 88, 12, 0.09);
  border-radius: 7px;
  padding: 5px 8px;
  line-height: 1.45;
}
.fc-veracity-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  font-weight: 700;
  padding: 2.5px 8px;
  border-radius: 6px;
  margin-top: 5px;
  line-height: 1.35;
}
.fc-veracity-badge.confirmed {
  background: rgba(26, 127, 55, 0.12);
  color: #166534;
}
.fc-veracity-badge.bait_suspected {
  background: rgba(220, 38, 38, 0.12);
  color: #991b1b;
}
.fc-veracity-badge.noise_filtered {
  background: rgba(217, 119, 6, 0.14);
  color: #92400e;
}
.fc-veracity-badge.quiet {
  background: rgba(15, 23, 42, 0.06);
  color: var(--text-2);
}
.fc-8d-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: var(--text-3);
  font-family: var(--mono);
}
.fc-8d-card-zero {
  opacity: 0.78;
}
.fc-aux-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
}
.fc-aux-toggle {
  border: 0.5px solid var(--hairline);
  background: var(--glass-strong);
  color: var(--text);
  font-size: 12.5px;
  font-weight: 600;
  padding: 8px 14px;
  border-radius: 10px;
  cursor: pointer;
  transition: background 0.15s var(--ease), border-color 0.15s var(--ease);
}
.fc-aux-toggle:hover {
  background: rgba(0, 122, 255, 0.08);
  border-color: rgba(0, 122, 255, 0.3);
  color: var(--accent);
}
.fc-aux-grid {
  margin-top: 12px;
}
.fc-aux-grid[hidden] {
  display: none;
}
.fc-dim-tag {
  display: inline-block;
  font-family: var(--mono);
  font-size: 10px;
  font-weight: 700;
  padding: 1.5px 5px;
  border-radius: 4px;
  margin-right: 6px;
  vertical-align: middle;
}
.fc-dim-tag.base {
  background: rgba(30, 64, 175, 0.10);
  color: #1e3a8a;
}
.fc-dim-tag.spec {
  background: rgba(184, 134, 11, 0.14);
  color: #7a5200;
}

/* 关键位与历史相似日双栏 */
.fc-detail-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
  gap: 14px;
  margin-top: 14px;
}
.fc-panel {
  border-radius: var(--radius-md);
  padding: 16px;
  min-width: 0;
}
.fc-panel h3 {
  margin: 0 0 10px;
  font-size: 14.5px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.fc-panel h3 small {
  font-size: 11.5px;
  font-weight: 500;
  color: var(--text-2);
}
.fc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}
.fc-table th {
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-2);
  padding: 6px 8px;
  border-bottom: 0.5px solid var(--hairline);
  white-space: nowrap;
}
.fc-table td {
  padding: 7px 8px;
  border-bottom: 0.5px solid rgba(0, 0, 0, 0.045);
  font-family: var(--mono);
}
.fc-table td.txt { font-family: var(--font); }
.fc-tag {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  font-family: var(--font);
  white-space: nowrap;
}
.fc-tag.res { background: rgba(249, 115, 22, 0.14); color: #c2410c; }
.fc-tag.sup { background: rgba(26, 127, 55, 0.14); color: var(--green-text); }
.fc-fhs-meta {
  margin-top: 10px;
  padding-top: 9px;
  border-top: 0.5px solid var(--hairline);
  font-size: 11.5px;
  color: var(--text-2);
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

/* 结论溯源与可查证据链 */
.fc-evidence-stack {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.fc-audit-wrap {
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
}
.fc-audit-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
}
.fc-audit-table th {
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-2);
  padding: 7px 9px;
  border-bottom: 0.5px solid var(--hairline);
  white-space: nowrap;
}
.fc-audit-table td {
  padding: 9px 9px;
  border-bottom: 0.5px solid rgba(0, 0, 0, 0.05);
  vertical-align: top;
  line-height: 1.48;
}
.fc-audit-factor {
  font-weight: 700;
  color: var(--text);
  white-space: nowrap;
}
.fc-audit-mech {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 2px;
  max-width: 240px;
}
.fc-audit-val {
  font-family: var(--mono);
  font-weight: 700;
  color: var(--text);
  white-space: nowrap;
}
.fc-audit-src {
  font-family: var(--mono);
  font-size: 11px;
  color: var(--text-2);
  white-space: nowrap;
}
.fc-audit-pct {
  font-family: var(--mono);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text);
  white-space: nowrap;
}
.fc-audit-emp {
  font-size: 11.5px;
  color: var(--text-2);
  min-width: 220px;
}
.fc-imp-badge {
  display: inline-block;
  padding: 2px 7px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.fc-imp-badge.bull { background: rgba(26, 127, 55, 0.13); color: var(--green-text); }
.fc-imp-badge.bear { background: rgba(198, 40, 40, 0.12); color: var(--red-text); }
.fc-imp-badge.neutral { background: rgba(154, 103, 0, 0.11); color: var(--yellow-text); }

/* 长期三情景推演卡 */
.fc-scenarios-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}
.fc-sc-card {
  border-radius: var(--radius-md);
  padding: 15px 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  border-top: 3px solid var(--hairline);
}
.fc-sc-card.bull { border-top-color: #16a34a; }
.fc-sc-card.base { border-top-color: #b8860b; }
.fc-sc-card.bear { border-top-color: #dc2626; }
.fc-sc-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}
.fc-sc-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--text);
  line-height: 1.35;
}
.fc-sc-prob {
  font-family: var(--mono);
  font-size: 11px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.055);
  color: var(--text-2);
  white-space: nowrap;
}
.fc-sc-target {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}
.fc-sc-price {
  font-family: var(--mono);
  font-size: 20px;
  font-weight: 700;
}
.fc-sc-cagr {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 600;
  color: var(--text-2);
}
.fc-sc-trigger {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-2);
}
.fc-sc-stance {
  margin-top: auto;
  padding-top: 8px;
  border-top: 0.5px solid var(--hairline);
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text);
  line-height: 1.45;
}

/* 推翻条件与方法论说明 */
.fc-triggers-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.fc-trig-item {
  background: rgba(255, 255, 255, 0.58);
  border: 0.5px solid var(--hairline);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 12px;
}
.fc-trig-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}
.fc-trig-metric { font-weight: 700; color: var(--text); }
.fc-trig-cur { font-family: var(--mono); font-size: 11.5px; color: var(--text-2); }
.fc-trig-cond { font-weight: 600; color: #b45309; margin-bottom: 3px; }
.fc-trig-mean { font-size: 11.5px; color: var(--text-2); line-height: 1.45; }
.fc-method-note {
  margin-top: 10px;
  padding: 9px 12px;
  border-radius: 9px;
  background: rgba(15, 23, 42, 0.035);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-2);
}
.fc-analog-era {
  font-family: var(--font);
  font-size: 11px;
  color: var(--text-2);
  margin-top: 2px;
}
.fc-analog-snap {
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--text-3);
  margin-top: 2px;
}

/* 每日预测存档网格 */
.fc-archive-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(195px, 1fr));
  gap: 10px;
}
.fc-arch-card {
  text-align: left;
  border: 0.5px solid var(--hairline-light);
  background: var(--glass);
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  border-radius: 12px;
  padding: 11px 13px;
  cursor: pointer;
  transition: transform 0.15s var(--ease), box-shadow 0.15s var(--ease), border-color 0.15s var(--ease);
  box-shadow: var(--shadow-card);
  font-family: var(--font);
}
.fc-arch-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-lift);
}
.fc-arch-card.active {
  background: rgba(255, 255, 255, 0.92);
  border: 1.5px solid var(--accent);
}
.fc-arch-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  margin-bottom: 5px;
}
.fc-arch-date {
  font-family: var(--mono);
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
}
.fc-arch-verdict {
  font-size: 10.5px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 6px;
}
.fc-arch-verdict.dir-bullish { background: rgba(26, 127, 55, 0.12); color: var(--green-text); }
.fc-arch-verdict.dir-bearish { background: rgba(198, 40, 40, 0.12); color: var(--red-text); }
.fc-arch-verdict.dir-neutral { background: rgba(154, 103, 0, 0.12); color: var(--yellow-text); }
.fc-arch-price {
  font-family: var(--mono);
  font-size: 15px;
  font-weight: 700;
  color: var(--gold);
  margin-bottom: 4px;
}
.fc-arch-metrics {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  font-family: var(--mono);
  color: var(--text-2);
  margin-bottom: 5px;
  white-space: nowrap;
}
.fc-arch-metrics .up { color: var(--green-text); font-weight: 600; }
.fc-arch-metrics .down { color: var(--red-text); font-weight: 600; }
.fc-arch-foot { font-size: 11px; }
.fc-arch-replay { font-weight: 600; font-family: var(--mono); }
.fc-arch-replay.hit { color: var(--green-text); }
.fc-arch-replay.miss { color: #c2410c; }
.fc-arch-replay.pending { color: var(--text-3); font-family: var(--font); font-weight: 500; }

.fc-disclaimer {
  margin-top: 24px;
  text-align: center;
  font-size: 12px;
  color: var(--text-2);
  padding: 12px 16px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.48);
}

@media (max-width: 900px) {
  .fc-kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .fc-pillars-grid { grid-template-columns: minmax(0, 1fr); }
  .fc-8d-grid { grid-template-columns: minmax(0, 1fr); }
  .fc-detail-grid { grid-template-columns: minmax(0, 1fr); }
  .fc-scenarios-grid { grid-template-columns: minmax(0, 1fr); }
  .fc-triggers-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 640px) {
  .fc-kpi-card { padding: 10px 11px; }
  .fc-kpi-label { flex-wrap: wrap; white-space: normal; row-gap: 2px; }
  .fc-kpi-label span:first-child { overflow: visible; text-overflow: clip; }
  .fc-kpi-val { font-size: 15.5px; line-height: 1.25; }
  .fc-kpi-sub { font-size: 11px; }
}
`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>黄金走势预测 (${esc(forecast.asOf)}) — GoldRush</title>
  <style>${pageCss}</style>
</head>
<body>
  <div class="fc-wrap">
    ${renderAppTabs('forecast', forecast.asOf)}

    <header class="fc-header">
      <div class="fc-title-group">
        <h1>📈 黄金走势预测图</h1>
        <p id="fc-subtitle">依据三基（基本面 · 消息面 · 技术面）+ 五专（资金 · 政策 · 情绪 · 筹码 · 量化）与去均值对数 FHS，每日生成可审计的走势预测图</p>
      </div>
      <div class="fc-date-nav">
        <button type="button" class="fc-date-btn" id="btn-prev-date" onclick="stepDate(-1)" aria-label="上一交易日">◀ 上一日</button>
        <select class="fc-date-select" id="date-select" aria-label="选择预测日期" onchange="loadForecastDate(this.value)">
          ${dateOptions}
        </select>
        <button type="button" class="fc-date-btn" id="btn-next-date" onclick="stepDate(1)" aria-label="下一交易日">下一日 ▶</button>
        <button type="button" class="fc-date-btn" id="btn-latest-date" onclick="loadLatestDate()">最新</button>
        <a class="fc-report-link ${forecast.filename ? '' : 'disabled'}" id="link-daily-report" href="${forecast.filename ? '/' + esc(forecast.filename) : 'javascript:void(0)'}">${forecast.filename ? '当日日报 →' : '无当日 AI 日报'}</a>
      </div>
    </header>

    <section class="fc-fresh-bar glass-strong" aria-label="数据来源与实时同步">
      <div class="fc-fresh-left">
        <span class="fc-source-badge ${forecast.hasAiReport ? 'ai' : 'live'}" id="fc-source-badge">${forecast.hasAiReport ? 'AI 日报 + 实时行情' : '实时行情融合（无AI日报）'}</span>
        <span class="fc-provenance muted" id="fc-provenance" title="数据血缘见 FORECAST-CHART-GUIDE.md">
          来源 <code>${esc(forecast.dataSource || '—')}</code> · 金价 <code>${esc(forecast.priceSource || '—')}</code>
          · 宏观观测 <code>${esc(forecast.macroObsDate || '—')}</code>
          · 5D N_eff <code id="fc-neff-5">${esc(String(forecast.horizons?.['5']?.sampleStats?.effectiveSampleSize ?? '—'))}</code>
        </span>
        <span class="fc-fresh-meta" id="fc-fresh-meta"></span>
      </div>
      <div class="fc-fresh-right">
        <span class="fc-refresh-toast" id="fc-refresh-toast" role="status"></span>
        <button type="button" class="fc-refresh-btn" id="btn-refresh-data" onclick="refreshMarketData()">🔄 刷新最新数据</button>
      </div>
    </section>

    ${renderDriftBannerHtml(scorecard?.driftAlert, '#fc-scorecard-panel')}

    <section class="fc-cadence-bar" id="fc-cadence-bar" aria-label="运行节拍与今日修正状态"></section>

    <section class="fc-main-card glass-strong" aria-label="黄金走势预测主图">
      <div class="fc-controls-bar">
        <div class="fc-seg-group">
          <span class="fc-seg-label">计价单位</span>
          <div class="fc-segmented" role="tablist" aria-label="计价单位一键切换">
            <button type="button" class="fc-seg-btn active" data-unit="usd" onclick="setUnit('usd')">伦敦金 $/oz</button>
            <button type="button" class="fc-seg-btn" data-unit="cny" onclick="setUnit('cny')">国内金 ¥/克</button>
            <button type="button" class="fc-seg-btn" data-unit="pct" onclick="setUnit('pct')">涨跌幅 %</button>
          </div>
        </div>

        <div class="fc-seg-group">
          <span class="fc-seg-label">预测周期</span>
          <div class="fc-segmented" role="tablist" aria-label="预测周期一键切换">
            <button type="button" class="fc-seg-btn active" data-horizon="5" onclick="setHorizon('5')">5日</button>
            <button type="button" class="fc-seg-btn" data-horizon="20" onclick="setHorizon('20')">20日</button>
            <button type="button" class="fc-seg-btn" data-horizon="60" onclick="setHorizon('60')">60日</button>
            <span class="fc-seg-divider" aria-hidden="true"></span>
            <button type="button" class="fc-seg-btn lt-btn" data-horizon="1y" onclick="setHorizon('1y')">1年</button>
            <button type="button" class="fc-seg-btn lt-btn" data-horizon="2y" onclick="setHorizon('2y')">2年</button>
            <button type="button" class="fc-seg-btn lt-btn" data-horizon="5y" onclick="setHorizon('5y')">5年</button>
          </div>
        </div>

        <div class="fc-seg-group">
          <button type="button" class="fc-toggle-chip active" id="btn-toggle-ma" onclick="toggleMa20()" title="显示或隐藏近 20 日均价线">MA20 均线</button>
          <button type="button" class="fc-toggle-chip" id="btn-toggle-raw" onclick="toggleRawOverlay()" title="叠加「纠偏前原始预测线」（天蓝虚线），直观对比自动纠偏把走势修正了多少">纠偏前原始线</button>
          <button type="button" class="fc-toggle-chip" id="btn-toggle-prev" onclick="togglePrevDayOverlay()" title="叠加「昨天同一时间段的预测虚线」（紫色虚线），一眼看出今天有没有变卦">昨日预测虚影</button>
          <button type="button" class="fc-toggle-chip" id="btn-toggle-replay" onclick="toggleReplay()" title="历史日期可叠加事后真实走势，检验当时预测准不准">叠加实盘复盘</button>
        </div>
      </div>

      <div id="fc-gate-slot"></div>
      <div id="fc-basis-slot"></div>
      <div class="fc-kpi-grid" id="fc-kpi-grid"></div>
      <div id="fc-lt-anchor-slot"></div>

      <div class="fc-chart-stage" id="fc-chart-stage">
        <svg class="fc-chart-svg" id="fc-chart-svg" viewBox="0 0 1040 400" role="img" aria-label="黄金历史与未来走势预测图"></svg>
        <div class="fc-tooltip" id="fc-tooltip"></div>
        <div class="fc-legend-row">
          <div class="fc-legend-items">
            <span class="fc-leg"><span class="fc-swatch" style="background:#334155"></span>历史真实金价</span>
            <span class="fc-leg"><span class="fc-swatch" style="background:#b8860b;height:3.5px"></span>最可能走势 (P50)</span>
            <span class="fc-leg"><span class="fc-swatch band" style="background:rgba(184,134,11,0.28)"></span>常见范围 (50%概率)</span>
            <span class="fc-leg"><span class="fc-swatch band" style="background:rgba(184,134,11,0.12);border:0.5px solid rgba(184,134,11,0.35)"></span>较大波动范围 (80%概率)</span>
            <span class="fc-leg"><span class="fc-swatch" style="border-top:2px dashed #64748b;background:none;height:0"></span><span id="leg-baseline-txt">平时平均基准</span></span>
            <span class="fc-leg" id="leg-raw" style="display:none"><span class="fc-swatch" style="border-top:2px dashed #0284c7;background:none;height:0"></span>纠偏前原始预测</span>
            <span class="fc-leg" id="leg-prev" style="display:none"><span class="fc-swatch" style="border-top:2px dotted #7c3aed;background:none;height:0"></span>昨日预测虚影</span>
            <span class="fc-leg" id="leg-replay" style="display:none"><span class="fc-swatch" style="background:#16a34a;height:3px"></span>事后真实走势</span>
          </div>
          <div id="fc-chart-meta-inline"></div>
        </div>
      </div>

      <div class="fc-points-card" id="fc-points-card" aria-label="预测点位明细"></div>

      <div class="fc-plain-explain" id="fc-plain-explain" aria-label="折线图白话解读"></div>

      <div class="fc-reflect-card" id="fc-reflect-card" aria-label="模型自省与近期错因复盘"></div>
    </section>

    ${renderFeedbackLoopHtml(scorecard?.feedbackLoop)}

    <div class="fc-sec-head">
      <h2>🧭 八维全景预测依据：三基 + 五专</h2>
      <span id="fc-track-caption"></span>
    </div>
    <div id="fc-8d-degraded-slot"></div>
    <section class="fc-8d-grid" id="fc-pillars-grid" aria-label="当前视野主导四维依据"></section>
    <div class="fc-aux-bar" id="fc-aux-bar" style="display:none">
      <button type="button" class="fc-aux-toggle" id="btn-toggle-aux-8d" aria-expanded="false" aria-controls="fc-aux-8d-grid" onclick="toggleAux8D()">展开其余 4 项辅助维度 ▾</button>
      <span id="fc-aux-caption" style="font-size:12px;color:var(--text-2)"></span>
    </div>
    <section class="fc-8d-grid fc-aux-grid" id="fc-aux-8d-grid" aria-label="其余辅助维度依据" hidden></section>

    <div class="fc-sec-head">
      <h2>🔬 结论溯源与可查证据链</h2>
      <span id="fc-evidence-caption">每一项因子均标注官方数据源、真实观测日、历史分位与同类历史实证</span>
    </div>
    <section class="fc-evidence-stack" id="fc-evidence-stack" aria-label="结论溯源与可查证据链">
      <div class="fc-panel glass-strong">
        <h3>核心驱动因子审计表 <small id="fc-audit-sub">有据可查 · 严格因果统计</small></h3>
        <div class="fc-audit-wrap">
          <table class="fc-audit-table">
            <thead>
              <tr>
                <th>驱动因子</th>
                <th>当前读数</th>
                <th>官方数据源与观测日</th>
                <th>历史分位</th>
                <th>方向影响</th>
                <th>同类状态历史实证</th>
              </tr>
            </thead>
            <tbody id="fc-audit-tbody"></tbody>
          </table>
        </div>
      </div>

      <div id="fc-scenarios-wrap" style="display:none">
        <div class="fc-scenarios-grid" id="fc-scenarios-grid"></div>
      </div>

      <div class="fc-panel glass-strong">
        <h3>⚠️ 推翻条件与透明边界 <small>明确什么信号发生时需要修正上述结论</small></h3>
        <div class="fc-triggers-grid" id="fc-triggers-grid"></div>
        <div class="fc-method-note" id="fc-method-note"></div>
      </div>
    </section>

    <section class="fc-detail-grid" aria-label="关键价位与历史相似样本">
      <div class="fc-panel glass-strong">
        <h3 id="fc-levels-title">关键压力位 &amp; 支撑位 <small id="fc-levels-sub">随计价单位自动换算</small></h3>
        <div class="fc-audit-wrap">
          <table class="fc-table">
            <thead>
              <tr><th>价格结构</th><th>属性</th><th>参考价位</th><th>距现价</th><th>期内触达概率</th></tr>
            </thead>
            <tbody id="fc-levels-tbody"></tbody>
          </table>
        </div>
      </div>

      <div class="fc-panel glass-strong">
        <h3 id="fc-analogs-title">历史最相似样本（可审计依据） <small id="fc-analogs-sub">严格零前视泄漏</small></h3>
        <div class="fc-audit-wrap">
          <table class="fc-table">
            <thead id="fc-analogs-thead">
              <tr><th>历史日期</th><th>相似度</th><th>当时走势</th><th>FHS 波动缩放后</th></tr>
            </thead>
            <tbody id="fc-analogs-tbody"></tbody>
          </table>
        </div>
        <div class="fc-fhs-meta" id="fc-fhs-meta"></div>
      </div>
    </section>

    ${renderForecastScorecardHtml(scorecard, sourceHealth)}

    <div class="fc-sec-head">
      <h2>📅 每日走势预测存档（点击任意日期回放与复盘）</h2>
      <span>每日自动生成 · 历史日支持叠加事后真实走势检验</span>
    </div>
    <section class="fc-archive-grid" id="fc-archive-grid" aria-label="每日预测存档">
      ${archiveHtml}
    </section>

    <div class="fc-disclaimer" id="fc-disclaimer">${esc(forecast.disclaimer)}</div>
    <p class="fc-disclaimer" style="margin-top:8px"><a href="/FORECAST-CHART-GUIDE.md">走势预测：数据从哪里来？（说明文档）</a></p>
  </div>

  <script>
    let currentData = ${safeJsonForScript(forecast)};
    let currentAlignment = ${safeJsonForScript(alignmentContext || null)};
    let currentSyncMeta = ${safeJsonForScript(syncMeta || null)};
    let latestAvailableDate = ${safeJsonForScript(allDates[allDates.length - 1] || forecast.asOf)};
    let currentUnit = 'usd';      // 'usd' | 'cny' | 'pct'
    let currentHorizon = '5';     // '5' | '20' | '60' | '1y' | '2y' | '5y'
    let showMa20 = true;
    let showRaw = false;          // v2.9 默认关闭，一键叠加纠偏前原始线
    let showPrevDay = false;      // v2.9 默认关闭，一键叠加昨日预测虚影
    let showReplay = false;
    let showAux8D = false;
    let showAllPoints = false;
    let expandedTargetDate = null;
    let revisionDrawerOpen = false;
    let hoverPoints = [];

    ${selectChartLabelIndices.toString()}
    ${selectTableMilestoneIndices.toString()}

    function fmtVal(usd, cny, pct, compact) {
      if (currentUnit === 'usd') return '$' + Number(usd).toFixed(compact ? 0 : 1);
      if (currentUnit === 'cny') return '¥' + Number(cny).toFixed(compact ? 1 : 2) + (compact ? '' : '/g');
      return (pct >= 0 ? '+' : '') + Number(pct).toFixed(2) + '%';
    }

    function fmtPct(p) {
      const n = Number(p || 0);
      return (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
    }

    function pickSeriesVal(pt, field) {
      if (currentUnit === 'usd') return pt.usd[field];
      if (currentUnit === 'cny') return pt.cny[field];
      return pt[field];
    }

    function pickHistVal(h) {
      if (currentUnit === 'usd') return h.usd;
      if (currentUnit === 'cny') return h.cny;
      return h.pct;
    }

    function pickMaVal(h) {
      if (currentUnit === 'usd') return h.ma20Usd;
      if (currentUnit === 'cny') return h.ma20Cny;
      return h.ma20Pct;
    }

    function pickReplayVal(r) {
      if (currentUnit === 'usd') return r.usd;
      if (currentUnit === 'cny') return r.cny;
      return r.pct;
    }

    function setUnit(u) {
      currentUnit = u;
      document.querySelectorAll('[data-unit]').forEach(b => b.classList.toggle('active', b.getAttribute('data-unit') === u));
      updateArchiveUnitPrices();
      renderAll();
    }

    function setHorizon(h) {
      currentHorizon = String(h);
      showAllPoints = false;
      expandedTargetDate = null;
      document.querySelectorAll('[data-horizon]').forEach(b => b.classList.toggle('active', b.getAttribute('data-horizon') === currentHorizon));
      renderAll();
    }

    function toggleAllPoints() {
      showAllPoints = !showAllPoints;
      const hData = currentData.horizons[currentHorizon];
      if (hData) renderPointsTable(hData);
    }

    function toggleMa20() {
      showMa20 = !showMa20;
      document.getElementById('btn-toggle-ma').classList.toggle('active', showMa20);
      renderChart();
    }

    function toggleRawOverlay() {
      const hData = currentData.horizons[currentHorizon];
      if (!hData || hData.isLongTerm || !Array.isArray(hData.rawPoints) || !hData.rawPoints.length) return;
      showRaw = !showRaw;
      const btn = document.getElementById('btn-toggle-raw');
      if (btn) btn.classList.toggle('active', showRaw);
      renderChart();
    }

    function togglePrevDayOverlay() {
      const hData = currentData.horizons[currentHorizon];
      const prevOv = currentAlignment?.prevDayOverlay?.[currentHorizon];
      if (!hData || hData.isLongTerm || !prevOv || !prevOv.points?.length) return;
      showPrevDay = !showPrevDay;
      const btn = document.getElementById('btn-toggle-prev');
      if (btn) btn.classList.toggle('active', showPrevDay);
      renderChart();
    }

    function toggleRevisionDrawer() {
      revisionDrawerOpen = !revisionDrawerOpen;
      renderCadenceBar();
    }

    function toggleTargetDateTrail(targetDate) {
      expandedTargetDate = expandedTargetDate === targetDate ? null : targetDate;
      const hData = currentData.horizons[currentHorizon];
      if (hData) renderPointsTable(hData);
    }

    function setScorecardTab(tab) {
      const isSealed = tab === 'sealed';
      const bSealed = document.getElementById('tab-sc-sealed');
      const bReplay = document.getElementById('tab-sc-replay');
      const pSealed = document.getElementById('fc-sc-pane-sealed');
      const pReplay = document.getElementById('fc-sc-pane-replay');
      if (bSealed) {
        bSealed.classList.toggle('active', isSealed);
        bSealed.setAttribute('aria-selected', isSealed ? 'true' : 'false');
      }
      if (bReplay) {
        bReplay.classList.toggle('active', !isSealed);
        bReplay.setAttribute('aria-selected', !isSealed ? 'true' : 'false');
      }
      if (pSealed) {
        if (isSealed) pSealed.removeAttribute('hidden');
        else pSealed.setAttribute('hidden', '');
      }
      if (pReplay) {
        if (!isSealed) pReplay.removeAttribute('hidden');
        else pReplay.setAttribute('hidden', '');
      }
    }

    function setFeedbackHorizon(h) {
      const is5 = String(h) === '5';
      const b5 = document.getElementById('tab-fb-5');
      const b20 = document.getElementById('tab-fb-20');
      const p5 = document.getElementById('fc-fb-pane-5');
      const p20 = document.getElementById('fc-fb-pane-20');
      if (b5) {
        b5.classList.toggle('active', is5);
        b5.setAttribute('aria-selected', is5 ? 'true' : 'false');
      }
      if (b20) {
        b20.classList.toggle('active', !is5);
        b20.setAttribute('aria-selected', !is5 ? 'true' : 'false');
      }
      if (p5) {
        if (is5) p5.removeAttribute('hidden');
        else p5.setAttribute('hidden', '');
      }
      if (p20) {
        if (!is5) p20.removeAttribute('hidden');
        else p20.setAttribute('hidden', '');
      }
    }

    async function sealForecastNow() {
      const btn = document.getElementById('btn-seal-now');
      if (!btn || btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '封板中...';
      try {
        const res = await fetch('/api/forecast/seal', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ date: currentData.asOf, sealType: 'manual_seal' }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          showToast(json?.message || '封板失败', 'err');
          return;
        }
        if (json.alignmentContext) currentAlignment = json.alignmentContext;
        renderCadenceBar();
        showToast(json.message || '已写入不可篡改封板快照');
      } catch (err) {
        showToast('网络异常，封板失败', 'err');
      } finally {
        btn.disabled = false;
        renderCadenceBar();
      }
    }

    function toggleReplay() {
      const hData = currentData.horizons[currentHorizon];
      if (!hData || !hData.actualReplay || !hData.actualReplay.length) return;
      showReplay = !showReplay;
      document.getElementById('btn-toggle-replay').classList.toggle('active', showReplay);
      renderChart();
    }

    function toggleAux8D() {
      showAux8D = !showAux8D;
      const btn = document.getElementById('btn-toggle-aux-8d');
      const grid = document.getElementById('fc-aux-8d-grid');
      if (btn) {
        btn.setAttribute('aria-expanded', showAux8D ? 'true' : 'false');
        btn.textContent = showAux8D ? '收起其余 4 项辅助维度 ▴' : '展开其余 4 项辅助维度 ▾';
      }
      if (grid) {
        if (showAux8D) grid.removeAttribute('hidden');
        else grid.setAttribute('hidden', '');
      }
    }

    function stepDate(delta) {
      const target = delta < 0 ? currentData.prevDate : currentData.nextDate;
      if (target) loadForecastDate(target);
    }

    async function loadForecastDate(date) {
      if (!date) return;
      try {
        const res = await fetch('/api/forecast?date=' + encodeURIComponent(date));
        if (!res.ok) return;
        const json = await res.json();
        if (!json || !json.asOf) return;
        currentData = json;
        if (json.alignmentContext !== undefined) currentAlignment = json.alignmentContext;
        expandedTargetDate = null;
        revisionDrawerOpen = false;
        // 历史日若已有后续实盘数据，默认保留当前开关；若无后续实盘，关闭复盘叠加
        const hData = currentData.horizons[currentHorizon];
        if (!hData?.actualReplay?.length) showReplay = false;
        document.getElementById('date-select').value = currentData.asOf;
        document.querySelectorAll('.fc-arch-card').forEach(el => {
          el.classList.toggle('active', el.getAttribute('data-date') === currentData.asOf);
        });
        document.title = '黄金走势预测 (' + currentData.asOf + ') — GoldRush';
        history.replaceState(null, '', '/forecast?date=' + encodeURIComponent(currentData.asOf));
        renderAll();
      } catch (err) {
        console.error('Failed to load forecast date', err);
      }
    }

    function updateArchiveUnitPrices() {
      document.querySelectorAll('.fc-arch-price').forEach(el => {
        const usd = parseFloat(el.getAttribute('data-usd'));
        const cny = parseFloat(el.getAttribute('data-cny'));
        if (currentUnit === 'cny') el.textContent = '¥' + cny.toFixed(1) + '/克';
        else el.textContent = '$' + usd.toFixed(1) + '/oz';
      });
    }

    function loadLatestDate() {
      if (latestAvailableDate) loadForecastDate(latestAvailableDate);
    }

    function showToast(msg, tone) {
      const el = document.getElementById('fc-refresh-toast');
      if (!el) return;
      el.textContent = msg;
      el.className = 'fc-refresh-toast' + (tone ? ' ' + tone : '');
      el.style.display = 'inline';
      clearTimeout(el._timer);
      el._timer = setTimeout(() => { el.style.display = 'none'; }, 5000);
    }

    function rebuildArchiveGrid(archiveList) {
      const grid = document.getElementById('fc-archive-grid');
      if (!grid || !Array.isArray(archiveList)) return;
      grid.innerHTML = archiveList.map(item => {
        const isActive = item.date === currentData.asOf;
        const p50Color = item.p50_5d > 0.3 ? 'up' : item.p50_5d < -0.3 ? 'down' : 'flat';
        const replayBadge = item.actual5dPct != null
          ? '<span class="fc-arch-replay ' + (item.inBand5 ? 'hit' : 'miss') + '">5日实盘 ' + (item.actual5dPct >= 0 ? '+' : '') + item.actual5dPct + '% ' + (item.inBand5 ? '· 区间内 ✓' : '· 越界') + '</span>'
          : '<span class="fc-arch-replay pending">待 5 日验证</span>';
        const srcTag = item.hasAiReport
          ? '<span class="fc-arch-src ai">AI</span>'
          : '<span class="fc-arch-src live">实盘</span>';
        const priceStr = currentUnit === 'cny' ? '¥' + item.spotCny.toFixed(1) + '/克' : '$' + item.spotUsd.toFixed(1) + '/oz';
        return '<button type="button" class="fc-arch-card ' + (isActive ? 'active' : '') + '" data-date="' + escHtml(item.date) + '" onclick="loadForecastDate(this.dataset.date)">' +
          '<div class="fc-arch-top">' +
            '<span class="fc-arch-date">' + escHtml(item.date) + ' ' + srcTag + '</span>' +
            '<span class="fc-arch-verdict dir-' + escHtml(item.verdict5.code) + '">' + escHtml(item.verdict5.label) + '</span>' +
          '</div>' +
          '<div class="fc-arch-price" data-usd="' + item.spotUsd + '" data-cny="' + item.spotCny + '">' + priceStr + '</div>' +
          '<div class="fc-arch-metrics">' +
            '<span class="' + p50Color + '">5日 ' + (item.p50_5d >= 0 ? '+' : '') + item.p50_5d + '%</span>' +
            '<span>20日 ' + (item.p50_20d >= 0 ? '+' : '') + item.p50_20d + '%</span>' +
          '</div>' +
          '<div class="fc-arch-foot">' + replayBadge + '</div>' +
        '</button>';
      }).join('');
    }

    async function refreshMarketData() {
      const btn = document.getElementById('btn-refresh-data');
      if (!btn || btn.disabled) return;
      btn.disabled = true;
      btn.textContent = '⏳ 正在同步最新实盘...';
      try {
        const res = await fetch('/api/forecast/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          showToast(json?.message || '同步失败，请稍后重试', 'err');
          return;
        }
        if (json.meta) currentSyncMeta = json.meta;
        if (Array.isArray(json.allDates) && json.allDates.length) {
          latestAvailableDate = json.allDates[json.allDates.length - 1];
          const sel = document.getElementById('date-select');
          sel.innerHTML = json.allDates.slice().reverse().map(d =>
            '<option value="' + escHtml(d) + '">' + escHtml(d) + '</option>'
          ).join('');
        }
        if (json.forecast && json.forecast.asOf) {
          currentData = json.forecast;
          if (json.alignmentContext !== undefined) currentAlignment = json.alignmentContext;
          document.getElementById('date-select').value = currentData.asOf;
          document.title = '黄金走势预测 (' + currentData.asOf + ') — GoldRush';
          history.replaceState(null, '', '/forecast?date=' + encodeURIComponent(currentData.asOf));
        }
        if (Array.isArray(json.archive)) {
          rebuildArchiveGrid(json.archive);
        }
        renderAll();
        showToast(json.message || '已同步最新数据', json.cooldown ? 'warn' : '');
      } catch (err) {
        showToast('网络异常，未能刷新最新行情', 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = '🔄 刷新最新数据';
      }
    }

    function renderFreshnessBar() {
      const badge = document.getElementById('fc-source-badge');
      const metaEl = document.getElementById('fc-fresh-meta');
      if (badge) {
        if (currentData.hasAiReport) {
          badge.className = 'fc-source-badge ai';
          badge.textContent = 'AI 日报 + 实时行情';
        } else {
          badge.className = 'fc-source-badge live';
          badge.textContent = '实时行情融合（无AI日报）';
        }
      }
      if (metaEl) {
        const parts = [];
        const total = currentData.totalTradingDays || currentSyncMeta?.tradingDays;
        if (total) parts.push(total + ' 日线');
        const mBars = currentData.monthlyStats?.bars || currentSyncMeta?.monthlyBars;
        const mFrom = currentData.monthlyStats?.from || currentSyncMeta?.monthlyDateRange?.from;
        const mTo = currentData.monthlyStats?.to || currentSyncMeta?.monthlyDateRange?.to;
        if (mBars) parts.push(mBars + ' 月线 (' + (mFrom ? mFrom.slice(0, 4) + '~' + (mTo || '').slice(0, 4) : '25年') + ')');
        const mObs = currentData.macroObsDate || (currentData.isLatest ? currentSyncMeta?.obsDates?.tips : null);
        if (mObs) parts.push('TIPS ' + mObs);
        const cpiObs = currentData.monthlyStats?.cpiObsDate || (currentData.isLatest ? currentSyncMeta?.obsDates?.cpi : null);
        if (cpiObs) parts.push('CPI ' + cpiObs.slice(0, 7));
        const cObs = currentData.cftcObsDate || (currentData.isLatest ? currentSyncMeta?.obsDates?.cftc : null);
        if (cObs) parts.push('CFTC ' + cObs);
        metaEl.textContent = parts.join(' · ');
      }
    }

    function renderAll() {
      // 如果所选历史日期暂不支持当前长期周期，自动回退到 5日
      if (!currentData.horizons[currentHorizon]) {
        currentHorizon = '5';
        document.querySelectorAll('[data-horizon]').forEach(b => b.classList.toggle('active', b.getAttribute('data-horizon') === currentHorizon));
      }
      const hData = currentData.horizons[currentHorizon];
      const pillars = currentData.pillarsByHorizon[currentHorizon];
      if (!hData) return;
      const isLT = Boolean(hData.isLongTerm);

      // 禁用无数据的长期按钮（极早期日期回放保护）
      document.querySelectorAll('[data-horizon]').forEach(b => {
        const hk = b.getAttribute('data-horizon');
        b.disabled = !currentData.horizons[hk];
      });

      // 更新顶部导航按钮状态与数据源条
      document.getElementById('btn-prev-date').disabled = !currentData.prevDate;
      document.getElementById('btn-next-date').disabled = !currentData.nextDate;
      const reportLink = document.getElementById('link-daily-report');
      if (currentData.filename) {
        reportLink.href = '/' + currentData.filename;
        reportLink.textContent = '当日日报 →';
        reportLink.classList.remove('disabled');
        reportLink.removeAttribute('aria-disabled');
      } else {
        reportLink.href = 'javascript:void(0)';
        reportLink.textContent = '无当日 AI 日报';
        reportLink.classList.add('disabled');
        reportLink.setAttribute('aria-disabled', 'true');
      }
      renderFreshnessBar();
      renderCadenceBar();

      // 均线按钮与图例文字随短/长期自动切换
      const maBtn = document.getElementById('btn-toggle-ma');
      if (maBtn) maBtn.textContent = isLT ? 'MA12 年均线' : 'MA20 均线';
      const baseLeg = document.getElementById('leg-baseline-txt');
      if (baseLeg) baseLeg.textContent = isLT ? '25年平时平均基准' : '平时平均基准';

      // v2.9 纠偏前原始线 & 昨日预测虚影开关（仅日线视角显示，长期视角平滑隐藏）
      const rawBtn = document.getElementById('btn-toggle-raw');
      const hasRawPts = !isLT && Array.isArray(hData.rawPoints) && hData.rawPoints.length > 0;
      if (rawBtn) {
        rawBtn.style.display = isLT ? 'none' : '';
        rawBtn.disabled = !hasRawPts;
        rawBtn.classList.toggle('active', showRaw && hasRawPts);
      }
      const prevBtn = document.getElementById('btn-toggle-prev');
      const hasPrevOv = !isLT && Boolean(currentAlignment?.prevDayOverlay?.[currentHorizon]?.points?.length);
      if (prevBtn) {
        prevBtn.style.display = isLT ? 'none' : '';
        prevBtn.disabled = !hasPrevOv;
        prevBtn.classList.toggle('active', showPrevDay && hasPrevOv);
      }

      const hasReplay = hData.actualReplay && hData.actualReplay.length > 0;
      const replayBtn = document.getElementById('btn-toggle-replay');
      replayBtn.disabled = !hasReplay;
      if (!hasReplay) {
        showReplay = false;
        replayBtn.textContent = '最新日（暂无事后实盘）';
      } else {
        replayBtn.textContent = '叠加实盘复盘 (' + hData.actualReplay.length + (isLT ? '月)' : '日)');
      }
      replayBtn.classList.toggle('active', showReplay && hasReplay);

      // 门禁提示 + 人民币联合汇率口径说明（F12）
      const gateSlot = document.getElementById('fc-gate-slot');
      if (currentData.gateHint) {
        const cls = currentData.gate?.tier === 'yellow' ? 'yellow' : '';
        gateSlot.innerHTML = '<div class="fc-gate-banner ' + cls + '">⚠️ ' + escHtml(currentData.gateHint) + '</div>';
      } else {
        gateSlot.innerHTML = '';
      }
      const s = hData.summary;
      const basisSlot = document.getElementById('fc-basis-slot');
      if (basisSlot) {
        const basisNote = s.cnyBasisNote || currentData.spot?.cnyBasisNote;
        if (currentUnit === 'cny' && basisNote) {
          basisSlot.innerHTML = '<div class="fc-info-banner"><span>💱 <strong>人民币口径说明：</strong>' + escHtml(basisNote) + '</span><span>当前汇率 ' + escHtml(currentData.spot.usdCnyRate) + '</span></div>';
        } else {
          basisSlot.innerHTML = '';
        }
      }

      // KPI 条（严格峰谷 MaxDD + 相对起点浮亏 MaxUnderwater + 长期独立周期数与 1971+ 先验锚）
      const spotStr = currentUnit === 'usd'
        ? '$' + currentData.spot.usd.toFixed(1)
        : currentUnit === 'cny'
          ? '¥' + currentData.spot.cny.toFixed(2)
          : '0.00%';
      const spotSub = currentUnit === 'cny'
        ? (currentData.spot.cnySource === 'shanghai' ? '上海金 Au99.99 (元/克)' : '按汇率 ' + currentData.spot.usdCnyRate + ' 折算人民币/克')
        : currentUnit === 'usd'
          ? '伦敦金现货 (美元/盎司) · ' + currentData.asOf
          : '锚定 ' + currentData.asOf + ' 收盘价 $' + currentData.spot.usd.toFixed(1);

      const p50Tone = s.endP50Pct > 0.3 ? 'tone-bull' : s.endP50Pct < -0.3 ? 'tone-bear' : 'tone-gold';
      const endP50Main = fmtVal(s.endUsd.p50, s.endCny.p50, s.endP50Pct, false);
      const coreLo = fmtVal(s.endUsd.p25, s.endCny.p25, s.endP25Pct, true);
      const coreHi = fmtVal(s.endUsd.p75, s.endCny.p75, s.endP75Pct, true);
      const extLo = fmtVal(s.endUsd.p10, s.endCny.p10, s.endP10Pct, true);
      const extHi = fmtVal(s.endUsd.p90, s.endCny.p90, s.endP90Pct, true);

      const ddMainVal = (currentUnit === 'cny' && s.cnyMaxDdP90 != null) ? s.cnyMaxDdP90 : s.maxDdP90;
      const ddMedVal = (currentUnit === 'cny' && s.cnyMaxDdP50 != null) ? s.cnyMaxDdP50 : s.maxDdP50;
      const ddLabel = currentUnit === 'cny' ? '最大峰谷回撤 (CNY)' : '最大峰谷回撤 (MaxDD)';
      const uwPart = s.maxUnderwaterP90 != null ? (' · 相对起点浮亏 ' + fmtPct(s.maxUnderwaterP90)) : '';

      const kpi2Title = isLT ? (hData.shortLabel + '主预测 (P50)') : (hData.horizon + '日主预测 (P50)');
      const kpi2Sub = isLT && s.cagr
        ? ('累计 ' + fmtPct(s.endP50Pct) + ' · 年化 ' + fmtPct(s.cagr.p50) + ' (基线 ' + fmtPct(s.cagr.baselineP50) + ')')
        : ('预期中位 ' + fmtPct(s.endP50Pct) + ' · 八维综合分 ' + (currentData.eightDimensionsByHorizon?.[currentHorizon]?.compositeScore ?? hData.compositeScore));
      const kpi4Sub = '中位峰谷 ' + fmtPct(ddMedVal) + uwPart;
      const kpi5Title = isLT ? (hData.shortLabel + '实证收涨概率') : '期末收涨概率';
      const indCyc = hData.sampleStats.independentCycles;
      const kpi5Sub = isLT && s.beatCpiProb != null
        ? ('跑赢美国 CPI ' + s.beatCpiProb + '% · 等效 ' + (indCyc ?? hData.sampleStats.effectiveSampleSize) + ' 个独立周期')
        : ('收缩向无条件基准 ' + Math.round(hData.sampleStats.shrinkageWeight * 100) + '%');

      document.getElementById('fc-kpi-grid').innerHTML =
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-label"><span>基准现价</span><span>' + escHtml(currentData.macroLabel || '现货') + '</span></div>' +
          '<div class="fc-kpi-val tone-gold">' + spotStr + '</div>' +
          '<div class="fc-kpi-sub">' + escHtml(spotSub) + '</div>' +
        '</div>' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-label"><span>' + escHtml(kpi2Title) + '</span><span>' + escHtml(hData.verdict.label) + '</span></div>' +
          '<div class="fc-kpi-val ' + p50Tone + '">' + endP50Main + '</div>' +
          '<div class="fc-kpi-sub">' + escHtml(kpi2Sub) + '</div>' +
        '</div>' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-label"><span>核心区间 P25–P75</span><span>50%落入</span></div>' +
          '<div class="fc-kpi-val" style="font-size:15.5px">' + coreLo + ' ～ ' + coreHi + '</div>' +
          '<div class="fc-kpi-sub">极端带(P10–P90): ' + extLo + ' ～ ' + extHi + '</div>' +
        '</div>' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-label"><span>' + escHtml(ddLabel) + '</span><span>P90峰谷</span></div>' +
          '<div class="fc-kpi-val tone-bear">' + fmtPct(ddMainVal) + '</div>' +
          '<div class="fc-kpi-sub">' + escHtml(kpi4Sub) + '</div>' +
        '</div>' +
        '<div class="fc-kpi">' +
          '<div class="fc-kpi-label"><span>' + escHtml(kpi5Title) + '</span><span>' + (isLT && indCyc != null ? ('独立周期 ' + indCyc) : ('N_eff ' + hData.sampleStats.effectiveSampleSize)) + '</span></div>' +
          '<div class="fc-kpi-val ' + (s.upEndProb >= 55 ? 'tone-bull' : s.upEndProb <= 45 ? 'tone-bear' : '') + '">' + s.upEndProb + '%</div>' +
          '<div class="fc-kpi-sub">' + escHtml(kpi5Sub) + '</div>' +
        '</div>';

      // 长期模式专属：1971+ 55 年实际购买力先验锚与等效独立周期提示条（F13）
      const ltAnchorSlot = document.getElementById('fc-lt-anchor-slot');
      if (ltAnchorSlot) {
        if (isLT && s.realReturnAnchor) {
          const anchor = s.realReturnAnchor;
          ltAnchorSlot.innerHTML =
            '<div class="fc-info-banner anchor">' +
              '<span>🏛️ <strong>55年实际购买力先验锚 (1971–2026)：</strong>' + escHtml(anchor.note || ('长期实际年化约 +' + anchor.realCagrPct + '%，名义先验约 +' + anchor.nominalAnchorCagrPct + '%/年')) + '</span>' +
              '<span><strong>等效独立周期：</strong>' + escHtml(indCyc ?? '—') + ' 轮（原始 ' + escHtml(hData.sampleStats.rawSampleSize) + ' 重叠月窗）</span>' +
            '</div>';
        } else {
          ltAnchorSlot.innerHTML = '';
        }
      }

      // 八维全景依据区（三基 + 五专：默认展示当前视野权重 Top 4 主导维度，其余 4 项可一键展开）
      const eightD = currentData.eightDimensionsByHorizon?.[currentHorizon] || null;
      const degSlot = document.getElementById('fc-8d-degraded-slot');
      const auxBar = document.getElementById('fc-aux-bar');
      const auxGrid = document.getElementById('fc-aux-8d-grid');
      const auxCap = document.getElementById('fc-aux-caption');

      const render8DCard = (d) => {
        const hasScore = d.score != null && Number.isFinite(d.score);
        const dirCode = d.codeDir || 'neutral';
        const barColor = !hasScore ? '#94a3b8' : dirCode === 'bullish' ? '#1a7f37' : dirCode === 'bearish' ? '#c62828' : '#b8860b';
        const scoreCls = !hasScore ? '' : dirCode === 'bullish' ? 'tone-bull' : dirCode === 'bearish' ? 'tone-bear' : 'tone-gold';
        const catCls = d.category === 'base' ? 'base' : 'spec';
        const catLabel = d.category === 'base' ? '基础面' : '专业面';
        const weightLabel = d.weightPct === 0
          ? '权重 0% · 当前视野隔离'
          : (d.effectiveWeightPct != null && d.effectiveWeightPct !== d.weightPct
            ? ('权重 ' + d.weightPct + '% (有效 ' + d.effectiveWeightPct + '%)')
            : ('权重 ' + d.weightPct + '%'));
        const mRows = (d.metrics || []).map(m =>
          '<div class="fc-pm-row"><span class="fc-pm-k">' + escHtml(m.k) + '</span><span class="fc-pm-v ' +
          (m.tone === 'bull' ? 'tone-bull' : m.tone === 'bear' ? 'tone-bear' : '') + '">' + escHtml(m.v) + '</span></div>'
        ).join('');
        const warnHtml = d.warning ? '<div class="fc-8d-warn">⚠️ ' + escHtml(d.warning) + '</div>' : '';
        const veracityHtml = d.veracityBadge
          ? '<div><span class="fc-veracity-badge ' + escHtml(d.veracityStatus || 'quiet') + '">' + escHtml(d.veracityBadge) + '</span></div>'
          : '';
        return '<article class="fc-pillar-card glass-strong ' + (d.weightPct === 0 ? 'fc-8d-card-zero' : '') + '">' +
          '<div class="fc-pillar-top">' +
            '<div>' +
              '<div class="fc-pillar-title"><span class="fc-8d-code ' + catCls + '">' + escHtml(d.code) + '</span>' + escHtml(d.title) + '</div>' +
              '<div class="fc-pillar-sub">' + escHtml(catLabel) + ' · ' + escHtml(d.subtitle) + '</div>' +
              veracityHtml +
            '</div>' +
            '<div class="fc-pillar-score-box">' +
              '<div class="fc-pillar-score ' + scoreCls + '">' + (hasScore ? (d.score + '<span style="font-size:12px;font-weight:500">/100</span>') : '缺数') + '</div>' +
              '<div class="fc-pillar-weight">' + escHtml(d.label) + ' · ' + escHtml(weightLabel) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="fc-pillar-bar"><div class="fc-pillar-bar-fill" style="width:' + (hasScore ? d.score : 0) + '%;background:' + barColor + '"></div></div>' +
          '<div class="fc-pillar-metrics">' + mRows + '</div>' +
          warnHtml +
          '<p class="fc-pillar-summary">' + escHtml(d.summary) + '</p>' +
          '<div class="fc-8d-foot"><span>有效覆盖 ' + Math.round((d.coverage || 0) * 100) + '%</span><span>' + escHtml(d.dataFreshness || '') + '</span></div>' +
        '</article>';
      };

      if (eightD && Array.isArray(eightD.dominant)) {
        document.getElementById('fc-track-caption').textContent =
          hData.label + ' 八维动态权重 · 综合 ' + eightD.compositeScore + '/100（覆盖 ' + Math.round((eightD.coverage || 0) * 100) + '%）';
        if (degSlot) {
          degSlot.innerHTML = eightD.degradedWarning
            ? '<div class="fc-gate-banner yellow">⚠️ ' + escHtml(eightD.degradedWarning) + '</div>'
            : '';
        }
        document.getElementById('fc-pillars-grid').className = 'fc-8d-grid';
        document.getElementById('fc-pillars-grid').innerHTML = eightD.dominant.map(render8DCard).join('');
        if (auxBar && auxGrid) {
          const auxList = eightD.auxiliary || [];
          if (auxList.length > 0) {
            auxBar.style.display = 'flex';
            const zeroCount = auxList.filter(a => a.weightPct === 0).length;
            if (auxCap) {
              auxCap.textContent = zeroCount > 0
                ? ('含 ' + zeroCount + ' 项当前视野严格 0% 隔离维度（防短线噪音污染中长期）')
                : '按当前视野权重降序排列，所有指标零跨维重复计分';
            }
            auxGrid.innerHTML = auxList.map(render8DCard).join('');
            const auxBtn = document.getElementById('btn-toggle-aux-8d');
            if (auxBtn) {
              auxBtn.setAttribute('aria-expanded', showAux8D ? 'true' : 'false');
              auxBtn.textContent = showAux8D
                ? ('收起其余 ' + auxList.length + ' 项辅助维度 ▴')
                : ('展开其余 ' + auxList.length + ' 项辅助维度 ▾');
            }
            if (showAux8D) auxGrid.removeAttribute('hidden');
            else auxGrid.setAttribute('hidden', '');
          } else {
            auxBar.style.display = 'none';
            auxGrid.innerHTML = '';
            auxGrid.setAttribute('hidden', '');
          }
        }
      } else if (pillars) {
        document.getElementById('fc-track-caption').textContent =
          hData.label + ' 权重分配：' + hData.trackName;
        if (degSlot) degSlot.innerHTML = '';
        if (auxBar) auxBar.style.display = 'none';
        if (auxGrid) auxGrid.setAttribute('hidden', '');
        const pList = [pillars.fundamental, pillars.information, pillars.technical];
        document.getElementById('fc-pillars-grid').className = 'fc-pillars-grid';
        document.getElementById('fc-pillars-grid').innerHTML = pList.map(p => {
          const barColor = p.code === 'bullish' ? '#1a7f37' : p.code === 'bearish' ? '#c62828' : '#b8860b';
          const scoreCls = p.code === 'bullish' ? 'tone-bull' : p.code === 'bearish' ? 'tone-bear' : 'tone-gold';
          const mRows = (p.metrics || []).map(m =>
            '<div class="fc-pm-row"><span class="fc-pm-k">' + escHtml(m.k) + '</span><span class="fc-pm-v ' +
            (m.tone === 'bull' ? 'tone-bull' : m.tone === 'bear' ? 'tone-bear' : '') + '">' + escHtml(m.v) + '</span></div>'
          ).join('');
          return '<article class="fc-pillar-card glass-strong">' +
            '<div class="fc-pillar-top">' +
              '<div><div class="fc-pillar-title">' + escHtml(p.title) + '</div><div class="fc-pillar-sub">' + escHtml(p.subtitle) + '</div></div>' +
              '<div class="fc-pillar-score-box">' +
                '<div class="fc-pillar-score ' + scoreCls + '">' + p.score + '<span style="font-size:12px;font-weight:500">/100</span></div>' +
                '<div class="fc-pillar-weight">' + escHtml(p.label) + ' · 权重 ' + p.weightPct + '%</div>' +
              '</div>' +
            '</div>' +
            '<div class="fc-pillar-bar"><div class="fc-pillar-bar-fill" style="width:' + p.score + '%;background:' + barColor + '"></div></div>' +
            '<div class="fc-pillar-metrics">' + mRows + '</div>' +
            '<p class="fc-pillar-summary">' + escHtml(p.summary) + '</p>' +
          '</article>';
        }).join('');
      }

      // 结论溯源与可查证据链（因子审计表含八维归属徽章 + 长期三情景 + 推翻条件）
      const ev = hData.evidence || null;
      const auditSub = document.getElementById('fc-audit-sub');
      if (auditSub) {
        auditSub.textContent = isLT
          ? ('26年真实月线回测 (' + (hData.sampleStats.monthlySpan || '2000~2026') + ')')
          : ('5年连续日线回测 (' + (currentData.datasetDateRange?.from || '') + ' ～ ' + currentData.asOf + ')');
      }
      const auditTbody = document.getElementById('fc-audit-tbody');
      if (auditTbody && ev?.factorAudit?.length) {
        auditTbody.innerHTML = ev.factorAudit.map(row => {
          const dimTag = row.dimensionCode
            ? '<span class="fc-dim-tag ' + (String(row.dimensionCode).startsWith('B') ? 'base' : 'spec') + '">' + escHtml(row.dimensionCode + ' ' + (row.dimensionTitle || '')) + '</span>'
            : '';
          return '<tr>' +
            '<td><div class="fc-audit-factor">' + dimTag + escHtml(row.factor) + '</div><div class="fc-audit-mech">' + escHtml(row.mechanism) + '</div></td>' +
            '<td class="fc-audit-val">' + escHtml(row.currentValue) + '</td>' +
            '<td class="fc-audit-src">' + escHtml(row.sourceDate) + '</td>' +
            '<td class="fc-audit-pct">' + escHtml(row.percentile25y) + '</td>' +
            '<td><span class="fc-imp-badge ' + escHtml(row.impact) + '">' + escHtml(row.impactLabel) + '</span></td>' +
            '<td class="fc-audit-emp">' + escHtml(row.empiricalStat) + '</td>' +
          '</tr>';
        }).join('');
      }

      const scWrap = document.getElementById('fc-scenarios-wrap');
      const scGrid = document.getElementById('fc-scenarios-grid');
      if (scWrap && scGrid) {
        if (ev?.scenarios?.length) {
          scWrap.style.display = '';
          scGrid.innerHTML = ev.scenarios.map(sc => {
            const pText = fmtVal(sc.targetUsd, sc.targetCny, sc.targetPct, false);
            const tone = sc.key === 'bull' ? 'tone-bull' : sc.key === 'bear' ? 'tone-bear' : 'tone-gold';
            return '<article class="fc-sc-card glass-strong ' + escHtml(sc.key) + '">' +
              '<div class="fc-sc-head">' +
                '<div class="fc-sc-title">' + escHtml(sc.title) + '</div>' +
                '<span class="fc-sc-prob">概率 ~' + sc.probPct + '%</span>' +
              '</div>' +
              '<div class="fc-sc-target">' +
                '<span class="fc-sc-price ' + tone + '">' + escHtml(pText) + '</span>' +
                '<span class="fc-sc-cagr">累计 ' + fmtPct(sc.targetPct) + ' · 年化 ' + fmtPct(sc.cagrPct) + '</span>' +
              '</div>' +
              '<div class="fc-sc-trigger"><strong>触发条件：</strong>' + escHtml(sc.trigger) + '</div>' +
              '<div class="fc-sc-stance">💡 配置纪律：' + escHtml(sc.stance) + '</div>' +
            '</article>';
          }).join('');
        } else {
          scWrap.style.display = 'none';
          scGrid.innerHTML = '';
        }
      }

      const trigGrid = document.getElementById('fc-triggers-grid');
      if (trigGrid && ev?.invalidationTriggers?.length) {
        trigGrid.innerHTML = ev.invalidationTriggers.map(tr =>
          '<div class="fc-trig-item">' +
            '<div class="fc-trig-top">' +
              '<span class="fc-trig-metric">' + escHtml(tr.metric) + '</span>' +
              '<span class="fc-trig-cur">当前 ' + escHtml(tr.current) + '</span>' +
            '</div>' +
            '<div class="fc-trig-cond">触发线：' + escHtml(tr.trigger) + '</div>' +
            '<div class="fc-trig-mean">' + escHtml(tr.meaning) + '</div>' +
          '</div>'
        ).join('');
      }
      const methodEl = document.getElementById('fc-method-note');
      if (methodEl) {
        methodEl.textContent = ev?.methodologyNote || '';
      }

      // 关键支撑/压力位表
      document.getElementById('fc-levels-sub').textContent = isLT
        ? ('未来 ' + hData.shortLabel + ' (' + hData.months + '个月) 历史触达频率')
        : ('未来 ' + hData.horizon + ' 个交易日历史触达频率');
      document.getElementById('fc-levels-tbody').innerHTML = (hData.structure || []).map(l => {
        const pStr = currentUnit === 'usd'
          ? '$' + l.priceUsd.toFixed(1)
          : currentUnit === 'cny'
            ? '¥' + l.priceCny.toFixed(2)
            : fmtPct(l.pctFromSpot);
        const badge = l.kind === 'resistance'
          ? '<span class="fc-tag res">压力位</span>'
          : '<span class="fc-tag sup">支撑位</span>';
        return '<tr>' +
          '<td class="txt">' + escHtml(l.label) + '</td>' +
          '<td>' + badge + '</td>' +
          '<td>' + pStr + '</td>' +
          '<td class="' + (l.pctFromSpot >= 0 ? 'tone-bull' : 'tone-bear') + '">' + fmtPct(l.pctFromSpot) + '</td>' +
          '<td>' + (l.touchProb != null ? l.touchProb + '%' : '—') + '</td>' +
        '</tr>';
      }).join('') || '<tr><td colspan="5" class="txt" style="color:var(--text-2)">历史数据积累中</td></tr>';

      // 历史最相似样本表（长期模式展示独立周期起点、宏观快照、真实涨幅/年化/最大回撤）
      const analogs = hData.topAnalogs || [];
      const analogsTitle = document.getElementById('fc-analogs-title');
      const analogsThead = document.getElementById('fc-analogs-thead');
      if (isLT) {
        if (analogsTitle) analogsTitle.innerHTML = '历史最相似宏观周期起点（独立周期实证） <small id="fc-analogs-sub">严格间隔 ≥12个月 · 零前视</small>';
        if (analogsThead) analogsThead.innerHTML = '<tr><th>起点月份与宏观背景</th><th>相似度</th><th>事后 ' + escHtml(hData.shortLabel) + ' 实盘</th><th>最大回撤</th></tr>';
        document.getElementById('fc-analogs-tbody').innerHTML = analogs.length
          ? analogs.map(a =>
              '<tr>' +
                '<td class="txt">' +
                  '<div style="font-family:var(--mono);font-weight:700">' + escHtml(a.date) + ' → ' + escHtml(a.endDate || '') + '</div>' +
                  '<div class="fc-analog-era">' + escHtml(a.eraLabel || '') + '</div>' +
                  '<div class="fc-analog-snap">' + escHtml(a.macroSnap || '') + '</div>' +
                '</td>' +
                '<td>' + a.similarity + '%</td>' +
                '<td class="' + (a.rawEndPct >= 0 ? 'tone-bull' : 'tone-bear') + '">' +
                  '<div>' + fmtPct(a.rawEndPct) + '</div>' +
                  '<div style="font-size:10.5px;color:var(--text-2)">年化 ' + fmtPct(a.cagrPct) + '</div>' +
                '</td>' +
                '<td class="tone-bear">' + fmtPct(a.maxDdPct) + '</td>' +
              '</tr>'
            ).join('')
          : '<tr><td colspan="4" class="txt" style="color:var(--text-2)">暂无足够历史周期样本</td></tr>';
      } else {
        if (analogsTitle) analogsTitle.innerHTML = '历史最相似交易日（可审计样本） <small id="fc-analogs-sub">严格零前视泄漏</small>';
        if (analogsThead) analogsThead.innerHTML = '<tr><th>历史日期</th><th>相似度</th><th>当时走势</th><th>FHS 波动缩放后</th></tr>';
        document.getElementById('fc-analogs-tbody').innerHTML = analogs.length
          ? analogs.map(a =>
              '<tr>' +
                '<td>' + (a.filename ? '<a href="/' + escHtml(a.filename) + '">' + escHtml(a.date) + '</a>' : escHtml(a.date)) + '</td>' +
                '<td>' + a.similarity + '%</td>' +
                '<td class="' + (a.rawEndPct >= 0 ? 'tone-bull' : 'tone-bear') + '">' + fmtPct(a.rawEndPct) + '</td>' +
                '<td class="' + (a.scaledEndPct >= 0 ? 'tone-bull' : 'tone-bear') + '">' + fmtPct(a.scaledEndPct) + ' <span style="color:var(--text-3);font-size:10px">(×' + a.volScale + ')</span></td>' +
              '</tr>'
            ).join('')
          : '<tr><td colspan="4" class="txt" style="color:var(--text-2)">采用严格因果 FHS 分块波动模拟</td></tr>';
      }

      const rk = hData.regimeKernel;
      const rkHtml = !isLT && rk
        ? ('<span class="fc-regime-chip" title="' + escHtml(rk.rationale || '') + '">🧭 ' + escHtml(rk.label) + ' (' + escHtml(rk.badge) + ')</span>')
        : '';
      const ac = hData.autoCalibration;
      const acHtml = ac
        ? ('<span class="fc-autocal-chip" title="' + escHtml(ac.plainSummary || '') + '">🛠️ ' + escHtml(ac.badge) + '</span>')
        : '';
      document.getElementById('fc-fhs-meta').innerHTML = isLT
        ? (acHtml +
           '<span>24月实现月波动率 σ_m = <strong>' + hData.sampleStats.currentVolPct + '%/月</strong>（年化 ' + hData.sampleStats.annualizedVolPct + '%）</span>' +
           '<span>独立有效样本 N_eff = <strong>' + hData.sampleStats.effectiveSampleSize + '</strong>（完整窗口 ' + hData.sampleStats.rawSampleSize + ' 月）</span>' +
           '<span>向25年基准收缩 λ = <strong>' + Math.round(hData.sampleStats.shrinkageWeight * 100) + '%</strong></span>')
        : (rkHtml + acHtml +
           '<span>FHS 日波动率 σ₀ = <strong>' + hData.sampleStats.currentVolPct + '%</strong>（年化 ' + hData.sampleStats.annualizedVolPct + '%）</span>' +
           '<span>有效独立样本 N_eff = <strong>' + hData.sampleStats.effectiveSampleSize + '</strong>（原始 ' + hData.sampleStats.rawSampleSize + '）</span>' +
           '<span>贝叶斯收缩 λ = <strong>' + Math.round(hData.sampleStats.shrinkageWeight * 100) + '%</strong></span>');

      renderPointsTable(hData);
      renderPlainExplain(hData);
      renderSelfReflection(hData);
      renderChart();
    }

    function fmtChartVal(pt, isLT) {
      if (currentUnit === 'usd') {
        const v = Number(pt.usd.p50);
        return '$' + (isLT ? Math.round(v) : v.toFixed(1));
      }
      if (currentUnit === 'cny') {
        const v = Number(pt.cny.p50);
        return '¥' + v.toFixed(isLT ? 0 : 1);
      }
      const v = Number(pt.p50);
      return (v >= 0 ? '+' : '') + v.toFixed(isLT ? 1 : 2) + '%';
    }

    function renderPointsTable(hData) {
      const box = document.getElementById('fc-points-card');
      if (!box) return;
      const pts = hData.points || [];
      if (!pts.length) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
      }
      box.style.display = '';
      const isLT = Boolean(hData.isLongTerm);
      const replay = hData.actualReplay || [];
      const replayByH = new Map(replay.map(r => [r.h, r]));
      const hasReplay = replay.length > 0;
      const indices = selectTableMilestoneIndices(currentHorizon, pts.length, showAllPoints);
      const canExpand = pts.length > 6;
      const unitCaption = currentUnit === 'usd'
        ? '伦敦金 $/oz'
        : currentUnit === 'cny'
          ? '国内金 ¥/克'
          : '相对今日涨跌幅 %';
      const subText = canExpand
        ? (showAllPoints
          ? ('已展开全部 ' + pts.length + ' 个预测点 · ' + unitCaption + '（移入行可联动折线图定位）')
          : ('展示 ' + indices.length + ' 个关键预测节点（共 ' + pts.length + ' 个点）· ' + unitCaption))
        : ('全部 ' + pts.length + ' 个预测节点 · ' + unitCaption + '（移入行可联动折线图定位）');

      const toggleBtn = canExpand
        ? '<button type="button" class="fc-pts-toggle" id="btn-toggle-all-points" onclick="toggleAllPoints()">' +
            (showAllPoints ? '收起为关键节点 ▴' : ('展开全部 ' + pts.length + ' 个预测点 ▾')) +
          '</button>'
        : '';

      const trailsMap = (!isLT && currentAlignment?.targetTrails?.[currentHorizon]) || {};
      const colSpan = 4 + (isLT ? 1 : 0) + (hasReplay ? 1 : 0);

      const rowsHtml = indices.map(idx => {
        const p = pts[idx];
        const isEnd = idx === pts.length - 1;
        const r = replayByH.get(p.h) || null;
        const targetDate = r?.date || p.date || '';
        const trail = (!isLT && targetDate) ? trailsMap[targetDate] : null;
        const hasTrail = Boolean(trail && trail.entries && trail.entries.length > 0);
        const isTrailOpen = hasTrail && expandedTargetDate === targetDate;

        const nodeLabel = isLT
          ? escHtml(p.ym || ('+' + p.h + '月')) + '<span class="fc-pts-node-sub">第' + p.h + '月</span>'
          : '第 ' + p.h + ' 交易日<span class="fc-pts-node-sub">T+' + p.h + (targetDate ? (' · ' + escHtml(targetDate.slice(5))) : '') + '</span>' +
            (hasTrail ? '<span class="fc-pts-trail-cue">' + (isTrailOpen ? '收起轨迹 ▴' : '修正轨迹 ▾') + '</span>' : '');
        const endBadge = isEnd ? '<span class="fc-pts-end-tag">终点</span>' : '';

        const p50Tone = p.p50 > 0.15 ? 'tone-bull' : p.p50 < -0.15 ? 'tone-bear' : 'tone-gold';
        const p50Primary = fmtVal(p.usd.p50, p.cny.p50, p.p50, false);
        const p50Secondary = currentUnit === 'pct'
          ? ('$' + Number(p.usd.p50).toFixed(1))
          : fmtPct(p.p50);
        const coreRange = fmtVal(p.usd.p25, p.cny.p25, p.p25, true) + ' ～ ' + fmtVal(p.usd.p75, p.cny.p75, p.p75, true);
        const extRange = fmtVal(p.usd.p10, p.cny.p10, p.p10, true) + ' ～ ' + fmtVal(p.usd.p90, p.cny.p90, p.p90, true);

        let extraCols = '';
        if (isLT) {
          extraCols += '<td>' + (p.cagrP50 != null && p.h >= 6 ? fmtPct(p.cagrP50) : '—') + '</td>';
        }
        if (hasReplay) {
          if (r) {
            const inBand = r.pct >= p.p10 && r.pct <= p.p90;
            extraCols += '<td class="' + (inBand ? 'fc-pts-replay-hit' : 'fc-pts-replay-miss') + '">' +
              fmtVal(r.usd, r.cny, r.pct, false) + ' (' + fmtPct(r.pct) + ') ' + (inBand ? '✓' : '越界') +
            '</td>';
          } else {
            extraCols += '<td style="color:var(--text-3)">—</td>';
          }
        }

        const clickAttr = hasTrail
          ? 'onclick="highlightForecastStep(' + p.h + ');toggleTargetDateTrail(this.dataset.targetDate)"'
          : 'onclick="highlightForecastStep(' + p.h + ')"';

        let rowBlock = '<tr class="' + (isEnd ? 'is-endpoint ' : '') + (hasTrail ? 'has-trail' : '') + '" data-point-h="' + p.h + '" data-target-date="' + escHtml(targetDate) + '" onmouseenter="highlightForecastStep(' + p.h + ')" ' + clickAttr + ' onmouseleave="clearForecastHighlight()">' +
          '<td>' + nodeLabel + endBadge + '</td>' +
          '<td><span class="fc-pts-p50-main ' + p50Tone + '">' + escHtml(p50Primary) + '</span><span class="fc-pts-p50-pct ' + p50Tone + '">' + escHtml(p50Secondary) + '</span></td>' +
          '<td class="fc-pts-range">' + escHtml(coreRange) + '</td>' +
          '<td class="fc-pts-range">' + escHtml(extRange) + '</td>' +
          extraCols +
        '</tr>';

        if (isTrailOpen && trail) {
          const trailRows = trail.entries.map(e => {
            const priceCell = currentUnit === 'cny' && e.p50Cny != null
              ? ('¥' + e.p50Cny.toFixed(2) + '/g')
              : currentUnit === 'usd' && e.p50Usd != null
                ? ('$' + e.p50Usd.toFixed(1))
                : fmtPct(e.p50Pct);
            const deltaCell = e.deltaFromPrevP50Pct == null
              ? '<span style="color:var(--text-3)">首次</span>'
              : '<span class="' + (e.deltaFromPrevP50Pct > 0 ? 'tone-bull' : e.deltaFromPrevP50Pct < 0 ? 'tone-bear' : '') + '">' + fmtPct(e.deltaFromPrevP50Pct) + '</span>';
            const srcLabel = e.sourceKind === 'sealed' ? '实盘封板' : '因果回放';
            return '<tr>' +
              '<td>' + escHtml(e.asOfDate) + ' <span style="color:var(--text-3);font-family:var(--font)">(' + srcLabel + ')</span></td>' +
              '<td>T+' + escHtml(e.stepsRemaining) + '</td>' +
              '<td>' + escHtml(priceCell) + ' <span style="color:var(--text-3)">(' + fmtPct(e.p50Pct) + ')</span></td>' +
              '<td>' + fmtPct(e.p10Pct) + ' ～ ' + fmtPct(e.p90Pct) + '</td>' +
              '<td>' + deltaCell + '</td>' +
            '</tr>';
          }).join('');
          rowBlock += '<tr class="fc-trail-row"><td colspan="' + colSpan + '">' +
            '<div class="fc-trail-panel">' +
              '<div class="fc-trail-head">' +
                '<span class="fc-trail-title">目标日 ' + escHtml(targetDate) + ' 历次修正轨迹</span>' +
                '<span class="fc-trail-summary">' + escHtml(trail.convergenceSummary) + '</span>' +
              '</div>' +
              '<table class="fc-trail-table">' +
                '<thead><tr><th>预测发出日</th><th>剩余步长</th><th>当时 P50 目标</th><th>P10 ～ P90 区间</th><th>较上次修正</th></tr></thead>' +
                '<tbody>' + trailRows + '</tbody>' +
              '</table>' +
            '</div>' +
          '</td></tr>';
        }
        return rowBlock;
      }).join('');

      box.innerHTML =
        '<div class="fc-pts-head">' +
          '<div class="fc-pts-title-wrap">' +
            '<h3 class="fc-pts-title">预测点位明细</h3>' +
            '<span class="fc-pts-sub">' + escHtml(subText) + (!isLT ? ' · 点击任意行查看该目标日修正轨迹' : '') + '</span>' +
          '</div>' +
          toggleBtn +
        '</div>' +
        '<div class="fc-audit-wrap">' +
          '<table class="fc-pts-table">' +
            '<thead><tr>' +
              '<th>预测节点</th>' +
              '<th>最可能落点 (P50)</th>' +
              '<th>常见范围 (P25–P75)</th>' +
              '<th>较大波动带 (P10–P90)</th>' +
              (isLT ? '<th>隐含年化 (CAGR)</th>' : '') +
              (hasReplay ? '<th>事后实盘校验</th>' : '') +
            '</tr></thead>' +
            '<tbody>' + rowsHtml + '</tbody>' +
          '</table>' +
        '</div>';
    }

    function renderCadenceBar() {
      const bar = document.getElementById('fc-cadence-bar');
      if (!bar) return;
      const al = currentAlignment;
      const isLT = Boolean(currentData?.horizons?.[currentHorizon]?.isLongTerm);
      const syncTs = currentSyncMeta?.lastSyncedAt
        ? new Date(currentSyncMeta.lastSyncedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai' })
        : '—';
      const sealStateText = al?.sealedToday
        ? ('今日已留底存证 (' + escHtml(al.latestSeal?.sealType === 'daily_ai_seal' ? 'AI日报留底' : al.latestSeal?.sealType === 'daily_close_seal' ? '收盘留底' : '手动存证') + ' · 锁死不可事后改写)')
        : (al?.isLatestDate ? '盘中每 30 分钟自动更新（收盘自动留底存证，绝不事后改卷）' : ('历史回看 ' + escHtml(currentData.asOf) + ' · 严格按当时已知数据重算'));

      const diff = al?.activeDiff || null;
      const revCount = al?.revisionCountToday || 0;
      const hasSigRev = Boolean(diff && diff.significant);
      const revBtnLabel = hasSigRev
        ? ('较昨日调整 ' + (diff.deltaP50Pct >= 0 ? '+' : '') + diff.deltaP50Pct.toFixed(2) + '% · ' + (revisionDrawerOpen ? '收起原因 ▴' : '看为啥变了 ▾'))
        : ('今日预测稳定 · ' + (revisionDrawerOpen ? '收起对比 ▴' : '对比昨日 ▾'));

      let drawerHtml = '';
      if (revisionDrawerOpen && diff) {
        const dirNote = diff.directionFlipped ? ' · 涨跌方向翻转' : '';
        const reasonsHtml = (diff.reasons && diff.reasons.length)
          ? diff.reasons.map(r => '<li><strong>' + escHtml(r.label) + '</strong>' + escHtml(r.detail) + '</li>').join('')
          : '<li><strong>行情平稳滚动</strong>当日价格与波动率没有大变化，5 日主预测保持稳定。</li>';
        drawerHtml = '<div class="fc-cadence-drawer">' +
          '<div class="fc-cadence-diff-line">' +
            '5 日主预测对比（' + escHtml(diff.comparedToAsOf) + ' → ' + escHtml(currentData.asOf) + '）：' +
            fmtPct(diff.prevP50Pct) + ' → ' + fmtPct(diff.currP50Pct) +
            '（变动 ' + fmtPct(diff.deltaP50Pct) + ' · 波动带宽度变化 ' + (diff.bandWidthChangePct >= 0 ? '+' : '') + diff.bandWidthChangePct + '%' + dirNote + '）' +
          '</div>' +
          '<ul class="fc-cadence-reasons">' + reasonsHtml + '</ul>' +
        '</div>';
      }

      bar.innerHTML =
        '<div class="fc-cadence-top">' +
          '<div class="fc-cadence-meta">' +
            '<strong>今日预测状态</strong>' +
            '<span class="fc-cadence-sep" aria-hidden="true">·</span>' +
            '<span>' + sealStateText + '</span>' +
            '<span class="fc-cadence-sep" aria-hidden="true">·</span>' +
            '<span>最近同步 ' + escHtml(syncTs) + '</span>' +
            (revCount > 0 ? '<span class="fc-cadence-sep" aria-hidden="true">·</span><span>今日大幅修正 ' + revCount + ' 次</span>' : '') +
          '</div>' +
          '<div class="fc-cadence-actions">' +
            (!isLT && diff ? '<button type="button" class="fc-cadence-btn ' + (hasSigRev ? 'warn' : '') + '" id="btn-toggle-rev-drawer" aria-expanded="' + (revisionDrawerOpen ? 'true' : 'false') + '" onclick="toggleRevisionDrawer()">' + escHtml(revBtnLabel) + '</button>' : '') +
            '<button type="button" class="fc-cadence-btn" id="btn-seal-now" onclick="sealForecastNow()" title="把此刻预测永久写入本地只增不改账本，到期后自动与真实收盘核对">' + (al?.sealedToday ? '再存一份快照' : '手动存证快照') + '</button>' +
          '</div>' +
        '</div>' +
        drawerHtml;
    }

    function highlightForecastStep(h) {
      const target = hoverPoints.find(p => p.kind === 'forecast' && p.data && p.data.h === h);
      const ch = document.getElementById('fc-crosshair');
      const chLine = document.getElementById('fc-ch-line');
      const chDot = document.getElementById('fc-ch-dot');
      if (!target || !ch || !chLine || !chDot) return;
      ch.style.display = '';
      chLine.setAttribute('x1', target.x.toFixed(1));
      chLine.setAttribute('x2', target.x.toFixed(1));
      chDot.setAttribute('cx', target.x.toFixed(1));
      chDot.setAttribute('cy', target.y.toFixed(1));
    }

    function clearForecastHighlight() {
      const ch = document.getElementById('fc-crosshair');
      if (ch) ch.style.display = 'none';
    }

    function renderPlainExplain(hData) {
      const box = document.getElementById('fc-plain-explain');
      if (!box) return;
      const pe = hData && hData.plainExplain;
      if (!pe) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
      }
      box.style.display = '';
      const ac = hData.autoCalibration;
      const badgeText = hData.isLongTerm
        ? (ac ? ac.badge : '55年跨牛熊先验防过热')
        : (ac ? ac.badge : '在线历史误差观测');
      const badgeActive = hData.isLongTerm || Boolean(ac && (ac.applied || ac.regimeAware));

      const guideHtml = (pe.chartGuide || []).map(g =>
        '<div class="fc-pe-guide-item"><span class="fc-pe-guide-k">' + escHtml(g.visual) + '</span>' + escHtml(g.meaning) + '</div>'
      ).join('');

      const bullHtml = (pe.bullishDrivers || []).map(item =>
        '<li><div class="fc-pe-item-title">' + escHtml(item.title) + '</div><div class="fc-pe-item-desc">' + escHtml(item.plainText) + '</div></li>'
      ).join('');

      const bearHtml = (pe.bearishRisks || []).map(item =>
        '<li><div class="fc-pe-item-title">' + escHtml(item.title) + '</div><div class="fc-pe-item-desc">' + escHtml(item.plainText) + '</div></li>'
      ).join('');

      const w = pe.walletExample || {};
      const watchHtml = (pe.watchSignals || []).map(sig =>
        '<li>' + escHtml(sig) + '</li>'
      ).join('');

      const tensionHtml = pe.macroTensionNote
        ? '<div class="fc-pe-tension" style="margin:12px 0;padding:10px 14px;border-radius:10px;background:rgba(180,83,9,0.08);border:0.5px solid rgba(180,83,9,0.22);font-size:12.5px;line-height:1.65;color:#78350f;">' +
            '<strong>💡 通胀双刃剑拆解：</strong>' + escHtml(pe.macroTensionNote) +
          '</div>'
        : '';

      box.innerHTML =
        '<div class="fc-pe-head">' +
          '<h3 class="fc-pe-title">白话解读：为什么这样预测？</h3>' +
          '<span class="fc-pe-badge ' + (badgeActive ? 'active' : '') + '">' + escHtml(badgeText) + '</span>' +
        '</div>' +
        '<p class="fc-pe-headline">' + escHtml(pe.headline) + '</p>' +
        '<div class="fc-pe-guide">' + guideHtml + '</div>' +
        '<div class="fc-pe-cols">' +
          '<div>' +
            '<div class="fc-pe-col-title"><span class="fc-pe-dot bull"></span>支撑上涨的原因</div>' +
            '<ul class="fc-pe-list">' + bullHtml + '</ul>' +
          '</div>' +
          '<div>' +
            '<div class="fc-pe-col-title"><span class="fc-pe-dot bear"></span>压制与潜在风险</div>' +
            '<ul class="fc-pe-list">' + bearHtml + '</ul>' +
          '</div>' +
        '</div>' +
        tensionHtml +
        '<div class="fc-pe-wallet">' +
          '<div class="fc-pe-wallet-title">' + escHtml(w.title || '假如投入 1 万元的直观测算') + '</div>' +
          '<div class="fc-pe-wallet-grid">' +
            '<div>' + escHtml(w.expectedText || '') + '</div>' +
            '<div>' + escHtml(w.rangeText || '') + '</div>' +
            '<div>' + escHtml(w.drawdownText || '') + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="fc-pe-foot">' +
          '<div><strong>自动纠偏记录：</strong>' + escHtml(pe.autoCalNote || '') + '</div>' +
          '<div><strong>什么情况这张预测会失效：</strong><ul class="fc-pe-watch-list">' + watchHtml + '</ul></div>' +
        '</div>';
    }

    function renderSelfReflection(hData) {
      const box = document.getElementById('fc-reflect-card');
      if (!box) return;
      const sr = hData && hData.selfReflection;
      if (!sr || hData.isLongTerm) {
        box.style.display = 'none';
        box.innerHTML = '';
        return;
      }
      box.style.display = '';

      const causesHtml = (sr.errorCauses || []).map(c =>
        '<li class="fc-ref-cause-item">' +
          '<div class="fc-ref-cause-t sev-' + escHtml(c.severity || 'ok') + '">' + escHtml(c.title) + '</div>' +
          '<div class="fc-ref-cause-d">' + escHtml(c.detail) + '</div>' +
        '</li>'
      ).join('');

      const adjHtml = (sr.adjustments || []).map(a =>
        '<div class="fc-ref-adj-row">' +
          '<div class="fc-ref-adj-top">' +
            '<span class="fc-ref-adj-k">' + escHtml(a.label) + '</span>' +
            '<span class="fc-ref-adj-v">' + escHtml(a.before) + ' → ' + escHtml(a.after) + '</span>' +
          '</div>' +
          '<div class="fc-ref-adj-note">' + escHtml(a.note) + '</div>' +
        '</div>'
      ).join('');

      const checksHtml = (sr.recentChecks || []).length
        ? sr.recentChecks.map(ch =>
            '<tr>' +
              '<td>' + escHtml(ch.date) + '</td>' +
              '<td>' + fmtPct(ch.predictedP50) + ' <span style="color:var(--text-3)">(' + fmtPct(ch.predictedP10) + ' ～ ' + fmtPct(ch.predictedP90) + ')</span></td>' +
              '<td class="' + (ch.actualPct >= 0 ? 'tone-bull' : 'tone-bear') + '">' + fmtPct(ch.actualPct) + '</td>' +
              '<td>' + fmtPct(ch.errorPct) + '</td>' +
              '<td><span class="fc-ref-status ' + escHtml(ch.status) + '">' + escHtml(ch.statusLabel) + '</span></td>' +
            '</tr>'
          ).join('')
        : '<tr><td colspan="5" style="font-family:var(--font);color:var(--text-2)">暂无已走完的实盘核对样本</td></tr>';

      box.innerHTML =
        '<div class="fc-ref-head">' +
          '<h3 class="fc-ref-title">模型自省：近期错因复盘与本次纠偏（' + escHtml(sr.horizonDays) + ' 交易日）</h3>' +
          '<span class="fc-ref-grade ' + escHtml(sr.credibilityGrade || 'caution') + '">' + escHtml(sr.credibilityLabel) + '</span>' +
        '</div>' +
        '<p class="fc-ref-summary">' + escHtml(sr.summaryLine) + '</p>' +
        '<div class="fc-ref-boundary"><strong>使用边界与可信度说明：</strong>' + escHtml(sr.credibilityReason) + ' ' + escHtml(sr.actionBoundary) + '</div>' +
        '<div class="fc-ref-grid">' +
          '<div class="fc-ref-box">' +
            '<div class="fc-ref-subhead">为什么最近会偏 <small>严格基于已兑现残差自动归因</small></div>' +
            '<ul class="fc-ref-causes">' + causesHtml + '</ul>' +
          '</div>' +
          '<div class="fc-ref-box">' +
            '<div class="fc-ref-subhead">今天模型具体改了什么 <small>纠偏前 → 纠偏后参数留痕</small></div>' +
            '<div class="fc-ref-adj-list">' + adjHtml + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="fc-ref-box">' +
          '<div class="fc-ref-subhead">最近 ' + escHtml((sr.recentChecks || []).length) + ' 次已走完实盘复盘 <small>严格零前视（预测日 + ' + escHtml(sr.horizonDays) + ' 日均已收盘）</small></div>' +
          '<div class="fc-audit-wrap">' +
            '<table class="fc-ref-table">' +
              '<thead><tr>' +
                '<th>预测日</th>' +
                '<th>当时原预测 P50 (P10 ～ P90)</th>' +
                '<th>' + escHtml(sr.horizonDays) + '日实盘</th>' +
                '<th>实盘-预测</th>' +
                '<th>核对结果</th>' +
              '</tr></thead>' +
              '<tbody>' + checksHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>';
    }

    function renderChart() {
      const svg = document.getElementById('fc-chart-svg');
      const hData = currentData.horizons[currentHorizon];
      const isLT = Boolean(hData.isLongTerm);
      let hist;
      if (isLT && currentData.historyByHorizon && currentData.historyByHorizon[currentHorizon]) {
        hist = currentData.historyByHorizon[currentHorizon];
      } else {
        const histAll = currentData.history || [];
        const histWindow = currentHorizon === '5' ? 15 : currentHorizon === '20' ? 40 : 60;
        hist = histAll.slice(-histWindow);
      }
      const pts = hData.points || [];
      const rawPts = (!isLT && showRaw && Array.isArray(hData.rawPoints)) ? hData.rawPoints : [];
      const prevOv = (!isLT && showPrevDay) ? currentAlignment?.prevDayOverlay?.[currentHorizon] : null;
      const prevPts = prevOv?.points || [];
      const replay = (showReplay && hData.actualReplay) ? hData.actualReplay : [];
      document.getElementById('leg-replay').style.display = replay.length ? 'inline-flex' : 'none';
      const legRaw = document.getElementById('leg-raw');
      if (legRaw) legRaw.style.display = rawPts.length ? 'inline-flex' : 'none';
      const legPrev = document.getElementById('leg-prev');
      if (legPrev) legPrev.style.display = prevPts.length ? 'inline-flex' : 'none';

      const W = 1040, H = 400;
      const padL = 74, padR = 160, padT = 28, padB = 38;
      const innerW = W - padL - padR;
      const innerH = H - padT - padB;

      const pickPrevVal = (pp) => {
        if (currentUnit === 'usd') return pp.usdP50 != null ? pp.usdP50 : (prevOv.spotUsd * (1 + pp.p50 / 100));
        if (currentUnit === 'cny') return pp.cnyP50 != null ? pp.cnyP50 : (prevOv.spotCny * (1 + pp.p50 / 100));
        const curSpotUsd = Number(currentData.spot.usd || 1);
        const ppUsd = pp.usdP50 != null ? pp.usdP50 : (prevOv.spotUsd * (1 + pp.p50 / 100));
        return ((ppUsd - curSpotUsd) / curSpotUsd) * 100;
      };

      const histVals = hist.map(pickHistVal);
      const maVals = showMa20 ? hist.map(pickMaVal).filter(v => v != null) : [];
      const futVals = [];
      for (const p of pts) {
        futVals.push(pickSeriesVal(p, 'p10'), pickSeriesVal(p, 'p90'), pickSeriesVal(p, 'p50'), pickSeriesVal(p, 'baselineP50'));
      }
      for (const rp of rawPts) {
        futVals.push(pickSeriesVal(rp, 'p10'), pickSeriesVal(rp, 'p50'), pickSeriesVal(rp, 'p90'));
      }
      for (const pp of prevPts) {
        futVals.push(pickPrevVal(pp));
      }
      for (const r of replay) futVals.push(pickReplayVal(r));
      for (const lv of (hData.structure || [])) {
        futVals.push(currentUnit === 'usd' ? lv.priceUsd : currentUnit === 'cny' ? lv.priceCny : lv.pctFromSpot);
      }

      const allY = histVals.concat(maVals, futVals).filter(v => Number.isFinite(v));
      let minY = Math.min.apply(null, allY);
      let maxY = Math.max.apply(null, allY);
      const span = (maxY - minY) || 1;
      minY -= span * 0.08;
      maxY += span * 0.08;
      const rangeY = maxY - minY || 1;

      const histN = hist.length;
      const futN = pts.length;
      const totalSteps = Math.max(1, (histN - 1) + futN);
      const pivotIdx = histN - 1;

      const toX = (i) => padL + (i / totalSteps) * innerW;
      const toY = (v) => padT + innerH - ((v - minY) / rangeY) * innerH;

      const fmtAxis = (v) => {
        if (currentUnit === 'usd') return '$' + Math.round(v);
        if (currentUnit === 'cny') return '¥' + v.toFixed(0);
        return (v >= 0 ? '+' : '') + v.toFixed(isLT ? 0 : 1) + '%';
      };

      // 网格与 Y 轴
      let out = '<defs>' +
        '<linearGradient id="fanOuterGrad" x1="0" y1="0" x2="1" y2="0">' +
          '<stop offset="0%" stop-color="#b8860b" stop-opacity="0.16"/>' +
          '<stop offset="100%" stop-color="#b8860b" stop-opacity="0.09"/>' +
        '</linearGradient>' +
        '<linearGradient id="fanCoreGrad" x1="0" y1="0" x2="1" y2="0">' +
          '<stop offset="0%" stop-color="#b8860b" stop-opacity="0.34"/>' +
          '<stop offset="100%" stop-color="#b8860b" stop-opacity="0.20"/>' +
        '</linearGradient>' +
        '<linearGradient id="histAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#334155" stop-opacity="0.12"/>' +
          '<stop offset="100%" stop-color="#334155" stop-opacity="0.0"/>' +
        '</linearGradient>' +
      '</defs>';

      // 未来区域淡底色，视觉一眼区分「历史 vs 未来预测」
      const pivotX = toX(pivotIdx);
      out += '<rect x="' + pivotX.toFixed(1) + '" y="' + padT + '" width="' + (W - padR - pivotX).toFixed(1) + '" height="' + innerH + '" fill="rgba(184,134,11,0.035)"/>';

      // 水平网格线
      const yTicks = 5;
      for (let t = 0; t <= yTicks; t++) {
        const val = minY + (rangeY * t) / yTicks;
        const y = toY(val);
        out += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="rgba(15,23,42,0.08)" stroke-width="1"/>';
        out += '<text x="' + (padL - 10) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" fill="#64748b" font-size="11" font-family="var(--mono)">' + fmtAxis(val) + '</text>';
      }

      // 动态支撑/压力水平线（右侧标签独立留白，防重叠微调）
      const placedLabelY = [];
      for (const lv of (hData.structure || [])) {
        const lvVal = currentUnit === 'usd' ? lv.priceUsd : currentUnit === 'cny' ? lv.priceCny : lv.pctFromSpot;
        const y = toY(lvVal);
        if (y < padT - 4 || y > H - padB + 4) continue;
        const col = lv.kind === 'resistance' ? '#ea580c' : '#16a34a';
        out += '<line x1="' + padL + '" y1="' + y.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y.toFixed(1) + '" stroke="' + col + '" stroke-width="1" stroke-dasharray="5 4" opacity="0.55"/>';
        let ly = y;
        for (const py of placedLabelY) {
          if (Math.abs(ly - py) < 15) ly = py + 15;
        }
        placedLabelY.push(ly);
        const shortName = lv.label.split(' (')[0];
        const tagText = shortName + ' ' + fmtAxis(lvVal);
        out += '<text x="' + (W - padR + 8) + '" y="' + (ly + 3.5).toFixed(1) + '" fill="' + col + '" font-size="10.5" font-weight="600" font-family="var(--mono)">' + escHtml(tagText) + '</text>';
      }

      // 历史面积 + 折线
      if (hist.length >= 2) {
        const hCoords = hist.map((h, i) => toX(i).toFixed(1) + ',' + toY(pickHistVal(h)).toFixed(1));
        const areaPts = hCoords.concat([
          toX(pivotIdx).toFixed(1) + ',' + (padT + innerH).toFixed(1),
          toX(0).toFixed(1) + ',' + (padT + innerH).toFixed(1),
        ]).join(' ');
        out += '<polygon points="' + areaPts + '" fill="url(#histAreaGrad)"/>';
        out += '<polyline fill="none" stroke="#334155" stroke-width="2.2" stroke-linejoin="round" points="' + hCoords.join(' ') + '"/>';
      }

      // MA20 / MA12 虚线
      if (showMa20) {
        const maCoords = [];
        for (let i = 0; i < hist.length; i++) {
          const mv = pickMaVal(hist[i]);
          if (mv != null) maCoords.push(toX(i).toFixed(1) + ',' + toY(mv).toFixed(1));
        }
        if (maCoords.length >= 2) {
          out += '<polyline fill="none" stroke="#007aff" stroke-width="1.3" stroke-dasharray="4 3" opacity="0.7" points="' + maCoords.join(' ') + '"/>';
        }
      }

      // 今日锚点（无缝衔接未来扇形）
      const spotYVal = pickHistVal(hist[pivotIdx]);
      const buildFanPoly = (hiKey, loKey) => {
        const top = [[pivotX, toY(spotYVal)]].concat(pts.map((p, i) => [toX(pivotIdx + 1 + i), toY(pickSeriesVal(p, hiKey))]));
        const bot = pts.slice().reverse().map((p, i) => [toX(pivotIdx + pts.length - i), toY(pickSeriesVal(p, loKey))]).concat([[pivotX, toY(spotYVal)]]);
        return top.concat(bot).map(xy => xy[0].toFixed(1) + ',' + xy[1].toFixed(1)).join(' ');
      };

      if (pts.length > 0) {
        out += '<polygon points="' + buildFanPoly('p90', 'p10') + '" fill="url(#fanOuterGrad)"/>';
        out += '<polygon points="' + buildFanPoly('p75', 'p25') + '" fill="url(#fanCoreGrad)"/>';

        const linePts = (key) => [[pivotX, toY(spotYVal)]]
          .concat(pts.map((p, i) => [toX(pivotIdx + 1 + i), toY(pickSeriesVal(p, key))]))
          .map(xy => xy[0].toFixed(1) + ',' + xy[1].toFixed(1)).join(' ');

        out += '<polyline fill="none" stroke="rgba(184,134,11,0.45)" stroke-width="1" stroke-dasharray="3 3" points="' + linePts('p90') + '"/>';
        out += '<polyline fill="none" stroke="rgba(184,134,11,0.45)" stroke-width="1" stroke-dasharray="3 3" points="' + linePts('p10') + '"/>';
        out += '<polyline fill="none" stroke="#64748b" stroke-width="1.3" stroke-dasharray="5 4" opacity="0.8" points="' + linePts('baselineP50') + '"/>';

        // v2.9 可选叠加：纠偏前原始预测线（鲜明天蓝虚线，与灰色的平时平均基准一眼区分）
        if (rawPts.length > 0) {
          const rawLinePts = (key) => [[pivotX, toY(spotYVal)]]
            .concat(rawPts.map((p, i) => [toX(pivotIdx + 1 + i), toY(pickSeriesVal(p, key))]))
            .map(xy => xy[0].toFixed(1) + ',' + xy[1].toFixed(1)).join(' ');
          out += '<polyline data-series="raw-p90" fill="none" stroke="#38bdf8" stroke-width="1.1" stroke-dasharray="2 3" opacity="0.58" points="' + rawLinePts('p90') + '"/>';
          out += '<polyline data-series="raw-p10" fill="none" stroke="#38bdf8" stroke-width="1.1" stroke-dasharray="2 3" opacity="0.58" points="' + rawLinePts('p10') + '"/>';
          out += '<polyline data-series="raw-p50" fill="none" stroke="#0284c7" stroke-width="2.1" stroke-dasharray="5 3" opacity="0.92" points="' + rawLinePts('p50') + '"/>';
        }

        // v2.9 可选叠加：昨日预测虚影（鲜明紫罗兰虚线 + 空心圆点，从前一日收盘起点延伸至同未来日）
        if (prevPts.length > 0 && pivotIdx >= 1) {
          const prevStartX = toX(pivotIdx - 1);
          const prevStartY = toY(pickHistVal(hist[pivotIdx - 1]));
          const prevXY = [[prevStartX, prevStartY]].concat(
            prevPts.slice(0, Math.min(prevPts.length, futN + 1)).map((pp, i) => [
              toX(pivotIdx + i),
              toY(pickPrevVal(pp)),
            ]),
          );
          const prevCoords = prevXY.map(xy => xy[0].toFixed(1) + ',' + xy[1].toFixed(1)).join(' ');
          out += '<polyline data-series="prev-day" fill="none" stroke="#7c3aed" stroke-width="2.1" stroke-dasharray="3 3" opacity="0.92" points="' + prevCoords + '"/>';
          for (let k = 1; k < prevXY.length; k++) {
            if (prevXY.length > 10 && k % 4 !== 0 && k !== prevXY.length - 1) continue;
            out += '<circle cx="' + prevXY[k][0].toFixed(1) + '" cy="' + prevXY[k][1].toFixed(1) + '" r="2.6" fill="#ffffff" stroke="#7c3aed" stroke-width="1.5"/>';
          }
        }

        out += '<polyline fill="none" stroke="#b8860b" stroke-width="2.8" stroke-linejoin="round" points="' + linePts('p50') + '"/>';

        // 在折线图上直接标出预测节点圆点与关键点位数值（带白色描边防与扇形带混色，防重叠排布）
        const labelIndices = selectChartLabelIndices(currentHorizon, pts.length);
        const labelSet = new Set(labelIndices);
        const dotIndices = pts.length <= 12
          ? pts.map((_, idx) => idx)
          : labelIndices;

        for (const idx of dotIndices) {
          const p = pts[idx];
          const cx = toX(pivotIdx + 1 + idx);
          const cy = toY(pickSeriesVal(p, 'p50'));
          const isEnd = idx === pts.length - 1;
          const r = isEnd ? 4.8 : (labelSet.has(idx) ? 3.8 : 3.0);
          out += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r + '" fill="#b8860b" stroke="#fff" stroke-width="1.5" data-forecast-h="' + p.h + '"/>';
        }

        const placedPointBoxes = [];
        const boxesOverlap = (a, b) => !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
        const rightBound = W - padR;

        for (let k = 0; k < labelIndices.length; k++) {
          const idx = labelIndices[k];
          const p = pts[idx];
          const cx = toX(pivotIdx + 1 + idx);
          const cy = toY(pickSeriesVal(p, 'p50'));
          const isEnd = idx === pts.length - 1;
          const txt = fmtChartVal(p, isLT);
          const approxW = txt.length * 7.2 + 8;
          const anchor = isEnd ? 'end' : 'middle';
          let lx = isEnd ? Math.min(rightBound - 2, cx + 4) : cx;
          if (!isEnd) {
            const halfW = approxW / 2;
            if (lx - halfW < pivotX + 4) lx = pivotX + 4 + halfW;
            if (lx + halfW > rightBound - 2) lx = rightBound - 2 - halfW;
          }

          // 5日节点紧凑：奇偶交替上下排布（终点优先朝上）；其余周期优先上方留白，避让不压曲线
          const preferBelow = (pts.length <= 5) ? ((pts.length - 1 - idx) % 2 === 1) : false;
          const candOffsets = (pts.length <= 5)
            ? (preferBelow ? [19, -12, 30, -23] : [-12, -23, 19, 30])
            : [-12, -22, 19, 29];
          let chosenY = null;
          let chosenBox = null;
          for (const dy of candOffsets) {
            const ly = cy + dy;
            if (ly < padT + 12 || ly > H - padB - 6) continue;
            const bx1 = anchor === 'end' ? (lx - approxW) : (lx - approxW / 2);
            const bx2 = anchor === 'end' ? lx : (lx + approxW / 2);
            const box = { x1: bx1 - 2, x2: bx2 + 2, y1: ly - 11, y2: ly + 3 };
            const collides = placedPointBoxes.some(b => boxesOverlap(box, b));
            if (!collides) {
              chosenY = ly;
              chosenBox = box;
              break;
            }
          }
          if (chosenY == null) {
            chosenY = Math.max(padT + 12, Math.min(H - padB - 6, cy + (preferBelow ? 18 : -11)));
            const bx1 = anchor === 'end' ? (lx - approxW) : (lx - approxW / 2);
            const bx2 = anchor === 'end' ? lx : (lx + approxW / 2);
            chosenBox = { x1: bx1 - 2, x2: bx2 + 2, y1: chosenY - 11, y2: chosenY + 3 };
          }
          placedPointBoxes.push(chosenBox);

          out += '<text data-forecast-label="' + p.h + '" x="' + lx.toFixed(1) + '" y="' + chosenY.toFixed(1) + '" text-anchor="' + anchor + '" fill="' + (isEnd ? '#854d0e' : '#78350f') + '" font-size="' + (isEnd ? '11' : '10.2') + '" font-weight="' + (isEnd ? '700' : '600') + '" font-family="var(--mono)" stroke="#ffffff" stroke-width="3.4" stroke-linejoin="round" paint-order="stroke">' + escHtml(txt) + '</text>';
        }
      }

      // 可选：叠加事后真实走势（历史日复盘）
      if (replay.length > 0) {
        const repPts = [[pivotX, toY(spotYVal)]]
          .concat(replay.map(r => [toX(pivotIdx + r.h), toY(pickReplayVal(r))]))
          .map(xy => xy[0].toFixed(1) + ',' + xy[1].toFixed(1)).join(' ');
        out += '<polyline data-series="replay" fill="none" stroke="#16a34a" stroke-width="2.4" stroke-linejoin="round" points="' + repPts + '"/>';
        const lastR = replay[replay.length - 1];
        out += '<circle cx="' + toX(pivotIdx + lastR.h).toFixed(1) + '" cy="' + toY(pickReplayVal(lastR)).toFixed(1) + '" r="4" fill="#16a34a" stroke="#fff" stroke-width="1.5"/>';
      }

      // 今日垂直分割线 & 基准圆点（顶部同步标出当前基准价位）
      const spotHeadTxt = currentUnit === 'usd'
        ? ('$' + Number(currentData.spot.usd).toFixed(isLT ? 0 : 1))
        : currentUnit === 'cny'
          ? ('¥' + Number(currentData.spot.cny).toFixed(isLT ? 0 : 1))
          : '0.0%';
      out += '<line x1="' + pivotX.toFixed(1) + '" y1="' + padT + '" x2="' + pivotX.toFixed(1) + '" y2="' + (H - padB) + '" stroke="#0f172a" stroke-width="1.2" stroke-dasharray="4 3" opacity="0.5"/>';
      out += '<circle cx="' + pivotX.toFixed(1) + '" cy="' + toY(spotYVal).toFixed(1) + '" r="4.5" fill="#0f172a" stroke="#fff" stroke-width="1.8"/>';
      out += '<text x="' + pivotX.toFixed(1) + '" y="' + (padT - 9) + '" text-anchor="middle" fill="#0f172a" font-size="11" font-weight="700" font-family="var(--mono)">' + (isLT ? ('当前 ' + escHtml(currentData.asOf.slice(0, 7))) : ('今天 ' + escHtml(currentData.asOf.slice(5)))) + ' · ' + escHtml(spotHeadTxt) + '</text>';

      // X 轴时间刻度（长期模式显示真实 YYYY-MM，日线模式显示 MM-DD 与 T+N日）
      const midFutIdx = Math.ceil(futN / 2);
      const xLabels = isLT
        ? [
            { i: 0, text: hist[0].date },
            { i: Math.floor(pivotIdx / 2), text: hist[Math.floor(pivotIdx / 2)].date },
            { i: pivotIdx, text: currentData.asOf.slice(0, 7) },
            { i: pivotIdx + midFutIdx, text: pts[midFutIdx - 1]?.ym || ('+' + midFutIdx + '月') },
            { i: pivotIdx + futN, text: pts[futN - 1]?.ym || ('+' + futN + '月') },
          ]
        : [
            { i: 0, text: hist[0].date.slice(5) },
            { i: Math.floor(pivotIdx / 2), text: hist[Math.floor(pivotIdx / 2)].date.slice(5) },
            { i: pivotIdx, text: 'T+0' },
            { i: pivotIdx + midFutIdx, text: 'T+' + midFutIdx + '日' },
            { i: pivotIdx + futN, text: 'T+' + futN + '日' },
          ];
      for (const xl of xLabels) {
        out += '<text x="' + toX(xl.i).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" fill="#64748b" font-size="11" font-family="var(--mono)">' + escHtml(xl.text) + '</text>';
      }

      // 交互准星占位层
      out += '<g id="fc-crosshair" style="display:none">' +
        '<line id="fc-ch-line" x1="0" y1="' + padT + '" x2="0" y2="' + (H - padB) + '" stroke="#007aff" stroke-width="1" stroke-dasharray="3 3" opacity="0.75"/>' +
        '<circle id="fc-ch-dot" cx="0" cy="0" r="5" fill="#007aff" stroke="#fff" stroke-width="2"/>' +
      '</g>';
      out += '<rect id="fc-hit-layer" x="' + padL + '" y="' + padT + '" width="' + innerW + '" height="' + innerH + '" fill="transparent" style="cursor:crosshair"/>';

      svg.innerHTML = out;

      // 构造悬停采样点
      hoverPoints = [];
      for (let i = 0; i < hist.length; i++) {
        hoverPoints.push({
          kind: 'history',
          isLT,
          x: toX(i),
          y: toY(pickHistVal(hist[i])),
          data: hist[i],
        });
      }
      const replayByH = new Map(replay.map(r => [r.h, r]));
      const rawByH = new Map(rawPts.map(rp => [rp.h, rp]));
      for (let i = 0; i < pts.length; i++) {
        // prevPts[0] 对应今日 T+0，prevPts[i + 1] 对应未来第 i+1 交易日
        const matchedPrev = prevPts.length > i + 1 ? prevPts[i + 1] : null;
        hoverPoints.push({
          kind: 'forecast',
          isLT,
          x: toX(pivotIdx + 1 + i),
          y: toY(pickSeriesVal(pts[i], 'p50')),
          data: pts[i],
          rawData: rawByH.get(pts[i].h) || null,
          prevData: matchedPrev ? {
            val: pickPrevVal(matchedPrev),
            usd: matchedPrev.usdP50 != null ? matchedPrev.usdP50 : (prevOv.spotUsd * (1 + matchedPrev.p50 / 100)),
            cny: matchedPrev.cnyP50 != null ? matchedPrev.cnyP50 : (prevOv.spotCny * (1 + matchedPrev.p50 / 100)),
            pct: pickPrevVal(matchedPrev),
            asOfDate: prevOv.asOfDate,
          } : null,
          replay: replayByH.get(pts[i].h) || null,
        });
      }

      document.getElementById('fc-chart-meta-inline').textContent = isLT
        ? '悬停图表查看各未来月份目标区间与隐含年化 (CAGR)'
        : '悬停图表查看每日预期价位与区间';

      bindChartHover(W);
    }

    function bindChartHover(svgW) {
      const hit = document.getElementById('fc-hit-layer');
      const svg = document.getElementById('fc-chart-svg');
      const stage = document.getElementById('fc-chart-stage');
      const tip = document.getElementById('fc-tooltip');
      const ch = document.getElementById('fc-crosshair');
      const chLine = document.getElementById('fc-ch-line');
      const chDot = document.getElementById('fc-ch-dot');
      if (!hit || !svg) return;

      const onMove = (evt) => {
        const rect = svg.getBoundingClientRect();
        const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
        const svgX = ((clientX - rect.left) / rect.width) * svgW;
        let best = null;
        let bestDist = Infinity;
        for (const p of hoverPoints) {
          const d = Math.abs(p.x - svgX);
          if (d < bestDist) { bestDist = d; best = p; }
        }
        if (!best) return;

        ch.style.display = '';
        chLine.setAttribute('x1', best.x.toFixed(1));
        chLine.setAttribute('x2', best.x.toFixed(1));
        chDot.setAttribute('cx', best.x.toFixed(1));
        chDot.setAttribute('cy', best.y.toFixed(1));

        if (best.kind === 'history') {
          const h = best.data;
          tip.innerHTML =
            '<div class="fc-tooltip-head"><span>' + escHtml(h.date) + '</span><span>' + (best.isLT ? '历史月末' : '历史收盘') + '</span></div>' +
            '<div class="fc-tooltip-row"><span>伦敦金</span><strong>$' + h.usd.toFixed(1) + '/oz</strong></div>' +
            '<div class="fc-tooltip-row"><span>国内折算</span><strong>¥' + h.cny.toFixed(2) + '/g</strong></div>' +
            '<div class="fc-tooltip-row"><span>相对今日</span><strong>' + fmtPct(h.pct) + '</strong></div>';
        } else {
          const p = best.data;
          const headTitle = best.isLT
            ? ((p.ym || ('+' + p.h + '月')) + ' (第' + p.h + '月)')
            : ('未来第 ' + p.h + ' 交易日');
          let html =
            '<div class="fc-tooltip-head"><span>' + escHtml(headTitle) + '</span><span>预测参考</span></div>' +
            '<div class="fc-tooltip-row"><span>最可能落点 (P50)</span><strong class="' + (p.p50 >= 0 ? 'tone-bull' : 'tone-bear') + '">' + fmtVal(p.usd.p50, p.cny.p50, p.p50, false) + ' (' + fmtPct(p.p50) + ')</strong></div>';
          if (best.isLT && p.cagrP50 != null && p.h >= 6) {
            html += '<div class="fc-tooltip-row"><span>折合每年涨跌 (年化)</span><strong>' + fmtPct(p.cagrP50) + '</strong></div>';
          }
          html +=
            '<div class="fc-tooltip-row"><span>常见范围 (50%概率)</span><strong>' + fmtVal(p.usd.p25, p.cny.p25, p.p25, true) + ' ～ ' + fmtVal(p.usd.p75, p.cny.p75, p.p75, true) + '</strong></div>' +
            '<div class="fc-tooltip-row"><span>较大波动 (80%概率)</span><strong>' + fmtVal(p.usd.p10, p.cny.p10, p.p10, true) + ' ～ ' + fmtVal(p.usd.p90, p.cny.p90, p.p90, true) + '</strong></div>';
          if (best.rawData) {
            const rp = best.rawData;
            html += '<div class="fc-tooltip-row" style="border-top:0.5px solid var(--hairline);padding-top:4px;margin-top:5px"><span>纠偏前原始预测</span><strong style="color:#0284c7">' + fmtVal(rp.usd.p50, rp.cny.p50, rp.p50, false) + ' (' + fmtPct(rp.p50) + ')</strong></div>';
          }
          if (best.prevData) {
            const pd = best.prevData;
            const pdStr = currentUnit === 'usd'
              ? ('$' + Number(pd.usd).toFixed(1))
              : currentUnit === 'cny'
                ? ('¥' + Number(pd.cny).toFixed(2) + '/g')
                : fmtPct(pd.pct);
            html += '<div class="fc-tooltip-row"><span>昨日(' + escHtml((pd.asOfDate || '').slice(5)) + ')预测</span><strong style="color:#7c3aed">' + pdStr + '</strong></div>';
          }
          if (best.replay) {
            const r = best.replay;
            html += '<div class="fc-tooltip-row" style="border-top:0.5px solid var(--hairline);padding-top:4px;margin-top:5px"><span>事后实盘 (' + escHtml(best.isLT ? r.date : r.date.slice(5)) + ')</span><strong class="tone-bull">' + fmtVal(r.usd, r.cny, r.pct, false) + ' (' + fmtPct(r.pct) + ')</strong></div>';
          }
          tip.innerHTML = html;
        }

        tip.style.display = 'block';
        const stageRect = stage.getBoundingClientRect();
        const relX = clientX - stageRect.left;
        const tipW = tip.offsetWidth || 220;
        const left = relX + 18 + tipW > stageRect.width ? Math.max(10, relX - tipW - 18) : relX + 18;
        tip.style.left = left + 'px';
        tip.style.top = '18px';
      };

      const onLeave = () => {
        ch.style.display = 'none';
        tip.style.display = 'none';
      };

      hit.addEventListener('mousemove', onMove);
      hit.addEventListener('touchmove', onMove, { passive: true });
      hit.addEventListener('mouseleave', onLeave);
      hit.addEventListener('touchend', onLeave);
    }

    function escHtml(s) {
      return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    renderAll();
  </script>
</body>
</html>`;
}

module.exports = {
  renderForecastPage,
  selectChartLabelIndices,
  selectTableMilestoneIndices,
};
