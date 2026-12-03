// GoldRush v2.8 — V28-03 失准漂移监控与多渠道告警纯函数（零 DB/网络依赖，TS 单源自动同步至 web/calibration-drift.cjs）
//
// 监测两条严格可验证红线（均仅读取已走完的实盘观测）：
//   1. 近 30 交易日内 5 日或 20 日 P10–P90 区间覆盖率 < 65%（有效样本 >= 10）；
//   2. 最近已验证样本中出现连续 >= 4 次方向误判（剔除持平死区）。
// 任一命中即输出结构化漂移级别（watch / alert）、触发明细、网页降级条文案与 Webhook 告警行。

export interface DriftForecastSample {
  date?: string;
  p10: number;
  p50: number;
  p90: number;
  actualPct: number;
}

export interface DriftReportSample {
  date?: string;
  /** 方向是否命中（true=命中，false=误判，null=中性或持平死区跳过） */
  hit: boolean | null;
}

export interface CalibrationDriftInput {
  /** 按时间升序排列的 5 日预测已实现样本 */
  samples5d?: DriftForecastSample[];
  /** 按时间升序排列的 20 日预测已实现样本 */
  samples20d?: DriftForecastSample[];
  /** 可选：CLI 分析报告 5 日方向命中序列（按时间升序） */
  reportSamples?: DriftReportSample[];
  /** 覆盖率统计窗口长度（默认取最近 30 条观测） */
  windowSize?: number;
  /** 覆盖率触发警戒阈值（默认 65%） */
  minCoveragePct?: number;
  /** 覆盖率评估最小样本门槛（默认 10） */
  minCoverageSamples?: number;
  /** 连续方向误判告警阈值（默认 4 次） */
  consecMissThreshold?: number;
}

