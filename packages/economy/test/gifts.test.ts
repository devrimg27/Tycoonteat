import { describe, expect, it } from 'vitest';
import {
  GIFT_LIMITS,
  SUPPORT_LIMITS,
  adCashReward,
  giftCash,
  isGift,
  isSupport,
  tl,
} from '../src/index';

describe('gifts', () => {
  it('give gold, cash or both, within the limits', () => {
    expect(isGift(29, 0)).toBe(true);
    expect(isGift(0, 1)).toBe(true);
    expect(isGift(GIFT_LIMITS.gold, GIFT_LIMITS.cashRewards)).toBe(true);
    for (const [gold, cash] of [
      [0, 0],
      [GIFT_LIMITS.gold + 1, 0],
      [1, GIFT_LIMITS.cashRewards + 1],
      [-1, 1],
      [1.5, 0],
      ['5', 0],
      [5, undefined],
    ]) {
      expect(isGift(gold, cash)).toBe(false);
    }
  });

  it('pay cash by the size of the company', () => {
    const rich = tl(4_000_000_000);
    expect(giftCash(0n, 3)).toBe(3n * adCashReward(0n));
    expect(giftCash(rich, 2)).toBe(2n * adCashReward(rich));
    expect(giftCash(rich, 2)).toBeGreaterThan(giftCash(0n, 2));
    expect(giftCash(rich, 0)).toBe(0n);
    expect(() => giftCash(rich, GIFT_LIMITS.cashRewards + 1)).toThrow();
  });
});

describe('help for one player', () => {
  it('gives gold, cash or both, within the limits', () => {
    expect(isSupport(100, 0n)).toBe(true);
    expect(isSupport(0, 1n)).toBe(true);
    expect(isSupport(SUPPORT_LIMITS.gold, SUPPORT_LIMITS.cash)).toBe(true);
    for (const [gold, cash] of [
      [0, 0n],
      [SUPPORT_LIMITS.gold + 1, 0n],
      [0, SUPPORT_LIMITS.cash + 1n],
      [-1, 5n],
      [5, -1n],
      [0.5, 5n],
      ['1', 5n],
      [1, 5],
    ]) {
      expect(isSupport(gold, cash)).toBe(false);
    }
  });
});
