/**
 * Construction cost, duration and subcontractor walk-off risk.
 */
import {
  AMENITY_COST,
  BP_ONE,
  CONSTRUCTION,
  DAYS_PER_MONTH,
  QUALITY_COST_FACTOR_BP,
  QUALITY_DURATION_FACTOR_BP,
  type AMENITIES,
  type QUALITY_LEVELS,
} from './economy.config';
import { applyBp, applyBps, sumMoney, type Kurus } from './money';
import { randomInt, rollBp, type Rng } from './rng';
import { assertInt, assertIntInRange, assertNonNegativeMoney } from './validate';

export type Quality = (typeof QUALITY_LEVELS)[number];
export type Amenity = (typeof AMENITIES)[number];

/** A subcontractor's economic profile (see SUBCONTRACTOR_PROFILES for reference tiers). */
export interface Subcontractor {
  /** Cost multiplier in bp (10_000 = market price). */
  costFactorBp: number;
  /** Work speed multiplier in bp (10_000 = market speed). Must be > 0. */
  speedFactorBp: number;
  /** Probability of walking off per game month of work, in bp. */
  walkOffRiskBpPerMonth: number;
  /** Probability of leaving a hidden defect in each unit, in bp, before the quality factor. */
  defectRiskBp: number;
}

function assertSubcontractor(sub: Subcontractor): void {
  assertInt(sub.costFactorBp, 'costFactorBp');
  assertInt(sub.speedFactorBp, 'speedFactorBp', 1);
  assertIntInRange(sub.walkOffRiskBpPerMonth, 'walkOffRiskBpPerMonth', 0, BP_ONE);
  assertIntInRange(sub.defectRiskBp, 'defectRiskBp', 0, BP_ONE);
}

/** Cost of one amenity for a building of the given gross m². */
export function amenityCost(amenity: Amenity, grossM2: number): Kurus {
  assertInt(grossM2, 'grossM2');
  const cost = AMENITY_COST[amenity];
  return cost.fixed + cost.perM2 * BigInt(grossM2);
}

export interface ConstructionCostInput {
  /** Gross buildable m². */
  grossM2: number;
  /** Base cost per gross m² at standard quality (fed by commodity prices later). */
  baseCostPerM2: Kurus;
  quality: Quality;
  subcontractor: Subcontractor;
  /** Amenities; duplicates are counted once. */
  amenities: readonly Amenity[];
  /** Price level (bp) of the amenities in the country; 10,000 when left out. */
  amenityLevelBp?: number;
}

/** Building cost without amenities: m² × base × quality factor × subcontractor factor. */
export function buildingCost(input: ConstructionCostInput): Kurus {
  assertInt(input.grossM2, 'grossM2');
  assertNonNegativeMoney(input.baseCostPerM2, 'baseCostPerM2');
  assertSubcontractor(input.subcontractor);
  return applyBps(BigInt(input.grossM2) * input.baseCostPerM2, [
    QUALITY_COST_FACTOR_BP[input.quality],
    input.subcontractor.costFactorBp,
  ]);
}

/** Total construction cost: building cost + amenities. */
export function constructionCost(input: ConstructionCostInput): Kurus {
  const unique = [...new Set(input.amenities)];
  const amenities = sumMoney(unique.map((amenity) => amenityCost(amenity, input.grossM2)));
  return buildingCost(input) + applyBp(amenities, input.amenityLevelBp ?? BP_ONE);
}

export interface DurationInput {
  grossM2: number;
  quality: Quality;
  subcontractor: Subcontractor;
}

/** Construction duration in whole game days: (fixed + m² / daily rate) × quality / speed. */
export function constructionDurationDays(input: DurationInput): number {
  assertInt(input.grossM2, 'grossM2');
  assertSubcontractor(input.subcontractor);
  const baseDays = CONSTRUCTION.fixedDays + Math.ceil(input.grossM2 / CONSTRUCTION.m2PerDay);
  return Math.ceil(
    (baseDays * QUALITY_DURATION_FACTOR_BP[input.quality]) / input.subcontractor.speedFactorBp,
  );
}

/** Probability (bp) that the subcontractor walks off during a project of the given length. */
export function walkOffRiskBp(subcontractor: Subcontractor, durationDays: number): number {
  assertSubcontractor(subcontractor);
  assertInt(durationDays, 'durationDays');
  const risk = Math.floor((subcontractor.walkOffRiskBpPerMonth * durationDays) / DAYS_PER_MONTH);
  return Math.min(CONSTRUCTION.maxWalkOffRiskBp, risk);
}

/** Outcome of the walk-off roll: if it happens, on which project day (0-based). */
export type WalkOffOutcome = { walksOff: false } | { walksOff: true; day: number };

/** Rolls whether (and when) the subcontractor walks off, using the injected RNG. */
export function rollWalkOff(
  rng: Rng,
  subcontractor: Subcontractor,
  durationDays: number,
): WalkOffOutcome {
  const risk = walkOffRiskBp(subcontractor, durationDays);
  if (durationDays === 0 || !rollBp(rng, risk)) {
    return { walksOff: false };
  }
  return { walksOff: true, day: randomInt(rng, durationDays) };
}
