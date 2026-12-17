import { describe, expect, it } from 'vitest';
import { assertInt, assertIntInRange, assertNonNegativeMoney } from '../src/validate';

describe('assertInt', () => {
  it('accepts safe integers at or above the minimum', () => {
    expect(() => assertInt(0, 'x')).not.toThrow();
    expect(() => assertInt(-5, 'x', -10)).not.toThrow();
  });
  it('rejects fractions, NaN, unsafe and too-small values', () => {
    expect(() => assertInt(1.5, 'x')).toThrow(RangeError);
    expect(() => assertInt(Number.NaN, 'x')).toThrow(RangeError);
    expect(() => assertInt(2 ** 60, 'x')).toThrow(RangeError);
    expect(() => assertInt(-1, 'x')).toThrow(/x must be a safe integer >= 0/);
  });
});

describe('assertIntInRange', () => {
  it('accepts values inside the range and rejects outside', () => {
    expect(() => assertIntInRange(5, 'x', 0, 5)).not.toThrow();
    expect(() => assertIntInRange(6, 'x', 0, 5)).toThrow(/x must be <= 5/);
    expect(() => assertIntInRange(-1, 'x', 0, 5)).toThrow(RangeError);
  });
});

describe('assertNonNegativeMoney', () => {
  it('rejects negative amounts only', () => {
    expect(() => assertNonNegativeMoney(0n, 'm')).not.toThrow();
    expect(() => assertNonNegativeMoney(-1n, 'm')).toThrow(/m must not be negative/);
  });
});
