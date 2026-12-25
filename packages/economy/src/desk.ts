/**
 * Contract desk and own materials: the orders private clients bring, what on-time and late
 * delivery are worth, a job's setback, and the discount a company's own plants give. Pure
 * formulas; game-core keeps the state.
 */
import { BP_ONE, DESK, HOME_COUNTRY, ORDER_KINDS, OWN_MATERIALS } from './economy.config';
import { abroadClientName, type CountryId } from './countryProfiles';
import { applyBp } from './money';
import { randomInt, type Rng } from './rng';
import { tenderEstimate, type OrderKind } from './tenders';
import { assertInt, assertNonNegativeMoney } from './validate';

function between(rng: Rng, [min, max]: readonly [number, number]): number {
  return min + randomInt(rng, max - min + 1);
}

/** Discount on a material the company makes in `plants` open plants. */
export function ownMaterialDiscountBp(plants: number): number {
  assertInt(plants, 'plants', 0);
  if (plants === 0) return 0;
  const { firstBp, perPlantBp, maxBp } = OWN_MATERIALS;
  return Math.min(maxBp, firstBp + (plants - 1) * perPlantBp);
}

/** Kinds of work clients bring to a company of this reputation. */
export function orderKindsFor(reputationBp: number): OrderKind[] {
  return ORDER_KINDS.filter((k) => reputationBp >= DESK.kinds[k].minReputationBp);
}

export interface OrderSpec {
  kind: OrderKind;
  /** The client's name. */
  client: string;
  /** Index into the caller's district list. */
  districtIndex: number;
  m2: number;
  durationDays: number;
  /** The fixed price, paid on delivery. */
  price: bigint;
}

/** Draws a client who orders this kind of work in a country. */
function clientName(rng: Rng, country: CountryId, kind: OrderKind): string {
  if (country !== HOME_COUNTRY) return abroadClientName(rng, country, kind);
  const clients = DESK.clients[kind];
  return clients[randomInt(rng, clients.length)] as string;
}

/** Draws an order for a company of this reputation, priced over the market building cost. */
export function rollOrder(
  rng: Rng,
  reputationBp: number,
  districts: number,
  costIndexBp: number,
  country: CountryId = HOME_COUNTRY,
): OrderSpec {
  assertInt(reputationBp, 'reputationBp', 0);
  assertInt(districts, 'districts', 1);
  const kinds = orderKindsFor(reputationBp);
  // The bigger of two rolls: a well-known company is seldom asked for the smallest work.
  const roll = Math.max(randomInt(rng, kinds.length), randomInt(rng, kinds.length));
  const kind = kinds[roll] as OrderKind;
  const client = clientName(rng, country, kind);
  const districtIndex = randomInt(rng, districts);
  const [min, max] = DESK.kinds[kind].m2;
  const m2 = between(rng, [min / 50, max / 50]) * 50;
  const durationDays = between(rng, DESK.durationDays);
  const cost = tenderEstimate(m2, costIndexBp);
  const price = cost + applyBp(cost, between(rng, DESK.marginBp));
  return { kind, client, districtIndex, m2, durationDays, price };
}

/** Game days until the next order (`first`: until a new company's first one). */
export function rollOrderGapDays(rng: Rng, first: boolean): number {
  return between(rng, first ? DESK.firstDays : DESK.gapDays);
}

/** A job's setback: how far into the work it comes and the days it costs, or null. */
export function rollSetback(rng: Rng): { atBp: number; days: number } | null {
  if (randomInt(rng, BP_ONE) >= DESK.setbackChanceBp) return null;
  return { atBp: between(rng, DESK.setbackAtBp), days: between(rng, DESK.setbackDays) };
}

/** Extra pay for delivering a private order on time. */
export function orderBonus(price: bigint): bigint {
  assertNonNegativeMoney(price, 'price');
  return applyBp(price, DESK.bonusBp);
}

/** What a private client keeps back for each day late, up to the cap. */
export function orderLateFee(price: bigint, lateDays: number): bigint {
  assertNonNegativeMoney(price, 'price');
  assertInt(lateDays, 'lateDays', 0);
  const bp = Math.min(DESK.lateCapBp, lateDays * DESK.lateBpPerDay);
  return applyBp(price, bp);
}
