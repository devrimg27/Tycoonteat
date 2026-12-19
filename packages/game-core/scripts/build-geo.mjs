/**
 * Builds the Turkey geography data of the game from pinned public sources:
 *
 * - Province and district names, slugs, plate numbers and regions: the npm package
 *   memleketim-tr-cities@1.0.0 (MIT).
 * - Province boundaries (longitude/latitude polygons): alpers/Turkey-Maps-GeoJSON, tr-cities.json at
 *   the pinned commit below (Apache-2.0), projected (Mercator) and simplified into SVG paths.
 * - District populations (TÜİK ADNKS, 31 December 2025), surface areas (Harita Genel Müdürlüğü),
 *   village counts and coordinates: the table "Türkiye'nin ilçeleri" on Turkish Wikipedia, at the
 *   pinned revision below (text CC BY-SA 4.0; the figures are TÜİK's and HGM's).
 *
 * Writes packages/game-core/src/geo/turkey.data.ts and apps/web/src/assets/map/turkey.ts.
 * Run: node packages/game-core/scripts/build-geo.mjs
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const WIKI_REVISION = 38784656;
const UA = 'TycoonGameDataScript/1.0 (offline data build)';
const PACKAGES = {
  cities: 'https://registry.npmjs.org/memleketim-tr-cities/-/memleketim-tr-cities-1.0.0.tgz',
};
const BOUNDARIES_COMMIT = '8bbe6554c83c45dbe3605b470d0948f499478dbc';
const BOUNDARIES_URL = `https://raw.githubusercontent.com/alpers/Turkey-Maps-GeoJSON/${BOUNDARIES_COMMIT}/tr-cities.json`;
/** Width of the SVG drawing of Turkey; the height follows from the projection. */
const MAP_WIDTH = 1000;
/** Simplification tolerance in SVG units, and the smallest island ring kept (units²). */
const SIMPLIFY = 0.45;
const MIN_RING_AREA = 1.5;

/** Provinces with an urban rail system (metro, light rail or tram) in 2025. */
const RAIL = new Set([
  'istanbul',
  'ankara',
  'izmir',
  'bursa',
  'adana',
  'antalya',
  'kocaeli',
  'konya',
  'kayseri',
  'eskisehir',
  'gaziantep',
  'samsun',
]);

const REGIONS = {
  Marmara: 'marmara',
  Ege: 'ege',
  Akdeniz: 'akdeniz',
  'İç Anadolu': 'ic-anadolu',
  Karadeniz: 'karadeniz',
  'Doğu Anadolu': 'dogu-anadolu',
  'Güneydoğu Anadolu': 'guneydogu-anadolu',
};

/** Downloads are cached here between runs (so a rebuild does not ask Wikipedia again). */
const CACHE = join(tmpdir(), 'tycoon-geo-cache');

async function fetchOk(url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'user-agent': UA } });
    if (res.ok) return res;
    if (res.status !== 429 || attempt === 4) throw new Error(`${url}: HTTP ${res.status}`);
    await new Promise((done) => setTimeout(done, 5_000 * 2 ** attempt));
  }
}

async function unpack(url) {
  const dir = mkdtempSync(join(tmpdir(), 'geo-'));
  const file = join(dir, 'pkg.tgz');
  writeFileSync(file, Buffer.from(await (await fetchOk(url)).arrayBuffer()));
  execFileSync('tar', ['xzf', file, '-C', dir]);
  return join(dir, 'package');
}

async function cachedJson(url) {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, `${createHash('sha256').update(url).digest('hex')}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const body = await (await fetchOk(url)).json();
  writeFileSync(file, JSON.stringify(body));
  return body;
}

function wikiApi(params) {
  const query = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  return cachedJson(`https://tr.wikipedia.org/w/api.php?${query}`);
}

