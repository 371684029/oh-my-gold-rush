// GoldRush v2.7 — 非金融专业也能秒懂的「折线图白话解读」生成器（纯函数，零 DB/网络依赖）
//
// 把折线图背后的 P50 / P25–P75 / P10–P90 / TIPS / DXY / FHS / 55年购买力锚 / 自动纠偏，
// 全部翻译成普通投资者一看就懂的生活化因果语言 + 「假如投入 1 万元」直观体感测算。

export interface PlainDriverItem {
  title: string;
  plainText: string;
}

export interface PlainForecastExplanation {
  /** 一句话先说结论（无黑话） */
  headline: string;
  /** 3 步看懂折线图上的线和阴影 */
  chartGuide: Array<{ visual: string; meaning: string }>;
  /** 支撑/推高金价的原因（白话） */
  bullishDrivers: PlainDriverItem[];
  /** 压制/拖累金价的风险（白话） */
  bearishRisks: PlainDriverItem[];
  /** 假如投入 1 万元买黄金的直观测算 */
  walletExample: {
    title: string;
    expectedText: string;
    rangeText: string;
    drawdownText: string;
  };
  /** 宏观张力提示：当高通胀与高实际利率/强美元并存时，拆解短期抽水压制 vs 长期抗通胀托底 */
  macroTensionNote?: string | null;
  /** 自动纠偏说明（观测历史误差后做了什么调整） */
  autoCalNote: string;
  /** 什么时候这张预测图会作废 */
  watchSignals: string[];
}

export interface PlainExplainInput {
  horizonKey: string; // '5' | '20' | '60' | '1y' | '2y' | '5y'
  isLongTerm: boolean;
  spotUsd: number;
  spotCny: number;
  endP50Pct: number;
  endP25Pct: number;
  endP75Pct: number;
  endP10Pct: number;
  endP90Pct: number;
  endP50Usd: number;
  endP50Cny: number;
  upEndProb: number;
  maxDdP50: number;
  maxDdP90: number;
  /** 可选：当前核心宏观/技术读数，用于生成真实因果白话 */
  tips?: number | null;
  dxy?: number | null;
  ma20Dev?: number | null;
  rsi?: number | null;
  volPct?: number | null;
  cpiYoY?: number | null;
  realGoldPct?: number | null;
  flowScore?: number | null;
  cftcPercentile?: number | null;
  analogCount?: number;
  topAnalogDate?: string | null;
  topAnalogRetPct?: number | null;
  /** 可选：在线自动纠偏结果 */
  autoCalPlainSummary?: string | null;
  /** 可选：八维新闻防钓鱼警示 */
  baitAlert?: string | null;
}

function round(v: number, digits = 1): number {
  const m = Math.pow(10, digits);
  return Math.round(v * m) / m;
}

