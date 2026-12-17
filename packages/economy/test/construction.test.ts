import { describe, expect, it } from 'vitest';
import {
  amenityCost,
  buildingCost,
  constructionCost,
  constructionDurationDays,
  rollWalkOff,
  walkOffRiskBp,
  type Subcontractor,
} from '../src/construction';
import { AMENITY_COST, CONSTRUCTION, SUBCONTRACTOR_PROFILES } from '../src/economy.config';
import { createRng } from '../src/rng';
import { tl } from '../src/money';

const standard: Subcontractor = SUBCONTRACTOR_PROFILES.standard;
const cheap: Subcontractor = SUBCONTRACTOR_PROFILES.cheap;
const premium: Subcontractor = SUBCONTRACTOR_PROFILES.premium;

describe('reference subcontractor profiles', () => {
  it('are valid and ordered cheap < standard < premium in cost and speed', () => {
    expect(cheap.costFactorBp).toBeLessThan(standard.costFactorBp);
    expect(standard.costFactorBp).toBeLessThan(premium.costFactorBp);
    expect(cheap.speedFactorBp).toBeLessThan(premium.speedFactorBp);
    expect(cheap.walkOffRiskBpPerMonth).toBeGreaterThan(premium.walkOffRiskBpPerMonth);
  });
});

describe('amenityCost', () => {
  it('is fixed + per m²', () => {
    expect(amenityCost('pool', 1_000)).toBe(
      AMENITY_COST.pool.fixed + AMENITY_COST.pool.perM2 * 1_000n,
    );
    expect(() => amenityCost('gym', -1)).toThrow(RangeError);
  });
});

describe('buildingCost / constructionCost', () => {
  const input = {
    grossM2: 2_000,
    baseCostPerM2: tl(26_000),
    quality: 'standard' as const,
    subcontractor: standard,
    amenities: [] as const,
  };
  it('is m² × base × quality × subcontractor', () => {
    expect(buildingCost(input)).toBe(tl(52_000_000));
    expect(buildingCost({ ...input, quality: 'premium', subcontractor: cheap })).toBe(
      tl(59_670_000),
    );
  });
  it('adds amenities once each', () => {
    const withAmenities = constructionCost({ ...input, amenities: ['pool', 'pool', 'security'] });
    expect(withAmenities).toBe(
      tl(52_000_000) + amenityCost('pool', 2_000) + amenityCost('security', 2_000),
    );
  });
  it('rejects invalid input', () => {
    expect(() => buildingCost({ ...input, grossM2: -1 })).toThrow(RangeError);
    expect(() => buildingCost({ ...input, baseCostPerM2: -1n })).toThrow(RangeError);
    expect(() =>
      buildingCost({ ...input, subcontractor: { ...standard, speedFactorBp: 0 } }),
    ).toThrow(RangeError);
    expect(() =>
      buildingCost({ ...input, subcontractor: { ...standard, costFactorBp: -1 } }),
    ).toThrow(RangeError);
    expect(() =>
      buildingCost({ ...input, subcontractor: { ...standard, walkOffRiskBpPerMonth: 10_001 } }),
    ).toThrow(RangeError);
    expect(() =>
      buildingCost({ ...input, subcontractor: { ...standard, defectRiskBp: -1 } }),
    ).toThrow(RangeError);
  });
});

describe('constructionDurationDays', () => {
  it('is (fixed + m²/rate) × quality / speed, rounded up', () => {
    expect(
      constructionDurationDays({ grossM2: 2_000, quality: 'standard', subcontractor: standard }),
    ).toBe(CONSTRUCTION.fixedDays + 50);
    expect(
      constructionDurationDays({ grossM2: 2_000, quality: 'standard', subcontractor: premium }),
    ).toBe(88);
    expect(
      constructionDurationDays({ grossM2: 2_000, quality: 'luxury', subcontractor: cheap }),
    ).toBe(175);
  });
  it('rejects invalid input', () => {
    expect(() =>
      constructionDurationDays({ grossM2: -5, quality: 'standard', subcontractor: standard }),
    ).toThrow(RangeError);
  });
});

describe('walk-off risk', () => {
  it('grows with duration and is capped', () => {
    expect(walkOffRiskBp(cheap, 0)).toBe(0);
    expect(walkOffRiskBp(cheap, 30)).toBe(250);
    expect(walkOffRiskBp(cheap, 120)).toBe(1_000);
    expect(walkOffRiskBp({ ...cheap, walkOffRiskBpPerMonth: 10_000 }, 3_000)).toBe(
      CONSTRUCTION.maxWalkOffRiskBp,
    );
    expect(() => walkOffRiskBp(cheap, -1)).toThrow(RangeError);
  });
  it('never walks off on a zero-length project or with zero risk', () => {
    const rng = createRng(1);
    expect(rollWalkOff(rng, cheap, 0)).toEqual({ walksOff: false });
    expect(rollWalkOff(rng, { ...cheap, walkOffRiskBpPerMonth: 0 }, 300)).toEqual({
      walksOff: false,
    });
  });
  it('walks off on a day inside the project when the roll hits', () => {
    const lowRoll = { nextUint32: () => 0, state: () => 0 };
    expect(rollWalkOff(lowRoll, cheap, 100)).toEqual({ walksOff: true, day: 0 });
    const rng = createRng(3);
    let walkOffs = 0;
    for (let i = 0; i < 2_000; i++) {
      const outcome = rollWalkOff(rng, cheap, 120);
      if (outcome.walksOff) {
        walkOffs++;
        expect(outcome.day).toBeGreaterThanOrEqual(0);
        expect(outcome.day).toBeLessThan(120);
      }
    }
    // 1,000 bp over 120 days -> about 200 of 2,000.
    expect(Math.abs(walkOffs - 200)).toBeLessThan(60);
  });
  it('is deterministic for a seed', () => {
    const certain = { ...cheap, walkOffRiskBpPerMonth: 10_000 };
    expect(rollWalkOff(createRng(77), certain, 90)).toEqual(
      rollWalkOff(createRng(77), certain, 90),
    );
  });
});
