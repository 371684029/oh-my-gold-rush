// AUTO-GENERATED from src/utils/forecast-path-alignment.ts by scripts/sync-web-cjs.mjs — DO NOT EDIT MANUALLY
// Run `npm run sync:web` after modifying src/utils/forecast-path-alignment.ts.
"use strict";
// v3.0 F1c — 日报 prob-path 与 /forecast 5D P50 对齐检测
Object.defineProperty(exports, "__esModule", { value: true });
exports.PATH_FORECAST_P50_TOLERANCE_PCT = void 0;
exports.probPathEndP50 = probPathEndP50;
exports.comparePathForecastP50 = comparePathForecastP50;
exports.PATH_FORECAST_P50_TOLERANCE_PCT = 0.3;
function probPathEndP50(meta, horizonDays) {
    const key = String(horizonDays);
    const hz = meta.horizons?.[key];
    if (!hz?.points?.length)
        return null;
    const pt = hz.points.find((p) => p.h === horizonDays) ?? hz.points[hz.points.length - 1];
    const v = pt?.p50;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function comparePathForecastP50(pathP50, forecastP50, tolerancePct = exports.PATH_FORECAST_P50_TOLERANCE_PCT) {
    if (pathP50 == null || forecastP50 == null) {
        return { mismatch: false, deltaPct: null };
    }
    const deltaPct = Math.round((pathP50 - forecastP50) * 1000) / 1000;
    const mismatch = Math.abs(deltaPct) > tolerancePct;
    return { mismatch, deltaPct };
}
