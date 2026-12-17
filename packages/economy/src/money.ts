/**
 * Money helpers. Money is always bigint kuruş; rates are integer basis points.
 */
import { BP_ONE, CENTS_PER_USD, KURUS_PER_TL } from './economy.config';
import { assertInt } from './validate';

export type Kurus = bigint;

const BP_BIG = BigInt(BP_ONE);

/** Whole Turkish lira to kuruş. Accepts a safe integer number or a bigint. */
export function tl(amount: number | bigint): Kurus {
  if (typeof amount === 'number') {
    if (!Number.isSafeInteger(amount)) {
      throw new RangeError(`TL amount must be a safe integer, got ${amount}`);
    }
    return BigInt(amount) * KURUS_PER_TL;
  }
  return amount * KURUS_PER_TL;
}

/** Kuruş to whole lira, rounded half away from zero. */
export function toWholeTL(amount: Kurus): bigint {
  return divRound(amount, KURUS_PER_TL);
}

/** Integer division rounded half away from zero. Throws on division by zero. */
export function divRound(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) {
    throw new RangeError('Division by zero');
  }
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const absRemainder2 = (remainder < 0n ? -remainder : remainder) * 2n;
  const absDenominator = denominator < 0n ? -denominator : denominator;
  if (absRemainder2 >= absDenominator) {
    const negative = numerator < 0n !== denominator < 0n;
    return negative ? quotient - 1n : quotient + 1n;
  }
  return quotient;
}

/** (a * b) / c with a single rounding (half away from zero) at the end. */
export function mulDiv(a: bigint, b: bigint, c: bigint): bigint {
  return divRound(a * b, c);
}

/** Applies a basis-point factor: amount * bp / 10,000, rounded once. */
export function applyBp(amount: Kurus, bp: number): Kurus {
  assertInt(bp, 'bp', Number.MIN_SAFE_INTEGER);
  return mulDiv(amount, BigInt(bp), BP_BIG);
}

/** Applies several basis-point factors with a single rounding at the end. */
export function applyBps(amount: Kurus, bps: readonly number[]): Kurus {
  let numerator = amount;
  let denominator = 1n;
  for (const bp of bps) {
    assertInt(bp, 'bp', Number.MIN_SAFE_INTEGER);
    numerator *= BigInt(bp);
    denominator *= BP_BIG;
  }
  return divRound(numerator, denominator);
}

/** Smallest of the given amounts. */
export function minMoney(first: Kurus, ...rest: Kurus[]): Kurus {
  return rest.reduce((m, v) => (v < m ? v : m), first);
}

/** Largest of the given amounts. */
export function maxMoney(first: Kurus, ...rest: Kurus[]): Kurus {
  return rest.reduce((m, v) => (v > m ? v : m), first);
}

/** Clamps an amount into [low, high]. */
export function clampMoney(value: Kurus, low: Kurus, high: Kurus): Kurus {
  if (low > high) {
    throw new RangeError(`clamp low (${low}) must be <= high (${high})`);
  }
  return value < low ? low : value > high ? high : value;
}

/** Sum of amounts (0 for an empty list). */
export function sumMoney(amounts: readonly Kurus[]): Kurus {
  return amounts.reduce((s, v) => s + v, 0n);
}

/** Groups digits of a non-negative integer string with '.' as in tr-TR. */
export function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Full tr-TR string of an amount in minor units: "₺1.840.000", "₺845,50" (minor part only when non-zero). */
export function formatMoneyFull(amount: bigint, symbol: string, minorPerMajor: bigint): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const major = abs / minorPerMajor;
  const minor = abs % minorPerMajor;
  const fraction = minor === 0n ? '' : `,${minor.toString().padStart(2, '0')}`;
  return `${negative ? '-' : ''}${symbol}${groupThousands(major.toString())}${fraction}`;
}

/** Full tr-TR lira string: "₺1.840.000" or "₺845,50". */
export function formatTLFull(amount: Kurus): string {
  return formatMoneyFull(amount, '₺', KURUS_PER_TL);
}

/** Compact unit labels, largest first, with their size in major units. */
const COMPACT_UNITS: readonly { label: string; major: bigint }[] = [
  { label: 'Tn', major: 10n ** 12n },
  { label: 'Mr', major: 10n ** 9n },
  { label: 'Mn', major: 10n ** 6n },
];

/**
 * Compact tr-TR string with three significant digits and trailing zeros trimmed:
 * "₺1,84 Mn", "₺3,2 Mr", "$250 Mn". Amounts below one million use the full format.
 */
export function formatMoneyCompact(amount: bigint, symbol: string, minorPerMajor: bigint): string {
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const sign = negative ? '-' : '';
  const index = COMPACT_UNITS.findIndex((unit) => abs >= unit.major * minorPerMajor);
  if (index === -1) {
    return sign + formatMoneyFull(abs, symbol, minorPerMajor);
  }
  const first = formatInUnit(abs, index, symbol, minorPerMajor);
  // A rounding carry (999,6 Mn) moves up one unit and is shown as "1 Mr".
  const text =
    first.carried && index > 0
      ? formatInUnit(abs, index - 1, symbol, minorPerMajor).text
      : first.text;
  return sign + text;
}

/** Formats a non-negative amount in COMPACT_UNITS[index] with three significant digits. */
function formatInUnit(
  abs: bigint,
  index: number,
  symbol: string,
  minorPerMajor: bigint,
): { text: string; carried: boolean } {
  const unit = COMPACT_UNITS[index] as { label: string; major: bigint };
  const unitMinor = unit.major * minorPerMajor;
  const intDigits = (abs / unitMinor).toString().length;
  const fractionDigits = Math.max(0, 3 - intDigits);
  const scale = 10n ** BigInt(fractionDigits);
  const rounded = divRound(abs * scale, unitMinor);
  const intPart = rounded / scale;
  const fracPart = (rounded % scale).toString().padStart(fractionDigits, '0').replace(/0+$/, '');
  const fracText = fracPart === '' ? '' : `,${fracPart}`;
  return {
    // A no-break space keeps the amount and its unit on one line.
    text: `${symbol}${groupThousands(intPart.toString())}${fracText}\u00a0${unit.label}`,
    carried: rounded >= 1000n * scale,
  };
}

/** Compact lira string: "₺1,84 Mn", "₺3,2 Mr". */
export function formatTL(amount: Kurus): string {
  return formatMoneyCompact(amount, '₺', KURUS_PER_TL);
}

/** US dollar cents from kuruş at a rate given in kuruş per dollar. */
export function kurusToUsdCents(amount: Kurus, kurusPerUsd: bigint): bigint {
  if (kurusPerUsd <= 0n) {
    throw new RangeError(`kurusPerUsd must be positive, got ${kurusPerUsd}`);
  }
  return mulDiv(amount, CENTS_PER_USD, kurusPerUsd);
}

/** Compact dollar string: "$1,84 Mn", "$3,2 Mr". */
export function formatUSD(cents: bigint): string {
  return formatMoneyCompact(cents, '$', CENTS_PER_USD);
}
