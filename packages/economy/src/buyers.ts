/**
 * Target buyer groups: how well a unit fits the group a project is marketed to.
 */
import { BP_ONE, TARGET_BUYER_PROFILES, type TARGET_BUYERS } from './economy.config';
import type { Amenity, Quality } from './construction';
import type { UnitType } from './demand';
import { assertInt } from './validate';

export type TargetBuyer = (typeof TARGET_BUYERS)[number];

/** Fit of one unit to its target buyer group. */
export interface BuyerFit {
  /** Price multiplier in bp (10_000 = neutral). */
  priceBp: number;
  /** Monthly demand multiplier in bp (10_000 = neutral). */
  demandBp: number;
}

/**
 * Fit of a unit type with the given quality and amenities to a buyer group: type × quality price
 * factors plus a bonus for each amenity the group wants (duplicates count once).
 */
export function targetBuyerFit(
  buyer: TargetBuyer,
  type: UnitType,
  quality: Quality,
  amenities: readonly Amenity[],
): BuyerFit {
  const profile = TARGET_BUYER_PROFILES[buyer];
  const wanted: readonly Amenity[] = profile.wantedAmenities;
  const matches = new Set(amenities.filter((amenity) => wanted.includes(amenity))).size;
  return {
    priceBp:
      Math.floor((profile.typePriceBp[type] * profile.qualityPriceBp[quality]) / BP_ONE) +
      matches * profile.amenityBonusBp,
    demandBp: profile.typeDemandBp[type],
  };
}

/** Quality price factor combined with a buyer-fit price factor. */
export function fittedPriceFactorBp(qualityFactorBp: number, fitPriceBp: number): number {
  assertInt(qualityFactorBp, 'qualityFactorBp');
  assertInt(fitPriceBp, 'fitPriceBp');
  return Math.floor((qualityFactorBp * fitPriceBp) / BP_ONE);
}

/** District monthly demand for a unit type, scaled by the buyer-fit demand factor. */
export function fittedMonthlyDemand(monthlyDemand: number, fitDemandBp: number): number {
  assertInt(monthlyDemand, 'monthlyDemand');
  assertInt(fitDemandBp, 'fitDemandBp');
  return Math.floor((monthlyDemand * fitDemandBp) / BP_ONE);
}
