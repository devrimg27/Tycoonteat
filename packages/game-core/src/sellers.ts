/** NPC plot owners: creation and the lazily evaluated refusal window. */
import {
  OWNER_TRAITS,
  createNegotiator,
  randomInt,
  restorePatience,
  type Rng,
} from '@tycoon/economy';
import { OWNER_FIRST_NAMES, OWNER_LAST_NAMES } from './game.config';
import type { Seller } from './types';

/** Rolls a fictional owner with a trait-driven negotiator for a plot with the given opening ask. */
export function createSeller(rng: Rng, openingAsk: bigint): Seller {
  const first = OWNER_FIRST_NAMES[randomInt(rng, OWNER_FIRST_NAMES.length)] as string;
  const last = OWNER_LAST_NAMES[randomInt(rng, OWNER_LAST_NAMES.length)] as string;
  const trait = OWNER_TRAITS[randomInt(rng, OWNER_TRAITS.length)] as Seller['negotiator']['trait'];
  return {
    name: `${first} ${last}`,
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
