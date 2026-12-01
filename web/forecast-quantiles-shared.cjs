// AUTO-GENERATED from src/utils/forecast-quantiles-shared.ts by scripts/sync-web-cjs.mjs — DO NOT EDIT MANUALLY
// Run `npm run sync:web` after modifying src/utils/forecast-quantiles-shared.ts.
"use strict";
// v3.0 F1a — 概率路径与 /forecast 共用的分位/FHS 契约（TS 侧单一出口）
Object.defineProperty(exports, "__esModule", { value: true });
exports.PROB_PATH_SHRINKAGE_K0 = exports.FORECAST_ENGINE_SHRINKAGE_K = exports.PATH_FORECAST_P50_TOLERANCE_PCT = exports.mixSampleWeights = exports.weightedQuantilesBatch = void 0;
var fhs_math_js_1 = require("./fhs-math.cjs");
Object.defineProperty(exports, "weightedQuantilesBatch", { enumerable: true, get: function () { return fhs_math_js_1.weightedQuantilesBatch; } });
Object.defineProperty(exports, "mixSampleWeights", { enumerable: true, get: function () { return fhs_math_js_1.mixSampleWeights; } });
var forecast_path_alignment_js_1 = require("./forecast-path-alignment.cjs");
Object.defineProperty(exports, "PATH_FORECAST_P50_TOLERANCE_PCT", { enumerable: true, get: function () { return forecast_path_alignment_js_1.PATH_FORECAST_P50_TOLERANCE_PCT; } });
/** 与 web/forecast-engine.cjs SHRINKAGE_K 对齐（日线短中期） */
exports.FORECAST_ENGINE_SHRINKAGE_K = 24;
/** 与 prob-path-forecast SHRINKAGE_PRIOR_K0 对齐 */
exports.PROB_PATH_SHRINKAGE_K0 = 15;
