/** Display helpers for a country's provinces and districts: map boxes, open provinces, pickers. */
import {
  findProvince,
  marketDistrictAt,
  countryProvinces,
  type GameState,
  type ProvinceInfo,
} from '@tycoon/game-core';
import type { CountryMap } from '../assets/map/types';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The SVG outline path of a province ('' for an unknown id). */
export function provinceOutline(map: CountryMap, provinceId: string): string {
  return map.outlines.find(([id]) => id === provinceId)?.[1] ?? '';
}

/** Width over height of the map zoomed into one province: taller than Türkiye, so it fills more. */
export const ZOOM_ASPECT = 4 / 3;

/**
 * The part of the map a province fills, padded by `pad` of its size and widened to `aspect`
 * (width over height) so it fills the zoomed frame. Unknown ids get the whole map.
 */
export function provinceBox(
  map: CountryMap,
  provinceId: string,
  pad = 0.12,
  aspect = ZOOM_ASPECT,
): Box {
  const path = provinceOutline(map, provinceId);
  const numbers = path.match(/-?\d+(?:\.\d+)?/g);
  if (numbers === null) return { ...map.viewBox };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < numbers.length; i += 2) {
    const x = Number(numbers[i]);
    const y = Number(numbers[i + 1]);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  let width = (maxX - minX) * (1 + 2 * pad);
  let height = (maxY - minY) * (1 + 2 * pad);
  if (width / height < aspect) width = height * aspect;
  else height = width / aspect;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return { x: cx - width / 2, y: cy - height / 2, width, height };
}

/** Map position of each district marker of a province, by district id. */
export function districtPoints(
  map: CountryMap,
  provinceId: string,
): { id: string; x: number; y: number }[] {
  return (map.points[provinceId] ?? []).map(([slug, x, y]) => ({
    id: `${provinceId}-${slug}`,
    x,
    y,
  }));
}

export type ProvinceStatus = 'start' | 'open' | 'locked';

/** Whether the company started in, has opened, or has yet to open a province. */
export function provinceStatus(state: GameState, provinceId: string): ProvinceStatus {
  if (state.provinces.start === provinceId) return 'start';
  return state.provinces.unlocked.includes(provinceId) ? 'open' : 'locked';
}

/** The provinces the company has opened, in the order it opened them. */
export function openProvinces(state: GameState): ProvinceInfo[] {
  return state.provinces.unlocked
    .map((id) => findProvince(id))
    .filter((p): p is ProvinceInfo => p !== null);
}

const TURKISH = new Intl.Collator('tr');

/** Orders things by name in Turkish alphabetical order (one shared collator: fast to call). */
export function byTurkishName(a: { name: string }, b: { name: string }): number {
  return TURKISH.compare(a.name, b.name);
}

/** Provinces the company has not opened, alphabetically (Turkish order). */
export function closedProvinces(state: GameState): ProvinceInfo[] {
  return countryProvinces(state.country)
    .filter((p) => !state.provinces.unlocked.includes(p.id))
    .sort(byTurkishName);
}

/** Districts of a province that are in the game, in the game's order. */
/** The districts of a province as their markets stand now (development included). */
export function gameDistricts(state: GameState, provinceId: string) {
  return Object.values(state.districts)
    .filter((d) => d.provinceId === provinceId)
    .map((d) => marketDistrictAt(d, state.nowMs, state.msPerGameDay));
}

/**
 * Districts worth a shortcut: those where the company owns plots or builds, plus `selected`; a new
 * company sees the district of its starter plots (the one with the most market plots).
 */
export function featuredDistricts(state: GameState, selected: string | null = null): string[] {
  const busy = new Set<string>();
  for (const plot of Object.values(state.plots)) {
    if (plot.owner === 'player') busy.add(plot.districtId);
  }
  for (const project of Object.values(state.projects)) busy.add(project.districtId);
  if (busy.size === 0) {
    const counts = new Map<string, number>();
    for (const plot of Object.values(state.plots)) {
      if (plot.owner === 'market') {
        counts.set(plot.districtId, (counts.get(plot.districtId) ?? 0) + 1);
      }
    }
    let best: string | null = null;
    for (const [id, n] of counts) if (best === null || n > (counts.get(best) as number)) best = id;
    if (best !== null) busy.add(best);
  }
  if (selected !== null && state.districts[selected] !== undefined) busy.add(selected);
  return Object.keys(state.districts).filter((id) => busy.has(id));
}

/** Warm and teal accents, matching the game's espresso and gold theme. */
const PALETTE = [
  '#d9a13b',
  '#2aa198',
  '#d9542b',
  '#8f6bbf',
  '#4f9d5d',
  '#c2577a',
  '#3e8fb0',
  '#b8862f',
  '#6c8f3a',
  '#a15c3e',
] as const;

/** Accent colour of a district, stable for its id. */
export function districtColor(districtId: string): string {
  let h = 2166136261;
  for (const ch of districtId) h = Math.imul(h ^ (ch.codePointAt(0) as number), 16777619) >>> 0;
  return PALETTE[h % PALETTE.length] as string;
}
