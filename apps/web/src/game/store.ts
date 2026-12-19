/** Store products as the Mağaza shows them: names, tiers and time left on running boosts. */
import {
  ADS,
  BOOSTS,
  BOOST_DAYS,
  BOOST_KINDS,
  boostProductId,
  findProduct,
  formatTL,
  type BoostKind,
} from '@tycoon/economy';
import type { GameState } from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import { formatPercentBp } from './format';

/** The Turkish name of a product ("Patron · 15 dk", "450 altın", "Başlangıç paketi"). */
export function productName(id: string): string {
  const product = findProduct(id);
  if (product === null) return id;
  if (product.type === 'boost') {
    return `${tr.store.boostNames[product.boost]} · ${tr.store.tier(product.days)}`;
  }
  if (product.type === 'gold') return tr.store.pack(product.gold);
  return tr.store.starter;
}

/** What a boost does, in Turkish. */
export function boostEffect(kind: BoostKind): string {
  if (kind === 'patron')
    return tr.store.boostEffects.patron(formatPercentBp(BOOSTS.patronIncomeBp));
  if (kind === 'builder') {
    return tr.store.boostEffects.builder(formatPercentBp(BOOSTS.builderSpeedBp));
  }
  return tr.store.boostEffects.sales(
    formatPercentBp(BOOSTS.salesLeadBp),
    formatPercentBp(BOOSTS.salesPriceBp),
  );
}

export interface BoostTier {
  productId: string;
  days: number | null;
  /** Catalogue price (the store may show its own, localized one). */
  price: string;
}

/** The tiers of a boost, shortest first. */
export function boostTiers(kind: BoostKind): BoostTier[] {
  return BOOST_DAYS.map((days, i) => ({
    productId: boostProductId(kind, days),
    days,
    price: formatTL(BOOSTS.priceKurus[kind][i] as bigint),
  }));
}

/** A running boost: game ms left (null = for good). */
export interface RunningBoost {
  kind: BoostKind;
  leftMs: number | null;
}

/** The boosts running at the state's clock. */
export function runningBoosts(state: GameState): RunningBoost[] {
  const out: RunningBoost[] = [];
  for (const kind of BOOST_KINDS) {
    const boost = state.premium.boosts[kind];
    if (boost === null) continue;
    if (boost.untilMs === null) out.push({ kind, leftMs: null });
    else if (boost.untilMs > state.nowMs) out.push({ kind, leftMs: boost.untilMs - state.nowMs });
  }
  return out;
}

/** Real minutes the ad Patron lasts (one game day is one real minute). */
export const AD_PATRON_MINUTES = ADS.patronDays;
