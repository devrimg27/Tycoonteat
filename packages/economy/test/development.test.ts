import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { DEVELOPMENT, IMPROVEMENT_KINDS, RENTS } from '../src/economy.config';
import {
  MAX_DEVELOPMENT_LEVEL,
  askedRent,
  buildingPoints,
  developedDemand,
  developedLandPrice,
  developmentLevel,
  developmentPriceBp,
  districtPopulation,
  facilityPoints,
  improvementCost,
  improvementSpec,
  isImprovementKind,
  leaseIncome,
  luxuryDemandBonus,
  nextLevelPoints,
  occupancyBp,
  sourcePopulation,
  vacancyDays,
  validRentPremium,
} from '../src/development';
import type { DistrictDemand } from '../src/demand';
import { tl } from '../src/money';

const level = fc.integer({ min: 0, max: MAX_DEVELOPMENT_LEVEL });
const premium = fc.integer({ min: RENTS.minPremiumBp, max: RENTS.maxPremiumBp });

const agri: DistrictDemand = {
  '1+1': { pricePerM2: tl(40_000), monthlyDemand: 1 },
  '2+1': { pricePerM2: tl(42_000), monthlyDemand: 3 },
  '3+1': { pricePerM2: tl(40_000), monthlyDemand: 2 },
  luxury: { pricePerM2: tl(60_000), monthlyDemand: 1 },
};

describe('development level', () => {
  it('steps through the thresholds', () => {
    expect(developmentLevel(-20)).toBe(0);
    expect(developmentLevel(4)).toBe(0);
    expect(developmentLevel(5)).toBe(1);
    expect(developmentLevel(21)).toBe(2);
    expect(developmentLevel(22)).toBe(3);
    expect(developmentLevel(50)).toBe(5);
    expect(developmentLevel(500)).toBe(5);
    expect(() => developmentLevel(1.5)).toThrow(RangeError);
  });

  it('never falls when points rise', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: -100, max: 100 }), fc.nat(50), (p, more) => {
        expect(developmentLevel(p + more)).toBeGreaterThanOrEqual(developmentLevel(p));
      }),
    );
  });

  it('names the points of the next level', () => {
    expect(nextLevelPoints(0)).toBe(5);
    expect(nextLevelPoints(4)).toBe(50);
    expect(nextLevelPoints(5)).toBeNull();
    expect(() => nextLevelPoints(6)).toThrow(RangeError);
  });

  it('scores buildings by quality and facilities by kind', () => {
    expect(buildingPoints('economy')).toBe(0);
    expect(buildingPoints('luxury')).toBe(4);
    expect(facilityPoints('hospital')).toBe(6);
    expect(facilityPoints('thermal_plant')).toBe(-8);
    expect(facilityPoints('solar_farm')).toBe(0);
  });
});

describe('neighbourhood projects', () => {
  it('knows its kinds', () => {
    expect(isImprovementKind('square')).toBe(true);
    expect(isImprovementKind('marina')).toBe(false);
    expect(isImprovementKind(3)).toBe(false);
  });

  it('costs m² at the local price, rounded up to ₺1.000', () => {
    expect(improvementSpec('streets').costM2).toBe(400);
    expect(improvementCost('streets', tl(42_000))).toBe(tl(16_800_000));
    expect(improvementCost('high_street', tl(110_000))).toBe(tl(220_000_000));
    expect(improvementCost('streets', 1n)).toBe(tl(1_000));
    expect(() => improvementCost('streets', -1n)).toThrow(RangeError);
  });

  it('cost more for bigger projects everywhere', async () => {
    await fc.assert(
      fc.property(fc.bigInt({ min: 1n, max: tl(500_000) }), (price) => {
        const costs = IMPROVEMENT_KINDS.map((k) => improvementCost(k, price));
        for (let i = 1; i < costs.length; i++) {
          expect(costs[i] as bigint).toBeGreaterThanOrEqual(costs[i - 1] as bigint);
        }
      }),
    );
  });
});

describe('population', () => {
  it('builds a source up linearly over the ramp', () => {
    // 10 points on 100.000 people: +12.000 in the long run.
    expect(sourcePopulation(100_000, 10, 0)).toBe(0);
    expect(sourcePopulation(100_000, 10, 180)).toBe(6_000);
    expect(sourcePopulation(100_000, 10, 360)).toBe(12_000);
    expect(sourcePopulation(100_000, 10, 9_999)).toBe(12_000);
    expect(sourcePopulation(100_000, -8, 360)).toBe(-9_600);
    expect(() => sourcePopulation(100_000, 1, -1)).toThrow(RangeError);
  });

  it('adds the sources to the base and keeps the floor', () => {
    expect(districtPopulation(40_000, [])).toBe(40_000);
    expect(
      districtPopulation(40_000, [
        { points: 4, days: 360 },
        { points: 3, days: 120 },
      ]),
    ).toBe(40_000 + 1_920 + 480);
    expect(districtPopulation(40_000, [{ points: -100, days: 360 }])).toBe(20_000);
  });

  it('is the same however the time is split (pure in days)', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5_000_000 }),
        fc.integer({ min: -20, max: 20 }),
        fc.nat(1_000),
        fc.nat(1_000),
        (base, points, a, b) => {
          const grown = sourcePopulation(base, points, a + b);
          if (points >= 0) {
            expect(grown).toBeGreaterThanOrEqual(sourcePopulation(base, points, a));
          } else {
            expect(grown).toBeLessThanOrEqual(sourcePopulation(base, points, a));
          }
        },
      ),
    );
  });
});

