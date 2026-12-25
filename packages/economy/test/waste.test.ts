import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  BP_ONE,
  WASTE,
  WASTE_MATERIALS,
  WASTE_MAX_LEVEL,
  WASTE_TERMS,
  WASTE_YEAR_DAYS,
  createRng,
  districtWaste,
  findProduct,
  isWasteMaterial,
  isWasteTarget,
  isWasteTerm,
  reputationAfterFinding,
  rollInspectionDays,
  runWasteBin,
  siteWaste,
  sortedWaste,
  tl,
  wasteCapacity,
  wasteCondition,
  wasteContractFee,
  wasteDailyCost,
  wasteDailyUpkeep,
  wasteFilterCost,
  wasteFinding,
  wasteLevelCost,
  wasteOverflowPrice,
  wastePenalty,
  wastePriceLevels,
  wastePriceStep,
  wastePriceYear,
  wasteRoom,
  wasteSmell,
  wasteTargetPrice,
  wasteUnlockPrice,
  wasteYardCost,
  type WasteBin,
} from '../src/index';

describe('waste prices', () => {
  it('move within their range through a year that repeats, each material on its own', () => {
    for (let seed = 0; seed < 50; seed++) {
      for (const material of WASTE_MATERIALS) {
        const levels = wastePriceLevels(seed, material);
        expect(levels).toHaveLength(WASTE.prices.steps);
        for (const [i, bp] of levels.entries()) {
          expect(bp).toBeGreaterThanOrEqual(WASTE.prices.minBp);
          expect(bp).toBeLessThanOrEqual(WASTE.prices.maxBp);
          // Never a jump: at most a sixth of the range from one step to the next.
          const next = levels[(i + 1) % levels.length]!;
          expect(Math.abs(next - bp)).toBeLessThanOrEqual(7_000 / 6 + 1);
        }
      }
    }
    expect(wastePriceLevels(1, 'metal')).toEqual(wastePriceLevels(1, 'metal'));
    expect(wastePriceLevels(1, 'metal')).not.toEqual(wastePriceLevels(1, 'paper'));
    expect(wastePriceYear(1, 'metal')[0]).toBe(
      wasteTargetPrice('metal', wastePriceLevels(1, 'metal')[0]!),
    );
    expect(WASTE_YEAR_DAYS).toBe(360);
    expect([0, 9, 10, 359, 360].map(wastePriceStep)).toEqual([0, 0, 1, 35, 0]);
    expect(wasteOverflowPrice(1_400n)).toBe(840n);
  });

  it('accept only whole targets in range, known materials and terms', () => {
    expect(isWasteTarget(10_500)).toBe(true);
    for (const bad of [10_501, 6_500, 14_500, '10000', null])
      expect(isWasteTarget(bad)).toBe(false);
    expect(isWasteMaterial('metal')).toBe(true);
    expect(isWasteMaterial('gold')).toBe(false);
    expect(isWasteTerm(720)).toBe(true);
    expect(isWasteTerm(100)).toBe(false);
  });
});

/** Day by day, as the rules read: what runWasteBin must give without walking the days. */
function dayByDay(bin: WasteBin, from: number, to: number) {
  let stock = bin.stock;
  let revenue = 0n;
  for (let day = from; day < to; day++) {
    stock += bin.perDay;
    const price = bin.prices[Math.floor(day / 10) % 36]!;
    if (bin.sellFrom !== null && price >= bin.sellFrom) {
      revenue += BigInt(stock) * price;
      stock = 0;
    } else if (stock > bin.room) {
      revenue += BigInt(stock - bin.room) * wasteOverflowPrice(price);
      stock = bin.room;
    }
  }
  return { stock, revenue };
}

