/** View helpers of the countries: names, notes and what the world screen lists. */
import {
  ABROAD_COUNTRIES,
  COUNTRIES,
  COUNTRY_PROFILES,
  HOME_COUNTRY,
  currencyOf,
  groupThousands,
  isCountryId,
  liveRate,
  rivalsOf,
  seismicRisk,
  type AbroadCountry,
  type CountryId,
  type CountryTrait,
  type FxRates,
} from '@tycoon/economy';
import { countryQuote, netWorth, openedCountries, type GameState } from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import type { CountriesView, GameServer } from './api';
import { formatPercentBp } from './format';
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

/** "2,8": how many times Türkiye's level a level in bp is. */
export function timesText(bp: number): string {
  return (bp / 10_000).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
}

/** What a trait of a country does, in words, with its figure. */
function traitText(trait: CountryTrait, text: (figure: string) => string): string {
  if (trait.effect === 'loan_rate') return text(timesText(Math.abs(trait.bp) * 100));
  // A doubling or more reads better as "2,5 katı" than as "%150 fazla".
  if (trait.bp >= 15_000) return text(timesText(trait.bp));
  return text(formatPercentBp(Math.abs(trait.bp - 10_000)));
}

export interface CountryCharacter {
  /** "Türkiye’nin 2,8 katı". */
  homes: string;
  building: string;
  strength: string;
  weakness: string;
  /** Earthquake risk of the province that opens with the country. */
  risk: string;
  rivals: string;
}

/** What makes a country abroad differ, for its card. */
export function countryCharacter(country: AbroadCountry): CountryCharacter {
  const profile = COUNTRY_PROFILES[country];
  const words = tr.world.character;
  return {
    homes: words.level(timesText(profile.homeBp)),
    building: words.level(timesText(profile.costBp)),
    strength: traitText(profile.strength, words.traits[country].strength),
    weakness: traitText(profile.weakness, words.traits[country].weakness),
    risk: words.risks[seismicRisk(COUNTRIES[country].capital)],
    rivals: rivalsOf(country)
      .map((r) => r.name)
      .join(', '),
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
