/** View helpers of the countries: names, notes and what the world screen lists. */
import {
  ABROAD_COUNTRIES,
  HOME_COUNTRY,
  currencyOf,
  groupThousands,
  isCountryId,
  liveRate,
  type AbroadCountry,
  type CountryId,
  type FxRates,
} from '@tycoon/economy';
import { countryQuote, netWorth, openedCountries, type GameState } from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import type { CountriesView, GameServer } from './api';
import { symbolOf } from './money';

/** The Turkish name of a country (empty for an unknown one). */
export function countryName(country: unknown): string {
  return isCountryId(country) ? tr.world.countries[country] : '';
}

/** Where the populations of a country's towns come from, and that prices are modelled. */
export function modelNote(country: CountryId): string {
  return country === HOME_COUNTRY ? tr.geo.modelNote : tr.world.modelNote;
}

/** The countries as the main game itself knows them (the same as the server's answer). */
export function countriesOf(state: GameState): CountriesView {
  return {
    quote: countryQuote(state),
    homeWorth: netWorth(state).total,
    abroad: state.abroad,
    rates: state.market,
  };
}

export const loadCountries = (server: GameServer, token: string) => server.countries(token);

export interface CountryRow {
  country: CountryId;
  open: boolean;
  /** Worth in lira, once open. */
  worth: bigint | null;
}

const TURKISH = new Intl.Collator('tr');

/** Türkiye, the opened countries in the order they were opened, then the closed ones by name. */
export function countryRows(view: CountriesView): CountryRow[] {
  const opened = openedCountries(view);
  const closed = ABROAD_COUNTRIES.filter((c) => !opened.includes(c)).sort((a, b) =>
    TURKISH.compare(countryName(a), countryName(b)),
  );
  return [
    { country: HOME_COUNTRY, open: true, worth: view.homeWorth },
    ...opened.map((country) => ({
      country,
      open: true,
      worth: view.abroad[country]?.worth ?? 0n,
    })),
    ...closed.map((country) => ({ country, open: false, worth: null })),
  ];
}

/** "1 € = ₺49,3000" at the live rate; small currencies per 100 units ("100 ¥ = ₺27,6250"). */
export function rateText(country: AbroadCountry, rates: FxRates): string {
  const perMillion = liveRate(country, rates);
  const units = perMillion < 100_000_000n ? 100n : 1n;
  // Kuruş per million units × units / 100 000 000 = lira; four decimals are kept.
  const tenThousandths = (perMillion * units) / 10_000n;
  const whole = groupThousands((tenThousandths / 10_000n).toString());
  const fraction = (tenThousandths % 10_000n).toString().padStart(4, '0');
  return `${units} ${symbolOf(country)} = ₺${whole},${fraction}`;
}

/** How a country's currency moves: with the euro, or with the dollar. */
export function followsEuro(country: AbroadCountry): boolean {
  return currencyOf(country).follows === 'eur_try';
}
