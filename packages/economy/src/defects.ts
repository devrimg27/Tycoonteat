/**
 * Hidden defects: a cheap subcontractor or low quality can leave them; a buyer who was not told
 * claims compensation weeks after handover.
 */
import { BP_ONE, DEFECTS, QUALITY_DEFECT_FACTOR_BP } from './economy.config';
import type { Quality, Subcontractor } from './construction';
import { applyBp, applyBps, type Kurus } from './money';
import { rollBp, type Rng } from './rng';
import { randomInRange } from './site';
import { assertInt, assertIntInRange, assertNonNegativeMoney } from './validate';

/** Probability (bp) that a single unit gets a hidden defect. */
export function defectChanceBp(subcontractor: Subcontractor, quality: Quality): number {
  assertIntInRange(subcontractor.defectRiskBp, 'defectRiskBp', 0, BP_ONE);
  return Math.min(
    BP_ONE,
    Math.floor((subcontractor.defectRiskBp * QUALITY_DEFECT_FACTOR_BP[quality]) / BP_ONE),
  );
}

/** A hidden defect rolled at the start of construction. */
export interface DefectRoll {
  /** Compensation the buyer will claim, as a share of the sale price. */
  compensationBp: number;
  /** Game days between handover and the complaint. */
  complaintDelayDays: number;
}

/** Rolls whether a unit gets a hidden defect and, if so, its compensation and complaint delay. */
export function rollDefect(rng: Rng, chanceBp: number): DefectRoll | null {
  if (!rollBp(rng, chanceBp)) {
    return null;
  }
  return {
    compensationBp: randomInRange(rng, DEFECTS.compensationBp),
    complaintDelayDays: randomInRange(rng, DEFECTS.complaintDelayDays),
  };
}

/** Compensation claimed for a defect on a unit sold at `price`. */
export function defectCompensation(price: Kurus, compensationBp: number): Kurus {
  assertNonNegativeMoney(price, 'price');
  assertInt(compensationBp, 'compensationBp');
  return applyBp(price, compensationBp);
}

/** Cost of repairing a defect before handover on a unit worth `unitValue`. */
export function defectRepairCost(unitValue: Kurus, compensationBp: number): Kurus {
  assertNonNegativeMoney(unitValue, 'unitValue');
  assertInt(compensationBp, 'compensationBp');
  return applyBps(unitValue, [compensationBp, DEFECTS.repairShareOfCompensationBp]);
}

/** Price a buyer pays for a unit when its defect is disclosed before the sale. */
export function disclosedPrice(price: Kurus): Kurus {
  assertNonNegativeMoney(price, 'price');
  return applyBp(price, BP_ONE - DEFECTS.disclosureDiscountBp);
}

/** Reputation after a buyer complaint (never below zero). */
export function reputationAfterComplaint(reputationBp: number): number {
  assertInt(reputationBp, 'reputationBp');
  return Math.max(0, reputationBp - DEFECTS.complaintReputationBp);
}
