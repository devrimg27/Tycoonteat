import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  buyerReserveShiftBp,
  clampReputation,
  deliveryReputationDeltaBp,
  reputationAfterDelivery,
  reputationDemandBp,
  scaledDemand,
} from '../src/reputation';
import { QUALITY_LEVELS, REPUTATION } from '../src/economy.config';

describe('clampReputation', () => {
  it('keeps values in 0..10,000', () => {
    expect(clampReputation(-5)).toBe(0);
    expect(clampReputation(12_000)).toBe(10_000);
    expect(clampReputation(4_321)).toBe(4_321);
  });
});

describe('reputationDemandBp', () => {
  it('is 7,000 / 10,000 / 13,000 at 0 / 50 / 100%', () => {
    expect(reputationDemandBp(0)).toBe(7_000);
    expect(reputationDemandBp(5_000)).toBe(10_000);
    expect(reputationDemandBp(10_000)).toBe(13_000);
    expect(() => reputationDemandBp(10_001)).toThrow(RangeError);
  });

  it('never falls when reputation rises', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 9_999 }), (r) => {
        expect(reputationDemandBp(r + 1)).toBeGreaterThanOrEqual(reputationDemandBp(r));
      }),
    );
  });
});

describe('scaledDemand', () => {
  it('scales and rounds down', () => {
    expect(scaledDemand(10, 13_000)).toBe(13);
    expect(scaledDemand(3, 7_000)).toBe(2);
    expect(() => scaledDemand(-1, 10_000)).toThrow(RangeError);
    expect(() => scaledDemand(1, -1)).toThrow(RangeError);
  });
});

describe('delivery reputation', () => {
  it('rewards on-time delivery and quality', () => {
    expect(deliveryReputationDeltaBp('standard', 0)).toBe(250);
    expect(deliveryReputationDeltaBp('luxury', 0)).toBe(450);
    expect(deliveryReputationDeltaBp('economy', 0)).toBe(100);
  });

  it('penalises each started week of delay, capped', () => {
    expect(deliveryReputationDeltaBp('standard', 1)).toBe(50 - 60);
    expect(deliveryReputationDeltaBp('standard', 8)).toBe(50 - 120);
    expect(deliveryReputationDeltaBp('standard', 400)).toBe(50 - REPUTATION.maxLatePenaltyBp);
    expect(() => deliveryReputationDeltaBp('standard', -1)).toThrow(RangeError);
  });

  it('stays within 0..100%', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 10_000 }),
        fc.constantFrom(...QUALITY_LEVELS),
        fc.integer({ min: 0, max: 1_000 }),
        (rep, quality, late) => {
          const next = reputationAfterDelivery(rep, quality, late);
          expect(next).toBeGreaterThanOrEqual(0);
          expect(next).toBeLessThanOrEqual(10_000);
        },
      ),
    );
    expect(reputationAfterDelivery(9_900, 'luxury', 0)).toBe(10_000);
    expect(reputationAfterDelivery(100, 'economy', 300)).toBe(0);
    expect(() => reputationAfterDelivery(-1, 'economy', 0)).toThrow(RangeError);
  });
});

describe('buyerReserveShiftBp', () => {
  it('is 0 at 50% and ±300 at the ends', () => {
    expect(buyerReserveShiftBp(5_000)).toBe(0);
    expect(buyerReserveShiftBp(10_000)).toBe(300);
    expect(buyerReserveShiftBp(0)).toBe(-300);
    expect(() => buyerReserveShiftBp(-1)).toThrow(RangeError);
  });
});
