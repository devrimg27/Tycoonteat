/**
 * The store: products and their prices, boost windows and effects, gold and rewarded-ad limits.
 * Prices are what the app stores charge, in kuruş; nothing here moves in-game money.
 */
import {
  ADS,
  BOOSTS,
  BOOST_DAYS,
  BOOST_KINDS,
  BP_ONE,
  COUNTRY_UNLOCK,
  GOLD,
  PROVINCE_PRICES,
  PROVINCE_SIZES,
  REGIONS,
  SEASON,
  type GoldPack,
} from './economy.config';
import type { ProvinceSize, Region } from './geo';
import { assertInt } from './validate';
import { WASTE } from './waste.config';

export type BoostKind = (typeof BOOST_KINDS)[number];

/** A boost running from `sinceMs` until `untilMs` (null = permanent). */
export interface BoostWindow {
  sinceMs: number;
  untilMs: number | null;
}

export type Product =
  | { id: string; type: 'boost'; boost: BoostKind; days: number | null; priceKurus: bigint }
  | { id: string; type: 'gold'; gold: number; priceKurus: bigint }
  | { id: string; type: 'starter'; gold: number; patronDays: number; priceKurus: bigint }
  | { id: string; type: 'province'; size: ProvinceSize; priceKurus: bigint }
  | { id: string; type: 'region'; region: Region; priceKurus: bigint }
  | { id: string; type: 'country'; priceKurus: bigint }
  | { id: string; type: 'waste'; priceKurus: bigint }
  | { id: string; type: 'season_pass'; priceKurus: bigint };

export function isBoostKind(value: unknown): value is BoostKind {
  return typeof value === 'string' && (BOOST_KINDS as readonly string[]).includes(value);
}

/** Store id of a boost tier, e.g. boost_patron_15 or boost_patron_perm. */
export function boostProductId(kind: BoostKind, days: number | null): string {
  return `boost_${kind}_${days === null ? 'perm' : days}`;
}

function goldProductId(pack: GoldPack): string {
  return `gold_${pack.gold}`;
}

/** Store id of opening one province of a size, e.g. province_small. */
export function provinceProductId(size: ProvinceSize): string {
  return `province_${size}`;
}

/** Store id of opening every province of a region, e.g. region_karadeniz. */
export function regionProductId(region: Region): string {
  return `region_${region}`;
}

/**
 * Every product on sale: boosts (by kind, then by length), gold, the starter pack, one province
 * by size, the region packs, then a country abroad, the waste business and the
 * season pass.
 */
export const PRODUCTS: readonly Product[] = [
  ...BOOST_KINDS.flatMap((boost) =>
    BOOST_DAYS.map((days, tier) => ({
      id: boostProductId(boost, days),
      type: 'boost' as const,
      boost,
      days,
      priceKurus: BOOSTS.priceKurus[boost][tier] as bigint,
    })),
  ),
  ...GOLD.packs.map((pack) => ({
    id: goldProductId(pack),
    type: 'gold' as const,
    gold: pack.gold,
    priceKurus: pack.priceKurus,
  })),
  {
    id: 'starter_pack',
    type: 'starter',
    gold: GOLD.starter.gold,
    patronDays: GOLD.starter.patronDays,
    priceKurus: GOLD.starter.priceKurus,
  },
  ...PROVINCE_SIZES.map((size) => ({
    id: provinceProductId(size),
    type: 'province' as const,
    size,
    priceKurus: PROVINCE_PRICES.province[size],
  })),
  ...REGIONS.map((region) => ({
    id: regionProductId(region),
    type: 'region' as const,
    region,
    priceKurus: PROVINCE_PRICES.region,
  })),
  { id: 'country', type: 'country', priceKurus: COUNTRY_UNLOCK.priceKurus },
  { id: 'waste', type: 'waste', priceKurus: WASTE.unlock.priceKurus },
  { id: 'season_pass', type: 'season_pass', priceKurus: SEASON.passPriceKurus },
];

