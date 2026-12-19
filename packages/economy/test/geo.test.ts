import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  BASE_CONSTRUCTION_COST_PER_M2,
  GEO,
  GROSS_TO_NET_BP,
  PLOT,
  PRODUCTS,
  density,
  demandMix,
  districtProfile,
  findProduct,
  isRegion,
  provinceProductId,
  provinceSize,
  provinceUnlockPrice,
  provinceUnlockReputation,
  regionProductId,
  stepValue,
  tl,
} from '../src/index';

describe('provinceSize', () => {
  it('splits provinces at 600 thousand and 2.5 million people', () => {
    expect(provinceSize(82_836)).toBe('small');
    expect(provinceSize(599_999)).toBe('small');
    expect(provinceSize(600_000)).toBe('medium');
    expect(provinceSize(2_499_999)).toBe('medium');
    expect(provinceSize(2_500_000)).toBe('large');
    expect(provinceSize(15_754_053)).toBe('large');
  });

  it('rejects a population that is not a whole number', () => {
    expect(() => provinceSize(1.5)).toThrow();
  });
});

describe('isRegion', () => {
  it('knows the seven regions only', () => {
    expect(isRegion('karadeniz')).toBe(true);
    expect(isRegion('guneydogu-anadolu')).toBe(true);
    expect(isRegion('trakya')).toBe(false);
    expect(isRegion(7)).toBe(false);
  });
});

describe('stepValue', () => {
  const steps = [
    [100, 3],
    [10, 2],
    [0, 1],
  ] as const;

  it('takes the first step reached', () => {
    expect(stepValue(steps, 500)).toBe(3);
    expect(stepValue(steps, 100)).toBe(3);
    expect(stepValue(steps, 99)).toBe(2);
    expect(stepValue(steps, 0)).toBe(1);
  });

  it('falls back to the last step below every threshold', () => {
    expect(stepValue(steps, -5)).toBe(1);
  });
});

describe('density', () => {
  it('is people per km², rounded down, with at least 1 km²', () => {
    expect(density(458_573, 25)).toBe(18_342);
    expect(density(1_000, 0)).toBe(1_000);
    expect(density(7, 2)).toBe(3);
  });

  it('rejects fractional input', () => {
    expect(() => density(10.5, 2)).toThrow();
    expect(() => density(10, 2.5)).toThrow();
  });
});

describe('demandMix', () => {
  it('gives dense, expensive districts more small and luxury units', () => {
    expect(demandMix(100, 18_000, 19_600)).toEqual({ '1+1': 30, '2+1': 41, '3+1': 20, luxury: 9 });
  });

  it('gives sparse districts more family units', () => {
    expect(demandMix(100, 40, 10_000)).toEqual({ '1+1': 20, '2+1': 52, '3+1': 25, luxury: 3 });
  });

  it('keeps at least one 2+1 and one luxury buyer in the smallest market', () => {
    const mix = demandMix(3, 10, 10_000);
    expect(mix['2+1']).toBeGreaterThanOrEqual(1);
    expect(mix.luxury).toBe(1);
    expect(mix['1+1'] + mix['2+1'] + mix['3+1'] + mix.luxury).toBeGreaterThanOrEqual(3);
  });
});

