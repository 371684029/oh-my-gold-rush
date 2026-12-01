// GoldRush v2.8 — V28-05 日报「30 秒小白读懂版」确定性零幻觉翻译器（TS 单源自动同步至 web/report-plain-digest.cjs）
//
// 直接消费日报机器契约（*.meta.json 或安全正则解析结果）+ 最新实盘命中统计 + 失准漂移状态，
// 零 LLM 开销、100% 与官方统一操作建议口径一致，生成：
//   1. 首页日报卡片一句话白话摘要（oneLineSummary）
//   2. 文章页默认展开的四问白话卡（现在贵不贵 / 今天能不能买 / 建议买多少成 / 近期系统准不准）

export interface ReportPlainDigestInput {
  score: number | null;
  quantScore?: number | null;
  dualConflict?: boolean;
  gateLevel?: 'green' | 'yellow' | 'red' | string | null;
  /** 建议相对计划仓百分比（0-100） */
  posPct?: number | null;
  posMaxPct?: number | null;
  posMode?: string | null;
  /** 可选：伦敦金现货美元/盎司 */
  londonUsd?: number | null;
  /** 可选：估值/历史分位（0-100）或偏离 MA20 百分比 */
  valuationPct?: number | null;
  ma20DiffPct?: number | null;
  /** 可选：来自官方统一建议的一句话操作文案 */
  actionHint?: string | null;
  /** 可选：全站最新 5 日实盘统计 */
  trackStats?: {
    llmHitPct?: number | null;
    llmSamples?: number | null;
    quantHitPct?: number | null;
    quantSamples?: number | null;
  } | null;
  /** 可选：当前实时校准漂移状态 */
  driftLevel?: 'healthy' | 'watch' | 'alert' | string | null;
  driftSummary?: string | null;
}

export interface PlainDigestQuestion {
  key: 'valuation' | 'action' | 'position' | 'reliability';
  question: string;
  verdict: string;
  detail: string;
  tone: 'positive' | 'neutral' | 'caution' | 'danger';
}

