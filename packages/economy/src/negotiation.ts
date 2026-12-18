/**
 * Negotiation with an NPC (plot owner, later buyers). The owner has a hidden reserve price and a
 * patience budget set by its trait. Each offer is answered with acceptance, a counter offer, an
 * insulted silence (lowball) or a refusal once patience runs out.
 */
import { BP_ONE, NEGOTIATION, OWNER_TRAIT_PROFILES, type OWNER_TRAITS } from './economy.config';
import { applyBp, mulDiv, type Kurus } from './money';
import { randomInt, type Rng } from './rng';
import { assertInt, assertNonNegativeMoney } from './validate';

export type OwnerTrait = (typeof OWNER_TRAITS)[number];

/** Negotiation state of one NPC. `reservePrice` must never be shown to the player. */
export interface Negotiator {
  trait: OwnerTrait;
  reservePrice: Kurus;
  /** Price the NPC currently asks; only ever moves down, never below the reserve. */
  currentAsk: Kurus;
  patience: number;
  maxPatience: number;
}

export type OfferOutcome =
  | { kind: 'accepted'; price: Kurus }
  | { kind: 'counter'; ask: Kurus; patienceLost: number }
  | { kind: 'insulted'; ask: Kurus; patienceLost: number }
  | { kind: 'refused'; patienceLost: number };

/** Uniform integer in an inclusive range. */
function rollRange(rng: Rng, [low, high]: readonly [number, number]): number {
  return low + randomInt(rng, high - low + 1);
}

/** Rolls a new negotiator for an item with the given opening ask and trait. */
export function createNegotiator(rng: Rng, openingAsk: Kurus, trait: OwnerTrait): Negotiator {
  assertNonNegativeMoney(openingAsk, 'openingAsk');
  const profile = OWNER_TRAIT_PROFILES[trait];
  const patience = rollRange(rng, profile.patience);
  return {
    trait,
    reservePrice: applyBp(openingAsk, rollRange(rng, profile.reserveBp)),
    currentAsk: openingAsk,
    patience,
    maxPatience: patience,
  };
}

/** True if the offer is so far under the reserve that the NPC takes it as an insult. */
export function isLowball(negotiator: Negotiator, offer: Kurus): boolean {
  const margin = OWNER_TRAIT_PROFILES[negotiator.trait].lowballMarginBp;
  return offer < applyBp(negotiator.reservePrice, BP_ONE - margin);
}

/** Lowest offer the offer slider allows for the current ask. */
export function minOffer(negotiator: Negotiator): Kurus {
  return applyBp(negotiator.currentAsk, NEGOTIATION.minOfferShareBp);
}

/**
 * Answers one offer. Pure: returns the NPC's new state and the outcome.
 * - offer >= ask: accepted at the ask (never more than asked).
 * - offer >= reserve and within closeEnough of the ask: accepted at the offer.
 * - lowball: no concession, costs 1 + extra patience.
 * - otherwise: counter offer moving toward the offer by the trait's concession, never below the
 *   reserve; costs 1 patience.
 * When patience reaches zero (and the offer was not accepted) the NPC refuses.
 */
export function respondToOffer(
  negotiator: Negotiator,
  offer: Kurus,
): { negotiator: Negotiator; outcome: OfferOutcome } {
  assertNonNegativeMoney(offer, 'offer');
  if (negotiator.patience <= 0) {
    return { negotiator, outcome: { kind: 'refused', patienceLost: 0 } };
  }
  const profile = OWNER_TRAIT_PROFILES[negotiator.trait];
  const ask = negotiator.currentAsk;
  if (offer >= ask) {
    return { negotiator, outcome: { kind: 'accepted', price: ask } };
  }
  const closeEnough = ask - offer <= applyBp(ask, profile.closeEnoughBp);
  if (offer >= negotiator.reservePrice && closeEnough) {
    return { negotiator, outcome: { kind: 'accepted', price: offer } };
  }
  const lowball = isLowball(negotiator, offer);
  const patienceLost = Math.min(
    negotiator.patience,
    lowball ? 1 + profile.lowballExtraPatience : 1,
  );
  const patience = negotiator.patience - patienceLost;
  let nextAsk = ask;
  if (!lowball) {
    const conceded = ask - mulDiv(ask - offer, BigInt(profile.concessionBp), BigInt(BP_ONE));
    nextAsk = conceded > negotiator.reservePrice ? conceded : negotiator.reservePrice;
  }
  const next = { ...negotiator, currentAsk: nextAsk, patience };
  if (patience === 0) {
    return { negotiator: next, outcome: { kind: 'refused', patienceLost } };
  }
  return {
    negotiator: next,
    outcome: lowball
      ? { kind: 'insulted', ask: nextAsk, patienceLost }
      : { kind: 'counter', ask: nextAsk, patienceLost },
  };
}

/** Restores full patience (after the refusal period has passed). */
export function restorePatience(negotiator: Negotiator): Negotiator {
  return { ...negotiator, patience: negotiator.maxPatience };
}

/**
 * Share of the finished units (bp) an owner asks in a floor-for-land (kat karşılığı) deal.
 * Better company reputation lowers the share; clamped to the configured range.
 */
export function floorForLandShareBp(trait: OwnerTrait, reputationBp: number): number {
  assertInt(reputationBp, 'reputationBp');
  const base = OWNER_TRAIT_PROFILES[trait].floorForLandShareBp;
  const shift = Math.trunc(
    ((reputationBp - BP_ONE / 2) * NEGOTIATION.floorForLandReputationStepBp) / 1_000,
  );
  return Math.min(
    NEGOTIATION.floorForLandMaxShareBp,
    Math.max(NEGOTIATION.floorForLandMinShareBp, base - shift),
  );
}

/** Units of each count that go to the land owner for a share (rounded half up per type). */
export function landownerUnits(count: number, shareBp: number): number {
  assertInt(count, 'count');
  assertInt(shareBp, 'shareBp');
  return Math.min(count, Math.floor((count * shareBp + BP_ONE / 2) / BP_ONE));
}
