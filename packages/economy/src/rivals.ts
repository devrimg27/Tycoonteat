/** NPC rival holdings: who bids for a plot and how rivals trade stocks. */
import {
  BP_ONE,
  HOME_COUNTRY,
  RIVAL_PLOT_BID_CHANCE_BP,
  RIVAL_PROFILES,
  type RivalConfig,
} from './economy.config';
import type { LocalRival } from './countries.config';
import { rivalCountry, rivalsOf, type CountryId } from './countryProfiles';
import { randomInt, rollBp, type Rng } from './rng';

export type RivalPersonality = RivalConfig['personality'];

const BP = BigInt(BP_ONE);

/** The rival with this id (throws for an unknown id). */
export function rivalById(id: string): LocalRival {
  const found = rivalsOf(rivalCountry(id)).find((r) => r.id === id);
  if (found === undefined) throw new RangeError(`unknown rival ${id}`);
  return found;
}

/** Uniform integer in [min, max]. */
function between(rng: Rng, [min, max]: readonly [number, number]): number {
  return min + randomInt(rng, max - min + 1);
}

/**
 * Whether a newly listed plot draws a rival bidder of the country: which rival (weighted by its personality's
 * appetite) and how many game days after listing it buys the plot if it is still for sale.
 */
export function rivalPlotInterest(
  rng: Rng,
  country: CountryId = HOME_COUNTRY,
): { rivalId: string; delayDays: number } | null {
  if (!rollBp(rng, RIVAL_PLOT_BID_CHANCE_BP)) return null;
  const rivals = rivalsOf(country);
  const weights = rivals.map((r) => RIVAL_PROFILES[r.personality].plotAppetite);
  let pick = randomInt(
    rng,
    weights.reduce((a, b) => a + b, 0),
  );
  let chosen = rivals[0] as LocalRival;
  for (const [i, r] of rivals.entries()) {
    pick -= weights[i] as number;
    if (pick < 0) {
      chosen = r;
      break;
    }
  }
  return {
    rivalId: chosen.id,
    delayDays: between(rng, RIVAL_PROFILES[chosen.personality].plotDelayDays),
  };
}

/** A rival's sealed tender bid on a cost estimate: estimate × (1 + margin). */
export function rivalTenderBid(rng: Rng, personality: RivalPersonality, estimate: bigint): bigint {
  const margin = between(rng, RIVAL_PROFILES[personality].tenderMarginBp);
  return (estimate * (BP + BigInt(margin))) / BP;
}

export interface RivalTradeInput {
  price: bigint;
  /** Fair value per share. */
  fair: bigint;
  /** Last price change in bp (sign drives momentum and contrarian traders). */
  lastMoveBp: number;
  depth: bigint;
  /** Shares the rival holds now. */
  held: bigint;
  /** Most shares the rival may hold. */
  maxHold: bigint;
  /** Kuruş the rival can spend. */
  cash: bigint;
}

/**
 * The order a rival places this tick (shares, positive to buy, negative to sell, 0 for none). The
 * order is sized as a share of the depth and limited by holdings, the holding cap and cash.
 */
export function rivalStockOrder(
  rng: Rng,
  personality: RivalPersonality,
  input: RivalTradeInput,
): bigint {
  const profile = RIVAL_PROFILES[personality];
  if (!rollBp(rng, profile.tradeChanceBp)) return 0n;
  let side = 0;
  if (profile.stockStyle === 'value') {
    const gap = Number(((input.price - input.fair) * BP) / input.fair);
    if (gap <= -profile.valueGapBp) side = 1;
    else if (gap >= profile.valueGapBp) side = -1;
  } else {
    const trend = Math.sign(input.lastMoveBp);
    side = profile.stockStyle === 'momentum' ? trend : -trend;
  }
  const size = (input.depth * BigInt(profile.orderDepthBp)) / BP;
  if (side > 0) {
    const affordable = input.cash / input.price;
    const room = input.maxHold - input.held;
    const q = [size, affordable, room].reduce((a, b) => (b < a ? b : a));
    return q > 0n ? q : 0n;
  }
  if (side < 0) {
    const q = size < input.held ? size : input.held;
    return -q;
  }
  return 0n;
}
