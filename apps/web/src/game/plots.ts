/** View helpers for the Arsalar screen and the negotiation panel. */
import { UNIT_TYPES, applyBp, rivalCountry, rivalsOf } from '@tycoon/economy';
import {
  currentSeller,
  isRefusing,
  marketDistrictAt,
  type GameState,
  type Plot,
  type Seller,
} from '@tycoon/game-core';
import type { MapDistrict } from '../components/ProvinceMap';

/** Map data: owned and market plots and active sites per district. */
export function mapDistricts(state: GameState): MapDistrict[] {
  const byId = new Map<string, MapDistrict>(
    Object.values(state.districts).map((d) => [
      d.id,
      { id: d.id, name: d.name, ownedPlots: 0, marketPlots: 0, activeSites: 0 },
    ]),
  );
  for (const plot of Object.values(state.plots)) {
    const d = byId.get(plot.districtId) as MapDistrict;
    if (plot.owner === 'player') d.ownedPlots++;
    else if (plot.owner === 'market') d.marketPlots++;
  }
  for (const project of Object.values(state.projects)) {
    if (project.status === 'under_construction') {
      (byId.get(project.districtId) as MapDistrict).activeSites++;
    }
  }
  return [...byId.values()];
}

/** Monthly demand of a district over all unit types. */
export function districtMonthlyDemand(state: GameState, districtId: string): number {
  const district = state.districts[districtId];
  if (district === undefined) return 0;
  const market = marketDistrictAt(district, state.nowMs, state.msPerGameDay);
  return UNIT_TYPES.reduce((sum, t) => sum + market.demand[t].monthlyDemand, 0);
}

/** Seller as seen now (refusal window applied), or null for an owned plot. */
export function sellerNow(state: GameState, plot: Plot): Seller | null {
  return plot.seller === null ? null : currentSeller(plot.seller, state.nowMs);
}

/** Whole game days (rounded up) until a refusing owner talks again; 0 if they talk now. */
export function refusalDaysLeft(state: GameState, seller: Seller): number {
  if (!isRefusing(seller, state.nowMs)) return 0;
  return Math.ceil(((seller.refusesUntilMs as number) - state.nowMs) / state.msPerGameDay);
}

/** Offer slider granularity: ₺1.000. */
export const OFFER_ROUNDING = 100_000n;

/**
 * Offer for a slider position given as a share of the ask in basis points, rounded down to
 * ₺1.000. The full ask is offered exactly.
 */
export function offerForBp(ask: bigint, bp: number): bigint {
  if (bp >= 10_000) return ask;
  const raw = applyBp(ask, bp);
  return raw - (raw % OFFER_ROUNDING);
}

/** Name of a rival holding (empty for an unknown id). */
export function rivalName(rivalId: string): string {
  return rivalsOf(rivalCountry(rivalId)).find((r) => r.id === rivalId)?.name ?? '';
}

/**
 * The rival holding after a market plot and the whole game days (rounded up) before it buys it,
 * or null when no rival wants it.
 */
export function rivalInterest(
  state: GameState,
  plot: Plot,
): { name: string; daysLeft: number } | null {
  if (plot.owner !== 'market' || plot.rival === null) return null;
  return {
    name: rivalName(plot.rival.rivalId),
    daysLeft: Math.max(0, Math.ceil((plot.rival.atMs - state.nowMs) / state.msPerGameDay)),
  };
}
