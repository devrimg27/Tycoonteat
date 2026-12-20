import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  HOLDING,
  RESEARCH,
  RESEARCH_IDS,
  brandSaleBonus,
  brandedRent,
  canResearch,
  centreCutBp,
  holdingThreshold,
  isResearchId,
  noResearch,
  researchCost,
  researchDays,
  researchEffectBp,
  researchRequirement,
  researchedBuildCost,
  researchedDefectChance,
  researchedDuration,
  researchedFacilityCost,
  starredIncome,
  type ResearchLevels,
} from '../src/index';

const maxed = (): ResearchLevels =>
  Object.fromEntries(RESEARCH_IDS.map((id) => [id, RESEARCH.maxLevel])) as ResearchLevels;

describe('research tree', () => {
  it('names its branches', () => {
    expect(isResearchId('materials')).toBe(true);
    expect(isResearchId('alchemy')).toBe(false);
    expect(isResearchId(3)).toBe(false);
    expect(Object.values(noResearch()).every((l) => l === 0)).toBe(true);
  });

  it('prices levels at 2.5 × the one before, from ₺2 Mn', () => {
    expect(researchCost(1)).toBe(200_000_000n);
    expect(researchCost(2)).toBe(500_000_000n);
    expect(researchCost(5)).toBe(7_812_500_000n);
    expect(() => researchCost(0)).toThrow(RangeError);
    expect(() => researchCost(6)).toThrow(RangeError);
  });

  it('doubles the time a level and lets Ar-Ge centres cut it, at most by half', () => {
    expect(researchDays(1, 0)).toBe(5);
    expect(researchDays(5, 0)).toBe(80);
    expect(researchDays(5, 1)).toBe(64);
    expect(centreCutBp(2)).toBe(4_000);
    expect(centreCutBp(9)).toBe(RESEARCH.maxCentreCutBp);
    expect(researchDays(5, 9)).toBe(40);
    expect(() => researchDays(7, 0)).toThrow(RangeError);
  });

  it('needs the required branch level first and stops at the last level', () => {
    const levels = noResearch();
    expect(researchRequirement('materials')).toBeNull();
    expect(researchRequirement('energy')).toEqual({ id: 'methods', level: 2 });
    expect(canResearch(levels, 'materials')).toBe(true);
    expect(canResearch(levels, 'methods')).toBe(false);
    expect(canResearch({ ...levels, materials: 1 }, 'methods')).toBe(true);
    expect(canResearch({ ...levels, materials: 1, methods: 1 }, 'energy')).toBe(false);
    expect(canResearch({ ...levels, materials: 1, methods: 2 }, 'energy')).toBe(true);
    expect(canResearch(maxed(), 'marketing')).toBe(false);
  });

  it('applies each branch effect and never beyond the last level', () => {
    const top = maxed();
    expect(researchEffectBp('materials', 9)).toBe(500);
    expect(researchedBuildCost(10_000n, top)).toBe(9_500n);
    expect(researchedDuration(100, top)).toBe(90);
    expect(researchedDuration(1, top)).toBe(1);
    expect(researchedDefectChance(1_000, top)).toBe(500);
    expect(researchedFacilityCost(10_000n, top)).toBe(9_000n);
    expect(brandedRent(10_000n, top, 0)).toBe(10_500n);
    expect(brandSaleBonus(10_000n, top, 0)).toBe(250n);
  });

  it('never raises a cost or a time, and never lowers income', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.bigInt({ min: 0n, max: 10n ** 12n }),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 0, max: HOLDING.maxStars }),
        async (amount, level, stars) => {
          const levels = Object.fromEntries(
            RESEARCH_IDS.map((id) => [id, level]),
          ) as ResearchLevels;
          expect(researchedBuildCost(amount, levels)).toBeLessThanOrEqual(amount);
          expect(researchedFacilityCost(amount, levels)).toBeLessThanOrEqual(amount);
          expect(brandedRent(amount, levels, stars)).toBeGreaterThanOrEqual(amount);
          expect(starredIncome(amount, stars)).toBeGreaterThanOrEqual(amount);
          expect(brandSaleBonus(amount, levels, stars)).toBeGreaterThanOrEqual(0n);
        },
      ),
    );
  });
});

describe('holding stars', () => {
  it('raise rent, income and sale prices a little per star', () => {
    expect(starredIncome(10_000n, 2)).toBe(11_000n);
    expect(brandedRent(10_000n, noResearch(), 10)).toBe(15_000n);
    expect(brandSaleBonus(10_000n, noResearch(), 3)).toBe(300n);
    expect(() => starredIncome(1n, 11)).toThrow(RangeError);
  });

  it('need twice the net worth for each next star, up to the last', () => {
    expect(holdingThreshold(0)).toBe(25_000_000_000n);
    expect(holdingThreshold(1)).toBe(50_000_000_000n);
    expect(holdingThreshold(9)).toBe(25_000_000_000n * 512n);
    expect(holdingThreshold(HOLDING.maxStars)).toBeNull();
  });
});
