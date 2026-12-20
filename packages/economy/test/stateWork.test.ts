import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  MEGA_TENDER_KINDS,
  STATE_WORK,
  TENDERS,
  TENDER_KINDS,
  createRng,
  lateFee,
  rollStateGapDays,
  rollStateOffer,
  rushCost,
  stateLevel,
  stateTrust,
  tenderEstimate,
} from '../src';

const clean = { reputationBp: 5_000, onTime: 0, late: 0, offences: 0 };

describe('state trust', () => {
  it('builds from reputation and on-time work, falls with late work and cheating', () => {
    expect(stateTrust(clean)).toBe(STATE_WORK.cleanPoints);
    expect(stateTrust({ ...clean, reputationBp: 4_000 })).toBe(20);
    expect(stateTrust({ ...clean, reputationBp: 7_000 })).toBe(40);
    expect(stateTrust({ ...clean, reputationBp: 10_000 })).toBe(60);
    expect(stateTrust({ ...clean, onTime: 2 })).toBe(36);
    expect(stateTrust({ ...clean, reputationBp: 10_000, onTime: 9 })).toBe(100);
    expect(stateTrust({ ...clean, reputationBp: 9_000, onTime: 5, late: 2 })).toBe(80);
    expect(stateTrust({ ...clean, reputationBp: 9_000, onTime: 5, offences: 1 })).toBe(55);
    expect(stateTrust({ ...clean, late: 9 })).toBe(0);
    expect(() => stateTrust({ ...clean, late: -1 })).toThrow(RangeError);
  });

  it('opens offers at 50 and the biggest work at 75', () => {
    expect(stateLevel(0)).toBe(0);
    expect(stateLevel(49)).toBe(0);
    expect(stateLevel(50)).toBe(1);
    expect(stateLevel(74)).toBe(1);
    expect(stateLevel(75)).toBe(2);
    expect(stateLevel(100)).toBe(2);
  });
});

describe('state offers', () => {
  it('are bigger and longer than public tenders, at a fixed margin', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 1, max: 2 ** 31 }), fc.constantFrom(1, 2), (seed, level) => {
        const o = rollStateOffer(createRng(seed), level as 1 | 2, 12, 10_000);
        const kinds: readonly string[] = level === 2 ? MEGA_TENDER_KINDS : TENDER_KINDS;
        expect(kinds).toContain(o.kind);
        expect(o.districtIndex).toBeLessThan(12);
        const [lo, hi] = STATE_WORK.sizeBp[level as 1 | 2];
        expect(o.m2).toBeGreaterThanOrEqual(Math.floor((TENDERS.m2[0] * lo) / 10_000 / 100) * 100);
        expect(o.m2).toBeLessThanOrEqual((TENDERS.m2[1] * hi) / 10_000);
        expect(o.m2 % 100).toBe(0);
        expect(o.durationDays).toBeGreaterThanOrEqual(STATE_WORK.durationDays[0]);
        expect(o.durationDays).toBeLessThanOrEqual(STATE_WORK.durationDays[1]);
        expect(o.cost).toBe(tenderEstimate(o.m2, 10_000));
        expect(o.marginBp).toBeGreaterThanOrEqual(STATE_WORK.marginBp[0]);
        expect(o.marginBp).toBeLessThanOrEqual(STATE_WORK.marginBp[1]);
        expect(o.price).toBe(o.cost + (o.cost * BigInt(o.marginBp)) / 10_000n);
      }),
    );
    expect(() => rollStateOffer(createRng(1), 1, 0, 10_000)).toThrow(RangeError);
  });

  it('come every 60-120 game days', () => {
    const rng = createRng(5);
    for (let i = 0; i < 200; i++) {
      const d = rollStateGapDays(rng);
      expect(d).toBeGreaterThanOrEqual(STATE_WORK.gapDays[0]);
      expect(d).toBeLessThanOrEqual(STATE_WORK.gapDays[1]);
    }
  });
});

describe('late delivery and rushing', () => {
  it('charges a capped share of the price per late day', () => {
    expect(lateFee(1_000_000n, 0)).toBe(0n);
    expect(lateFee(1_000_000n, 3)).toBe(3_000n);
    expect(lateFee(1_000_000n, 500)).toBe(100_000n);
    expect(() => lateFee(-1n, 1)).toThrow(RangeError);
    expect(() => lateFee(1n, -1)).toThrow(RangeError);
  });

  it('prices days won back as a share of the cost', () => {
    expect(rushCost(1_000_000n, 0)).toBe(0n);
    expect(rushCost(1_000_000n, 10)).toBe(30_000n);
    expect(() => rushCost(-1n, 1)).toThrow(RangeError);
    expect(() => rushCost(1n, -1)).toThrow(RangeError);
  });
});
