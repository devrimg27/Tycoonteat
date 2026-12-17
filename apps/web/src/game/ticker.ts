/** News ticker items built from the real game state. */
import { REFERENCE_USD_TRY_KURUS, formatTLFull } from '@tycoon/economy';
import type { GameState } from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import { messageText } from './messages';

/** Number of listed units per district. */
export function listingsByDistrict(state: GameState): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const unit of Object.values(state.units)) {
    if (unit.status === 'listed') {
      counts[unit.districtId] = (counts[unit.districtId] ?? 0) + 1;
    }
  }
  return counts;
}

/** Ticker lines: the latest company news, the reference rate and each district's market. */
export function tickerItems(state: GameState): string[] {
  const listings = listingsByDistrict(state);
  const latest = state.inbox
    .slice(-3)
    .reverse()
    .map((m) => messageText(state, m));
  const districts = Object.values(state.districts).map((d) =>
    tr.ticker.district(
      d.name,
      formatTLFull(d.demand['2+1'].pricePerM2),
      d.demand['2+1'].monthlyDemand,
      listings[d.id] ?? 0,
    ),
  );
  return [...latest, tr.ticker.referenceRate(formatTLFull(REFERENCE_USD_TRY_KURUS)), ...districts];
}
