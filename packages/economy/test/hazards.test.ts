import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  allRiskPremium,
  cyclePhase,
  cycleWaveBp,
  daskPremium,
  daysToNextPhase,
  insurancePayout,
  marketMood,
  moodDemand,
  pickQuakeProvince,
  quakeChancesBp,
  rollAccident,
  rollCrisisDelayDays,
  rollCrisisKind,
  rollCycle,
  rollMagnitude,
  rollQuakeDamage,
  rollTimedCrisis,
  seismicRisk,
  sgkPremium,
  siteQuakeLoss,
  type PropertyCycle,
} from '../src/hazards';
import { CRISES, CRISIS_KINDS, CYCLE, INSURANCE } from '../src/economy.config';
import { createRng, type Rng } from '../src/rng';
import type { DistrictDemand } from '../src/demand';

const seeds = fc.integer({ min: 0, max: 0xffff_ffff });

/** An Rng that returns the given uint32 values in turn. */
function fixed(...values: number[]): Rng {
  let i = 0;
  return {
    nextUint32: () => values[i++ % values.length] as number,
    state: () => i,
  };
}

/** A uint32 whose randomInt(max) is `pick`. */
function uint(pick: number, max: number): number {
  return Math.ceil((pick * 2 ** 32) / max);
}

const cycle: PropertyCycle = {
  periodDays: 200,
  offsetDays: 0,
  priceAmpBp: 1_000,
  demandAmpBp: 2_000,
};

describe('property cycle', () => {
  it('is rolled inside its ranges and starts neutral, on the way up', async () => {
    await fc.assert(
      fc.asyncProperty(seeds, fc.integer({ min: 0, max: 100_000 }), async (seed, start) => {
        const c = rollCycle(createRng(seed), start);
        expect(Math.abs(cycleWaveBp(c, start))).toBeLessThanOrEqual(
          Math.ceil(40_000 / c.periodDays),
        );
        expect(cyclePhase(c, start)).toBe('rise');
        expect(cycleWaveBp(c, start + 10)).toBeGreaterThan(cycleWaveBp(c, start));
        expect(c.periodDays).toBeGreaterThanOrEqual(CYCLE.periodDays[0]);
        expect(c.periodDays).toBeLessThanOrEqual(CYCLE.periodDays[1]);
        expect(c.offsetDays).toBeLessThan(c.periodDays);
        expect(c.priceAmpBp).toBeGreaterThanOrEqual(CYCLE.priceAmpBp[0]);
        expect(c.demandAmpBp).toBeLessThanOrEqual(CYCLE.demandAmpBp[1]);
      }),
    );
  });

  it('runs from the bottom to the peak and back as a triangle wave', () => {
    expect(cycleWaveBp(cycle, 0)).toBe(-10_000);
    expect(cycleWaveBp(cycle, 50)).toBe(0);
    expect(cycleWaveBp(cycle, 100)).toBe(10_000);
    expect(cycleWaveBp(cycle, 150)).toBe(0);
    expect(cycleWaveBp(cycle, 200)).toBe(-10_000);
    expect(cycleWaveBp({ ...cycle, offsetDays: 100 }, 0)).toBe(10_000);
  });

  it('names its phases, bottom and peak centred', () => {
    expect(cyclePhase(cycle, 0)).toBe('bottom');
    expect(cyclePhase(cycle, 24)).toBe('bottom');
    expect(cyclePhase(cycle, 25)).toBe('rise');
    expect(cyclePhase(cycle, 75)).toBe('peak');
    expect(cyclePhase(cycle, 125)).toBe('fall');
    expect(cyclePhase(cycle, 175)).toBe('bottom');
    expect(daysToNextPhase(cycle, 0)).toBe(25);
    expect(daysToNextPhase(cycle, 124)).toBe(1);
    expect(() => cycleWaveBp(cycle, -1)).toThrow(RangeError);
  });

  it('moves prices and demand, and a rate shock cuts demand', () => {
    expect(marketMood(cycle, 100, 0)).toEqual({ priceBp: 11_000, demandBp: 12_000 });
    expect(marketMood(cycle, 0, 0)).toEqual({ priceBp: 9_000, demandBp: 8_000 });
    expect(marketMood(cycle, 0, 2_500)).toEqual({ priceBp: 9_000, demandBp: 6_000 });
    expect(() => marketMood(cycle, 0, 10_000)).toThrow(RangeError);
    const demand = {
      '1+1': { pricePerM2: 1_000_000n, monthlyDemand: 10 },
      '2+1': { pricePerM2: 2_000_000n, monthlyDemand: 5 },
    } as unknown as DistrictDemand;
    expect(moodDemand(demand, { priceBp: 11_000, demandBp: 12_000 })).toEqual({
      '1+1': { pricePerM2: 1_100_000n, monthlyDemand: 12 },
      '2+1': { pricePerM2: 2_200_000n, monthlyDemand: 6 },
    });
  });
});