export interface CalibrationDriftResult {
  level: 'healthy' | 'watch' | 'alert';
  triggered: boolean;
  windowSize: number;
  coverage5d30d: number | null;
  sampleCount5d30d: number;
  coverage20d30d: number | null;
  sampleCount20d30d: number;
  consecMiss5d: number;
  consecMiss20d: number;
  consecMissReport: number;
  triggers: string[];
  bannerTitle: string;
  bannerDetail: string;
  advice: string;
  webhookLines: string[];
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

/** 计算最近窗口的 P10–P90 实盘覆盖率（%） */
function calcWindowCoverage(samples: DriftForecastSample[], windowSize: number): { cov: number | null; count: number } {
  const valid = (samples || []).filter(
    s => Number.isFinite(s.actualPct) && Number.isFinite(s.p10) && Number.isFinite(s.p90),
  );
  if (valid.length === 0) return { cov: null, count: 0 };
  const slice = valid.slice(-windowSize);
  let hits = 0;
  for (const s of slice) {
    if (s.actualPct >= s.p10 && s.actualPct <= s.p90) hits++;
  }
  return { cov: round1((hits / slice.length) * 100), count: slice.length };
}

/** 计算末尾连续方向误判次数（剔除低信噪比中性预测与实盘持平死区） */
function calcTrailingConsecMissForecast(samples: DriftForecastSample[]): number {
  const valid = (samples || []).filter(
    s => Number.isFinite(s.actualPct) && Number.isFinite(s.p50),
  );
  let streak = 0;
  for (let i = valid.length - 1; i >= 0; i--) {
    const s = valid[i]!;
    const bandWidth = (Number.isFinite(s.p10) && Number.isFinite(s.p90)) ? Math.max(0, s.p90 - s.p10) : 0;
    const snrDeadzone = Math.max(0.20, 0.12 * bandWidth);
    // 持平死区或低 SNR 震荡预测跳过，避免把 50/50 噪音算成单边误判
    if (Math.abs(s.actualPct) < 0.35 || Math.abs(s.p50) < snrDeadzone) continue;
    const hit = (s.p50 > 0 && s.actualPct > 0) || (s.p50 < 0 && s.actualPct < 0);
    if (hit) break;
    streak++;
  }
  return streak;
}

/** 计算分析报告序列末尾连续方向误判次数 */
function calcTrailingConsecMissReport(samples: DriftReportSample[]): number {
  const valid = (samples || []).filter(s => typeof s.hit === 'boolean');
  let streak = 0;
  for (let i = valid.length - 1; i >= 0; i--) {
    if (valid[i]!.hit === true) break;
    streak++;
  }
  return streak;
}

export function evaluateCalibrationDrift(input: CalibrationDriftInput = {}): CalibrationDriftResult {
  const windowSize = input.windowSize ?? 30;
  const minCoveragePct = input.minCoveragePct ?? 65;
  const minCoverageSamples = input.minCoverageSamples ?? 10;
  const consecMissThreshold = input.consecMissThreshold ?? 4;

  const cov5 = calcWindowCoverage(input.samples5d || [], windowSize);
  const cov20 = calcWindowCoverage(input.samples20d || [], windowSize);
  const consecMiss5d = calcTrailingConsecMissForecast(input.samples5d || []);
  const consecMiss20d = calcTrailingConsecMissForecast(input.samples20d || []);
  const consecMissReport = calcTrailingConsecMissReport(input.reportSamples || []);

  const triggers: string[] = [];
  let severeCount = 0;

  if (cov5.count >= minCoverageSamples && cov5.cov != null && cov5.cov < minCoveragePct) {
    triggers.push(`5日预测近 ${cov5.count} 组 P10–P90 区间覆盖率降至 ${cov5.cov.toFixed(1)}%（低于 ${minCoveragePct}% 警戒线）`);
    if (cov5.cov < 55) severeCount++;
  }
  if (cov20.count >= minCoverageSamples && cov20.cov != null && cov20.cov < minCoveragePct) {
    triggers.push(`20日预测近 ${cov20.count} 组 P10–P90 区间覆盖率降至 ${cov20.cov.toFixed(1)}%（低于 ${minCoveragePct}% 警戒线）`);
    if (cov20.cov < 55) severeCount++;
  }
  if (consecMiss5d >= consecMissThreshold) {
    triggers.push(`5日走势预测近期连续 ${consecMiss5d} 次方向误判（警戒线 ${consecMissThreshold} 次）`);
    if (consecMiss5d >= consecMissThreshold + 2) severeCount++;
  }
  if (consecMiss20d >= consecMissThreshold) {
    triggers.push(`20日走势预测近期连续 ${consecMiss20d} 次方向误判（警戒线 ${consecMissThreshold} 次）`);
    if (consecMiss20d >= consecMissThreshold + 2) severeCount++;
  }
  if (consecMissReport >= consecMissThreshold) {
    triggers.push(`分析报告近期 5 日方向连续 ${consecMissReport} 次误判（警戒线 ${consecMissThreshold} 次）`);
    if (consecMissReport >= consecMissThreshold + 1) severeCount++;
  }

  const triggered = triggers.length > 0;
  const level: CalibrationDriftResult['level'] = !triggered
    ? 'healthy'
    : (severeCount > 0 || triggers.length >= 2)
      ? 'alert'
      : 'watch';

  const bannerTitle = level === 'alert'
    ? '校准漂移警戒 · 近期预测失准率升高'
    : level === 'watch'
      ? '校准漂移观察 · 近期行情节奏切换较快'
      : '校准状态健康';

  const bannerDetail = triggered
    ? `${triggers.join('；')}。系统已自动加宽波动带并收紧置信度，建议降低单次建仓比例、改以小额分批定投观望。`
    : '近 30 交易日区间覆盖率与方向表现处于健康范围，自动纠偏运行平稳。';

  const advice = triggered
    ? '建议今日暂不重仓追单，单次投入控制在原计划的一半以内，并结合周末复盘（goldrush reflect）核查错因。'
    : '按常规纪律与当日仓位建议执行即可。';

  const webhookLines = triggered
    ? [
        `校准漂移告警 [${level === 'alert' ? '高警戒' : '观察态'}]`,
        ...triggers.map(t => `- ${t}`),
        `- 建议：${advice}`,
      ]
    : [];

  return {
    level,
    triggered,
    windowSize,
    coverage5d30d: cov5.cov,
    sampleCount5d30d: cov5.count,
    coverage20d30d: cov20.cov,
    sampleCount20d30d: cov20.count,
    consecMiss5d,
    consecMiss20d,
    consecMissReport,
    triggers,
    bannerTitle,
    bannerDetail,
    advice,
    webhookLines,
  };
}
