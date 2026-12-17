/**
 * Seeded, serialisable pseudo-random number generator (mulberry32).
 * All randomness in the economy comes through an injected `Rng`, never Math.random.
 */
import { BP_ONE } from './economy.config';
import { assertInt } from './validate';

export interface Rng {
  /** Next uniformly distributed unsigned 32-bit integer. */
  nextUint32(): number;
  /** Current internal state; feeding it to `createRng` resumes the exact sequence. */
  state(): number;
}

/** One mulberry32 step: returns the output and the next state. Pure. */
export function mulberry32Step(state: number): { value: number; next: number } {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = (t ^ (t >>> 14)) >>> 0;
  return { value, next };
}

/** Creates a generator from a 32-bit seed (or a saved state). */
export function createRng(seed: number): Rng {
  assertInt(seed, 'seed');
  let current = seed >>> 0;
  return {
    nextUint32() {
      const step = mulberry32Step(current);
      current = step.next;
      return step.value;
    },
    state() {
      return current;
    },
  };
}

/** Uniform integer in [0, maxExclusive). maxExclusive must be in [1, 2^32]. */
export function randomInt(rng: Rng, maxExclusive: number): number {
  assertInt(maxExclusive, 'maxExclusive', 1);
  if (maxExclusive > 2 ** 32) {
    throw new RangeError(`maxExclusive must be <= 2^32, got ${maxExclusive}`);
  }
  // Multiply-shift mapping: unbiased enough for game use and branch-free.
  return Math.floor((rng.nextUint32() * maxExclusive) / 2 ** 32);
}

/** Returns true with probability `bp` / 10,000. */
export function rollBp(rng: Rng, bp: number): boolean {
  assertInt(bp, 'bp');
  return randomInt(rng, BP_ONE) < bp;
}
