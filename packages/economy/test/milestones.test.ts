import { describe, expect, it } from 'vitest';
import { MILESTONE_KINDS, reachedFirstMillion } from '../src/milestones';
import { tl } from '../src/money';

describe('milestones', () => {
  it('lists the three moments', () => {
    expect(MILESTONE_KINDS).toEqual(['first_project', 'first_building', 'first_million']);
  });

  it('first million is ₺1M of growth over the starting capital', () => {
    expect(reachedFirstMillion(tl(10_999_999), tl(10_000_000))).toBe(false);
    expect(reachedFirstMillion(tl(11_000_000), tl(10_000_000))).toBe(true);
    expect(reachedFirstMillion(-tl(1), tl(10_000_000))).toBe(false);
    expect(() => reachedFirstMillion(0n, -1n)).toThrow(RangeError);
  });
});