const linkText = (cell) => {
  const m = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/.exec(cell);
  return m === null ? cell.replace(/'/g, '').trim() : (m[2] ?? m[1]).trim();
};
const linkTarget = (cell) => /\[\[([^\]|]+)/.exec(cell)?.[1].trim();
const number = (cell) => {
  const text = cell
    .split('|')
    .at(-1)
    .replace(/<[^>]*>/g, '')
    .trim()
    .replace(/\./g, '');
  return text === '' ? 0 : Number(text);
};
const dms = (text) => {
  const [d, m = 0, s = 0] = text.split('_').filter(Boolean).map(Number);
  return d + m / 60 + s / 3600;
};

/** Rows of the district table: province, district, area, population, villages, lat/lng. */
async function wikiDistricts() {
  const page = await wikiApi({ action: 'parse', oldid: String(WIKI_REVISION), prop: 'wikitext' });
  const text = page.parse.wikitext;
  const start = text.indexOf('== İlçelerin listesi ==');
  const body = text.slice(start, text.indexOf('|}', start));
  const rows = body.split('\n|-\n').slice(1);
  const out = [];
  for (const row of rows) {
    const cells = row
      .split('\n')
      .filter((c) => c.startsWith('|'))
      .map((c) => c.slice(1));
    const coord = /params=([0-9_.]+)_N_([0-9_.]+)_E/.exec(row);
    out.push({
      province: linkText(cells[0]),
      name: linkText(cells[1].replace(/'''/g, '')),
      page: linkTarget(cells[1]),
      areaKm2: number(cells[4]),
      population: number(cells[5]),
      villages: number(cells[10]),
      lat: coord === null ? null : dms(coord[1]),
      lng: coord === null ? null : dms(coord[2]),
    });
  }
  for (const row of out.filter((r) => r.lat === null)) {
    const res = await wikiApi({ action: 'query', titles: row.page, prop: 'coordinates' });
    const c = res.query.pages[0].coordinates?.[0];
    if (c === undefined) throw new Error(`no coordinates for ${row.page}`);
    row.lat = c.lat;
    row.lng = c.lon;
  }
  return out;
}

const plain = (s) => s.replace(/â/g, 'a').replace(/Â/g, 'A').replace(/î/g, 'i').replace(/û/g, 'u');

/** Mercator northing of a latitude in degrees. */
const mercator = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/** Douglas–Peucker simplification of an open polyline. */
function simplifyLine(points, tolerance) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0];
  const [bx, by] = points[points.length - 1];
  const len = Math.hypot(bx - ax, by - ay) || 1e-9;
  let worst = 0;
  let index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
    if (d > worst) {
      worst = d;
      index = i;
    }
  }
  if (worst <= tolerance) return [points[0], points[points.length - 1]];
  const left = simplifyLine(points.slice(0, index + 1), tolerance);
  const right = simplifyLine(points.slice(index), tolerance);
  return [...left.slice(0, -1), ...right];
}

/** Simplifies a closed ring: split at the point farthest from its start, simplify both halves. */
function simplifyRing(ring, tolerance) {
  const [x0, y0] = ring[0];
  let far = 0;
  let best = -1;
  for (let i = 1; i < ring.length; i++) {
    const d = Math.hypot(ring[i][0] - x0, ring[i][1] - y0);
    if (d > best) {
      best = d;
      far = i;
    }
  }
  const first = simplifyLine(ring.slice(0, far + 1), tolerance);
  const second = simplifyLine([...ring.slice(far), ring[0]], tolerance);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

/** Signed area of a ring (shoelace). */
function ringArea(ring) {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return area / 2;
}

/** Centroid of a ring. */
function ringCentroid(ring) {
  let x = 0;
  let y = 0;
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    x += (ring[j][0] + ring[i][0]) * f;
    y += (ring[j][1] + ring[i][1]) * f;
    a += f;
  }
  return { x: x / (3 * a), y: y / (3 * a) };
}

/** Even-odd point-in-polygon test over every ring. */
function inside(rings, x, y) {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

/** The nearest spot inside the rings (a little inland of the coast), or null within 60 units. */
function nearestInside(rings, x, y) {
  if (inside(rings, x, y)) return { x, y };
  for (let r = 0.25; r < 60; r += 0.25) {
    for (let k = 0; k < 48; k++) {
      const cx = x + r * Math.cos((k * Math.PI) / 24);
      const cy = y + r * Math.sin((k * Math.PI) / 24);
      if (!inside(rings, cx, cy)) continue;
      const ix = cx + ((cx - x) / r) * 0.4;
      const iy = cy + ((cy - y) / r) * 0.4;
      return inside(rings, ix, iy) ? { x: ix, y: iy } : { x: cx, y: cy };
    }
  }
  return null;
}

/** A label point well inside the outline: the centroid of the largest ring, or nearest inside. */
function labelPoint(rings) {
  const largest = [...rings].sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)))[0];
  const c = ringCentroid(largest);
  return nearestInside([largest], c.x, c.y) ?? { x: largest[0][0], y: largest[0][1] };
}

/**
 * District markers at their real (projected) positions; one that falls in the sea or a neighbour
 * moves to the nearest spot of its province, and markers closer than a small gap are pushed
 * apart (never out of the province) so each stays tappable.
 */
function placeDistricts(rings, label, projected) {
  const pts = projected.map((p) => nearestInside(rings, p.x, p.y) ?? { ...label });
  const xs = rings.flat().map((p) => p[0]);
  const ys = rings.flat().map((p) => p[1]);
  const boxArea = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
  const minGap = Math.min(4, Math.sqrt(boxArea / pts.length) * 0.22);
  for (let round = 0; round < 60; round++) {
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const a = pts[i];
        const b = pts[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist >= minGap) continue;
        if (dist < 1e-6) {
          dx = Math.cos(i * 7 + j);
          dy = Math.sin(i * 7 + j);
          dist = 1;
        }
        const push = (minGap - dist) / 2 / dist;
        for (const [p, mx, my] of [
          [a, -dx * push, -dy * push],
          [b, dx * push, dy * push],
        ]) {
          if (inside(rings, p.x + mx, p.y + my)) {
            p.x += mx;
            p.y += my;
          }
        }
      }
    }
  }
  return pts.map((p) => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10]);
}

/** SVG path of rings, one decimal. */
function ringsPath(rings) {
  const r = (v) => Math.round(v * 10) / 10;
  return rings.map((ring) => `M${ring.map(([x, y]) => `${r(x)} ${r(y)}`).join('L')}Z`).join('');
}

async function main() {
  const citiesDir = await unpack(PACKAGES.cities);
  const cities = JSON.parse(readFileSync(join(citiesDir, 'cities.json'), 'utf8'));
  const boundaries = await cachedJson(BOUNDARIES_URL);
  const wiki = await wikiDistricts();
  const byKey = new Map(wiki.map((r) => [`${plain(r.province)}|${plain(r.name)}`, r]));

  const provinces = [];
  const points = {};
  for (const city of [...cities].sort((a, b) => Number(a.plate) - Number(b.plate))) {
    const districts = [];
    for (const d of city.districts) {
      const wikiName =
        d.name === 'Merkez'
          ? city.name
          : city.slug === 'zonguldak' && d.slug === 'eregli'
            ? 'Karadeniz Ereğli'
            : d.name;
      const row = byKey.get(`${plain(city.name)}|${plain(wikiName)}`);
      if (row === undefined) throw new Error(`no Wikipedia row for ${city.name} ${d.name}`);
      byKey.delete(`${plain(city.name)}|${plain(wikiName)}`);
      const name = d.name === 'Merkez' ? `${city.name} Merkez` : d.name;
      districts.push({ slug: d.slug, name, row });
    }
    const region = REGIONS[city.region];
    if (region === undefined) throw new Error(`unknown region ${city.region}`);
    provinces.push({
      id: city.slug,
      plate: Number(city.plate),
      name: city.name,
      region,
      city,
      districts,
    });
  }
  if (byKey.size !== 0)
    throw new Error(`unmatched Wikipedia rows: ${[...byKey.keys()].join(', ')}`);
  const districtCount = provinces.reduce((s, p) => s + p.districts.length, 0);
  if (provinces.length !== 81 || districtCount !== 973) {
    throw new Error(
      `expected 81 provinces and 973 districts, got ${provinces.length}/${districtCount}`,
    );
  }

  // Projection: Mercator, scaled so Turkey is MAP_WIDTH wide.
  const features = new Map(boundaries.features.map((f) => [f.properties.number, f]));
  const polygonsOf = (plate) => {
    const geometry = features.get(plate)?.geometry;
    if (geometry === undefined) throw new Error(`no boundary for plate ${plate}`);
    return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  };
  let lng0 = Infinity;
  let lng1 = -Infinity;
  let n0 = Infinity;
  let n1 = -Infinity;
  for (const p of provinces) {
    for (const polygon of polygonsOf(p.plate)) {
      for (const [lng, lat] of polygon[0]) {
        lng0 = Math.min(lng0, lng);
        lng1 = Math.max(lng1, lng);
        n0 = Math.min(n0, mercator(lat));
        n1 = Math.max(n1, mercator(lat));
      }
    }
  }
  const k = MAP_WIDTH / (((lng1 - lng0) * Math.PI) / 180);
  const project = (lng, lat) => ({
    x: (((lng - lng0) * Math.PI) / 180) * k,
    y: (n1 - mercator(lat)) * k,
  });
  const mapHeight = Math.ceil((n1 - n0) * k);

  const outlines = [];
  for (const p of provinces) {
    const rings = [];
    for (const polygon of polygonsOf(p.plate)) {
      for (const ring of polygon) {
        const projected = ring.map(([lng, lat]) => {
          const q = project(lng, lat);
          return [q.x, q.y];
        });
        const simple = simplifyRing(projected, SIMPLIFY);
        if (simple.length >= 4 && Math.abs(ringArea(simple)) >= MIN_RING_AREA) rings.push(simple);
      }
    }
    if (rings.length === 0) throw new Error(`${p.id} lost every ring`);
    const label = labelPoint(rings);
    const placed = placeDistricts(
      rings,
      label,
      p.districts.map((d) => project(d.row.lng, d.row.lat)),
    );
    points[p.id] = p.districts.map((d, i) => [d.slug, placed[i][0], placed[i][1]]);
    outlines.push([p.id, ringsPath(rings), Math.round(label.x), Math.round(label.y)]);
  }

  const data = provinces.map((p) => [
    p.id,
    p.plate,
    p.name,
    p.region,
    RAIL.has(p.id),
    p.districts.map((d) => [d.slug, d.name, d.row.population, d.row.areaKm2, d.row.villages]),
  ]);
  writeFileSync(
    join(ROOT, 'packages/game-core/src/geo/turkey.data.ts'),
    `/**
 * Generated by packages/game-core/scripts/build-geo.mjs. Do not edit by hand.
 *
 * The 81 provinces of Turkey and their 973 districts. Names, slugs, plates and regions:
 * memleketim-tr-cities@1.0.0 (MIT). District populations: TÜİK ADNKS, 31 December 2025; surface
 * areas: Harita Genel Müdürlüğü; village counts: as listed on Turkish Wikipedia, "Türkiye'nin
 * ilçeleri", revision ${WIKI_REVISION}.
 *
 * Province: [id, plate, name, region, has urban rail, districts].
 * District: [slug, name, population, area km², villages].
 */
export type DistrictRecord = readonly [string, string, number, number, number];
export type ProvinceRecord = readonly [
  string,
  number,
  string,
  string,
  boolean,
  readonly DistrictRecord[],
];

export const PROVINCE_RECORDS: readonly ProvinceRecord[] = ${JSON.stringify(data)};
`,
  );

  writeFileSync(
    join(ROOT, 'apps/web/src/assets/map/turkey.ts'),
    `/**
 * Generated by packages/game-core/scripts/build-geo.mjs. Do not edit by hand.
 *
 * Province outlines of Turkey from alpers/Turkey-Maps-GeoJSON (Apache-2.0, commit
 * ${BOUNDARIES_COMMIT.slice(0, 7)}), Mercator-projected and simplified, and district markers at the
 * districts' real positions (Turkish Wikipedia, "Türkiye'nin ilçeleri"), kept inside their
 * province and apart from each other.
 */
export const TURKEY_VIEWBOX = { x: 0, y: 0, width: ${MAP_WIDTH}, height: ${mapHeight} } as const;

/** [province id, SVG path, label x, label y]. */
export const PROVINCE_OUTLINES: readonly (readonly [string, string, number, number])[] = ${JSON.stringify(outlines)};

/** District points per province: [district slug, x, y]. */
export const DISTRICT_POINTS: Readonly<Record<string, readonly (readonly [string, number, number])[]>> = ${JSON.stringify(points)};
`,
  );
  console.log(`wrote 81 provinces, ${districtCount} districts`);
}

await main();
