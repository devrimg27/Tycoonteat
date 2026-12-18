import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { createRng, mulberry32Step, randomInt, rollBp } from '../src/rng';

describe('mulberry32Step', () => {
  it('is pure and produces a known sequence for seed 1', async () => {
    const a = mulberry32Step(1);
    expect(mulberry32Step(1)).toEqual(a);
    expect(a.next).toBe((1 + 0x6d2b79f5) >>> 0);
    expect(a.value).toBe(2693262067);
  });
});

describe('createRng', () => {
  it('is deterministic for the same seed', async () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 5 }, () => a.nextUint32());
    const seqB = Array.from({ length: 5 }, () => b.nextUint32());
    expect(seqA).toEqual(seqB);
  });
  it('resumes from a saved state', async () => {
    const a = createRng(7);
    a.nextUint32();
    const resumed = createRng(a.state());
    expect(resumed.nextUint32()).toBe(a.nextUint32());
  });
  it('rejects invalid seeds', async () => {
    expect(() => createRng(-1)).toThrow(RangeError);
    expect(() => createRng(0.5)).toThrow(RangeError);
  });
  it('outputs unsigned 32-bit integers', async () => {
    await fc.assert(
      fc.property(fc.integer({ min: 0, max: 2 ** 32 - 1 }), (seed) => {
        const v = createRng(seed).nextUint32();
        return Number.isInteger(v) && v >= 0 && v < 2 ** 32;
      }),
    );
  });
});

describe('randomInt', () => {
  it('stays within [0, max)', async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 }),
        fc.integer({ min: 1, max: 1000 }),
        (s, m) => {
          const v = randomInt(createRng(s), m);
          return v >= 0 && v < m;
        },
      ),
    );
  });
  it('maps extremes of the generator correctly', async () => {
    expect(randomInt({ nextUint32: () => 0, state: () => 0 }, 10)).toBe(0);
    expect(randomInt({ nextUint32: () => 2 ** 32 - 1, state: () => 0 }, 10)).toBe(9);
    expect(randomInt({ nextUint32: () => 2 ** 32 - 1, state: () => 0 }, 2 ** 32)).toBe(2 ** 32 - 1);
  });
  it('rejects invalid bounds', async () => {
    expect(() => randomInt(createRng(1), 0)).toThrow(RangeError);
    expect(() => randomInt(createRng(1), 2 ** 32 + 1)).toThrow(/2\^32/);
  });
  it('is roughly uniform', async () => {
    const rng = createRng(123);
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < 40_000; i++) {
      const bucket = randomInt(rng, 4);
      counts[bucket] = (counts[bucket] ?? 0) + 1;
    }
    for (const c of counts) expect(Math.abs(c - 10_000)).toBeLessThan(400);
  });
});

describe('rollBp', () => {
  it('never fires at 0 bp and always fires at 10,000 bp', async () => {
    const rng = createRng(9);
    for (let i = 0; i < 1000; i++) {
      expect(rollBp(rng, 0)).toBe(false);
      expect(rollBp(rng, 10_000)).toBe(true);
    }
  });
  it('fires with about the given probability', async () => {
    const rng = createRng(5);
    let hits = 0;
    for (let i = 0; i < 20_000; i++) if (rollBp(rng, 2_500)) hits++;
    expect(Math.abs(hits - 5_000)).toBeLessThan(300);
  });
  it('rejects negative probabilities', async () => {
    expect(() => rollBp(createRng(1), -1)).toThrow(RangeError);
  });
});
