// v3.1 E1 — 数据新鲜度 SLA 纯常量单源（解除 stale-fields.ts <-> data-quality-gate.ts 循环依赖）
// 由 scripts/sync-web-cjs.mjs 同步至 web/stale-thresholds.cjs。

/** 伦敦金超过 48h 提示（覆盖正常周末），超过 96h 说明连续多日采集失败/停更 → 红档硬拦 */
export const GOLD_STALE_YELLOW_HOURS = 48;
export const GOLD_STALE_RED_HOURS = 96;

/** 可选宏观/次要字段超过 7 天提示（FRED/Yahoo 常超时，量化侧另有 macroAgeDays>10 剔除） */
export const OPTIONAL_STALE_YELLOW_DAYS = 7;
