/**
 * The provinces and districts of Turkey as the game sees them: each district's market comes from
 * its real population and area (economy districtProfile), except the five calibrated İstanbul
 * districts, which keep their hand-set prices. The provinces and districts of the countries abroad
 * follow the same formula from the populations of their largest towns.
 */
import {
  ABROAD_COUNTRIES,
  ABROAD_GEO,
  HOME_COUNTRY,
  abroadProvinceSize,
  assumedAreaKm2,
  districtProfile,
  provinceSize,
  type AbroadCountry,
  type CountryId,
  type ProvinceSize,
  type Region,
} from '@tycoon/economy';
import { CALIBRATED_DISTRICTS, STARTER_PLOTS, type DistrictSeed } from '../game.config';
import { PROVINCE_RECORDS } from './turkey.data';
import { WORLD_RECORDS } from './world.data';

export interface ProvinceInfo {
  id: string;
  country: CountryId;
  /** Display name (Turkish, in-game text). */
  name: string;
  /** Region of Türkiye; null abroad. */
  region: Region | null;
  /** Whether the province has an urban rail system. */
  rail: boolean;
  /** Residents; abroad, the people of all its towns (the listed ones are the largest). */
  population: number;
  size: ProvinceSize;
  /** Ids of its districts, in alphabetical order of their slugs. */
  districtIds: readonly string[];
  /** Villages in the province (0 in metropolitan provinces, where villages became quarters). */
  villages: number;
}

function buildGeo(): {
  provinces: readonly ProvinceInfo[];
  districts: readonly DistrictSeed[];
} {
  const calibrated = new Map(CALIBRATED_DISTRICTS.map((d) => [d.id, d]));
  const provinces: ProvinceInfo[] = [];
  const districts: DistrictSeed[] = [];
  for (const [id, , name, region, rail, records] of PROVINCE_RECORDS) {
    const population = records.reduce((sum, d) => sum + d[2], 0);
    const districtIds: string[] = [];
    let villages = 0;
    for (const [slug, districtName, people, areaKm2, villageCount] of records) {
      const districtId = `${id}-${slug}`;
      districtIds.push(districtId);
      villages += villageCount;
      const profile = districtProfile({
        population: people,
        areaKm2,
        provincePopulation: population,
        rail,
      });
      const { plots, ...market } = profile;
      const fixed = calibrated.get(districtId);
      districts.push({
        ...(fixed ?? market),
        id: districtId,
        provinceId: id,
        name: districtName,
        population: people,
        areaKm2,
        plots,
      });
    }
    provinces.push({
      id,
      country: HOME_COUNTRY,
      name,
      region: region as Region,
      rail,
      population,
      size: provinceSize(population),
      districtIds,
      villages,
    });
  }
  return { provinces, districts };
}

const GEO_DATA = buildGeo();

/**
 * The provinces of a country abroad with their largest towns as districts. Only a town's
 * population is known, so its surface is assumed from it (economy assumedAreaKm2) and a province
 * with a city of a million counts as having urban rail. Prices and demand follow the country's
 * profile (economy countries.config.ts).
 */
function buildAbroad(country: AbroadCountry): {
  provinces: ProvinceInfo[];
  districts: DistrictSeed[];
} {
  const records = WORLD_RECORDS[country] as (typeof WORLD_RECORDS)[string];
  const ranked = records.map((r) => r[2]).sort((a, b) => b - a);
  const districts: DistrictSeed[] = [];
  const provinces = records.map(([slug, name, population, towns]): ProvinceInfo => {
    const id = `${country}-${slug}`;
    const rail = towns.some((t) => t[2] >= ABROAD_GEO.railFromPopulation);
    const districtIds = towns.map(([townSlug, townName, people]) => {
      const districtId = `${id}-${townSlug}`;
      const areaKm2 = assumedAreaKm2(people);
      districts.push({
        ...districtProfile({
          population: people,
          areaKm2,
          provincePopulation: population,
          rail,
          country,
        }),
        id: districtId,
        provinceId: id,
        name: townName,
        population: people,
        areaKm2,
      });
      return districtId;
    });
    const size = abroadProvinceSize(ranked.indexOf(population), records.length);
    return { id, country, name, region: null, rail, population, size, districtIds, villages: 0 };
  });
  return { provinces, districts };
}

