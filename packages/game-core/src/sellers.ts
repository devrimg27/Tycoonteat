/** NPC plot owners: creation and the lazily evaluated refusal window. */
import {
  OWNER_TRAITS,
  createNegotiator,
  randomInt,
  restorePatience,
  type Rng,
  HOME_COUNTRY,
  abroadPersonName,
  type CountryId,
} from '@tycoon/economy';
import { OWNER_FIRST_NAMES, OWNER_LAST_NAMES } from './game.config';
import type { Seller } from './types';

/** Draws the name of a fictional person of a country: a plot owner, a home buyer, a manager. */
export function personName(rng: Rng, country: CountryId): string {
  if (country !== HOME_COUNTRY) return abroadPersonName(rng, country);
  const first = OWNER_FIRST_NAMES[randomInt(rng, OWNER_FIRST_NAMES.length)] as string;
  const last = OWNER_LAST_NAMES[randomInt(rng, OWNER_LAST_NAMES.length)] as string;
  return `${first} ${last}`;
}

/** Rolls a fictional owner with a trait-driven negotiator for a plot with the given opening ask. */
export function createSeller(
  rng: Rng,
  openingAsk: bigint,
  country: CountryId = HOME_COUNTRY,
): Seller {
  const name = personName(rng, country);
  const trait = OWNER_TRAITS[randomInt(rng, OWNER_TRAITS.length)] as Seller['negotiator']['trait'];
  return {
    name,
    negotiator: createNegotiator(rng, openingAsk, trait),
    refusesUntilMs: null,
    lastOffer: null,
    lastOutcome: null,
    floorForLandShareBp: null,
  };
}

/** True while the owner refuses to talk at `nowMs`. */
export function isRefusing(seller: Seller, nowMs: number): boolean {
  return seller.refusesUntilMs !== null && nowMs < seller.refusesUntilMs;
}

/**
 * The seller as seen at `nowMs`: once a refusal window has passed, patience is restored and the
 * conversation starts fresh. Computed on access, so no timer or per-day update is needed.
 */
export function currentSeller(seller: Seller, nowMs: number): Seller {
  if (seller.refusesUntilMs === null || nowMs < seller.refusesUntilMs) {
    return seller;
  }
  return {
    ...seller,
    negotiator: restorePatience(seller.negotiator),
    refusesUntilMs: null,
    lastOffer: null,
    lastOutcome: null,
  };
}
