import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  saturationDropBp,
  timeToSellDays,
  unitMarketPrice,
  unitNetM2,
  UNIT_TYPES,
  type UnitDemand,
} from '../src/demand';
import { DEMAND } from '../src/economy.config';
import { tl } from '../src/money';

const demand: UnitDemand = { pricePerM2: tl(60_000), monthlyDemand: 20 };

describe('unitNetM2', () => {
  it('returns configured sizes for every unit type', async () => {
    expect(UNIT_TYPES.map(unitNetM2)).toEqual([60, 95, 135, 220]);
  });
});

describe('saturationDropBp', () => {
  it('is zero with no supply and grows with months of supply', async () => {
    expect(saturationDropBp(0, 20)).toBe(0);
    expect(saturationDropBp(20, 20)).toBe(DEMAND.saturationDropBpPerMonthOfSupply);
    expect(saturationDropBp(10, 20)).toBe(DEMAND.saturationDropBpPerMonthOfSupply / 2);
  });
  it('is capped', async () => {
    expect(saturationDropBp(100_000, 1)).toBe(DEMAND.maxSaturationDropBp);
  });
  it('handles districts without demand', async () => {
    expect(saturationDropBp(0, 0)).toBe(0);
    expect(saturationDropBp(1, 0)).toBe(DEMAND.maxSaturationDropBp);
  });
  it('rejects invalid counts', async () => {
    expect(() => saturationDropBp(-1, 5)).toThrow(RangeError);
    expect(() => saturationDropBp(1, 0.5)).toThrow(RangeError);
  });
});

describe('unitMarketPrice', () => {
  it('is net m² × price at standard quality with no supply', async () => {
    expect(unitMarketPrice({ demand, netM2: 95, unitsOnSale: 0, qualityFactorBp: 10_000 })).toBe(
      tl(5_700_000),
    );
  });
  it('applies quality and saturation', async () => {
    expect(unitMarketPrice({ demand, netM2: 100, unitsOnSale: 20, qualityFactorBp: 12_000 })).toBe(
      tl(6_768_000),
    );
  });
  it('rejects invalid input', async () => {
    expect(() =>
      unitMarketPrice({
        demand: { ...demand, pricePerM2: -1n },
        netM2: 1,
        unitsOnSale: 0,
        qualityFactorBp: 1,
      }),
    ).toThrow(RangeError);
    expect(() =>
      unitMarketPrice({ demand, netM2: -1, unitsOnSale: 0, qualityFactorBp: 1 }),
    ).toThrow(RangeError);
    expect(() =>
      unitMarketPrice({ demand, netM2: 1, unitsOnSale: 0, qualityFactorBp: -1 }),
    ).toThrow(RangeError);
  });
  it('property: more saturation never raises price', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: tl(500_000) }),
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 0, max: 400 }),
        fc.integer({ min: 0, max: 2_000 }),
        fc.integer({ min: 0, max: 2_000 }),
        fc.integer({ min: 0, max: 30_000 }),
        (pricePerM2, monthlyDemand, netM2, onSale, extra, quality) => {
          const d = { pricePerM2, monthlyDemand };
          const less = unitMarketPrice({
            demand: d,
            netM2,
            unitsOnSale: onSale,
            qualityFactorBp: quality,
          });
          const more = unitMarketPrice({
            demand: d,
            netM2,
            unitsOnSale: onSale + extra,
            qualityFactorBp: quality,
          });
          return more <= less && more >= 0n;
        },
      ),
    );
  });
});

describe('timeToSellDays', () => {
  it('is the minimum plus queue time at market price', async () => {
    expect(timeToSellDays({ monthlyDemand: 30, unitsOnSale: 0, askingPremiumBp: 0 })).toBe(8);
    expect(timeToSellDays({ monthlyDemand: 10, unitsOnSale: 9, askingPremiumBp: 0 })).toBe(37);
  });
  it('a premium stretches and a discount shortens time down to a floor', async () => {
    const atMarket = timeToSellDays({ monthlyDemand: 10, unitsOnSale: 9, askingPremiumBp: 0 });
    expect(
      timeToSellDays({ monthlyDemand: 10, unitsOnSale: 9, askingPremiumBp: 500 }),
    ).toBeGreaterThan(atMarket);
    expect(timeToSellDays({ monthlyDemand: 10, unitsOnSale: 9, askingPremiumBp: -200 })).toBe(
      7 + 21,
    );
    expect(timeToSellDays({ monthlyDemand: 10, unitsOnSale: 9, askingPremiumBp: -5_000 })).toBe(
      7 + 15,
    );
  });
  it('is capped and maxed out without demand', async () => {
    expect(timeToSellDays({ monthlyDemand: 1, unitsOnSale: 10_000, askingPremiumBp: 0 })).toBe(
      DEMAND.maxDaysToSell,
    );
    expect(timeToSellDays({ monthlyDemand: 0, unitsOnSale: 0, askingPremiumBp: 0 })).toBe(
      DEMAND.maxDaysToSell,
    );
  });
  it('rejects invalid input', async () => {
    expect(() => timeToSellDays({ monthlyDemand: 1, unitsOnSale: -1, askingPremiumBp: 0 })).toThrow(
      RangeError,
    );
    expect(() => timeToSellDays({ monthlyDemand: -1, unitsOnSale: 0, askingPremiumBp: 0 })).toThrow(
      RangeError,
    );
    expect(() =>
      timeToSellDays({ monthlyDemand: 1, unitsOnSale: 0, askingPremiumBp: -10_001 }),
    ).toThrow(RangeError);
  });
  it('property: more saturation never shortens time-to-sell', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 500 }),
        fc.integer({ min: 0, max: 2_000 }),
        fc.integer({ min: 0, max: 2_000 }),
        fc.integer({ min: -10_000, max: 5_000 }),
        (monthlyDemand, onSale, extra, premium) =>
          timeToSellDays({
            monthlyDemand,
            unitsOnSale: onSale + extra,
            askingPremiumBp: premium,
          }) >= timeToSellDays({ monthlyDemand, unitsOnSale: onSale, askingPremiumBp: premium }),
      ),
    );
  });
});
