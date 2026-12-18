import { describe, expect, it } from 'vitest';
import { fittedMonthlyDemand, fittedPriceFactorBp, targetBuyerFit } from '../src/buyers';
import { TARGET_BUYERS, TARGET_BUYER_PROFILES } from '../src/economy.config';
import { UNIT_TYPES } from '../src/demand';

describe('targetBuyerFit', () => {
  it('multiplies type and quality factors without amenities', () => {
    expect(targetBuyerFit('family', '3+1', 'standard', [])).toEqual({
      priceBp: 10_400,
      demandBp: 13_000,
    });
    expect(targetBuyerFit('upscale', 'luxury', 'luxury', [])).toEqual({
      priceBp: Math.floor((10_600 * 10_800) / 10_000),
      demandBp: 14_000,
    });
  });
  it('adds a bonus per wanted amenity, counting duplicates once and ignoring unwanted ones', () => {
    const base = targetBuyerFit('family', '2+1', 'standard', []).priceBp;
    expect(
      targetBuyerFit('family', '2+1', 'standard', ['parking', 'parking', 'pool', 'security'])
        .priceBp,
    ).toBe(base + 2 * TARGET_BUYER_PROFILES.family.amenityBonusBp);
  });
  it('rewards small units for first-time buyers and large ones for upscale buyers', () => {
    for (const buyer of TARGET_BUYERS) {
      for (const type of UNIT_TYPES) {
        const fit = targetBuyerFit(buyer, type, 'standard', []);
        expect(fit.priceBp).toBeGreaterThan(8_000);
        expect(fit.demandBp).toBeGreaterThan(0);
      }
    }
    expect(targetBuyerFit('first_home', '1+1', 'economy', []).priceBp).toBeGreaterThan(
      targetBuyerFit('upscale', '1+1', 'economy', []).priceBp,
    );
    expect(targetBuyerFit('upscale', 'luxury', 'luxury', []).demandBp).toBeGreaterThan(
      targetBuyerFit('first_home', 'luxury', 'luxury', []).demandBp,
    );
  });
});

describe('fitted factors', () => {
  it('combine a quality factor with a fit factor', () => {
    expect(fittedPriceFactorBp(11_800, 10_000)).toBe(11_800);
    expect(fittedPriceFactorBp(10_000, 10_400)).toBe(10_400);
    expect(fittedPriceFactorBp(11_800, 10_400)).toBe(12_272);
  });
  it('scale monthly demand, rounding down', () => {
    expect(fittedMonthlyDemand(20, 13_000)).toBe(26);
    expect(fittedMonthlyDemand(3, 5_000)).toBe(1);
    expect(fittedMonthlyDemand(1, 4_000)).toBe(0);
  });
  it('reject non-integers', () => {
    expect(() => fittedPriceFactorBp(1.5, 10_000)).toThrow(RangeError);
    expect(() => fittedPriceFactorBp(10_000, 1.5)).toThrow(RangeError);
    expect(() => fittedMonthlyDemand(1.5, 10_000)).toThrow(RangeError);
    expect(() => fittedMonthlyDemand(1, 1.5)).toThrow(RangeError);
  });
});