describe('districtProfile', () => {
  it('prices a dense İstanbul district like the calibrated ones', () => {
    const p = districtProfile({
      population: 458_573,
      areaKm2: 25,
      provincePopulation: 15_754_053,
      rail: true,
    });
    expect(p.unitPricePerM2).toBe(tl(82_300));
    expect(p.landBasePricePerM2).toBe(tl(37_700));
    expect(p.plotAreaM2).toEqual(GEO.plots.dense.areaM2);
    expect(p.metroDistanceM).toEqual(GEO.railDistanceM.dense);
    expect(p.plots).toBe(5);
    expect(p.monthlyDemand.luxury).toBeGreaterThan(0);
  });

  it('prices a rural district of a small province at the base', () => {
    const p = districtProfile({
      population: 4_000,
      areaKm2: 900,
      provincePopulation: 82_836,
      rail: false,
    });
    expect(p.unitPricePerM2).toBe(GEO.baseUnitPricePerM2);
    expect(p.plotAreaM2).toEqual(GEO.plots.rural.areaM2);
    expect(p.metroDistanceM).toEqual(GEO.noRailDistanceM);
    expect(p.plots).toBe(2);
    const total =
      p.monthlyDemand['1+1'] +
      p.monthlyDemand['2+1'] +
      p.monthlyDemand['3+1'] +
      p.monthlyDemand.luxury;
    expect(total).toBeGreaterThanOrEqual(GEO.minMonthlyDemand);
  });

  it('uses town plots and the outer rail range in between', () => {
    const p = districtProfile({
      population: 200_000,
      areaKm2: 400,
      provincePopulation: 1_200_000,
      rail: true,
    });
    expect(p.plotAreaM2).toEqual(GEO.plots.town.areaM2);
    expect(p.metroDistanceM).toEqual(GEO.railDistanceM.other);
    expect(p.plots).toBe(4);
  });

  it('caps the monthly demand of a very large district', () => {
    const p = districtProfile({
      population: 2_000_000,
      areaKm2: 40,
      provincePopulation: 15_000_000,
      rail: true,
    });
    const total =
      p.monthlyDemand['1+1'] +
      p.monthlyDemand['2+1'] +
      p.monthlyDemand['3+1'] +
      p.monthlyDemand.luxury;
    expect(total).toBe(GEO.maxMonthlyDemand);
  });

  it('prices land on the residual line', () => {
    // 0.839 × ₺42.000 − ₺31.300 = ₺3.938, rounded to ₺3.900.
    expect(
      districtProfile({ population: 1, areaKm2: 1_000, provincePopulation: 1, rail: false })
        .landBasePricePerM2,
    ).toBe(tl(3_900));
  });

  it('leaves every district a developer margin of 30–45 % on land and building per m²', async () => {
    const costPerNetM2 = (BASE_CONSTRUCTION_COST_PER_M2 * BigInt(GROSS_TO_NET_BP)) / 10_000n;
    const netM2PerPlotM2Bp = (PLOT.referenceEmsalBp * 10_000) / GROSS_TO_NET_BP;
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_200_000 }),
        fc.integer({ min: 1, max: 5_000 }),
        fc.integer({ min: 1, max: 16_000_000 }),
        fc.boolean(),
        (population, areaKm2, provincePopulation, rail) => {
          const p = districtProfile({ population, areaKm2, provincePopulation, rail });
          const landPerNetM2 = (p.landBasePricePerM2 * 10_000n) / BigInt(netM2PerPlotM2Bp);
          const cost = costPerNetM2 + landPerNetM2;
          const marginBp = Number(((p.unitPricePerM2 - cost) * 10_000n) / cost);
          return marginBp >= 3_000 && marginBp <= 4_500;
        },
      ),
    );
  });
});

describe('province unlock', () => {
  it('costs the floor while the company earns little', () => {
    expect(provinceUnlockPrice('small', 0n)).toBe(tl(2_000_000));
    expect(provinceUnlockPrice('medium', -tl(5_000))).toBe(tl(4_000_000));
    expect(provinceUnlockPrice('large', tl(100_000))).toBe(tl(7_000_000));
  });

  it('costs days of profit for a big company, rounded up to ₺1.000', () => {
    expect(provinceUnlockPrice('small', tl(5_000_000))).toBe(tl(10_000_000));
    expect(provinceUnlockPrice('medium', tl(5_000_000))).toBe(tl(20_000_000));
    expect(provinceUnlockPrice('large', tl(5_000_000) + 1n)).toBe(tl(35_001_000));
  });

  it('asks more reputation for bigger provinces', () => {
    expect(provinceUnlockReputation('small')).toBe(5_000);
    expect(provinceUnlockReputation('medium')).toBe(5_500);
    expect(provinceUnlockReputation('large')).toBe(6_000);
  });
});

describe('province products', () => {
  it('sells one province by size and every region as a pack', () => {
    expect(provinceProductId('small')).toBe('province_small');
    expect(regionProductId('karadeniz')).toBe('region_karadeniz');
    expect(findProduct('province_small')).toEqual({
      id: 'province_small',
      type: 'province',
      size: 'small',
      priceKurus: 499n,
    });
    expect(findProduct('province_large')?.priceKurus).toBe(1_999n);
    expect(findProduct('region_karadeniz')).toEqual({
      id: 'region_karadeniz',
      type: 'region',
      region: 'karadeniz',
      priceKurus: 4_999n,
    });
    expect(PRODUCTS.filter((p) => p.type === 'region')).toHaveLength(7);
  });
});
