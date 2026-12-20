/**
 * Rival wars: the money of a rival's construction company, open plot auctions, grudges, hiring
 * away managers and targeted tender bids. Pure formulas; game-core keeps the state.
 */
import {
  AUCTIONS,
  BP_ONE,
  POACHING,
  RIVALRY,
  RIVAL_PERSONALITIES,
  type RivalConfig,
} from './economy.config';
import type { MarketMood } from './hazards';
import { applyBp, applyBps } from './money';
import { randomInt, rollBp, type Rng } from './rng';
import { assertInt, assertIntInRange, assertNonNegativeMoney } from './validate';

export type Personality = RivalConfig['personality'];

const BP = BigInt(BP_ONE);
const DAYS_PER_YEAR = 365n;

/** Uniform integer in [min, max]. */
function between(rng: Rng, [min, max]: readonly [number, number]): number {
  return min + randomInt(rng, max - min + 1);
}

/** Whether `value` names a rival personality. */
export function isPersonality(value: unknown): value is Personality {
  return typeof value === 'string' && (RIVAL_PERSONALITIES as readonly string[]).includes(value);
}

/** What a construction company spends on a project on a plot bought at `price`. */
export function armProjectCost(price: bigint): bigint {
  assertNonNegativeMoney(price, 'price');
  return applyBp(price, RIVALRY.projectCostBp);
}

/** The part of a project's cost a company of this personality borrows. */
export function armDebtPart(cost: bigint, personality: Personality): bigint {
  assertNonNegativeMoney(cost, 'cost');
  return applyBp(cost, RIVALRY.leverageBp[personality]);
}

/** Interest on `debt` at a yearly `rateBp` over `ms` of game time. */
export function armInterest(
  debt: bigint,
  rateBp: number,
  ms: number,
  msPerGameDay: number,
): bigint {
  assertNonNegativeMoney(debt, 'debt');
  assertInt(rateBp, 'rateBp');
  assertInt(ms, 'ms');
  assertInt(msPerGameDay, 'msPerGameDay', 1);
  return (debt * BigInt(rateBp) * BigInt(ms)) / (BP * DAYS_PER_YEAR * BigInt(msPerGameDay));
}

/**
 * Milliseconds of game time until interest on `debt` at a yearly `rateBp` eats up `cash` (the
 * first instant the interest is more than the cash). Null when no interest runs.
 */
export function armRunwayMs(
  cash: bigint,
  debt: bigint,
  rateBp: number,
  msPerGameDay: number,
): number | null {
  assertNonNegativeMoney(cash, 'cash');
  assertNonNegativeMoney(debt, 'debt');
  assertInt(rateBp, 'rateBp');
  assertInt(msPerGameDay, 'msPerGameDay', 1);
  if (debt === 0n || rateBp === 0) return null;
  const perMs = debt * BigInt(rateBp);
  const scale = BP * DAYS_PER_YEAR * BigInt(msPerGameDay);
  // interest(ms) = floor(perMs × ms / scale) > cash  ⇔  perMs × ms ≥ (cash + 1) × scale.
  const ms = ((cash + 1n) * scale + perMs - 1n) / perMs;
  return ms > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(ms);
}

/** Cash a company keeps back for interest before it buys, on its debt after the buy. */
export function armReserve(debt: bigint, rateBp: number, personality: Personality): bigint {
  assertNonNegativeMoney(debt, 'debt');
  assertInt(rateBp, 'rateBp');
  return (debt * BigInt(rateBp) * BigInt(RIVALRY.reserveDays[personality])) / (BP * DAYS_PER_YEAR);
}

/** Whether a company with this cash and debt can take on a plot at `price`. */
export function armCanBuy(
  cash: bigint,
  debt: bigint,
  rateBp: number,
  personality: Personality,
  price: bigint,
): boolean {
  const cost = armProjectCost(price);
  const borrowed = armDebtPart(cost, personality);
  return cash - (cost - borrowed) >= armReserve(debt + borrowed, rateBp, personality);
}

/** The highest plot price a company with this cash and debt can take on (0 if none, also when its cash is below zero). */
export function armMaxPrice(
  cash: bigint,
  debt: bigint,
  rateBp: number,
  personality: Personality,
): bigint {
  // A company whose cash went below zero on interest carries nothing.
  const free = cash - armReserve(debt, rateBp, personality);
  if (free <= 0n) return 0n;
  // Cash a kuruş of price takes: the equity part plus the reserve on the borrowed part.
  const lev = BigInt(RIVALRY.leverageBp[personality]);
  const perPrice =
    BigInt(RIVALRY.projectCostBp) *
    ((BP - lev) * BP * DAYS_PER_YEAR +
      lev * BigInt(rateBp) * BigInt(RIVALRY.reserveDays[personality]));
  const estimate = (free * BP * BP * BP * DAYS_PER_YEAR) / perPrice;
  // Rounding in the parts moves the edge by a few kuruş: search it out near the estimate
  // (buying is monotonic in the price).
  let low = estimate > EDGE ? estimate - EDGE : 0n;
  let high = estimate + EDGE;
  while (high - low > 1n) {
    const mid = (low + high) / 2n;
    if (armCanBuy(cash, debt, rateBp, personality, mid)) low = mid;
    else high = mid;
  }
  return low;
}

