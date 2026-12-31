/**
 * 美元指数口径：本仓库 `dollar_index` 只存 ICE 美元指数（DXY）。
 * Yahoo DX-Y.NYB、新浪 DINIW 与 2026-12 之前的日线都在这一量纲（近年约 70–118）。
 * FRED DTWEXBGS 是贸易加权宽美元，2026-12 约 125，禁止写入同一字段。
 */

export const ICE_DXY_MIN = 70;
export const ICE_DXY_MAX = 118;

/** 有效的 ICE 美元指数读数。宽美元（通常 > 118）返回 false。 */
export function isIceDollarIndex(value: number | null | undefined): value is number {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value >= ICE_DXY_MIN
    && value <= ICE_DXY_MAX;
}

/** 入库 / 读库：非 ICE 量纲视为缺失，避免 MA 与日差分被另一套指数污染。 */
export function sanitizeIceDollarIndex(value: number | null | undefined): number | null {
  return isIceDollarIndex(value) ? value : null;
}

/**
 * 两日读数是否跨了量纲。
 * 一侧是 ICE、另一侧不是，或相对变化超过 8%，都视为口径切换而非美元涨跌。
 */
export function isDollarScaleBreak(
  before: number | null | undefined,
  after: number | null | undefined,
): boolean {
  if (before == null || after == null) return false;
  if (!Number.isFinite(before) || !Number.isFinite(after) || before <= 0 || after <= 0) return false;
  const beforeIce = isIceDollarIndex(before);
  const afterIce = isIceDollarIndex(after);
  if (beforeIce !== afterIce) return true;
  return Math.abs(after / before - 1) > 0.08;
}

/** 抽价与 ICE 锚定是否应改用锚定。量纲不同，或偏差超过 maxDevPct。 */
export function shouldPreferDollarAnchor(
  current: number | null | undefined,
  anchor: number | null | undefined,
  maxDevPct = 3,
): boolean {
  if (!isIceDollarIndex(anchor)) return false;
  if (current == null || !Number.isFinite(current) || current <= 0) return true;
  if (!isIceDollarIndex(current)) return true;
  return (Math.abs(current - anchor) / anchor) * 100 > maxDevPct;
}