/** The product with store id `id`, or null. */
export function findProduct(id: unknown): Product | null {
  return PRODUCTS.find((p) => p.id === id) ?? null;
}

/** Whether a boost window covers the instant `atMs` (from its start, through its end). */
export function boostCovers(window: BoostWindow | null, atMs: number): boolean {
  if (window === null) return false;
  return window.sinceMs <= atMs && (window.untilMs === null || atMs <= window.untilMs);
}

/**
 * The window after buying `days` more of a boost at `nowMs`: a running window is extended from
 * its end, an expired one starts again now, and permanent stays permanent.
 */
export function extendBoost(
  current: BoostWindow | null,
  nowMs: number,
  days: number | null,
  msPerGameDay: number,
): BoostWindow {
  assertInt(nowMs, 'nowMs');
  const running = current !== null && boostCovers(current, nowMs);
  const sinceMs = running ? current.sinceMs : nowMs;
  if (days === null || (running && current.untilMs === null)) {
    return { sinceMs, untilMs: null };
  }
  assertInt(days, 'days');
  const from = running ? (current.untilMs as number) : nowMs;
  return { sinceMs, untilMs: from + days * msPerGameDay };
}

/** Patron bonus earned on `base` income (rounded down). */
export function patronBonus(base: bigint): bigint {
  return (base * BigInt(BOOSTS.patronIncomeBp)) / BigInt(BP_ONE);
}

/** Extra a unit sold under the Sales boost fetches. */
export function salesPriceBonus(price: bigint): bigint {
  return (price * BigInt(BOOSTS.salesPriceBp)) / BigInt(BP_ONE);
}

/** Walk-in buyer interval under the Sales boost: buyers come 1.1 × as often. */
export function boostedLeadIntervalMs(intervalMs: number): number {
  assertInt(intervalMs, 'intervalMs');
  return Math.max(1, Math.ceil((intervalMs * BP_ONE) / (BP_ONE + BOOSTS.salesLeadBp)));
}

/**
 * Time the Builder boost saves a site with `remainingMs` of work left when it works at 1.1 × pace
 * for `windowMs` (null = for good): 0.1 × the window, or the whole speed-up of what is left.
 */
export function builderSavedMs(remainingMs: number, windowMs: number | null): number {
  assertInt(remainingMs, 'remainingMs');
  if (remainingMs <= 0) return 0;
  const full = Math.floor((remainingMs * BOOSTS.builderSpeedBp) / (BP_ONE + BOOSTS.builderSpeedBp));
  if (windowMs === null) return full;
  assertInt(windowMs, 'windowMs');
  return Math.min(full, Math.floor((windowMs * BOOSTS.builderSpeedBp) / BP_ONE));
}

/** Gold to pull a site `days` game days closer. */
export function goldSpeedUpCost(days: number): number {
  assertInt(days, 'days');
  return days * GOLD.perSiteDay;
}

/** Cash one rewarded ad pays a company with `netWorth`, kuruş. */
export function adCashReward(netWorth: bigint): bigint {
  const share = (netWorth * BigInt(ADS.cashRewardBp)) / BigInt(BP_ONE);
  if (share < ADS.minCashReward) return ADS.minCashReward;
  return share > ADS.maxCashReward ? ADS.maxCashReward : share;
}

const DAY_MS = 24 * 60 * 60 * 1_000;

/** Turkey calendar day number of `atMs` (changes at midnight UTC+3). */
export function adDay(atMs: number): number {
  assertInt(atMs, 'atMs');
  return Math.floor((atMs + ADS.utcOffsetMs) / DAY_MS);
}

/** Turkey calendar week number of `atMs` (weeks start on Monday). */
export function adWeek(atMs: number): number {
  // Day 0 (1 Jan 1970) was a Thursday: shift by three days so weeks start on Monday.
  return Math.floor((adDay(atMs) + 3) / 7);
}
