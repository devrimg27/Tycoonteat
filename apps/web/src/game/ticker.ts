/** News ticker items built from the real game state. */
import { formatTLFull } from '@tycoon/economy';
import { marketDistrict, type GameState } from '@tycoon/game-core';
import { featuredDistricts } from './geo';
import { tr } from '../i18n/tr';
import { formatQuote, newsText } from './exchange';
import type { MarketNews } from './marketFeed';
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

/**
 * Ticker lines: the latest company news, the latest shared-market news, the dollar and euro
 * rates the server quoted, and the housing market of the districts the company works in.
 */
export function tickerItems(state: GameState, marketNews: readonly MarketNews[] = []): string[] {
  const listings = listingsByDistrict(state);
  const latest = state.inbox
    .slice(-3)
    .reverse()
    .map((m) => messageText(state, m));
  const districts = featuredDistricts(state)
    .map((id) => marketDistrict(state, id))
    .map((d) =>
      tr.ticker.district(
        d.name,
        formatTLFull(d.demand['2+1'].pricePerM2),
        d.demand['2+1'].monthlyDemand,
        listings[d.id] ?? 0,
      ),
    );
  const rates = (['usd_try', 'eur_try'] as const).map((asset) =>
    tr.ticker.rate(tr.exchange.pairs[asset], formatQuote(asset, state.market[asset])),
  );
  return [...latest, ...marketNews.slice(0, 2).map(newsText), ...rates, ...districts];
}
