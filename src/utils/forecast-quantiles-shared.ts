// v3.0 F1a — 概率路径与 /forecast 共用的分位/FHS 契约（TS 侧单一出口）

export { weightedQuantilesBatch, mixSampleWeights } from './fhs-math.js';
export { PATH_FORECAST_P50_TOLERANCE_PCT } from './forecast-path-alignment.js';

/** 与 web/forecast-engine.cjs SHRINKAGE_K 对齐（日线短中期） */
export const FORECAST_ENGINE_SHRINKAGE_K = 24;
/** 与 prob-path-forecast SHRINKAGE_PRIOR_K0 对齐 */
export const PROB_PATH_SHRINKAGE_K0 = 15;