describe('developed demand', () => {
  it('lifts prices by level and luxury most', () => {
    expect(developmentPriceBp('2+1', 0)).toBe(10_000);
    expect(developmentPriceBp('2+1', 5)).toBe(12_000);
    expect(developmentPriceBp('luxury', 5)).toBe(15_000);
    expect(() => developmentPriceBp('2+1', 6)).toThrow(RangeError);
  });

  it('adds luxury buyers per level, at least one', () => {
    expect(luxuryDemandBonus(7, 0)).toBe(0);
    expect(luxuryDemandBonus(7, 3)).toBe(3);
    expect(luxuryDemandBonus(150, 2)).toBe(10);
  });

  it('follows the population and the level', () => {
    const same = developedDemand(agri, 30_000, 30_000, 0);
    expect(same).toEqual(agri);
    const grown = developedDemand(agri, 30_000, 45_000, 5);
    expect(grown['2+1'].monthlyDemand).toBe(5);
    expect(grown['2+1'].pricePerM2).toBe(tl(50_400));
    expect(grown.luxury.monthlyDemand).toBe(2 + 5);
    expect(grown.luxury.pricePerM2).toBe(tl(90_000));
    expect(() => developedDemand(agri, 0, 10, 0)).toThrow(RangeError);
  });

  it('never lowers a price or the luxury demand as the level rises', async () => {
    await fc.assert(
      fc.property(level, level, (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        const low = developedDemand(agri, 30_000, 30_000, lo);
        const high = developedDemand(agri, 30_000, 30_000, hi);
        expect(high.luxury.monthlyDemand).toBeGreaterThanOrEqual(low.luxury.monthlyDemand);
        expect(high['2+1'].pricePerM2).toBeGreaterThanOrEqual(low['2+1'].pricePerM2);
      }),
    );
  });

  it('lifts land with the level', () => {
    expect(developedLandPrice(tl(10_000), 0)).toBe(tl(10_000));
    expect(developedLandPrice(tl(10_000), 5)).toBe(tl(12_000));
    expect(() => developedLandPrice(-1n, 0)).toThrow(RangeError);
  });
});

describe('rents', () => {
  it('validates the premium', () => {
    expect(validRentPremium(0)).toBe(true);
    expect(validRentPremium(RENTS.maxPremiumBp)).toBe(true);
    expect(validRentPremium(RENTS.maxPremiumBp + 1)).toBe(false);
    expect(validRentPremium(RENTS.minPremiumBp - 1)).toBe(false);
    expect(validRentPremium(0.5)).toBe(false);
  });

  it('asks a share of the market rent', () => {
    expect(askedRent(tl(10_000), 0)).toBe(tl(10_000));
    expect(askedRent(tl(10_000), 2_000)).toBe(tl(12_000));
    expect(askedRent(tl(10_000), -3_000)).toBe(tl(7_000));
    expect(() => askedRent(tl(10_000), 6_000)).toThrow(RangeError);
    expect(() => askedRent(-1n, 0)).toThrow(RangeError);
  });

  it('fills a cheap rent and empties a dear one, less so when developed', () => {
    expect(occupancyBp(-1_000, 0)).toBe(10_000);
    expect(occupancyBp(0, 0)).toBe(10_000);
    expect(occupancyBp(1_000, 0)).toBe(8_000);
    expect(occupancyBp(1_000, 5)).toBe(9_250);
    expect(occupancyBp(5_000, 0)).toBe(RENTS.minOccupancyBp);
    expect(() => occupancyBp(0, 9)).toThrow(RangeError);
  });

  it('pays best at the market in a plain district and above it in a developed one', () => {
    const income = (p: number, l: number) =>
      leaseIncome(askedRent(tl(10_000), p), occupancyBp(p, l));
    expect(income(0, 0)).toBe(tl(10_000));
    expect(income(1_000, 0)).toBeLessThan(tl(10_000));
    expect(income(-1_000, 0)).toBeLessThan(tl(10_000));
    expect(income(2_000, 5)).toBeGreaterThan(tl(10_000));
    expect(() => leaseIncome(tl(1), 10_001)).toThrow(RangeError);
  });

  it('never earns more than the asked rent', async () => {
    await fc.assert(
      fc.property(premium, level, fc.bigInt({ min: 0n, max: tl(1_000_000) }), (p, l, market) => {
        const asked = askedRent(market, p);
        expect(leaseIncome(asked, occupancyBp(p, l))).toBeLessThanOrEqual(asked);
      }),
    );
  });

  it('takes longer to let a dear unit', () => {
    expect(vacancyDays('2+1', 0, 0)).toBe(10);
    expect(vacancyDays('2+1', 1_000, 0)).toBe(13);
    expect(vacancyDays('2+1', -3_000, 0)).toBe(2);
    expect(vacancyDays('luxury', 0, 0)).toBe(30);
    expect(vacancyDays('luxury', 0, 5)).toBe(10);
    expect(vacancyDays('1+1', 5_000, 0)).toBe(18);
  });

  it('never shortens the search when the rent rises', async () => {
    await fc.assert(
      fc.property(premium, premium, level, (a, b, l) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(vacancyDays('3+1', hi, l)).toBeGreaterThanOrEqual(vacancyDays('3+1', lo, l));
        expect(occupancyBp(hi, l)).toBeLessThanOrEqual(occupancyBp(lo, l));
      }),
    );
  });

  it('keeps every configured number sane', () => {
    expect(DEVELOPMENT.levelFromPoints.length).toBe(MAX_DEVELOPMENT_LEVEL);
  });
});
