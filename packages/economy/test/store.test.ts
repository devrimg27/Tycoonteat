import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  ADS,
  BOOSTS,
  BOOST_DAYS,
  BOOST_KINDS,
  GOLD,
  PRODUCTS,
  PROVINCE_SIZES,
  REGIONS,
  adCashReward,
  adDay,
  adWeek,
  boostCovers,
  boostProductId,
  boostedLeadIntervalMs,
  builderSavedMs,
  extendBoost,
  findProduct,
  goldSpeedUpCost,
  isBoostKind,
  patronBonus,
  salesPriceBonus,
} from '../src';

const DAY = 60_000;

describe('store catalogue', () => {
  it('lists every boost tier, the gold packs and the starter pack with unique ids', () => {
    expect(PRODUCTS).toHaveLength(
      BOOST_KINDS.length * BOOST_DAYS.length +
        GOLD.packs.length +
        1 +
        PROVINCE_SIZES.length +
        REGIONS.length +
        3,
    );
    expect(new Set(PRODUCTS.map((p) => p.id)).size).toBe(PRODUCTS.length);
    expect(findProduct('boost_patron_15')).toMatchObject({ boost: 'patron', days: 15 });
    expect(findProduct('boost_builder_perm')).toMatchObject({ days: null, priceKurus: 59_999n });
    expect(findProduct('gold_450')).toMatchObject({ type: 'gold', gold: 450 });
    expect(findProduct('starter_pack')).toMatchObject({ type: 'starter', patronDays: 60 });
    expect(findProduct('nope')).toBeNull();
    expect(findProduct(7)).toBeNull();
    expect(boostProductId('sales', 240)).toBe('boost_sales_240');
  });

  it('charges less per minute for longer boosts, and the most for permanent', () => {
    for (const kind of BOOST_KINDS) {
      const prices = BOOSTS.priceKurus[kind];
      for (let i = 1; i < BOOST_DAYS.length - 1; i++) {
        const perDay = Number(prices[i]) / (BOOST_DAYS[i] as number);
        const before = Number(prices[i - 1]) / (BOOST_DAYS[i - 1] as number);
        expect(perDay).toBeLessThan(before);
        expect(prices[i]).toBeGreaterThan(prices[i - 1] as bigint);
      }
      expect(prices.at(-1)).toBeGreaterThan(prices.at(-2) as bigint);
    }
  });

  it('gives more gold per lira in bigger packs', () => {
    for (let i = 1; i < GOLD.packs.length; i++) {
      const a = GOLD.packs[i - 1]!;
      const b = GOLD.packs[i]!;
      expect(b.gold / Number(b.priceKurus)).toBeGreaterThan(a.gold / Number(a.priceKurus));
    }
  });

  it('tells boost kinds apart', () => {
    expect(isBoostKind('patron')).toBe(true);
    expect(isBoostKind('vip')).toBe(false);
    expect(isBoostKind(3)).toBe(false);
  });
});

describe('boost windows', () => {
  it('covers its span, through its end, and permanent windows forever', () => {
    expect(boostCovers(null, 5)).toBe(false);
    expect(boostCovers({ sinceMs: 10, untilMs: 20 }, 9)).toBe(false);
    expect(boostCovers({ sinceMs: 10, untilMs: 20 }, 10)).toBe(true);
    expect(boostCovers({ sinceMs: 10, untilMs: 20 }, 20)).toBe(true);
    expect(boostCovers({ sinceMs: 10, untilMs: 20 }, 21)).toBe(false);
    expect(boostCovers({ sinceMs: 10, untilMs: null }, 1e12)).toBe(true);
  });

  it('starts now, extends a running window from its end, and restarts an expired one', () => {
    const first = extendBoost(null, 1_000, 15, DAY);
    expect(first).toEqual({ sinceMs: 1_000, untilMs: 1_000 + 15 * DAY });
    const longer = extendBoost(first, 2_000, 30, DAY);
    expect(longer).toEqual({ sinceMs: 1_000, untilMs: 1_000 + 45 * DAY });
    const later = extendBoost(first, 1_000 + 20 * DAY, 15, DAY);
    expect(later).toEqual({ sinceMs: 1_000 + 20 * DAY, untilMs: 1_000 + 35 * DAY });
    expect(extendBoost(first, 2_000, null, DAY)).toEqual({ sinceMs: 1_000, untilMs: null });
    const forever = { sinceMs: 5, untilMs: null };
    expect(extendBoost(forever, 10, 15, DAY)).toEqual(forever);
    expect(() => extendBoost(null, 1.5, 15, DAY)).toThrow(RangeError);
    expect(() => extendBoost(null, 1, 1.5, DAY)).toThrow(RangeError);
  });
});

describe('boost effects', () => {
  it('pays the Patron share of income and the Sales price share', () => {
    expect(patronBonus(10_000n)).toBe(1_500n);
    expect(patronBonus(7n)).toBe(1n);
    expect(salesPriceBonus(1_000_000n)).toBe(10_000n);
  });

  it('brings buyers 1.1 × as often under Sales', () => {
    expect(boostedLeadIntervalMs(11_000)).toBe(10_000);
    expect(boostedLeadIntervalMs(1)).toBe(1);
    expect(() => boostedLeadIntervalMs(-1)).toThrow(RangeError);
  });

  it('saves 0.1 × the window, at most the whole speed-up of what is left', () => {
    expect(builderSavedMs(0, 10)).toBe(0);
    expect(builderSavedMs(0, null)).toBe(0);
    expect(builderSavedMs(110 * DAY, null)).toBe(10 * DAY);
    expect(builderSavedMs(110 * DAY, 10 * DAY)).toBe(DAY);
    expect(builderSavedMs(11 * DAY, 100 * DAY)).toBe(DAY);
    expect(builderSavedMs(11 * DAY, 0)).toBe(0);
    expect(() => builderSavedMs(1, 0.5)).toThrow(RangeError);
  });

  it('never saves more than is left, and more window never saves less', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10 ** 9 }),
        fc.integer({ min: 0, max: 10 ** 9 }),
        fc.integer({ min: 0, max: 10 ** 9 }),
        (remaining, a, b) => {
          const small = builderSavedMs(remaining, Math.min(a, b));
          const big = builderSavedMs(remaining, Math.max(a, b));
          return small <= big && big <= remaining && builderSavedMs(remaining, null) >= big;
        },
      ),
    );
  });
});

describe('gold and ads', () => {
  it('prices speed-ups in gold per site day', () => {
    expect(goldSpeedUpCost(12)).toBe(12 * GOLD.perSiteDay);
    expect(() => goldSpeedUpCost(-1)).toThrow(RangeError);
  });

  it('pays ads by net worth within the floor and the cap', () => {
    expect(adCashReward(0n)).toBe(ADS.minCashReward);
    expect(adCashReward(10_000_000_000n)).toBe(30_000_000n);
    expect(adCashReward(10n ** 18n)).toBe(ADS.maxCashReward);
  });

  it('counts days and Monday weeks in Turkey time', () => {
    const mondayTr = Date.UTC(2026, 11, 13, 21, 0); // 00:00 Monday 14 Dec 2026 in Turkey
    expect(adDay(mondayTr) - adDay(mondayTr - 1)).toBe(1);
    expect(adWeek(mondayTr) - adWeek(mondayTr - 1)).toBe(1);
    expect(adWeek(mondayTr + 6 * 86_400_000)).toBe(adWeek(mondayTr));
    expect(adWeek(mondayTr + 7 * 86_400_000)).toBe(adWeek(mondayTr) + 1);
    expect(() => adDay(-1)).toThrow(RangeError);
  });
});