function fmtSignedPct(v: number): string {
  const n = round(v, 1);
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function fmtMoney(n: number): string {
  return `¥${Math.round(n).toLocaleString('en-US')}`;
}

function horizonNameZh(key: string): string {
  switch (key) {
    case '5': return '未来 5 个交易日（约 1 周）';
    case '20': return '未来 20 个交易日（约 1 个月）';
    case '60': return '未来 60 个交易日（约 1 个季度）';
    case '1y': return '未来 1 年';
    case '2y': return '未来 2 年';
    case '5y': return '未来 5 年';
    default: return `未来 ${key} 期`;
  }
}

function describeTrendPlain(p50: number, isLongTerm: boolean): string {
  if (isLongTerm) {
    if (p50 >= 12) return '大概率震荡走高';
    if (p50 >= 4) return '大概率温和偏涨';
    if (p50 <= -8) return '偏弱承压、消化涨幅';
    if (p50 <= -3) return '略偏弱势震荡';
    return '横盘拉锯为主';
  }
  if (p50 >= 2.0) return '短线偏强上行';
  if (p50 >= 0.5) return '震荡略偏涨';
  if (p50 <= -2.0) return '短线承压偏跌';
  if (p50 <= -0.5) return '震荡略偏弱';
  return '上下拉锯、方向不明';
}

/**
 * 为指定周期的走势预测图生成普通人一看就懂的白话因果解读。
 */
export function buildPlainForecastExplanation(input: PlainExplainInput): PlainForecastExplanation {
  const hLabel = horizonNameZh(input.horizonKey);
  const trendPhrase = describeTrendPlain(input.endP50Pct, input.isLongTerm);
  const probText = `${Math.round(input.upEndProb)}%`;
  const priceText = `约 $${Math.round(input.endP50Usd)}/盎司（折合国内约 ¥${round(input.endP50Cny, 1)}/克）`;

  const basisPhrase = input.isLongTerm
    ? '这套走势不是靠猜，而是对比了过去 26 年（外加 1971 年以来 55 年抗通胀规律）里宏观环境最像今天的时期后推算出来的。'
    : '这套走势不是拍脑袋猜的，而是把今天和过去 5 年真实行情逐日比对，找出最像今天的日子看它们后来怎么走，再按最近金价的晃动幅度缩放得出的。';

  const headline = `${hLabel}金价${trendPhrase}，最可能落点在 ${priceText}（${fmtSignedPct(input.endP50Pct)}），到期上涨概率约 ${probText}。${basisPhrase}`;

  const chartGuide = [
    {
      visual: '黑色实线（左侧）',
      meaning: '过去已经发生过的真实金价走势，用来对照今天处在什么位置。',
    },
    {
      visual: '金色粗线（右侧中间）',
      meaning: '最可能走出的中间路线（统计学里叫 P50 中位数：历史上有一半情况比它高，一半比它低）。',
    },
    {
      visual: '深 / 浅金色阴影带',
      meaning: '未来最可能出现的价格范围：深色带罩住一半常见情况，浅色带罩住 80% 的较大波动。带子越宽，说明最近金价晃得越剧烈、不确定性越大。',
    },
  ];

  const bullishDrivers: PlainDriverItem[] = [];
  const bearishRisks: PlainDriverItem[] = [];

  // 1) 实际利率（最核心、用“存银行/买国债吃利息”翻译）
  if (input.tips != null && Number.isFinite(input.tips)) {
    if (input.tips >= 2.0) {
      bearishRisks.push({
        title: `国债真实利息偏高（${round(input.tips, 2)}%）`,
        plainText: '买黄金本身不发利息；现在买美国抗通胀国债扣除物价后还能拿较高利息，会分流一部分想买黄金的钱，就像在金价上方压着一块天花板。',
      });
    } else if (input.tips <= 1.2) {
      bullishDrivers.push({
        title: `国债真实利息偏低（${round(input.tips, 2)}%）`,
        plainText: '存债吃利息的吸引力不大，持有黄金的“机会成本”很低，历史上低真实利率环境对金价非常友好。',
      });
    }
  }

  // 2) 美元强弱
  if (input.dxy != null && Number.isFinite(input.dxy)) {
    if (input.dxy >= 104.5) {
      bearishRisks.push({
        title: `美元偏强（美元指数 ${round(input.dxy, 1)}）`,
        plainText: '国际金价用美元标价，美元变贵时，其他国家买家换算成本币后觉得黄金更贵，容易压制短期买盘。',
      });
    } else if (input.dxy <= 100) {
      bullishDrivers.push({
        title: `美元偏弱（美元指数 ${round(input.dxy, 1)}）`,
        plainText: '美元走软会让非美地区买黄金更便宜，通常顺风推高国际金价。',
      });
    }
  }

  // 3) 短中期技术超跌/超涨 + 资金
  if (!input.isLongTerm) {
    if (input.ma20Dev != null && Number.isFinite(input.ma20Dev)) {
      if (input.ma20Dev <= -2.0) {
        bullishDrivers.push({
          title: `短期跌得有点急（低于近20天均价 ${Math.abs(round(input.ma20Dev, 1))}%）`,
          plainText: '金价刚经历一波急跌，离近期平均价拉开了一定距离，就像被压下去的弹簧，历史上这种位置常出现逢低买盘带动反弹。',
        });
      } else if (input.ma20Dev >= 3.5) {
        bearishRisks.push({
          title: `短期涨得偏急（高于近20天均价 ${round(input.ma20Dev, 1)}%）`,
          plainText: '短线冲得太快容易吸引获利盘落袋为安，追高容易买在短期小高点。',
        });
      }
    }

    if (input.volPct != null && Number.isFinite(input.volPct) && input.volPct >= 1.5) {
      bearishRisks.push({
        title: `最近金价晃动非常剧烈（日均波动 ${round(input.volPct, 2)}%）`,
        plainText: '平时黄金一天波动不到 1%，现在明显放大，所以图上的阴影带画得特别宽——说明短期上蹿下跳都很常见，不适合重仓一把梭哈。',
      });
    }

    if (input.flowScore != null && Number.isFinite(input.flowScore)) {
      if (input.flowScore >= 58) {
        bullishDrivers.push({
          title: '机构与黄金 ETF 资金偏流入',
          plainText: '全球大型黄金基金和期货资金近期偏净买入，真金白银在给金价托底。',
        });
      } else if (input.flowScore <= 44) {
        bearishRisks.push({
          title: '机构与黄金 ETF 资金近期偏谨慎',
          plainText: '海外大资金最近有减仓或观望迹象，短线缺少合力拉升的“大金主”。',
        });
      }
    }

    if (input.baitAlert) {
      bearishRisks.push({
        title: '警惕消息面“虚晃一枪”',
        plainText: '最近市场传闻与真实金价/利率走势出现背离，系统已自动降低消息面权重，防止被标题党带偏节奏。',
      });
    }
  } else {
    // 长期专属白话原因（通胀购买力 + 估值位置 + 央行/长期配置）
    bullishDrivers.push({
      title: '长期抗通胀与货币购买力托底（1971–2026）',
      plainText: '把时间拉长到 1～5 年，纸币购买力会随物价慢慢缩水。过去 55 年黄金长期平均每年能跑赢物价约 2%，加上当前通胀水平，长期大趋势仍是温和向上。',
    });

    if (input.cpiYoY != null && Number.isFinite(input.cpiYoY) && input.cpiYoY >= 2.8) {
      bullishDrivers.push({
        title: `物价通胀仍有黏性（美国 CPI 约 ${round(input.cpiYoY, 1)}%）：短期抽水、长期托底`,
        plainText: '物价偏高其实是把双刃剑：短期会迫使美联储推迟降息甚至维持高利率、推高美元和美债利息，对金价形成“抽水”压制（见右侧风险）；但拉长到 1～5 年，通胀持续稀释纸币购买力，央行与长期资金仍会配置黄金保值。真正决定方向的是“名义利率 − 通胀”后的真实利率。',
      });
    }

    if (input.realGoldPct != null && Number.isFinite(input.realGoldPct) && input.realGoldPct >= 80) {
      bearishRisks.push({
        title: `历史估值已处在偏贵区间（高于过去 ${Math.round(input.realGoldPct)}% 的月份）`,
        plainText: '扣除通胀后，今天的金价已经比历史上绝大多数年份都贵。长线虽然还能缓慢创新高，但中途出现 10%～20% 的阶段性回调非常正常，不宜一次性高位满仓。',
      });
    }
  }

  // 4) 历史相似行情支撑/警示
  if (input.topAnalogDate && input.topAnalogRetPct != null && Number.isFinite(input.topAnalogRetPct)) {
    const sampleCard: PlainDriverItem = {
      title: `翻查历史“最像今天”的行情（例如 ${input.topAnalogDate}）`,
      plainText: `历史上跟今天环境最接近的时期，随后同等时间走出了 ${fmtSignedPct(input.topAnalogRetPct)}；综合几十上百个相似历史片段后，形成了你看到的这条预测线。`,
    };
    if (input.topAnalogRetPct >= 0) bullishDrivers.push(sampleCard);
    else bearishRisks.push(sampleCard);
  }

  // 保底确保两侧各有至少 1 条清晰说明，避免页面出现空白列
  if (bullishDrivers.length === 0) {
    bullishDrivers.push({
      title: '黄金的长期避险与分散风险属性',
      plainText: '当股市大跌或国际局势紧张时，资金往往会回流黄金，这给金价提供了一定的底部支撑。',
    });
  }
  if (bearishRisks.length === 0) {
    bearishRisks.push({
      title: '市场情绪反复与获利回吐风险',
      plainText: '哪怕大方向看涨，金价也很少直线上升，中间随时可能因为美联储讲话或数据意外出现急跌洗盘。',
    });
  }

  // 5) 假如投 1 万元的体感测算
  const principal = 10000;
  const expVal = principal * (1 + input.endP50Pct / 100);
  const lo25 = principal * (1 + input.endP25Pct / 100);
  const hi75 = principal * (1 + input.endP75Pct / 100);
  const ddMidYuan = Math.abs(Math.round(principal * (input.maxDdP50 / 100)));
  const ddBadYuan = Math.abs(Math.round(principal * (input.maxDdP90 / 100)));

  const walletExample = {
    title: `换算成大白话：假如现在拿 1 万元买黄金，${hLabel}大概会怎样？`,
    expectedText: `按最可能走势（金色粗线），期末大约变成 ${fmtMoney(expVal)}（${input.endP50Pct >= 0 ? '赚' : '亏'}约 ${fmtMoney(Math.abs(expVal - principal))}）。`,
    rangeText: `最常见的波动结果（深色带）大约落在 ${fmtMoney(lo25)} ～ ${fmtMoney(hi75)} 之间。`,
    drawdownText: `但注意中途颠簸：过程中账户很可能一度浮亏约 ${fmtMoney(ddMidYuan)}，遇到极端行情可能短暂浮亏 ${fmtMoney(ddBadYuan)}，能承受这个晃动再考虑分批买。`,
  };

  const autoCalNote = input.autoCalPlainSummary
    || (input.isLongTerm
      ? '长期预测采用 1971–2026 年 55 年跨牛熊先验锚自动防过热纠偏，避免把最近几年大牛市误当成未来每年都能复刻。'
      : '系统会持续跟踪每一次历史预测与真实金价的误差，一旦发现区间太窄或系统性偏乐观/偏悲观，将自动纠偏。');

  const watchSignals = input.isLongTerm
    ? [
        '美联储政策大转向：如果美国通胀再次失控迫使重新加息，或者经济深度衰退触发大幅降息，长期斜率会明显改写。',
        '全球央行购金节奏变化：若各国央行停止增持或转为抛售，黄金的长期估值中枢需要下移重新计算。',
      ]
    : [
        '美国重要数据超预期（CPI 通胀、非农就业、美联储议息）导致美债利率单周大涨/大跌时，短线预测线会迅速重算。',
        '突发重大地缘冲突或金融黑天鹅事件会直接突破历史常规波动带，此时应以风控减仓或定投为主，不盲目追涨杀跌。',
      ];

  // v3.1 X2: 当高 CPI 与高实际利率/强美元同屏出现时，给出直观的“通胀双刃剑”拆解条
  let macroTensionNote: string | null = null;
  const highCpi = input.cpiYoY != null && Number.isFinite(input.cpiYoY) && input.cpiYoY >= 2.8;
  const highTips = input.tips != null && Number.isFinite(input.tips) && input.tips >= 2.0;
  const strongDxy = input.dxy != null && Number.isFinite(input.dxy) && input.dxy >= 104.5;
  if (highCpi && (highTips || strongDxy)) {
    const pressureBits: string[] = [];
    if (highTips) pressureBits.push(`国债真实利率 ${round(input.tips!, 2)}%`);
    if (strongDxy) pressureBits.push(`美元指数 ${round(input.dxy!, 1)}`);
    macroTensionNote = `怎么理解“通胀偏高（CPI ${round(input.cpiYoY!, 1)}%）”同时伴随“${pressureBits.join('、')}”？短期看，物价降不下去会迫使美联储维持高利率、造成美元抽水，所以右侧会压制短线金价；但拉长到 1～5 年，高物价不断侵蚀纸币购买力，只要美联储最终扛不住经济压力转入降息周期，真实利率回落就会释放黄金的长期抗通胀托底效应。`;
  }

  return {
    headline,
    chartGuide,
    bullishDrivers: bullishDrivers.slice(0, 3),
    bearishRisks: bearishRisks.slice(0, 3),
    macroTensionNote,
    walletExample,
    autoCalNote,
    watchSignals,
  };
}
