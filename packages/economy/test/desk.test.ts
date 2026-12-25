import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  DESK,
  ORDER_KINDS,
  createRng,
  isContractKind,
  isOrderKind,
  orderBonus,
  orderKindsFor,
  orderLateFee,
  ownMaterialDiscountBp,
  rollOrder,
  rollOrderGapDays,
  rollSetback,
  tenderEstimate,
} from '../src';

describe('own materials', () => {
  it('are 15 % cheaper with one plant and at most 25 %', () => {
    expect([0, 1, 2, 3, 9].map(ownMaterialDiscountBp)).toEqual([0, 1_500, 2_000, 2_500, 2_500]);
    expect(() => ownMaterialDiscountBp(-1)).toThrow(RangeError);
  });
});

describe('private orders', () => {
  it('are their own contract kinds', () => {
    for (const k of ORDER_KINDS) expect(isOrderKind(k) && isContractKind(k)).toBe(true);
    expect(isOrderKind('school')).toBe(false);
    expect(isOrderKind(3)).toBe(false);
  });

  it('grow with reputation', () => {
    expect(orderKindsFor(0)).toEqual(['villa']);
    expect(orderKindsFor(5_000)).toEqual(['villa', 'warehouse', 'office_block']);
    expect(orderKindsFor(10_000)).toEqual([...ORDER_KINDS]);
  });

  it('stay in their ranges at a fixed price over the market cost', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 2 ** 31 }),
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 9_000, max: 11_000 }),
        (seed, rep, index) => {
          const o = rollOrder(createRng(seed), rep, 9, index);
          const spec = DESK.kinds[o.kind];
          expect(rep).toBeGreaterThanOrEqual(spec.minReputationBp);
          expect(DESK.clients[o.kind]).toContain(o.client);
          expect(o.districtIndex).toBeLessThan(9);
          expect(o.m2).toBeGreaterThanOrEqual(spec.m2[0]);
          expect(o.m2).toBeLessThanOrEqual(spec.m2[1]);
          expect(o.m2 % 50).toBe(0);
          expect(o.durationDays).toBeGreaterThanOrEqual(DESK.durationDays[0]);
          expect(o.durationDays).toBeLessThanOrEqual(DESK.durationDays[1]);
          const cost = tenderEstimate(o.m2, index);
          expect(o.price * 100n).toBeGreaterThanOrEqual(cost * 115n - 100n);
          expect(o.price * 100n).toBeLessThanOrEqual(cost * 125n + 100n);
        },
      ),
    );
    expect(() => rollOrder(createRng(1), -1, 9, 10_000)).toThrow(RangeError);
    expect(() => rollOrder(createRng(1), 0, 0, 10_000)).toThrow(RangeError);
  });

  it('lean towards the biggest work the reputation allows', () => {
    const rng = createRng(12);
    const kinds = Array.from({ length: 2_000 }, () => rollOrder(rng, 10_000, 9, 10_000).kind);
    const count = (k: string) => kinds.filter((x) => x === k).length;
    // 9 in 25 are hotels, 1 in 25 a villa.
    expect(count('hotel')).toBeGreaterThan(600);
    expect(count('villa')).toBeGreaterThan(0);
    expect(count('villa')).toBeLessThan(140);
  });

  it('come soon to a new company, then every 10-25 days', () => {
    const rng = createRng(4);
    for (let i = 0; i < 100; i++) {
      const first = rollOrderGapDays(rng, true);
      expect(first).toBeGreaterThanOrEqual(DESK.firstDays[0]);
      expect(first).toBeLessThanOrEqual(DESK.firstDays[1]);
      const gap = rollOrderGapDays(rng, false);
      expect(gap).toBeGreaterThanOrEqual(DESK.gapDays[0]);
      expect(gap).toBeLessThanOrEqual(DESK.gapDays[1]);
    }
  });

  it('meet a setback about three times in ten', () => {
    const rng = createRng(9);
    const all = Array.from({ length: 4_000 }, () => rollSetback(rng));
    const hit = all.filter((s) => s !== null);
    expect(hit.length).toBeGreaterThan(1_050);
    expect(hit.length).toBeLessThan(1_350);
    for (const s of hit) {
      expect(s.atBp).toBeGreaterThanOrEqual(DESK.setbackAtBp[0]);
      expect(s.atBp).toBeLessThanOrEqual(DESK.setbackAtBp[1]);
      expect(s.days).toBeGreaterThanOrEqual(DESK.setbackDays[0]);
      expect(s.days).toBeLessThanOrEqual(DESK.setbackDays[1]);
    }
  });

  it('pay a bonus on time and keep back a capped fee when late', () => {
    expect(orderBonus(1_000_000n)).toBe(50_000n);
    expect(orderLateFee(1_000_000n, 0)).toBe(0n);
    expect(orderLateFee(1_000_000n, 10)).toBe(30_000n);
    expect(orderLateFee(1_000_000n, 900)).toBe(150_000n);
    expect(() => orderBonus(-1n)).toThrow(RangeError);
    expect(() => orderLateFee(-1n, 1)).toThrow(RangeError);
    expect(() => orderLateFee(1n, -1)).toThrow(RangeError);
  });
});