const ABROAD_DATA = ABROAD_COUNTRIES.map((country) => buildAbroad(country));

/** Every province of the countries abroad, by country and then slug. */
export const ABROAD_PROVINCES: readonly ProvinceInfo[] = ABROAD_DATA.flatMap((c) => c.provinces);

/** Every district of the countries abroad: the largest towns of each province. */
export const ABROAD_DISTRICTS: readonly DistrictSeed[] = ABROAD_DATA.flatMap((c) => c.districts);

/** The 81 provinces of Türkiye, by plate number. */
export const PROVINCES: readonly ProvinceInfo[] = GEO_DATA.provinces;

/** All 973 districts of Türkiye, by province plate and then slug. */
export const DISTRICTS: readonly DistrictSeed[] = GEO_DATA.districts;

const PROVINCE_BY_ID = new Map([...PROVINCES, ...ABROAD_PROVINCES].map((p) => [p.id, p]));
const DISTRICT_BY_ID = new Map([...DISTRICTS, ...ABROAD_DISTRICTS].map((d) => [d.id, d]));

/** The province (of any country) with this id, or null. */
export function findProvince(id: unknown): ProvinceInfo | null {
  return (typeof id === 'string' ? PROVINCE_BY_ID.get(id) : undefined) ?? null;
}

/** The district (of any country) with this id, or null. */
export function findDistrict(id: unknown): DistrictSeed | null {
  return (typeof id === 'string' ? DISTRICT_BY_ID.get(id) : undefined) ?? null;
}

/** The districts of a province (empty for an unknown id). */
export function provinceDistricts(provinceId: string): DistrictSeed[] {
  const ids = PROVINCE_BY_ID.get(provinceId)?.districtIds ?? [];
  return ids.map((id) => DISTRICT_BY_ID.get(id) as DistrictSeed);
}

/** The provinces of a country. */
export function countryProvinces(country: CountryId): ProvinceInfo[] {
  if (country === HOME_COUNTRY) return [...PROVINCES];
  return ABROAD_PROVINCES.filter((p) => p.country === country);
}

/** Provinces of a region. */
export function regionProvinces(region: Region): ProvinceInfo[] {
  return PROVINCES.filter((p) => p.region === region);
}

/**
 * The district that receives a new game's starter plots: Esenyurt in İstanbul, the most populous
 * district elsewhere.
 */
export function starterDistrictId(provinceId: string): string {
  if (provinceId === 'istanbul') return STARTER_PLOTS.istanbulDistrictId;
  const districts = provinceDistricts(provinceId);
  let best = districts[0] as DistrictSeed;
  for (const d of districts) if (d.population > best.population) best = d;
  return best.id;
}

/** A district's weight in population draws: its population in whole thousands, at least 1. */
function populationWeight(district: DistrictSeed): number {
  return Math.max(1, Math.round(district.population / 1_000));
}

/** Sum of all district weights: the range [0, POPULATION_WEIGHT) of districtAtPopulation. */
export const POPULATION_WEIGHT: number = DISTRICTS.reduce((n, d) => n + populationWeight(d), 0);

/**
 * The district at position `k` of Turkey's population (in thousands), so a uniform draw of `k`
 * picks a district in proportion to how many people live there (used for state tenders).
 */
export function districtAtPopulation(k: number): DistrictSeed {
  if (!Number.isSafeInteger(k) || k < 0 || k >= POPULATION_WEIGHT) {
    throw new RangeError(`population index must be in [0, ${POPULATION_WEIGHT}), got ${k}`);
  }
  let left = k;
  let i = 0;
  // The range check above guarantees the walk ends inside DISTRICTS.
  while (left >= populationWeight(DISTRICTS[i] as DistrictSeed)) {
    left -= populationWeight(DISTRICTS[i] as DistrictSeed);
    i += 1;
  }
  return DISTRICTS[i] as DistrictSeed;
}
