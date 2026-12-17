/**
 * Soil survey: a cheap one can report the wrong soil; a detailed one is accurate but costly.
 */
import {
  FOUNDATION_SHARE_BP,
  SOIL_FOUNDATION_FACTOR_BP,
  SOIL_TYPES,
  SURVEY,
  BP_ONE,
} from './economy.config';
import { applyBps, type Kurus } from './money';
import { randomInt, rollBp, type Rng } from './rng';
import { assertInt, assertNonNegativeMoney } from './validate';

export type SoilType = (typeof SOIL_TYPES)[number];
export type SurveyKind = 'cheap' | 'detailed';

/** Price of a survey on a plot of the given area. */
export function surveyCost(kind: SurveyKind, areaM2: number): Kurus {
  assertInt(areaM2, 'areaM2');
  if (kind === 'cheap') {
    return SURVEY.cheapCost;
  }
  return SURVEY.detailedFixedCost + SURVEY.detailedCostPerM2 * BigInt(areaM2);
}

/** Game days a survey takes. */
export function surveyDurationDays(kind: SurveyKind): number {
  return kind === 'cheap' ? SURVEY.cheapDays : SURVEY.detailedDays;
}

/** Probability (bp) that a survey of this kind reports the wrong soil. */
export function surveyErrorBp(kind: SurveyKind): number {
  return kind === 'cheap' ? SURVEY.cheapErrorBp : SURVEY.detailedErrorBp;
}

/** Result of running a survey. `correct` is hidden from the player; only `reported` is shown. */
export interface SurveyResult {
  reported: SoilType;
  correct: boolean;
}

/**
 * Runs a survey against the true soil. With the kind's error probability it reports one of the
 * other soil types, chosen uniformly.
 */
export function runSurvey(rng: Rng, kind: SurveyKind, trueSoil: SoilType): SurveyResult {
  if (!rollBp(rng, surveyErrorBp(kind))) {
    return { reported: trueSoil, correct: true };
  }
  const others = SOIL_TYPES.filter((soil) => soil !== trueSoil);
  return { reported: others[randomInt(rng, others.length)] as SoilType, correct: false };
}

/**
 * Extra (or saved) foundation cost caused by the actual soil, relative to firm soil:
 * buildingCost × foundation share × (soil factor − 1).
 */
export function soilFoundationAdjustment(buildingCost: Kurus, soil: SoilType): Kurus {
  assertNonNegativeMoney(buildingCost, 'buildingCost');
  return applyBps(buildingCost, [FOUNDATION_SHARE_BP, SOIL_FOUNDATION_FACTOR_BP[soil] - BP_ONE]);
}
