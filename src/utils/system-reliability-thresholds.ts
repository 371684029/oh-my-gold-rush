// v3.0 R1 — 系统可靠性评分阈值（单一来源，同步至 web 需手动或后续 sync）

/** 漂移 alert 时总分封顶 */
export const RELIABILITY_CAP_DRIFT_ALERT = 64;
/** 最新日报滞后且降级时封顶 */
export const RELIABILITY_CAP_STALE_DEGRADED_REPORT = 74;
/** 冷启动：无足够底表与日报样本时的封顶 */
export const RELIABILITY_CAP_COLD_START = 40;
export const RELIABILITY_COLD_START_MIN_TRADING_DAYS = 30;