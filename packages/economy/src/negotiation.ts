/**
 * Negotiation with an NPC (plot owners and unit buyers). The owner has a hidden reserve price and a
 * patience budget set by its trait. Each offer is answered with acceptance, a counter offer, an
 * insulted silence (lowball) or a refusal once patience runs out.
 */
import {
  BP_ONE,
  BUYER_NEGOTIATION,
  BUYER_TRAIT_PROFILES,
  NEGOTIATION,
  OWNER_TRAIT_PROFILES,
  type OWNER_TRAITS,
} from './economy.config';
import { applyBp, maxMoney, minMoney, mulDiv, type Kurus } from './money';
import { buyerReserveShiftBp } from './reputation';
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

/** Which side the NPC is on: an owner selling a plot or a buyer of a unit. */
export type NpcSide = 'seller' | 'buyer';

/** True if an ask is so far above a buyer's reserve that the buyer takes it as an insult. */
export function isHighball(negotiator: Negotiator, ask: Kurus): boolean {
  const margin = OWNER_TRAIT_PROFILES[negotiator.trait].lowballMarginBp;
  return ask > applyBp(negotiator.reservePrice, BP_ONE + margin);
}

/** Highest ask the ask slider allows against a buyer's current bid. */
export function maxAsk(negotiator: Negotiator): Kurus {
  return applyBp(negotiator.currentAsk, BUYER_NEGOTIATION.maxAskShareBp);
}

/**
 * The negotiation engine shared by owners and buyers. For a seller NPC `currentAsk` is its ask
 * and only moves down; for a buyer NPC it is its bid and only moves up. In both cases the NPC
 * never crosses its hidden reserve.
 * - The player's price meets the NPC's price: accepted at the NPC's price.
 * - Within the reserve and within closeEnough of the NPC's price: accepted at the player's price.
 * - An insulting price (lowball / highball): no concession, costs 1 + extra patience.
 * - Otherwise a counter moving toward the player by the trait's concession; costs 1 patience.
 * When patience reaches zero (and the price was not accepted) the NPC refuses.
 */
export function respond(
  negotiator: Negotiator,
  price: Kurus,
  side: NpcSide,
): { negotiator: Negotiator; outcome: OfferOutcome } {
  assertNonNegativeMoney(price, 'price');
  if (negotiator.patience <= 0) {
    return { negotiator, outcome: { kind: 'refused', patienceLost: 0 } };
  }
  const profile = OWNER_TRAIT_PROFILES[negotiator.trait];
  const npcPrice = negotiator.currentAsk;
  const seller = side === 'seller';
  if (seller ? price >= npcPrice : price <= npcPrice) {
    return { negotiator, outcome: { kind: 'accepted', price: npcPrice } };
  }
  const gap = seller ? npcPrice - price : price - npcPrice;
  const closeEnough = gap <= applyBp(npcPrice, profile.closeEnoughBp);
  const withinReserve = seller
    ? price >= negotiator.reservePrice
    : price <= negotiator.reservePrice;
  if (withinReserve && closeEnough) {
    return { negotiator, outcome: { kind: 'accepted', price } };
  }
  const insulting = seller ? isLowball(negotiator, price) : isHighball(negotiator, price);
  const patienceLost = Math.min(
    negotiator.patience,
    insulting ? 1 + profile.lowballExtraPatience : 1,
  );
  const patience = negotiator.patience - patienceLost;
  let nextPrice = npcPrice;
  if (!insulting) {
    const step = mulDiv(gap, BigInt(profile.concessionBp), BigInt(BP_ONE));
    nextPrice = seller
      ? maxMoney(npcPrice - step, negotiator.reservePrice)
      : minMoney(npcPrice + step, negotiator.reservePrice);
  }
  const next = { ...negotiator, currentAsk: nextPrice, patience };
  if (patience === 0) {
    return { negotiator: next, outcome: { kind: 'refused', patienceLost } };
  }
  return {
    negotiator: next,
    outcome: insulting
      ? { kind: 'insulted', ask: nextPrice, patienceLost }
      : { kind: 'counter', ask: nextPrice, patienceLost },
  };
}

/** Answers the player's offer to an owner selling a plot (see respond). */
export function respondToOffer(
  negotiator: Negotiator,
  offer: Kurus,
): { negotiator: Negotiator; outcome: OfferOutcome } {
  return respond(negotiator, offer, 'seller');
}

/** Answers the player's asking price to a buyer of a unit (see respond). */
export function respondToAsk(
  negotiator: Negotiator,
  ask: Kurus,
): { negotiator: Negotiator; outcome: OfferOutcome } {
  return respond(negotiator, ask, 'buyer');
}

/**
 * Rolls a buyer for a unit with the given market value: a hidden highest price (moved by the
 * company's reputation) and an opening bid below it.
 */
export function createBuyerNegotiator(
  rng: Rng,
  marketValue: Kurus,
  trait: OwnerTrait,
  reputationBp: number,
): Negotiator {
  assertNonNegativeMoney(marketValue, 'marketValue');
  const owner = OWNER_TRAIT_PROFILES[trait];
  const buyer = BUYER_TRAIT_PROFILES[trait];
  const patience = rollRange(rng, owner.patience);
  const reservePrice = applyBp(
    marketValue,
    rollRange(rng, buyer.reserveBp) + buyerReserveShiftBp(reputationBp),
  );
  const openingBid = applyBp(marketValue, rollRange(rng, buyer.openingBidBp));
  return {
    trait,
    reservePrice,
    currentAsk: minMoney(openingBid, reservePrice),
    patience,
    maxPatience: patience,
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
