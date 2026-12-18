/** Public tenders: what is built, the cost estimate, the bid range, rival bids and the winner. */
import {
  BASE_CONSTRUCTION_COST_PER_M2,
  BP_ONE,
  RIVALS,
  TENDERS,
  TENDER_KINDS,
  type RivalConfig,
} from './economy.config';
import { applyBp } from './money';
import { rivalTenderBid } from './rivals';
import { randomInt, type Rng } from './rng';
import { assertInt } from './validate';

export type TenderKind = (typeof TENDER_KINDS)[number];

const BP = BigInt(BP_ONE);

export interface TenderSpec {
  kind: TenderKind;
  /** Index into the caller's district list. */
  districtIndex: number;
  m2: number;
  durationDays: number;
  /** Construction cost estimate at today's material prices (what the winner pays to build). */
  estimate: bigint;
  /** Highest bid accepted. */
  ceiling: bigint;
  /** Lowest bid accepted (lower is abnormally low). */
  floor: bigint;
}

/** Uniform integer in [min, max]. */
function between(rng: Rng, [min, max]: readonly [number, number]): number {
  return min + randomInt(rng, max - min + 1);
}

/** Whether `value` names a tender kind. */
export function isTenderKind(value: unknown): value is TenderKind {
  return typeof value === 'string' && (TENDER_KINDS as readonly string[]).includes(value);
}

/** Cost estimate of building `m2` at the construction cost index (bp, 10,000 = normal). */
export function tenderEstimate(m2: number, costIndexBp: number): bigint {
  assertInt(m2, 'm2', 1);
  assertInt(costIndexBp, 'costIndexBp', 1);
  return BigInt(m2) * applyBp(BASE_CONSTRUCTION_COST_PER_M2, costIndexBp);
}

/** Draws a new tender: kind, district, size, duration and its price range. */
export function generateTender(rng: Rng, districts: number, costIndexBp: number): TenderSpec {
  assertInt(districts, 'districts', 1);
  const kind = TENDER_KINDS[randomInt(rng, TENDER_KINDS.length)] as TenderKind;
  const districtIndex = randomInt(rng, districts);
  // Sizes in whole hundreds of m².
  const m2 = between(rng, [TENDERS.m2[0] / 100, TENDERS.m2[1] / 100]) * 100;
  const durationDays = between(rng, TENDERS.durationDays);
  const estimate = tenderEstimate(m2, costIndexBp);
  return {
    kind,
    districtIndex,
    m2,
    durationDays,
    estimate,
    ceiling: applyBp(estimate, TENDERS.ceilingBp),
    floor: applyBp(estimate, TENDERS.floorBp),
  };
}

export interface TenderBid {
  /** Account id of a player or a rival's id. */
  bidder: string;
  amount: bigint;
  /** Order the bid arrived in; breaks ties (earlier wins). */
  seq: number;
}

/**
 * The rivals bidding in a tender and their sealed bids (clamped into the accepted range), drawn
 * when the tender opens.
 */
export function rivalTenderBids(rng: Rng, spec: TenderSpec): TenderBid[] {
  const count = between(rng, TENDERS.rivalBidders);
  const pool = [...RIVALS];
  const bids: TenderBid[] = [];
  for (let i = 0; i < count; i++) {
    const rival = pool.splice(randomInt(rng, pool.length), 1)[0] as RivalConfig;
    const raw = rivalTenderBid(rng, rival.personality, spec.estimate);
    const amount = raw < spec.floor ? spec.floor : raw > spec.ceiling ? spec.ceiling : raw;
    bids.push({ bidder: rival.id, amount, seq: i });
  }
  return bids;
}

/** Whether a bid is inside the accepted range. */
export function validTenderBid(
  spec: Pick<TenderSpec, 'floor' | 'ceiling'>,
  amount: bigint,
): boolean {
  return amount >= spec.floor && amount <= spec.ceiling;
}

/** Bids from lowest to highest (ties: earlier first): the winner is first. */
export function rankTenderBids(bids: readonly TenderBid[]): TenderBid[] {
  return [...bids].sort((a, b) =>
    a.amount === b.amount ? a.seq - b.seq : a.amount < b.amount ? -1 : 1,
  );
}

/** Profit of a contract won at `bid` and built at `estimate` (negative if bid below cost). */
export function contractProfit(bid: bigint, estimate: bigint): bigint {
  return bid - estimate;
}

/** Share of a contract's margin in bp of the estimate (for display). */
export function marginBp(bid: bigint, estimate: bigint): number {
  return Number(((bid - estimate) * BP) / estimate);
}
