'use strict';

// v2.9 E3 — 首页 hero 辅助片段（从 server.cjs 抽出，便于维护）

function formatHeroStaleChip(qualityGate) {
  if (!qualityGate?.staleFields?.length) return '';
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<span class="hero-stale" title="数据新鲜度">⏱ ${esc(qualityGate.staleFields.join('、'))}</span>`;
}

function formatHeroRegimeChip(macro) {
  if (!macro?.tag) return '';
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<span class="hero-regime">${esc(macro.tag)}</span>`;
}

module.exports = { formatHeroStaleChip, formatHeroRegimeChip };