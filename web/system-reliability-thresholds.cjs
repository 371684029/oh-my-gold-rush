// AUTO-GENERATED from src/utils/system-reliability-thresholds.ts by scripts/sync-web-cjs.mjs — DO NOT EDIT MANUALLY
// Run `npm run sync:web` after modifying src/utils/system-reliability-thresholds.ts.
"use strict";
// v3.0 R1 — 系统可靠性评分阈值（单一来源，同步至 web 需手动或后续 sync）
Object.defineProperty(exports, "__esModule", { value: true });
exports.RELIABILITY_COLD_START_MIN_TRADING_DAYS = exports.RELIABILITY_CAP_COLD_START = exports.RELIABILITY_CAP_STALE_DEGRADED_REPORT = exports.RELIABILITY_CAP_DRIFT_ALERT = void 0;
/** 漂移 alert 时总分封顶 */
exports.RELIABILITY_CAP_DRIFT_ALERT = 64;
/** 最新日报滞后且降级时封顶 */
exports.RELIABILITY_CAP_STALE_DEGRADED_REPORT = 74;
/** 冷启动：无足够底表与日报样本时的封顶 */
exports.RELIABILITY_CAP_COLD_START = 40;
exports.RELIABILITY_COLD_START_MIN_TRADING_DAYS = 30;
