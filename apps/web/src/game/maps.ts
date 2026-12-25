/** The maps of the countries: Türkiye's ships with the app, the others load when first shown. */
import { useEffect, useState } from 'react';
import { HOME_COUNTRY, type AbroadCountry, type CountryId } from '@tycoon/economy';
import { DISTRICT_POINTS, PROVINCE_OUTLINES, TURKEY_VIEWBOX } from '../assets/map/turkey';
import type { CountryMap } from '../assets/map/types';

export const TURKEY: CountryMap = {
  viewBox: TURKEY_VIEWBOX,
  insets: [],
  outlines: PROVINCE_OUTLINES,
  points: DISTRICT_POINTS,
};

const LOADERS: Record<AbroadCountry, () => Promise<{ MAP: CountryMap }>> = {
  us: () => import('../assets/map/us'),
  cn: () => import('../assets/map/cn'),
  de: () => import('../assets/map/de'),
  jp: () => import('../assets/map/jp'),
  in: () => import('../assets/map/in'),
  gb: () => import('../assets/map/gb'),
  fr: () => import('../assets/map/fr'),
  it: () => import('../assets/map/it'),
  ca: () => import('../assets/map/ca'),
  br: () => import('../assets/map/br'),
  ru: () => import('../assets/map/ru'),
  es: () => import('../assets/map/es'),
};

const loaded = new Map<CountryId, CountryMap>([[HOME_COUNTRY, TURKEY]]);

export async function loadMap(country: CountryId): Promise<CountryMap> {
  const known = loaded.get(country);
  if (known !== undefined) return known;
  const { MAP } = await LOADERS[country as AbroadCountry]();
  loaded.set(country, MAP);
  return MAP;
}

/** A country's map, or null until it has loaded. */
export function useCountryMap(country: CountryId): CountryMap | null {
  const [, setCount] = useState(0);
  const map = loaded.get(country) ?? null;
  useEffect(() => {
    if (map !== null) return;
    let live = true;
    // Offline for a moment: tried again until the map is here.
    const load = () =>
      loadMap(country).then(
        () => live && setCount((n) => n + 1),
        () => {
          if (live) window.setTimeout(() => void load(), 3_000);
        },
      );
    void load();
    return () => {
      live = false;
    };
  }, [country, map]);
  return map;
}
