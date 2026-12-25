/**
 * Countries abroad: their currencies, the price of opening one, and moving money between them.
 *
 * Every company keeps the books of a country in that country's money, but in units of its
 * reference value: an amount of "₺42,50" in the books of the USA is one dollar, today and always
 * (the equilibrium rate of the shared market). So every price and cost formula of the game works
 * abroad unchanged, a country's own cash box never changes by itself, and only its worth in lira
 * moves with the live rate.
 */
import {
  ABROAD_COUNTRIES,
  ABROAD_GEO,
  COUNTRIES,
  COUNTRY_UNLOCK,
  CURRENCIES,
  HOME_COUNTRY,
  MARKET,
  TRANSFER,
  type CurrencyConfig,
} from './economy.config';
import type { MarketPrices } from './exchange';
import { stepValue, type ProvinceSize } from './geo';
import {
  applyBp,
  formatMoneyCompact,
  formatMoneyFull,
  formatTL,
  formatTLFull,
  maxMoney,
  mulDiv,
  type Kurus,
} from './money';
import { assertInt } from './validate';

export type AbroadCountry = (typeof ABROAD_COUNTRIES)[number];
export type CountryId = typeof HOME_COUNTRY | AbroadCountry;
export type CurrencyId = keyof typeof CURRENCIES;

/** The two live rates that every currency follows. */
export type FxRates = Pick<MarketPrices, 'usd_try' | 'eur_try'>;

export function isAbroadCountry(value: unknown): value is AbroadCountry {
  return typeof value === 'string' && (ABROAD_COUNTRIES as readonly string[]).includes(value);
}

export function isCountryId(value: unknown): value is CountryId {
  return value === HOME_COUNTRY || isAbroadCountry(value);
}

/** The currency of a country abroad. */
export function currencyOf(country: AbroadCountry): CurrencyConfig {
  return CURRENCIES[COUNTRIES[country].currency];
}

/** Kuruş for a million units of the country's currency, at the given price of 1.000 $ or €. */
function perMillion(currency: CurrencyConfig, lotPrice: bigint): bigint {
  return mulDiv(lotPrice, currency.micros, MARKET.assets[currency.follows].lotSize);
}

/** Live rate of a country's currency: kuruş for a million units (so small currencies stay exact). */
export function liveRate(country: AbroadCountry, rates: FxRates): bigint {
  const currency = currencyOf(country);
  return perMillion(currency, rates[currency.follows]);
}

/** The rate a country's books are kept at: kuruş for a million units, for good. */
export function referenceRate(country: AbroadCountry): bigint {
  const currency = currencyOf(country);
  return perMillion(currency, MARKET.assets[currency.follows].equilibrium);
}

/** What an amount in a country's books is worth in lira now. */
export function toHome(country: CountryId, amount: bigint, rates: FxRates): Kurus {
  if (country === HOME_COUNTRY) return amount;
  const { follows } = currencyOf(country);
  return mulDiv(amount, rates[follows], MARKET.assets[follows].equilibrium);
}

/** Lira now as an amount in a country's books. */
export function fromHome(country: CountryId, kurus: Kurus, rates: FxRates): bigint {
  if (country === HOME_COUNTRY) return kurus;
  const { follows } = currencyOf(country);
  return mulDiv(kurus, MARKET.assets[follows].equilibrium, rates[follows]);
}

/** Whole units of the country's currency an amount in its books stands for (rounded). */
export function currencyUnits(country: AbroadCountry, amount: bigint): bigint {
  return mulDiv(amount, 1_000_000n, referenceRate(country));
}

/** An amount in a country's books in its own money: "₺1,84 Mn", "$43.300", "€2,1 Mr". */
export function formatMoneyOf(country: CountryId, amount: bigint): string {
  if (country === HOME_COUNTRY) return formatTL(amount);
  return formatMoneyCompact(currencyUnits(country, amount), currencyOf(country).symbol, 1n);
}

/** The same without shortening: "₺1.840.000", "$43.300". */
export function formatMoneyFullOf(country: CountryId, amount: bigint): string {
  if (country === HOME_COUNTRY) return formatTLFull(amount);
  return formatMoneyFull(currencyUnits(country, amount), currencyOf(country).symbol, 1n);
}

/** The smallest amount in a country's books that is at least `units` whole units of its money. */
export function fromUnits(country: CountryId, units: bigint): bigint {
  if (country === HOME_COUNTRY) return units * 100n;
  return (units * referenceRate(country) + 999_999n) / 1_000_000n;
}

/** The fewest whole units of a country's money that cover an amount in its books. */
export function coveringUnits(country: CountryId, amount: bigint): bigint {
  if (country === HOME_COUNTRY) return (amount + 99n) / 100n;
  const rate = referenceRate(country);
  return (amount * 1_000_000n + rate - 1n) / rate;
}

export interface TransferQuote {
  /** What leaves the sender's cash box, in its books. */
  sent: bigint;
  /** The bank's share of it, in the sender's books. */
  fee: bigint;
  /** What arrives, in the receiver's books. */
  received: bigint;
}

/** Sending `amount` from one country to another at the live rates. */
export function transferQuote(
  from: CountryId,
  to: CountryId,
  amount: bigint,
  rates: FxRates,
): TransferQuote {
  if (from === to) throw new RangeError('a transfer needs two countries');
  if (amount < TRANSFER.min) throw new RangeError(`a transfer is at least ${TRANSFER.min}`);
  const fee = applyBp(amount, TRANSFER.feeBp);
  return { sent: amount, fee, received: fromHome(to, toHome(from, amount - fee, rates), rates) };
}

/**
 * In-game price of opening the next country with `opened` countries abroad open: the floor,
 * doubled per opened country, or ten real days of the average daily operating profit; rounded up
 * to whole ₺1 million.
 */
export function countryUnlockPrice(dailyProfit: Kurus, opened: number): Kurus {
  assertInt(opened, 'opened');
  const floor = COUNTRY_UNLOCK.floor * COUNTRY_UNLOCK.floorGrowth ** BigInt(opened);
  const byProfit = dailyProfit > 0n ? dailyProfit * BigInt(COUNTRY_UNLOCK.days) : 0n;
  const step = 100_000_000n;
  return ((maxMoney(floor, byProfit) + step - 1n) / step) * step;
}

/** Surface (km²) a town abroad is taken to have, from its population alone; at least 1. */
export function assumedAreaKm2(population: number): number {
  assertInt(population, 'population');
  const density = stepValue(ABROAD_GEO.densityByPopulation, population);
  return Math.max(1, Math.round(population / density));
}

/**
 * Size class of a province abroad by its rank (0 = most people) among the `count` provinces of
 * its country, so every country has large, medium and small provinces whatever its size.
 */
export function abroadProvinceSize(rank: number, count: number): ProvinceSize {
  assertInt(rank, 'rank');
  assertInt(count, 'count', 1);
  if (rank * 10_000 < count * ABROAD_GEO.largeShareBp) return 'large';
  if (rank * 10_000 < count * ABROAD_GEO.mediumShareBp) return 'medium';
  return 'small';
}
