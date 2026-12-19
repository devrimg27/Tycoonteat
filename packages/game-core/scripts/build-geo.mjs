/**
 * Builds the Turkey geography data of the game from pinned public sources:
 *
 * - Province and district names, slugs, plate numbers and regions: the npm package
 *   memleketim-tr-cities@1.0.0 (MIT).
 * - Province outlines (SVG paths) and label points: the npm package turkey-map-react@2.4.15 (MIT).
 * - District populations (TÜİK ADNKS, 31 December 2025), surface areas (Harita Genel Müdürlüğü),
 *   village counts and coordinates: the table "Türkiye'nin ilçeleri" on Turkish Wikipedia, at the
 *   pinned revision below (text CC BY-SA 4.0; the figures are TÜİK's and HGM's).
 *
 * Writes packages/game-core/src/geo/turkey.data.ts and apps/web/src/assets/map/turkey.ts.
 * Run: node packages/game-core/scripts/build-geo.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const WIKI_REVISION = 38784656;
const UA = 'TycoonGameDataScript/1.0 (offline data build)';
const PACKAGES = {
  cities: 'https://registry.npmjs.org/memleketim-tr-cities/-/memleketim-tr-cities-1.0.0.tgz',
  map: 'https://registry.npmjs.org/turkey-map-react/-/turkey-map-react-2.4.15.tgz',
};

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

function wikiApi(params) {
  const query = new URLSearchParams({ format: 'json', formatversion: '2', ...params });
  return fetchOk(`https://tr.wikipedia.org/w/api.php?${query}`).then((r) => r.json());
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

/** Least-squares line y = a·x + b. */
function fit(xs, ys) {
  const n = xs.length;
  const mx = xs.reduce((s, v) => s + v, 0) / n;
  const my = ys.reduce((s, v) => s + v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  const a = num / den;
  return { a, b: my - a * mx };
}

/** Rounds every number in an SVG path to one decimal to keep the file small. */
const shrinkPath = (path) =>
  path.replace(/-?\d+\.\d+/g, (v) => String(Math.round(Number(v) * 10) / 10));

async function main() {
  const citiesDir = await unpack(PACKAGES.cities);
  const mapDir = await unpack(PACKAGES.map);
  const cities = JSON.parse(readFileSync(join(citiesDir, 'cities.json'), 'utf8'));
  const { cities: shapes } = await import(join(mapDir, 'lib', 'data', 'index.js'));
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

  // Map projection: fit lat/lng of province centres to the SVG label points.
  const shapeById = new Map(shapes.map((s) => [s.id, s]));
  const pairs = provinces.map((p) => ({
    geo: p.city.coordinates,
    svg: shapeById.get(p.id).centroid,
  }));
  const px = fit(
    pairs.map((p) => p.geo.lng),
    pairs.map((p) => p.svg.x),
  );
  const py = fit(
    pairs.map((p) => mercator(p.geo.lat)),
    pairs.map((p) => p.svg.y),
  );
  for (const p of provinces) {
    points[p.id] = p.districts.map((d) => [
      d.slug,
      Math.round((px.a * d.row.lng + px.b) * 10) / 10,
      Math.round((py.a * mercator(d.row.lat) + py.b) * 10) / 10,
    ]);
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

  const outlines = provinces.map((p) => {
    const s = shapeById.get(p.id);
    return [p.id, shrinkPath(s.path), Math.round(s.centroid.x), Math.round(s.centroid.y)];
  });
  writeFileSync(
    join(ROOT, 'apps/web/src/assets/map/turkey.ts'),
    `/**
 * Generated by packages/game-core/scripts/build-geo.mjs. Do not edit by hand.
 *
 * Province outlines of Turkey from turkey-map-react@2.4.15 (MIT), in its SVG space (view box
 * ${'`0 80 1050 585`'}), and district points placed by a least-squares fit of longitude and Mercator latitude to that
 * space (district coordinates from Turkish Wikipedia, "Türkiye'nin ilçeleri").
 */
export const TURKEY_VIEWBOX = { x: 0, y: 80, width: 1050, height: 585 } as const;

/** [province id, SVG path, label x, label y]. */
export const PROVINCE_OUTLINES: readonly (readonly [string, string, number, number])[] = ${JSON.stringify(outlines)};

/** District points per province: [district slug, x, y]. */
export const DISTRICT_POINTS: Readonly<Record<string, readonly (readonly [string, number, number])[]>> = ${JSON.stringify(points)};
`,
  );
  console.log(`wrote 81 provinces, ${districtCount} districts`);
}

await main();
