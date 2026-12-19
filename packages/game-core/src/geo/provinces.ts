/**
 * The provinces and districts of Turkey as the game sees them: each district's market comes from
 * its real population and area (economy districtProfile), except the five calibrated İstanbul
 * districts, which keep their hand-set prices.
 */
import { districtProfile, provinceSize, type ProvinceSize, type Region } from '@tycoon/economy';
import { CALIBRATED_DISTRICTS, STARTER_PLOTS, type DistrictSeed } from '../game.config';
import { PROVINCE_RECORDS } from './turkey.data';

export interface ProvinceInfo {
  id: string;
  plate: number;
  /** Display name (Turkish, in-game text). */
  name: string;
  region: Region;
  /** Whether the province has an urban rail system. */
  rail: boolean;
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
  for (const [id, plate, name, region, rail, records] of PROVINCE_RECORDS) {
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
        plots,
      });
    }
    provinces.push({
      id,
      plate,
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

/** The 81 provinces, by plate number. */
export const PROVINCES: readonly ProvinceInfo[] = GEO_DATA.provinces;

/** All 973 districts, by province plate and then slug. */
export const DISTRICTS: readonly DistrictSeed[] = GEO_DATA.districts;

const PROVINCE_BY_ID = new Map(PROVINCES.map((p) => [p.id, p]));
const DISTRICT_BY_ID = new Map(DISTRICTS.map((d) => [d.id, d]));

/** The province with this id, or null. */
export function findProvince(id: unknown): ProvinceInfo | null {
  return (typeof id === 'string' ? PROVINCE_BY_ID.get(id) : undefined) ?? null;
}

/** The district with this id, or null. */
export function findDistrict(id: unknown): DistrictSeed | null {
  return (typeof id === 'string' ? DISTRICT_BY_ID.get(id) : undefined) ?? null;
}

/** The districts of a province (empty for an unknown id). */
export function provinceDistricts(provinceId: string): DistrictSeed[] {
  return DISTRICTS.filter((d) => d.provinceId === provinceId);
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
