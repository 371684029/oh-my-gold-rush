// v3.0 F1c — 日报 prob-path 与 /forecast 5D P50 对齐检测

import type { ProbPathMeta, ProbPathQuantilePoint } from './prob-path-types.js';

export const PATH_FORECAST_P50_TOLERANCE_PCT = 0.3;

export function probPathEndP50(meta: ProbPathMeta, horizonDays: 5 | 20): number | null {
  const key = String(horizonDays) as '5' | '20';
  const hz = meta.horizons?.[key];
  if (!hz?.points?.length) return null;
  const pt = hz.points.find((p: ProbPathQuantilePoint) => p.h === horizonDays) ?? hz.points[hz.points.length - 1];
  const v = pt?.p50;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

export function comparePathForecastP50(
  pathP50: number | null | undefined,
  forecastP50: number | null | undefined,
  tolerancePct = PATH_FORECAST_P50_TOLERANCE_PCT,
): { mismatch: boolean; deltaPct: number | null } {
  if (pathP50 == null || forecastP50 == null) {
    return { mismatch: false, deltaPct: null };
  }
  const deltaPct = Math.round((pathP50 - forecastP50) * 1000) / 1000;
  const mismatch = Math.abs(deltaPct) > tolerancePct;
  return { mismatch, deltaPct };
}