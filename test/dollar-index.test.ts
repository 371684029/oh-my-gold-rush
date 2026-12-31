import { describe, it, expect } from 'vitest';
import {
  isDollarScaleBreak,
  isIceDollarIndex,
  sanitizeIceDollarIndex,
  shouldPreferDollarAnchor,
} from '../src/utils/dollar-index.js';
import { GOLD_ANCHOR_PREFER_PCT, shouldPreferAnchor } from '../src/utils/anchor-prefer.js';

describe('ICE 美元指数量纲', () => {
  it('接受近年 DXY，拒绝宽美元 125', () => {
    expect(isIceDollarIndex(106.96)).toBe(true);
    expect(isIceDollarIndex(104.19)).toBe(true);
    expect(sanitizeIceDollarIndex(125.37)).toBeNull();
    expect(sanitizeIceDollarIndex(0)).toBeNull();
  });

  it('125.37 到 106.96 视为口径切换', () => {
    expect(isDollarScaleBreak(125.37, 106.96)).toBe(true);
    expect(isDollarScaleBreak(104.19, 104.39)).toBe(false);
  });

  it('抽价落在宽美元量纲时改用 ICE 锚定', () => {
    expect(shouldPreferDollarAnchor(125.37, 106.96)).toBe(true);
    expect(shouldPreferDollarAnchor(106.9, 106.96)).toBe(false);
  });
});

describe('伦敦金锚定门槛', () => {
  it('偏差 2.94% 时改用锚定', () => {
    expect(shouldPreferAnchor(3636.7, 3532.8, GOLD_ANCHOR_PREFER_PCT)).toBe(true);
  });

  it('偏差 0.3% 时保留原价', () => {
    expect(shouldPreferAnchor(3575.74, 3585.69, GOLD_ANCHOR_PREFER_PCT)).toBe(false);
  });

  it('偏差达到 1% 时改用锚定', () => {
    expect(shouldPreferAnchor(101, 100, GOLD_ANCHOR_PREFER_PCT)).toBe(true);
  });
});
