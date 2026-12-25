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
  if (product.type === 'province') {
    return tr.geo.provincePack(tr.geo.sizes[product.size]);
  }
  if (product.type === 'region') return tr.geo.regionPack(tr.geo.regions[product.region]);
  if (product.type === 'season_pass') return tr.store.seasonPass;
  if (product.type === 'waste') return tr.waste.pack;
  if (product.type === 'country') return tr.world.pack;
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

type TargetStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const targetKey = (productId: string) => `tycoon.storeTarget.${productId}`;

/**
 * Remembers the province a province pack is bought for, so a purchase the store still holds after
 * the app closed mid-purchase is sent again with the same province.
 */
export function rememberTarget(storage: TargetStorage, productId: string, target: string): void {
  storage.setItem(targetKey(productId), target);
}

/** The purchase with its remembered province, if it has none of its own. */
export function withTarget<T extends { productId: string; target?: string }>(
  storage: TargetStorage,
  purchase: T,
): T {
  if (purchase.target !== undefined) return purchase;
  const target = storage.getItem(targetKey(purchase.productId));
  return target === null ? purchase : { ...purchase, target };
}

/** Forgets the remembered province once the purchase is delivered. */
export function forgetTarget(storage: TargetStorage, productId: string): void {
  storage.removeItem(targetKey(productId));
}
