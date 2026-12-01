// AUTO-GENERATED from src/utils/stale-fields.ts by scripts/sync-web-cjs.mjs — DO NOT EDIT MANUALLY
// Run `npm run sync:web` after modifying src/utils/stale-fields.ts.
"use strict";
// v3.0 D5 — 数据新鲜度字段标签（与 data-quality-gate / meta staleFields 同源）
Object.defineProperty(exports, "__esModule", { value: true });
exports.OPTIONAL_STALE_YELLOW_DAYS = exports.GOLD_STALE_YELLOW_HOURS = exports.GOLD_STALE_RED_HOURS = void 0;
exports.pickStaleFieldLabels = pickStaleFieldLabels;
const data_quality_gate_js_1 = require("./data-quality-gate.cjs");
Object.defineProperty(exports, "GOLD_STALE_RED_HOURS", { enumerable: true, get: function () { return data_quality_gate_js_1.GOLD_STALE_RED_HOURS; } });
Object.defineProperty(exports, "GOLD_STALE_YELLOW_HOURS", { enumerable: true, get: function () { return data_quality_gate_js_1.GOLD_STALE_YELLOW_HOURS; } });
Object.defineProperty(exports, "OPTIONAL_STALE_YELLOW_DAYS", { enumerable: true, get: function () { return data_quality_gate_js_1.OPTIONAL_STALE_YELLOW_DAYS; } });
function parseDate(v) {
    if (v instanceof Date)
        return Number.isNaN(v.getTime()) ? null : v;
    if (typeof v === 'string' && v.trim()) {
        const d = new Date(v);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    return null;
}
function ageHours(verifiedAt, now) {
    const d = parseDate(verifiedAt);
    if (!d)
        return null;
    return (now.getTime() - d.getTime()) / 3_600_000;
}
/** 与 evaluateDataQualityGate 中 freshness.staleFields 一致 */
function pickStaleFieldLabels(marketData, now = new Date()) {
    const ref = parseDate(now) ?? new Date();
    const staleFields = [];
    const checks = [
        { field: '伦敦金', verifiedAt: marketData.london?.price?.verifiedAt, critical: true },
        { field: '上海金', verifiedAt: marketData.shanghai?.price?.verifiedAt, critical: false },
        { field: '黄金ETF净值', verifiedAt: marketData.etf?.nav?.verifiedAt, critical: false },
        { field: '美元指数', verifiedAt: marketData.dollarIndex?.value?.verifiedAt, critical: false },
        { field: '10Y美债', verifiedAt: marketData.usTreasury?.yield10y?.verifiedAt, critical: false },
        { field: 'TIPS', verifiedAt: marketData.usTreasury?.tips?.verifiedAt, critical: false },
    ];
    for (const c of checks) {
        const age = ageHours(c.verifiedAt, ref);
        if (age == null)
            continue;
        if (c.critical && age > data_quality_gate_js_1.GOLD_STALE_YELLOW_HOURS) {
            staleFields.push(`伦敦金 ~${Math.round(age)}h`);
        }
        else if (!c.critical && age > data_quality_gate_js_1.OPTIONAL_STALE_YELLOW_DAYS * 24) {
            staleFields.push(`${c.field} ~${Math.round(age / 24)}d`);
        }
    }
    return staleFields;
}
