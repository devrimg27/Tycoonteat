import { describe, expect, it } from 'vitest';
import {
  defectChanceBp,
  defectCompensation,
  defectRepairCost,
  disclosedPrice,
  reputationAfterComplaint,
  rollDefect,
} from '../src/defects';
import { DEFECTS, SUBCONTRACTOR_PROFILES } from '../src/economy.config';
import type { Rng } from '../src/rng';
import { tl } from '../src/money';

function constantRng(value: number): Rng {
  return { nextUint32: () => value, state: () => value };
}

describe('defectChanceBp', () => {
  it('grows with a cheap subcontractor and low quality', () => {
    expect(defectChanceBp(SUBCONTRACTOR_PROFILES.standard, 'standard')).toBe(800);
    expect(defectChanceBp(SUBCONTRACTOR_PROFILES.cheap, 'economy')).toBe(4_000);
    expect(defectChanceBp(SUBCONTRACTOR_PROFILES.premium, 'luxury')).toBe(80);
  });
  it('is capped at certainty and validates the risk', () => {
    const sloppy = { ...SUBCONTRACTOR_PROFILES.cheap, defectRiskBp: 10_000 };
    expect(defectChanceBp(sloppy, 'economy')).toBe(10_000);
    expect(() => defectChanceBp({ ...sloppy, defectRiskBp: 10_001 }, 'economy')).toThrow(
      RangeError,
    );
  });
});

describe('rollDefect', () => {
  it('returns null when the roll fails', () => {
    expect(rollDefect(constantRng(0xffff_ffff), 5_000)).toBeNull();
    expect(rollDefect(constantRng(0), 0)).toBeNull();
  });
  it('rolls compensation and complaint delay inside their ranges', () => {
    expect(rollDefect(constantRng(0), 5_000)).toEqual({
      compensationBp: DEFECTS.compensationBp[0],
      complaintDelayDays: DEFECTS.complaintDelayDays[0],
    });
  });
});

describe('defect money', () => {
  it('compensation is a share of the sale price', () => {
    expect(defectCompensation(tl(1_000_000), 1_000)).toBe(tl(100_000));
    expect(() => defectCompensation(-1n, 1_000)).toThrow(RangeError);
    expect(() => defectCompensation(1n, 0.5)).toThrow(RangeError);
  });
  it('a repair costs less than the compensation it avoids', () => {
    expect(defectRepairCost(tl(1_000_000), 1_000)).toBe(tl(60_000));
    expect(() => defectRepairCost(-1n, 1_000)).toThrow(RangeError);
    expect(() => defectRepairCost(1n, 0.5)).toThrow(RangeError);
  });
  it('disclosure lowers the price', () => {
    expect(disclosedPrice(tl(1_000_000))).toBe(tl(920_000));
    expect(() => disclosedPrice(-1n)).toThrow(RangeError);
  });
  it('a complaint costs reputation, never below zero', () => {
    expect(reputationAfterComplaint(5_000)).toBe(4_850);
    expect(reputationAfterComplaint(100)).toBe(0);
    expect(() => reputationAfterComplaint(0.5)).toThrow(RangeError);
  });
});