describe('crises', () => {
  it('come after their delays, one or two a year', async () => {
    await fc.assert(
      fc.asyncProperty(seeds, async (seed) => {
        const first = rollCrisisDelayDays(createRng(seed), true);
        expect(first).toBeGreaterThanOrEqual(CRISES.firstDelayDays[0]);
        expect(first).toBeLessThanOrEqual(CRISES.firstDelayDays[1]);
        const next = rollCrisisDelayDays(createRng(seed), false);
        expect(next).toBeGreaterThanOrEqual(CRISES.gapDays[0]);
        expect(next).toBeLessThanOrEqual(CRISES.gapDays[1]);
      }),
    );
  });

  it('pick a kind by weight', () => {
    // Weights 4, 3, 3 of 10.
    expect(rollCrisisKind(fixed(uint(0, 10)))).toBe('earthquake');
    expect(rollCrisisKind(fixed(uint(4, 10)))).toBe('materials');
    expect(rollCrisisKind(fixed(uint(9, 10)))).toBe('rates');
    const seen = new Set(Array.from({ length: 50 }, (_, i) => rollCrisisKind(createRng(i))));
    expect([...seen].sort()).toEqual([...CRISIS_KINDS].sort());
  });

  it('roll a materials crisis or a rate shock in range', () => {
    const materials = rollTimedCrisis(createRng(1), 'materials');
    expect(materials.kind).toBe('materials');
    expect(materials.costBp).toBeGreaterThanOrEqual(CRISES.materials.costBp[0]);
    expect(materials.days).toBeLessThanOrEqual(CRISES.materials.days[1]);
    expect(materials.loanRateBp + materials.demandCutBp).toBe(0);
    const rates = rollTimedCrisis(createRng(1), 'rates');
    expect(rates.costBp).toBe(0);
    expect(rates.loanRateBp).toBeGreaterThanOrEqual(CRISES.rates.loanRateBp[0]);
    expect(rates.demandCutBp).toBeLessThanOrEqual(CRISES.rates.demandCutBp[1]);
    expect(rates.days).toBeGreaterThanOrEqual(CRISES.rates.days[0]);
  });
});

