import { describe, expect, it } from 'vitest';
import {
  formatArea,
  formatCount,
  formatDistance,
  formatEmsal,
  formatPercentBp,
} from '../src/game/format';

describe('format helpers', () => {
  it('format areas, emsal, distances, percentages and counts in tr-TR', () => {
    expect(formatArea(1250)).toBe('1.250 m²');
    expect(formatEmsal(15_000)).toBe('1,50');
    expect(formatDistance(470)).toBe('470 m');
    expect(formatDistance(2_450)).toBe('2,5 km');
    expect(formatPercentBp(5_000)).toBe('%50');
    expect(formatPercentBp(1_250)).toBe('%12,5');
    expect(formatCount(12_500)).toBe('12.500');
  });
});