/** How far rounding can move the highest price from its estimate, in kuruş (with room to spare). */
const EDGE = 1_024n;

/**
 * What a finished project sells for: its cost plus the company's margin, moved by the market's
 * mood (prices fully, a demand slump by half: unsold flats go cheaper).
 */
export function armSaleValue(cost: bigint, personality: Personality, mood: MarketMood): bigint {
  assertNonNegativeMoney(cost, 'cost');
  assertInt(mood.priceBp, 'priceBp');
  assertInt(mood.demandBp, 'demandBp');
  const demandBp =
    mood.demandBp >= BP_ONE ? BP_ONE : BP_ONE - Math.floor((BP_ONE - mood.demandBp) / 2);
  return applyBps(cost, [BP_ONE + RIVALRY.marginBp[personality], mood.priceBp, demandBp]);
}

/** Game days from buying a plot to selling the finished building. */
export function rollBuildDays(rng: Rng): number {
  return between(rng, RIVALRY.buildDays);
}

/** Game days before a bankrupt rival founds a new construction company. */
export function rollRefoundDays(rng: Rng): number {
  return between(rng, RIVALRY.refoundDays);
}

/** A rival's grudge `days` game days after it stood at `grudgeBp`. */
export function grudgeAfter(grudgeBp: number, days: number): number {
  assertIntInRange(grudgeBp, 'grudgeBp', 0, BP_ONE);
  assertInt(days, 'days');
  return Math.max(0, grudgeBp - days * RIVALRY.grudgeDecayPerDayBp);
}

/** A grudge raised by `bp` (at most a full grudge). */
export function raiseGrudge(grudgeBp: number, bp: number): number {
  assertIntInRange(grudgeBp, 'grudgeBp', 0, BP_ONE);
  assertInt(bp, 'bp');
  return Math.min(BP_ONE, grudgeBp + bp);
}

/**
 * The most a rival bids in an open auction opening at `opening`: a personality share drawn now,
 * plus its grudge against the company.
 */
export function rollAuctionMax(
  rng: Rng,
  personality: Personality,
  opening: bigint,
  grudgeBp: number,
): bigint {
  assertNonNegativeMoney(opening, 'opening');
  assertIntInRange(grudgeBp, 'grudgeBp', 0, BP_ONE);
  const share = between(rng, RIVALRY.maxBidBp[personality]);
  const grudge = Math.floor((RIVALRY.grudgeBidBp * grudgeBp) / BP_ONE);
  return applyBp(opening, share + grudge);
}

/** The lowest bid that beats `leading`. */
export function auctionMinBid(leading: bigint): bigint {
  assertNonNegativeMoney(leading, 'leading');
  const step = applyBp(leading, AUCTIONS.minStepBp);
  return leading + (step > AUCTIONS.minStep ? step : AUCTIONS.minStep);
}

/**
 * A rival's answer to a player's bid in an open auction: it raises to the next step over the
 * player, or to its highest bid if that is less, as long as that still beats the player. Null if it
 * cannot beat the player.
 */
export function rivalCounterBid(rivalMax: bigint, playerBid: bigint): bigint | null {
  assertNonNegativeMoney(rivalMax, 'rivalMax');
  assertNonNegativeMoney(playerBid, 'playerBid');
  if (rivalMax <= playerBid) return null;
  const next = auctionMinBid(playerBid);
  return next < rivalMax ? next : rivalMax;
}

/** Opening price of a bankrupt company's plot that it bought at `paid`. */
export function rollLiquidationPrice(rng: Rng, paid: bigint): bigint {
  assertNonNegativeMoney(paid, 'paid');
  return applyBp(paid, between(rng, AUCTIONS.liquidationBp));
}

/** Whether another rival bids for a bankrupt company's plot. */
export function rollLiquidationRival(rng: Rng): boolean {
  return rollBp(rng, AUCTIONS.liquidationRivalChanceBp);
}

/** Game days to the next attempt to hire away a manager. */
export function rollPoachDelayDays(rng: Rng, first: boolean): number {
  return between(rng, first ? POACHING.firstDays : POACHING.gapDays);
}

/** The raise a rival offers a manager, in bp of the salary. */
export function rollPoachRaiseBp(rng: Rng): number {
  return between(rng, POACHING.raiseBp);
}

/** The salary a manager is offered: the current one plus the raise, in whole ₺100 steps. */
export function poachSalary(salary: bigint, raiseBp: number): bigint {
  assertNonNegativeMoney(salary, 'salary');
  assertInt(raiseBp, 'raiseBp');
  const step = 10_000n;
  const raw = applyBp(salary, BP_ONE + raiseBp);
  return ((raw + step - 1n) / step) * step;
}

/** A targeting rival's sealed tender bid on `estimate`, never below `floor`. */
export function targetTenderBid(rng: Rng, estimate: bigint, floor: bigint): bigint {
  assertNonNegativeMoney(estimate, 'estimate');
  assertNonNegativeMoney(floor, 'floor');
  const bid = applyBp(estimate, between(rng, RIVALRY.targetBidBp));
  return bid < floor ? floor : bid;
}