export interface ReportPlainDigest {
  oneLineSummary: string;
  fourQuestions: [
    PlainDigestQuestion,
    PlainDigestQuestion,
    PlainDigestQuestion,
    PlainDigestQuestion,
  ];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function buildReportPlainDigest(input: ReportPlainDigestInput): ReportPlainDigest {
  const score = typeof input.score === 'number' && Number.isFinite(input.score) ? input.score : null;
  const quantScore = typeof input.quantScore === 'number' && Number.isFinite(input.quantScore) ? input.quantScore : null;
  const gate = (input.gateLevel || 'green').toLowerCase();
  const conflict = Boolean(input.dualConflict);
  const posPct = typeof input.posPct === 'number' && Number.isFinite(input.posPct)
    ? clamp(Math.round(input.posPct), 0, 100)
    : null;
  const driftLevel = (input.driftLevel || 'healthy').toLowerCase();

  // 1) 现在贵不贵
  let valVerdict = '处于合理震荡区间';
  let valDetail = '当前金价相对近期均线没有极端泡沫，也没有跌出历史大坑，按正常节奏应对即可。';
  let valTone: PlainDigestQuestion['tone'] = 'neutral';

  const valPct = typeof input.valuationPct === 'number' && Number.isFinite(input.valuationPct)
    ? input.valuationPct : null;
  const ma20Diff = typeof input.ma20DiffPct === 'number' && Number.isFinite(input.ma20DiffPct)
    ? input.ma20DiffPct : null;
  const london = typeof input.londonUsd === 'number' && Number.isFinite(input.londonUsd)
    ? input.londonUsd : null;

  if (valPct != null) {
    if (valPct >= 85) {
      valVerdict = '偏贵 · 防高位追涨';
      valDetail = `金价处于近一年约 ${Math.round(valPct)}% 高位分位${london ? `（伦敦金约 $${london.toFixed(0)}）` : ''}，性价比一般，不适合一次性重仓追高。`;
      valTone = 'caution';
    } else if (valPct <= 25) {
      valVerdict = '相对便宜 · 性价比偏高';
      valDetail = `金价处于近一年约 ${Math.round(valPct)}% 较低分位${london ? `（伦敦金约 $${london.toFixed(0)}）` : ''}，中长期分批买入的安全边际较厚。`;
      valTone = 'positive';
    } else {
      valVerdict = '价格适中 · 处于合理区间';
      valDetail = `金价位于近一年约 ${Math.round(valPct)}% 分位${london ? `（伦敦金约 $${london.toFixed(0)}）` : ''}，估值不极端，适合按计划节奏操作。`;
      valTone = 'neutral';
    }
  } else if (ma20Diff != null) {
    if (ma20Diff >= 4.5) {
      valVerdict = '短期偏贵 · 涨得偏快';
      valDetail = `现货金价高出 20 日均线约 +${ma20Diff.toFixed(1)}%，短期拉升偏陡，谨防回调震荡。`;
      valTone = 'caution';
    } else if (ma20Diff <= -4.5) {
      valVerdict = '短期回调较深 · 偏便宜';
      valDetail = `现货金价低于 20 日均线约 ${ma20Diff.toFixed(1)}%，短线超卖明显，可分批关注。`;
      valTone = 'positive';
    } else if (london != null) {
      valDetail = `伦敦金约 $${london.toFixed(0)}/盎司，贴近 20 日均线（${ma20Diff >= 0 ? '+' : ''}${ma20Diff.toFixed(1)}%），价格未出现极端偏离。`;
    }
  } else if (london != null) {
    if (london >= 4200) {
      valVerdict = '历史高位区 · 慎防追高';
      valDetail = `当前伦敦金约 $${london.toFixed(0)}/盎司，处于历史高价区间，更适合分批定投而不是一把梭哈。`;
      valTone = 'caution';
    } else {
      valVerdict = '价格平稳 · 按节奏配置';
      valDetail = `当前伦敦金约 $${london.toFixed(0)}/盎司，重点看下面仓位和买卖节奏，不要凭感觉追涨杀跌。`;
    }
  }

  // 2) 今天能不能买（与门禁 / 双打分冲突 / 综合分 100% 对齐）
  let actVerdict = '观望为主 · 按原计划定投';
  let actDetail = '多空力量比较均衡，手里有仓位就拿着，没买也不用急着今天一次进场。';
  let actTone: PlainDigestQuestion['tone'] = 'neutral';
  let shortActTag = '观望定投';

  if (gate === 'red') {
    actVerdict = '今天暂停操作 · 数据异常保护';
    actDetail = '今天行情或校验数据未通过质量红线，系统主动关闭买卖结论，等数据恢复正常再行动。';
    actTone = 'danger';
    shortActTag = '暂停操作（数据保护）';
  } else if (conflict) {
    actVerdict = '小额分批定投 · 不重仓押方向';
    actDetail = `AI 综合分（${score ?? '--'}）与纯数据量化分（${quantScore ?? '--'}）意见打架，说明市场方向还不统一，只宜小额分批定投、严控仓位。`;
    actTone = 'caution';
    shortActTag = '双体系分歧，宜小额定投';
  } else if (score != null && score >= 62) {
    actVerdict = '可以分批买入 · 顺势偏多';
    actDetail = `当日综合评分为 ${score}/100${quantScore != null ? `（量化分 ${quantScore} 同向印证）` : ''}，趋势与基本面偏友好，可分 2–3 批逢回调建仓。`;
    actTone = 'positive';
    shortActTag = '可分批逢回调买入';
  } else if (score != null && score <= 38) {
    actVerdict = '今天暂不追买 · 偏谨慎防守';
    actDetail = `当日综合评分仅 ${score}/100，短期下行或震荡压力偏大，建议先管住手，等企稳信号再买。`;
    actTone = 'caution';
    shortActTag = '偏谨慎，暂不追买';
  } else if (score != null && score >= 55) {
    actVerdict = '温和偏多 · 适合定投加一点';
    actDetail = `综合评分 ${score}/100 略偏积极，适合维持常规黄金定投，回调时可小幅加仓，不必追高。`;
    actTone = 'positive';
    shortActTag = '温和偏多，可按计划定投';
  } else if (score != null && score <= 45) {
    actVerdict = '略偏防守 · 轻仓观望为主';
    actDetail = `综合评分 ${score}/100 略偏弱，已有持仓保持轻仓耐心观察，新资金先分批放慢节奏。`;
    actTone = 'caution';
    shortActTag = '略偏弱，轻仓观望';
  }

  // 如果存在外部漂移警戒且未触红门禁，温和补一句风控提醒
  if (gate !== 'red' && (driftLevel === 'alert' || driftLevel === 'watch')) {
    actDetail += '（注：系统近期触发校准漂移预警，建议把单次买入金额减半）';
  }

  // 3) 建议买多少成（折算 1 万元计划资金）
  let posVerdict = '建议轻仓分批（约 3–5 成）';
  let posDetail = '假如你原本计划拿 10,000 元买黄金，建议先只投入 3,000–5,000 元，剩下留着应对回调。';
  let posTone: PlainDigestQuestion['tone'] = 'neutral';
  let shortPosTag = '按轻仓分批';

  if (posPct != null) {
    const cheng = Math.round(posPct / 10);
    const rmb = Math.round((posPct / 100) * 10000);
    const chengText = posPct === 0 ? '空仓观望' : `${cheng === 0 ? '不到 1' : cheng} 成仓（${posPct}%）`;
    posVerdict = `建议 ${chengText} · 1万元买 ¥${rmb.toLocaleString('en-US')}`;
    const capNote = typeof input.posMaxPct === 'number' && input.posMaxPct < 100
      ? `（当前风控上限 ${input.posMaxPct}%）`
      : '';
    const modeNote = input.posMode ? `，方式偏向「${input.posMode}」` : '';
    posDetail = `相对你计划配置黄金的总预算：每 10,000 元预算建议配置约 ¥${rmb.toLocaleString('en-US')}${modeNote}${capNote}，绝不加杠杆。`;
    posTone = gate === 'red' ? 'danger' : posPct >= 60 ? 'positive' : posPct <= 35 ? 'caution' : 'neutral';
    shortPosTag = `建议约 ${posPct}% 仓位（1万买¥${rmb.toLocaleString('en-US')}）`;
  } else if (gate === 'red') {
    posVerdict = '维持防守底仓（≤ 3.5 成）';
    posDetail = '数据质量触发红档保护：每 10,000 元黄金预算最多保留 ¥3,500 底仓，暂不新增买入。';
    posTone = 'danger';
    shortPosTag = '防守底仓 ≤35%';
  }

  // 4) 近期系统准不准
  let relVerdict = '校准稳定 · 可作为重要参考';
  let relDetail = '系统每日自动用真实行情对账，目前无明显漂移异常，仍建议结合自身风险承受力分批执行。';
  let relTone: PlainDigestQuestion['tone'] = 'positive';
  let shortRelTag = '系统校准正常';

  const llmHit = input.trackStats?.llmHitPct;
  const llmN = input.trackStats?.llmSamples ?? 0;
  const qHit = input.trackStats?.quantHitPct;
  const qN = input.trackStats?.quantSamples ?? 0;

  if (driftLevel === 'alert' || driftLevel === 'watch') {
    relVerdict = driftLevel === 'alert' ? '近期失准偏高 · 谨慎参考' : '近期节奏有漂移 · 降低依赖';
    relDetail = input.driftSummary
      || '近期市场波动切换较快，模型短期覆盖率或连错次数触发预警，系统已自动加宽波动带，请把仓位减半看待。';
    relTone = driftLevel === 'alert' ? 'danger' : 'caution';
    shortRelTag = '近期触发漂移预警，宜降仓';
  } else if (llmHit != null && llmN >= 8) {
    const qNote = qHit != null && qN >= 8 ? `，量化分 ${qHit.toFixed(0)}%（${qN} 次）` : '';
    if (llmHit >= 60) {
      relVerdict = `近期较稳 · 5日命中 ${llmHit.toFixed(0)}%`;
      relDetail = `最近 ${llmN} 次已走完的 5 日真实行情中，综合判断命中 ${llmHit.toFixed(0)}%${qNote}，整体处于可用区间。`;
      relTone = 'positive';
      shortRelTag = `近${llmN}次5日命中${llmHit.toFixed(0)}%`;
    } else if (llmHit >= 48) {
      relVerdict = `表现一般 · 5日命中 ${llmHit.toFixed(0)}%`;
      relDetail = `最近 ${llmN} 次 5 日实盘命中率约 ${llmHit.toFixed(0)}%${qNote}，胜率刚过半，务必分批定投不要满仓押单边。`;
      relTone = 'neutral';
      shortRelTag = `近${llmN}次命中${llmHit.toFixed(0)}%，宜分批`;
    } else {
      relVerdict = `近期偏弱 · 5日命中 ${llmHit.toFixed(0)}%`;
      relDetail = `最近 ${llmN} 次 5 日实盘命中率偏低（${llmHit.toFixed(0)}%${qNote}），行情震荡打脸偏多，建议轻仓观望。`;
      relTone = 'caution';
      shortRelTag = `近期命中偏低(${llmHit.toFixed(0)}%)`;
    }
  } else if (gate === 'yellow') {
    relVerdict = '部分外部数据滞后 · 温和参考';
    relDetail = '当日有次要外部指标未及时刷新，核心金价可靠但置信度略打折，按常规轻仓节奏参考即可。';
    relTone = 'caution';
    shortRelTag = '部分指标滞后';
  }

  const shortValTag = valVerdict.split('·')[0]!.trim();
  const oneLineSummary = `${shortValTag} · ${shortActTag} · ${shortPosTag} · ${shortRelTag}`;

  return {
    oneLineSummary,
    fourQuestions: [
      { key: 'valuation', question: '现在贵不贵？', verdict: valVerdict, detail: valDetail, tone: valTone },
      { key: 'action', question: '今天能不能买？', verdict: actVerdict, detail: actDetail, tone: actTone },
      { key: 'position', question: '建议买多少成？', verdict: posVerdict, detail: posDetail, tone: posTone },
      { key: 'reliability', question: '近期系统准不准？', verdict: relVerdict, detail: relDetail, tone: relTone },
    ],
  };
}
