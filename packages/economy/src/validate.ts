/** Input guards shared by all formulas. They throw RangeError on invalid input. */

/** Asserts that `value` is a safe integer >= `min`. */
export function assertInt(value: number, name: string, min = 0): void {
  if (!Number.isSafeInteger(value) || value < min) {
    throw new RangeError(`${name} must be a safe integer >= ${min}, got ${value}`);
  }
}

/** Asserts that `value` is an integer within [min, max]. */
export function assertIntInRange(value: number, name: string, min: number, max: number): void {
  assertInt(value, name, min);
  if (value > max) {
    throw new RangeError(`${name} must be <= ${max}, got ${value}`);
  }
}

/** Asserts that a bigint amount is not negative. */
export function assertNonNegativeMoney(value: bigint, name: string): void {
  if (value < 0n) {
    throw new RangeError(`${name} must not be negative, got ${value}`);
  }
}
