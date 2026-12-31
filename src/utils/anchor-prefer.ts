/**
 * 直连锚定优先规则。
 * 伦敦金：偏差达到黄档门槛（1%）即改用锚定，避免 2.94% 这类未过 3% 红线的抽价进入日报。
 * 上海金 / ETF：维持 3%。
 */

export const GOLD_ANCHOR_PREFER_PCT = 1;
export const OTHER_ANCHOR_PREFER_PCT = 3;

export function anchorDeviationPct(current: number, anchor: number): number {
  return (Math.abs(current - anchor) / anchor) * 100;
}

export function shouldPreferAnchor(
  current: number | null | undefined,
  anchor: number | null | undefined,
  maxDevPct: number,
): boolean {
  if (anchor == null || !Number.isFinite(anchor) || anchor <= 0) return false;
  if (current == null || !Number.isFinite(current) || current <= 0) return true;
  return anchorDeviationPct(current, anchor) >= maxDevPct;
}
