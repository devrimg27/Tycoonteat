/**
 * Company reputation: how it moves with deliveries and what it changes (sale speed, buyers'
 * willingness to pay). Complaints are in defects.ts, floor-for-land shares in negotiation.ts and
 * loan rates in loans.ts (through the credit score).
 */
import { BP_ONE, DAYS_PER_WEEK_FOR_REPUTATION, REPUTATION } from './economy.config';
import type { Quality } from './construction';
import { assertInt, assertIntInRange } from './validate';

/** Clamps a reputation value into 0..10,000 bp. */
export function clampReputation(reputationBp: number): number {
  return Math.min(BP_ONE, Math.max(0, Math.trunc(reputationBp)));
}

/** Monthly demand multiplier (bp) at a reputation: 7,000 at 0%, 10,000 at 50%, 13,000 at 100%. */
export function reputationDemandBp(reputationBp: number): number {
  assertIntInRange(reputationBp, 'reputationBp', 0, BP_ONE);
  const span = REPUTATION.demandAtMaxBp - REPUTATION.demandAtZeroBp;
  return REPUTATION.demandAtZeroBp + Math.floor((span * reputationBp) / BP_ONE);
}

/** Monthly demand after a demand multiplier (bp), rounded down. */
export function scaledDemand(monthlyDemand: number, factorBp: number): number {
  assertInt(monthlyDemand, 'monthlyDemand');
  assertInt(factorBp, 'factorBp');
  return Math.floor((monthlyDemand * factorBp) / BP_ONE);
}

/**
 * Reputation change when a building is delivered: a quality term, plus an on-time bonus or a
 * penalty per started week of delay (capped).
 */
export function deliveryReputationDeltaBp(quality: Quality, lateDays: number): number {
  assertInt(lateDays, 'lateDays');
  const qualityDelta = REPUTATION.deliveryQualityBp[quality];
  if (lateDays === 0) {
    return qualityDelta + REPUTATION.onTimeBonusBp;
  }
  const weeks = Math.ceil(lateDays / DAYS_PER_WEEK_FOR_REPUTATION);
  return qualityDelta - Math.min(REPUTATION.maxLatePenaltyBp, weeks * REPUTATION.lateBpPerWeek);
}

/** Reputation after a delivery, clamped to 0..100%. */
export function reputationAfterDelivery(
  reputationBp: number,
  quality: Quality,
  lateDays: number,
): number {
  assertIntInRange(reputationBp, 'reputationBp', 0, BP_ONE);
  return clampReputation(reputationBp + deliveryReputationDeltaBp(quality, lateDays));
}

/**
 * Shift (bp, may be negative) of a buyer's highest acceptable price by reputation: 0 at 50%,
 * ±buyerReserveShiftBp at 100% / 0%.
 */
export function buyerReserveShiftBp(reputationBp: number): number {
  assertIntInRange(reputationBp, 'reputationBp', 0, BP_ONE);
  return Math.trunc(((reputationBp - BP_ONE / 2) * REPUTATION.buyerReserveShiftBp) / (BP_ONE / 2));
}
