import { describe, it, expect } from 'vitest';
import { buildPlainForecastExplanation } from '../src/utils/plain-forecast-explain.js';

describe('plain-forecast-explain — 非金融友好折线图白话解读', () => {
  it('短中期视图生成无黑话结论、三步读图、1万元测算、自动纠偏与失效信号', () => {
    const res = buildPlainForecastExplanation({
      horizonKey: '5',
      isLongTerm: false,
      spotUsd: 3650,
      spotCny: 848,
      endP50Pct: 1.5,
      endP25Pct: -0.8,
      endP75Pct: 3.6,
      endP10Pct: -3.2,
      endP90Pct: 6.1,
      endP50Usd: 3705,
      endP50Cny: 860.7,
      upEndProb: 61.2,
      maxDdP50: -1.8,
      maxDdP90: -4.5,
      tips: 2.15,
      dxy: 105.2,
      ma20Dev: -2.8,
      volPct: 1.75,
      flowScore: 62,
      topAnalogDate: '2025-10-14',
      topAnalogRetPct: 2.9,
      autoCalPlainSummary: '系统自动复盘了最近 20 次实盘，把波动带加宽了 18%。',
    });

    expect(res.headline).toContain('未来 5 个交易日');
    expect(res.headline).toContain('61%');
    expect(res.chartGuide).toHaveLength(3);
    expect(res.bullishDrivers.length).toBeGreaterThanOrEqual(1);
    expect(res.bearishRisks.length).toBeGreaterThanOrEqual(1);
    expect(res.bearishRisks.some(d => d.title.includes('国债真实利息偏高'))).toBe(true);
    expect(res.bullishDrivers.some(d => d.title.includes('短期跌得有点急'))).toBe(true);
    expect(res.walletExample.expectedText).toContain('¥10,150');
    expect(res.walletExample.rangeText).toContain('¥9,920');
    expect(res.walletExample.drawdownText).toContain('¥180');
    expect(res.autoCalNote).toContain('自动复盘');
    expect(res.watchSignals.length).toBeGreaterThanOrEqual(2);
  });

  it('长期视图（1年）包含抗通胀购买力托底与高估值回调提醒', () => {
    const res = buildPlainForecastExplanation({
      horizonKey: '1y',
      isLongTerm: true,
      spotUsd: 3650,
      spotCny: 848,
      endP50Pct: 15.0,
      endP25Pct: 2.0,
      endP75Pct: 28.0,
      endP10Pct: -8.0,
      endP90Pct: 45.0,
      endP50Usd: 4198,
      endP50Cny: 975.2,
      upEndProb: 79.8,
      maxDdP50: -10.7,
      maxDdP90: -18.5,
      tips: 2.05,
      dxy: 101.2,
      cpiYoY: 3.1,
      realGoldPct: 92,
      topAnalogDate: '2011-08',
      topAnalogRetPct: -5.4,
    });

    expect(res.headline).toContain('未来 1 年');
    expect(res.headline).toContain('大概率震荡走高');
    expect(res.bullishDrivers.some(d => d.title.includes('抗通胀'))).toBe(true);
    expect(res.bearishRisks.some(d => d.title.includes('估值已处在偏贵区间'))).toBe(true);
    expect(res.walletExample.expectedText).toContain('¥11,500');
    expect(res.walletExample.drawdownText).toContain('¥1,070');
    expect(res.watchSignals.some(w => w.includes('央行购金'))).toBe(true);
  });
});
