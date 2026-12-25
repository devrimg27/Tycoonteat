/**
 * How a country differs from Türkiye: its price levels, its strength and weakness, its rivals and
 * the names of its people (countries.config.ts). Türkiye is neutral in every formula.
 */
import {
  ABROAD_CLIENTS,
  ABROAD_PEOPLE,
  COUNTRY_PROFILES,
  INVESTMENT_GROUPS,
  LOCAL_RIVALS,
  type CountryEffect,
  type CountryProfile,
  type LocalRival,
} from './countries.config';
import {
  ABROAD_COUNTRIES,
  BP_ONE,
  HOME_COUNTRY,
  RIVALS,
  type INVESTMENT_KINDS,
  type ORDER_KINDS,
} from './economy.config';
import { randomInt, type Rng } from './rng';

export type AbroadCountry = (typeof ABROAD_COUNTRIES)[number];
export type CountryId = typeof HOME_COUNTRY | AbroadCountry;

export function isAbroadCountry(value: unknown): value is AbroadCountry {
  return typeof value === 'string' && (ABROAD_COUNTRIES as readonly string[]).includes(value);
}

export function isCountryId(value: unknown): value is CountryId {
  return value === HOME_COUNTRY || isAbroadCountry(value);
}

/** The profile of a country, or null for Türkiye. */
export function countryProfile(country: CountryId): CountryProfile | null {
  return country === HOME_COUNTRY ? null : COUNTRY_PROFILES[country];
}

/** A country's level of home prices against Türkiye (bp). */
export function homeLevelBp(country: CountryId): number {
  return countryProfile(country)?.homeBp ?? BP_ONE;
}

/** A country's level of building and investment costs against Türkiye (bp). */
export function costLevelBp(country: CountryId): number {
  return countryProfile(country)?.costBp ?? BP_ONE;
}

/** What the country's strength or weakness does to `effect`; null when neither touches it. */
function traitBp(country: CountryId, effect: CountryEffect): number | null {
  const profile = countryProfile(country);
  if (profile?.strength.effect === effect) return profile.strength.bp;
  if (profile?.weakness.effect === effect) return profile.weakness.bp;
  return null;
}

/** A country's factor (bp) on `effect`: 10,000 unless its strength or weakness touches it. */
export function countryEffectBp(
  country: CountryId,
  effect: Exclude<CountryEffect, 'loan_rate'>,
): number {
  return traitBp(country, effect) ?? BP_ONE;
}

/** What a country adds to the bank's yearly rate (bp, may be negative). */
export function countryLoanRateBp(country: CountryId): number {
  return traitBp(country, 'loan_rate') ?? 0;
}

/** Whole days something takes in the country, at least 1. */
export function countryBuildDays(country: CountryId, days: number): number {
  return Math.max(1, Math.round((days * countryEffectBp(country, 'build_days')) / BP_ONE));
}

/** A country's factor (bp) on what a big investment earns: its cost level and its own effect. */
export function countryIncomeBp(
  country: CountryId,
  kind: (typeof INVESTMENT_KINDS)[number],
): number {
  const group = (
    INVESTMENT_GROUPS as Partial<Record<typeof kind, Exclude<CountryEffect, 'loan_rate'>>>
  )[kind];
  const effect = group === undefined ? BP_ONE : countryEffectBp(country, group);
  return Math.round((costLevelBp(country) * effect) / BP_ONE);
}

/** The country a province (or a district) belongs to, from its id: ids abroad start "us-". */
export function countryOfPlace(id: string): CountryId {
  const prefix = id.split('-')[0];
  return id.includes('-') && isAbroadCountry(prefix) ? prefix : HOME_COUNTRY;
}

/** The rivals of a country's housing market. */
export function rivalsOf(country: CountryId): readonly LocalRival[] {
  return country === HOME_COUNTRY ? RIVALS : LOCAL_RIVALS[country];
}

/** The country a rival works in (rivals abroad are "npc-us-1"). */
export function rivalCountry(rivalId: string): CountryId {
  return countryOfPlace(rivalId.replace(/^npc-/, ''));
}

/** Draws the name of a person of a country abroad. */
export function abroadPersonName(rng: Rng, country: AbroadCountry): string {
  const { first, last, familyFirst } = ABROAD_PEOPLE[country];
  const given = first[randomInt(rng, first.length)] as string;
  const family = last[randomInt(rng, last.length)] as string;
  return familyFirst === true ? `${family} ${given}` : `${given} ${family}`;
}

/** Draws a private client of a country abroad: a person for a villa, a company for the rest. */
export function abroadClientName(
  rng: Rng,
  country: AbroadCountry,
  kind: (typeof ORDER_KINDS)[number],
): string {
  if (kind === 'villa') return abroadPersonName(rng, country);
  const { houses, kinds } = ABROAD_CLIENTS[country];
  return kinds[kind].replace('{}', houses[randomInt(rng, houses.length)] as string);
}
