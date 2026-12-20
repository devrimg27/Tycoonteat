/**
 * State trust: how far the state trusts a company with its work, and the big contracts it offers
 * a trusted company directly (no tender). Late delivery costs a share of the price; a delay can be
 * won back with extra crews. Pure formulas; game-core keeps the state.
 */
import { BP_ONE, MEGA_TENDER_KINDS, STATE_WORK, TENDERS, TENDER_KINDS } from './economy.config';
import { applyBp } from './money';
import { randomInt, type Rng } from './rng';
import { tenderEstimate, type ContractKind } from './tenders';
import { assertInt, assertNonNegativeMoney } from './validate';

function between(rng: Rng, [min, max]: readonly [number, number]): number {
  return min + randomInt(rng, max - min + 1);
}

export interface TrustRecord {
  reputationBp: number;
  /** State contracts delivered on time, and late. */
  onTime: number;
  late: number;
  /** Times caught cheating. */
  offences: number;
}

/** Trust score, 0-100. */
export function stateTrust(r: TrustRecord): number {
  assertInt(r.reputationBp, 'reputationBp', 0);
  assertInt(r.onTime, 'onTime', 0);
  assertInt(r.late, 'late', 0);
  assertInt(r.offences, 'offences', 0);
  const s = STATE_WORK;
  const rep = Math.min(
    s.repPointsMax,
    Math.floor(Math.max(0, r.reputationBp - s.repFloorBp) / s.repStepBp),
  );
  const delivered = Math.min(s.onTimeMax, r.onTime * s.onTimePoints);
  const clean = r.offences === 0 ? s.cleanPoints : 0;
  const raw = rep + delivered + clean - r.late * s.latePoints - r.offences * s.offencePoints;
  return Math.max(0, Math.min(100, raw));
}

/** What the state offers at this trust: nothing (0), big work (1) or its biggest work (2). */
export function stateLevel(trust: number): 0 | 1 | 2 {
  if (trust >= STATE_WORK.bigTrust) return 2;
  return trust >= STATE_WORK.offerTrust ? 1 : 0;
}

export interface StateOfferSpec {
  kind: ContractKind;
  /** Index into the caller's district list. */
  districtIndex: number;
  m2: number;
  durationDays: number;
  /** Cost estimate at today's material prices (paid when the work starts). */
  cost: bigint;
  /** The state's fixed price, paid on delivery. */
  price: bigint;
  marginBp: number;
}

/** Draws a direct state contract for a company at `level` (1 or 2). */
export function rollStateOffer(
  rng: Rng,
  level: 1 | 2,
  districts: number,
  costIndexBp: number,
): StateOfferSpec {
  assertInt(districts, 'districts', 1);
  const kinds: readonly ContractKind[] = level === 2 ? MEGA_TENDER_KINDS : TENDER_KINDS;
  const kind = kinds[randomInt(rng, kinds.length)] as ContractKind;
  const districtIndex = randomInt(rng, districts);
  const base = between(rng, [TENDERS.m2[0] / 100, TENDERS.m2[1] / 100]) * 100;
  // Whole hundreds of m².
  const m2 = Math.round((base * between(rng, STATE_WORK.sizeBp[level])) / BP_ONE / 100) * 100;
  const durationDays = between(rng, STATE_WORK.durationDays);
  const cost = tenderEstimate(m2, costIndexBp);
  const marginBp = between(rng, STATE_WORK.marginBp);
  return {
    kind,
    districtIndex,
    m2,
    durationDays,
    cost,
    price: cost + applyBp(cost, marginBp),
    marginBp,
  };
}

/** Game days until the next offer. */
export function rollStateGapDays(rng: Rng): number {
  return between(rng, STATE_WORK.gapDays);
}

/** What late delivery costs: a share of the price per day late, capped. */
export function lateFee(price: bigint, lateDays: number): bigint {
  assertNonNegativeMoney(price, 'price');
  assertInt(lateDays, 'lateDays', 0);
  const bp = Math.min(STATE_WORK.lateCapBp, lateDays * STATE_WORK.lateBpPerDay);
  return applyBp(price, bp);
}

/** What winning back `days` of delay costs. */
export function rushCost(cost: bigint, days: number): bigint {
  assertNonNegativeMoney(cost, 'cost');
  assertInt(days, 'days', 0);
  return applyBp(cost, days * STATE_WORK.rushBpPerDay);
}