describe('earthquakes', () => {
  it('know the seismic risk of a province', () => {
    expect(seismicRisk('istanbul')).toBe('high');
    expect(seismicRisk('konya')).toBe('low');
    expect(seismicRisk('ankara')).toBe('medium');
  });

  it('strike riskier provinces more often', () => {
    // Weights: istanbul 4, ankara 2, konya 1.
    const ids = ['istanbul', 'ankara', 'konya'];
    expect(pickQuakeProvince(fixed(uint(3, 7)), ids)).toBe('istanbul');
    expect(pickQuakeProvince(fixed(uint(5, 7)), ids)).toBe('ankara');
    expect(pickQuakeProvince(fixed(uint(6, 7)), ids)).toBe('konya');
    expect(() => pickQuakeProvince(createRng(1), [])).toThrow(RangeError);
    const m = rollMagnitude(createRng(4));
    expect(m).toBeGreaterThanOrEqual(55);
    expect(m).toBeLessThanOrEqual(75);
  });

  it('damage weaker buildings and stronger quakes more', () => {
    expect(quakeChancesBp(55, 'standard')).toEqual({ light: 3_000, heavy: 500, collapse: 0 });
    expect(quakeChancesBp(66, 'economy')).toEqual({ light: 4_000, heavy: 2_250, collapse: 450 });
    expect(quakeChancesBp(75, 'luxury')).toEqual({ light: 4_000, heavy: 1_500, collapse: 500 });
    expect(() => quakeChancesBp(80, 'luxury')).toThrow(RangeError);
  });

  it('roll a building’s damage and its loss', () => {
    // At 7.5 on economy: collapse 1,500, heavy 4,500, light 4,000.
    expect(rollQuakeDamage(fixed(uint(100, 10_000)), 75, 'economy')).toEqual({
      level: 'collapse',
      lossBp: 10_000,
    });
    const heavy = rollQuakeDamage(fixed(uint(2_000, 10_000), 0), 75, 'economy');
    expect(heavy).toEqual({ level: 'heavy', lossBp: CRISES.earthquake.heavyBp[0] });
    const light = rollQuakeDamage(fixed(uint(6_500, 10_000), 0), 75, 'economy');
    expect(light).toEqual({ level: 'light', lossBp: CRISES.earthquake.lightBp[0] });
    expect(rollQuakeDamage(fixed(uint(9_999, 10_000)), 55, 'luxury')).toEqual({
      level: 'none',
      lossBp: 0,
    });
  });

  it('cost a site part of its work and stop it', () => {
    const hit = siteQuakeLoss(fixed(0), 'heavy', 1_000_000n);
    expect(hit).toEqual({ loss: 300_000n, delayDays: CRISES.earthquake.siteDelayDays.heavy[0] });
    expect(siteQuakeLoss(fixed(0), 'collapse', 1_000n).loss).toBe(600n);
    expect(() => siteQuakeLoss(fixed(0), 'light', -1n)).toThrow(RangeError);
  });
});

describe('insurance', () => {
  it('shows the SGK premiums inside a construction cost', () => {
    // 35 % labour × 22,5 % employer premium = 7,875 %.
    expect(sgkPremium(1_000_000n)).toBe(78_750n);
    expect(() => sgkPremium(-1n)).toThrow(RangeError);
  });

  it('rolls work accidents', () => {
    expect(rollAccident(fixed(uint(INSURANCE.accident.chanceBp, 10_000)), 100)).toBeNull();
    expect(rollAccident(fixed(0, uint(40, 100), 0), 100)).toEqual({ workDay: 40, delayDays: 2 });
    expect(() => rollAccident(createRng(1), 0)).toThrow(RangeError);
  });

  it('prices DASK by seismic risk and all-risk by the soil survey', () => {
    expect(daskPremium(10_000_000n, 'high')).toBe(100_000n);
    expect(daskPremium(10_000_000n, 'low')).toBe(30_000n);
    expect(allRiskPremium(10_000_000n, null)).toBe(300_000n);
    expect(allRiskPremium(10_000_000n, 'detailed')).toBe(100_000n);
    expect(() => daskPremium(-1n, 'low')).toThrow(RangeError);
    expect(() => allRiskPremium(-1n, 'cheap')).toThrow(RangeError);
  });

  it('pays a loss less the deductible', () => {
    expect(insurancePayout(1_000_000n, INSURANCE.dask.deductibleBp)).toBe(900_000n);
    expect(insurancePayout(0n, 1_000)).toBe(0n);
    expect(() => insurancePayout(1n, 10_001)).toThrow(RangeError);
  });
});
