/**
 * Money as the game on screen writes it. Each country's books are kept in its own currency, and
 * only one country is on screen at a time, so the country is set once when its game is shown
 * (GameContext) and every amount follows it. Store prices, the rich list and the shared market
 * are in lira wherever the player is: they use formatTL directly.
 */
import {
  HOME_COUNTRY,
  coveringUnits,
  currencyOf,
  currencyUnits,
  formatMoneyFullOf,
  formatMoneyOf,
  fromUnits,
  toHome,
  type CountryId,
} from '@tycoon/economy';
import { toUsdCents, totalWorth, type GameState } from '@tycoon/game-core';

let shown: CountryId = HOME_COUNTRY;

/** Sets the country whose books are on screen. */
export function setMoneyCountry(country: CountryId): void {
  shown = country;
}

/** An amount in the shown country's books: "₺1,84 Mn", "$43.300". */
export function formatMoney(amount: bigint): string {
  return formatMoneyOf(shown, amount);
}

/** The same without shortening. */
export function formatMoneyFull(amount: bigint): string {
  return formatMoneyFullOf(shown, amount);
}

export function symbolOf(country: CountryId): string {
  return country === HOME_COUNTRY ? '₺' : currencyOf(country).symbol;
}

/** The symbol of the shown country's money. */
export function moneySymbol(): string {
  return symbolOf(shown);
}

/** An amount typed in whole units of the shown country's money, in its books, or null. */
export function moneyInput(text: string): bigint | null {
  return /^[1-9][0-9]{0,13}$/.test(text) ? fromUnits(shown, BigInt(text)) : null;
}

/** The fewest whole units of the shown country's money that cover `amount`. */
export function wholeUnits(amount: bigint): bigint {
  return coveringUnits(shown, amount);
}

/** Rounds a preset amount to one significant figure of the shown country's money. */
export function niceAmount(amount: bigint): bigint {
  if (shown === HOME_COUNTRY || amount === 0n) return amount;
  const units = currencyUnits(shown, amount);
  const step = 10n ** BigInt(units.toString().length - 1);
  return fromUnits(shown, ((units + step / 2n) / step) * step);
}

/** Net worth of the whole company in US cents: a branch abroad counts at the live rate. */
export function worthUsdCents(state: GameState): bigint {
  return toUsdCents(state, toHome(state.country, totalWorth(state), state.market));
}
