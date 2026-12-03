'use strict';

// v2.9 E3 + v3.1 C3 — 首页 hero 辅助片段（从 server.cjs 抽出，便于维护）

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function formatHeroStaleChip(qualityGate) {
  if (!qualityGate?.staleFields?.length) return '';
  return `<span class="hero-stale" title="数据新鲜度">⏱ ${esc(qualityGate.staleFields.join('、'))}</span>`;
}

function formatHeroRegimeChip(macro) {
  if (!macro?.tag) return '';
  return `<span class="hero-regime">${esc(macro.tag)}</span>`;
}

/**
 * v3.1 C3: 当短期 LLM 近期命中偏弱而量化 5D / 中期 20D 显著更稳健时，
 * 在首页首屏透明提示“优先以量化分 + 中期 20D 结构为主参考”，不篡改权重。
 */
function formatHeroPrimaryGuidanceBanner(predictionStats) {
  if (!predictionStats) return '';
  const llm = predictionStats.llm || {};
  const quant = predictionStats.quant || {};
  const mid = predictionStats.midTerm || {};
  const recent = Array.isArray(predictionStats.recent) ? predictionStats.recent : [];

  let trailingMisses = 0;
  for (const r of recent) {
    if (r.status === 'miss') trailingMisses++;
    else if (r.status === 'hit') break;
  }

  const llmWeak = ((llm.hitRate != null && llm.hitRate < 50) && (llm.total ?? 0) >= 6) || trailingMisses >= 3;
  const quantStrong = quant.hitRate != null && quant.hitRate >= 60 && (quant.total ?? 0) >= 5;
  const midStrong = mid.hitRate != null && mid.hitRate >= 65 && (mid.total ?? 0) >= 5;
  if (!llmWeak || (!quantStrong && !midStrong)) return '';

  const weakBits = [];
  if (llm.hitRate != null) weakBits.push(`LLM 5日 ${llm.hitRate}%`);
  if (trailingMisses >= 3) weakBits.push(`连错 ${trailingMisses} 笔`);
  const strongBits = [];
  if (quantStrong) strongBits.push(`量化 5日 ${quant.hitRate}%`);
  if (midStrong) strongBits.push(`中期 20日 ${mid.hitRate}%`);

  const msg = `实盘主参考提示：近期短期 AI 偏弱（${weakBits.join('、')}），而 ${strongBits.join(' + ')} 明显更稳；双分分歧时优先看量化分与中期结构把握定投节奏。`;
  return `<div class="hero-primary-guidance" style="margin-top:6px;padding:6px 10px;border-radius:8px;background:rgba(180,83,9,0.08);border:0.5px solid rgba(180,83,9,0.22);font-size:12px;line-height:1.5;color:#78350f;">🧭 ${esc(msg)}</div>`;
}

module.exports = {
  formatHeroStaleChip,
  formatHeroRegimeChip,
  formatHeroPrimaryGuidanceBanner,
};