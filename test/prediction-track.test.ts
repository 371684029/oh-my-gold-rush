import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  formatPredictionTrackMarkdown,
  savePredictionTrackJson,
  type PredictionTrackStats,
} from '../src/utils/prediction-track';

function sampleStats(): PredictionTrackStats {
  return {
    asOf: '2026-07-16',
    windowDays: 90,
    sampleEligible: 12,
    llm: { hits: 7, total: 10, hitRate: 70, ciLow: 39.7, ciHigh: 89.2, significant: true, beatsBaseline: false },
    quant: { hits: 4, total: 6, hitRate: 66.7, ciLow: 30, ciHigh: 90.3, significant: false, beatsBaseline: false },
    midTerm: { hits: 0, total: 0, hitRate: null, ciLow: null, ciHigh: null, significant: false, beatsBaseline: false },
    midTermHorizonDays: 20,
    baselineUpRate: 55,
    baselineN: 20,
    highScoreUpRate: 62.5,
    highScoreN: 8,
    lowScoreUpRate: 40,
    lowScoreN: 5,
    conflictDays: 2,
    conflictFollowQuantHits: 1,
    conflictFollowLlmHits: 0,
    buckets: [
      { range: '50-60', sample: 4, upRate: 50, avgReturn: 0.3 },
      { range: '60-70', sample: 5, upRate: 60, avgReturn: 0.8 },
    ],
    recent: [
      {
        date: '2026-07-10',
        llmScore: 64,
        quantScore: 58,
        direction: 'bullish',
        pred: 'up',
        actual5dPct: 1.2,
        hit: true,
        status: 'hit',
        alignPct: 1.2,
        bucketAvgReturn: 0.8,
        vsBucketPct: 0.4,
        quantPred: 'up',
        quantHit: true,
        quantStatus: 'hit',
      },
      {
        date: '2026-07-15',
        llmScore: 52,
        quantScore: null,
        direction: 'neutral',
        pred: 'flat',
        actual5dPct: null,
        hit: null,
        status: 'pending',
        alignPct: null,
        bucketAvgReturn: null,
        vsBucketPct: null,
        quantPred: null,
        quantHit: null,
        quantStatus: null,
      },
    ],
    summary: 'LLM 方向命中 70% · 量化命中 67%',
  };
}

describe('prediction-track formatters', () => {
  it('Markdown 含关键统计表', () => {
    const md = formatPredictionTrackMarkdown(sampleStats());
    expect(md).toContain('## 📊 历史预测对错');
    expect(md).toContain('LLM 方向命中');
    expect(md).toContain('**70%**');
    expect(md).toContain('高分段');
    expect(md).toContain('最近预测明细');
    expect(md).toContain('2026-07-10');
    expect(md).toContain('✅');
    expect(md).toContain('顺/逆预测');
  });

  it('命中率带置信区间，并说明是否跑赢基准', () => {
    const md = formatPredictionTrackMarkdown(sampleStats());
    expect(md).toContain('95%CI 39.7–89.2%');
    expect(md).toContain('未显著跑赢基准');
  });

  it('展示「永远看涨」基准供对照', () => {
    const md = formatPredictionTrackMarkdown(sampleStats());
    expect(md).toContain('永远看涨基准');
    expect(md).toContain('**55%**');
  });

  it('样本不足的统计明确标注不具统计意义', () => {
    const md = formatPredictionTrackMarkdown(sampleStats());
    expect(md).toContain('样本不足');
  });

  it('中期 20 日命中单独成行', () => {
    const withMid = sampleStats();
    withMid.midTerm = {
      hits: 6, total: 10, hitRate: 60, ciLow: 31.3, ciHigh: 83.2,
      significant: true, beatsBaseline: false,
    };
    const md = formatPredictionTrackMarkdown(withMid);
    expect(md).toContain('中期(20日)命中');
    expect(md).toContain('**60%**');
  });
});

describe('savePredictionTrackJson', () => {
  it('第二参数即 docs 目录，直接写入其中而非再嵌套一层 docs', () => {
    const tmpDocs = fs.mkdtempSync(path.join(os.tmpdir(), 'goldrush-docs-'));
    try {
      const out = savePredictionTrackJson(sampleStats(), tmpDocs);
      expect(out).toBe(path.join(tmpDocs, 'goldrush-stats-latest.json'));
      expect(fs.existsSync(out)).toBe(true);
      // 回归：曾把 docs 目录当 projectRoot 传入，写出 <docs>/docs/goldrush-stats-latest.json
      expect(fs.existsSync(path.join(tmpDocs, 'docs'))).toBe(false);
      const parsed = JSON.parse(fs.readFileSync(out, 'utf-8')) as PredictionTrackStats;
      expect(parsed.llm.hitRate).toBe(70);
    } finally {
      fs.rmSync(tmpDocs, { recursive: true, force: true });
    }
  });
});
