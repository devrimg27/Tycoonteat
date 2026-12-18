import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  applyBp,
  applyBps,
  clampMoney,
  divRound,
  formatTL,
  formatTLFull,
  groupThousands,
  maxMoney,
  minMoney,
  mulDiv,
  sumMoney,
  tl,
  toWholeTL,
  kurusToUsdCents,
  formatUSD,
  formatMoneyFull,
  formatMoneyCompact,
} from '../src/money';

describe('tl / toWholeTL', () => {
  it('converts whole lira to kuruş', async () => {
    expect(tl(10_000_000)).toBe(1_000_000_000n);
    expect(tl(5n)).toBe(500n);
    expect(tl(-3)).toBe(-300n);
  });
  it('rejects non-integer or unsafe numbers', async () => {
    expect(() => tl(1.5)).toThrow(RangeError);
    expect(() => tl(2 ** 60)).toThrow(RangeError);
  });
  it('rounds kuruş to whole lira half away from zero', async () => {
    expect(toWholeTL(149n)).toBe(1n);
    expect(toWholeTL(150n)).toBe(2n);
    expect(toWholeTL(-150n)).toBe(-2n);
  });
  it('round-trips', async () => {
    await fc.assert(fc.property(fc.bigInt(), (n) => toWholeTL(tl(n)) === n));
  });
});

describe('divRound', () => {
  it('rounds half away from zero for every sign combination', async () => {
    expect(divRound(5n, 2n)).toBe(3n);
    expect(divRound(-5n, 2n)).toBe(-3n);
    expect(divRound(5n, -2n)).toBe(-3n);
    expect(divRound(-5n, -2n)).toBe(3n);
    expect(divRound(4n, 3n)).toBe(1n);
    expect(divRound(-4n, 3n)).toBe(-1n);
    expect(divRound(0n, 7n)).toBe(0n);
  });
  it('throws on division by zero', async () => {
    expect(() => divRound(1n, 0n)).toThrow(/Division by zero/);
  });
  it('is within half a unit of the exact quotient', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt(),
        fc.bigInt().filter((d) => d !== 0n),
        (n, d) => {
          const q = divRound(n, d);
          const err = n * 2n - q * d * 2n;
          const absErr = err < 0n ? -err : err;
          const absD = d < 0n ? -d : d;
          return absErr <= absD;
        },
      ),
    );
  });
});

describe('mulDiv / applyBp / applyBps', () => {
  it('rounds once at the end', async () => {
    expect(mulDiv(10n, 3n, 4n)).toBe(8n);
    expect(applyBp(1_000n, 2_500)).toBe(250n);
    expect(applyBp(1n, 5_000)).toBe(1n);
    expect(applyBp(100n, -500)).toBe(-5n);
    expect(applyBps(3n, [5_000, 5_000])).toBe(1n);
    expect(applyBps(777n, [])).toBe(777n);
  });
  it('rejects non-integer basis points', async () => {
    expect(() => applyBp(1n, 0.5)).toThrow(RangeError);
    expect(() => applyBps(1n, [10_000, 1.5])).toThrow(RangeError);
  });
  it('applyBps of one factor equals applyBp', async () => {
    await fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 10n ** 15n }),
        fc.integer({ min: 0, max: 50_000 }),
        (a, bp) => applyBps(a, [bp]) === applyBp(a, bp),
      ),
    );
  });
});

describe('min / max / clamp / sum', () => {
  it('work on bigint amounts', async () => {
    expect(minMoney(3n, 1n, 2n)).toBe(1n);
    expect(minMoney(3n)).toBe(3n);
    expect(maxMoney(3n, 5n, 2n)).toBe(5n);
    expect(clampMoney(5n, 0n, 3n)).toBe(3n);
    expect(clampMoney(-5n, 0n, 3n)).toBe(0n);
    expect(clampMoney(2n, 0n, 3n)).toBe(2n);
    expect(sumMoney([])).toBe(0n);
    expect(sumMoney([1n, 2n, 3n])).toBe(6n);
  });
  it('rejects an inverted clamp range', async () => {
    expect(() => clampMoney(1n, 3n, 0n)).toThrow(RangeError);
  });
});

describe('formatting', () => {
  it('joins amount and unit with a no-break space', async () => {
    expect(formatTL(tl(1_840_000))).toBe('₺1,84\u00a0Mn');
  });
  it('groups thousands with dots', async () => {
    expect(groupThousands('1')).toBe('1');
    expect(groupThousands('1000')).toBe('1.000');
    expect(groupThousands('1840000')).toBe('1.840.000');
  });
  it('formats full amounts in tr-TR', async () => {
    expect(formatTLFull(tl(1_840_000))).toBe('₺1.840.000');
    expect(formatTLFull(84_550n)).toBe('₺845,50');
    expect(formatTLFull(5n)).toBe('₺0,05');
    expect(formatTLFull(-tl(12_500))).toBe('-₺12.500');
  });
  it('formats compact amounts as in the spec', async () => {
    expect(formatTL(tl(1_840_000))).toBe('₺1,84\u00a0Mn');
    expect(formatTL(tl(3_200_000_000))).toBe('₺3,2\u00a0Mr');
    expect(formatTL(tl(10_000_000))).toBe('₺10\u00a0Mn');
    expect(formatTL(tl(250_000_000))).toBe('₺250\u00a0Mn');
    expect(formatTL(tl(1_000_000))).toBe('₺1\u00a0Mn');
    expect(formatTL(tl(12_345_678))).toBe('₺12,3\u00a0Mn');
    expect(formatTL(tl(1_845_000))).toBe('₺1,85\u00a0Mn');
    expect(formatTL(tl(2_500_000_000_000))).toBe('₺2,5\u00a0Tn');
    expect(formatTL(tl(4_560_000_000_000_000))).toBe('₺4.560\u00a0Tn');
  });
  it('carries rounding into the next unit', async () => {
    expect(formatTL(tl(999_600_000))).toBe('₺1\u00a0Mr');
    expect(formatTL(tl(999_999_999_999))).toBe('₺1\u00a0Tn');
    expect(formatTL(tl(999_400_000))).toBe('₺999\u00a0Mn');
  });
  it('uses the full format below one million and handles negatives', async () => {
    expect(formatTL(tl(999_999))).toBe('₺999.999');
    expect(formatTL(0n)).toBe('₺0');
    expect(formatTL(-tl(1_840_000))).toBe('-₺1,84\u00a0Mn');
    expect(formatTL(-tl(500))).toBe('-₺500');
  });
});

describe('USD', () => {
  it('converts kuruş to cents at a rate', async () => {
    expect(kurusToUsdCents(tl(42_500), 4_250n)).toBe(100_000n);
    expect(kurusToUsdCents(tl(10_000_000), 4_250n)).toBe(23_529_412n);
    expect(() => kurusToUsdCents(1n, 0n)).toThrow(RangeError);
  });
  it('formats dollars compactly and fully', async () => {
    expect(formatUSD(184_000_000n)).toBe('$1,84\u00a0Mn');
    expect(formatUSD(320_000_000_000n)).toBe('$3,2\u00a0Mr');
    expect(formatUSD(23_529_412n)).toBe('$235.294,12');
    expect(formatMoneyFull(-150n, '$', 100n)).toBe('-$1,50');
    expect(formatMoneyCompact(-(10n ** 8n), '$', 100n)).toBe('-$1\u00a0Mn');
  });
});