describe('the yard', () => {
  const bins = fc.record({
    stock: fc.integer({ min: 0, max: 30_000 }),
    perDay: fc.integer({ min: 0, max: 400 }),
    room: fc.integer({ min: 0, max: 20_000 }),
    sellFrom: fc.option(fc.constantFrom(7_000, 9_000, 11_000, 13_000, 14_000, 20_000)),
    seed: fc.integer({ min: 0, max: 1_000 }),
  });
  const binOf = (b: {
    stock: number;
    perDay: number;
    room: number;
    sellFrom: number | null;
    seed: number;
  }): WasteBin => ({
    ...b,
    sellFrom: b.sellFrom === null ? null : wasteTargetPrice('metal', b.sellFrom),
    prices: wastePriceYear(b.seed, 'metal'),
  });

  it('gives exactly what going day by day gives, and any split of the days the same', () => {
    void fc.assert(
      fc.property(
        bins,
        fc.integer({ min: 0, max: 800 }),
        fc.integer({ min: 0, max: 2_500 }),
        fc.integer({ min: 0, max: 2_500 }),
        (raw, from, a, b) => {
          const bin = binOf(raw);
          const whole = runWasteBin(bin, from, from + a + b);
          expect(whole).toEqual(dayByDay(bin, from, from + a + b));
          const first = runWasteBin(bin, from, from + a);
          const second = runWasteBin({ ...bin, stock: first.stock }, from + a, from + a + b);
          expect(second.stock).toBe(whole.stock);
          expect(first.revenue + second.revenue).toBe(whole.revenue);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('answers for a thousand years as fast as for one', () => {
    const bin = binOf({ stock: 5, perDay: 1, room: 10 ** 9, sellFrom: null, seed: 1 });
    expect(runWasteBin(bin, 0, 360_000)).toEqual({ stock: 360_005, revenue: 0n });
    const seller = { ...bin, sellFrom: wasteTargetPrice('metal', 7_000) };
    const started = performance.now();
    for (let i = 0; i < 200; i++) runWasteBin(seller, 0, 360_000);
    expect(performance.now() - started).toBeLessThan(500);
    expect(() => runWasteBin(bin, 5, 4)).toThrow(RangeError);
  });

  it('earns more by waiting for a good price than by letting everything overflow', () => {
    const { metal: room } = wasteRoom(1, 2);
    const year = (sellFrom: bigint | null, seed: number) =>
      runWasteBin(
        { stock: 0, perDay: 4_500, room, sellFrom, prices: wastePriceYear(seed, 'metal') },
        0,
        3_600,
      ).revenue;
    let always = 0n;
    let patient = 0n;
    let never = 0n;
    for (let seed = 0; seed < 40; seed++) {
      always += year(0n, seed);
      patient += year(wasteTargetPrice('metal', 10_500), seed);
      never += year(null, seed);
    }
    expect(patient).toBeGreaterThan(always);
    expect(always).toBeGreaterThan(never);
  });
});

describe('the recycling centre', () => {
  it('opens at three real days of profit, at least ₺50 Mn, or in the store', () => {
    expect(wasteUnlockPrice(-5n)).toBe(tl(50_000_000));
    expect(wasteUnlockPrice(tl(100_000))).toBe(tl(432_000_000));
    expect(wasteUnlockPrice(100_000_001n)).toBe(432_000_100_000n);
    expect(findProduct('waste')).toEqual({ id: 'waste', type: 'waste', priceKurus: 1_499n });
  });

  it('grows in five levels with a price index', () => {
    expect(WASTE_MAX_LEVEL).toBe(5);
    expect(wasteCapacity(1)).toBe(150);
    expect(wasteCapacity(5)).toBe(3_500);
    expect(wasteLevelCost(1, 11_000)).toBe(tl(44_000_000));
    expect(() => wasteCapacity(0)).toThrow(RangeError);
    expect(() => wasteLevelCost(6, BP_ONE)).toThrow(RangeError);
    expect(wasteFilterCost(tl(40_000_000))).toBe(tl(4_000_000));
    expect(wasteYardCost(tl(40_000_000))).toBe(tl(3_200_000));
    expect(wasteRoom(1, 0)).toEqual({
      metal: 135_000,
      plastic: 405_000,
      paper: 450_000,
      glass: 270_000,
      rubble: 450_000,
    });
    expect(wasteRoom(1, 3).metal).toBe(8 * 135_000);
    expect(() => wasteRoom(1, 4)).toThrow(RangeError);
  });

  it('sorts municipal and site waste', () => {
    expect(sortedWaste(10)).toEqual({
      metal: 300,
      plastic: 900,
      paper: 1_000,
      glass: 600,
      rubble: 0,
    });
    expect(siteWaste(1_000)).toEqual({
      metal: 8_000,
      plastic: 0,
      paper: 0,
      glass: 0,
      rubble: 90_000,
    });
    expect(districtWaste(980_000)).toBe(980);
    expect(districtWaste(400)).toBe(1);
  });

  it('is paid per tonne, a little less for a longer contract', () => {
    expect(WASTE_TERMS.map((t) => wasteContractFee(100, t))).toEqual([
      tl(60_000),
      tl(57_000),
      tl(54_000),
    ]);
    expect(wasteDailyCost(100)).toBe(tl(90_000));
    expect(wasteDailyUpkeep(tl(40_000_000))).toBe(tl(20_000));
    expect(wasteDailyUpkeep(tl(40_001_111))).toBe(tl(20_000));
  });

  it('pays its cost back in half a year to a year when it is full', () => {
    let value = 0n;
    for (let level = 1; level <= WASTE_MAX_LEVEL; level++) {
      value += wasteLevelCost(level, BP_ONE);
      const tonnes = wasteCapacity(level);
      const sales = WASTE_MATERIALS.reduce(
        (sum, m) => sum + BigInt(sortedWaste(tonnes)[m]) * WASTE.basePrice[m],
        0n,
      );
      const daily =
        sales + wasteContractFee(tonnes, 720) - wasteDailyCost(tonnes) - wasteDailyUpkeep(value);
      const payback = Number(value) / Number(daily);
      expect(payback, `level ${level}`).toBeGreaterThan(150);
      expect(payback, `level ${level}`).toBeLessThan(300);
    }
  });

  it('wears without upkeep and recovers with it', () => {
    expect(wasteCondition(BP_ONE, 100, false)).toBe(7_500);
    expect(wasteCondition(1_000, 100, false)).toBe(0);
    expect(wasteCondition(1_000, 10, true)).toBe(2_000);
    expect(wasteCondition(9_990, 10, true)).toBe(BP_ONE);
  });
});

describe('neighbours and inspectors', () => {
  const centre = { density: 8_000, tonnes: 150, level: 1, filter: 0, conditionBp: BP_ONE };

  it('smell more in a crowded place, at full load and in bad condition; filters help', () => {
    expect(wasteSmell(centre)).toBe(8_000);
    expect(wasteSmell({ ...centre, density: 1_000 })).toBe(5_000);
    expect(wasteSmell({ ...centre, density: 100 })).toBe(2_000);
    expect(wasteSmell({ ...centre, tonnes: 0 })).toBe(2_400);
    expect(wasteSmell({ ...centre, tonnes: 9_999 })).toBe(8_000);
    expect(wasteSmell({ ...centre, filter: 3 })).toBe(2_000);
    expect(wasteSmell({ ...centre, conditionBp: 0 })).toBe(BP_ONE);
    expect(() => wasteSmell({ ...centre, filter: 4 })).toThrow(RangeError);
  });

  it('fine a neglected centre, complain about a smelly one and praise a clean one', () => {
    expect(wasteFinding(4_999, 0)).toBe('fine');
    expect(wasteFinding(5_000, 2_501)).toBe('complaint');
    expect(wasteFinding(5_000, 2_500)).toBe('clean');
    expect(wastePenalty('fine', tl(40_000_000))).toBe(tl(8_000_000));
    expect(wastePenalty('complaint', tl(40_000_000))).toBe(tl(800_000));
    expect(wastePenalty('clean', tl(40_000_000))).toBe(0n);
    expect(reputationAfterFinding(5_000, 'fine')).toBe(4_700);
    expect(reputationAfterFinding(5_000, 'complaint')).toBe(4_950);
    expect(reputationAfterFinding(4_010, 'fine')).toBe(4_000);
    expect(reputationAfterFinding(3_000, 'fine')).toBe(3_000);
    expect(reputationAfterFinding(9_995, 'clean')).toBe(BP_ONE);
  });

  it('come every three to five months', () => {
    const rng = createRng(3);
    const days = Array.from({ length: 500 }, () => rollInspectionDays(rng));
    expect(Math.min(...days)).toBe(90);
    expect(Math.max(...days)).toBe(150);
  });
});
