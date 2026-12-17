/** tr-TR display helpers for non-money values. Money formatting lives in packages/economy. */
import { groupThousands } from '@tycoon/economy';

/** "1.250 m²" */
export function formatArea(m2: number): string {
  return `${groupThousands(String(m2))} m²`;
}

/** Emsal from basis points: 15_000 -> "1,50". */
export function formatEmsal(bp: number): string {
  return (bp / 10_000).toFixed(2).replace('.', ',');
}

/** Distance: "470 m" or "2,4 km". */
export function formatDistance(m: number): string {
  if (m < 1_000) {
    return `${m} m`;
  }
  return `${(m / 1_000).toFixed(1).replace('.', ',')} km`;
}

/** Percentage from basis points: 5_000 -> "%50". */
export function formatPercentBp(bp: number): string {
  const value = bp / 100;
  return `%${Number.isInteger(value) ? value : value.toFixed(1).replace('.', ',')}`;
}

/** Integer with tr-TR grouping: 12500 -> "12.500". */
export function formatCount(n: number): string {
  return groupThousands(String(n));
}
