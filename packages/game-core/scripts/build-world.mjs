/**
 * Builds the geography of the twelve countries abroad from pinned public sources:
 *
 * - Province (first-level division) names and boundaries: Natural Earth 1:10m admin-1 at the pinned
 *   commit below (public domain). The United Kingdom's councils are merged into its twelve
 *   statistical regions and nations.
 * - Towns with their populations and coordinates: the npm package all-the-cities@3.1.0 (MIT), an
 *   extract of GeoNames (CC BY 4.0). A town belongs to the province its coordinates fall in; each
 *   province gets its most populous towns as districts.
 *
 * Crimea and Sevastopol (Ukraine) and the disputed Paracel Islands are left out.
 *
 * Writes packages/game-core/src/geo/world.data.ts and apps/web/src/assets/map/<country>.ts.
 * Run: node packages/game-core/scripts/build-world.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { labelPoint, placeDistricts, ringArea, ringsPath, simplifyRing } from './geo-shapes.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CACHE = join(tmpdir(), 'tycoon-world-cache');
const NATURAL_EARTH_COMMIT = 'ca96624a56bd078437bca8184e78163e5039ad19';
const NATURAL_EARTH_URL = `https://raw.githubusercontent.com/nvkelso/natural-earth-vector/${NATURAL_EARTH_COMMIT}/geojson/ne_10m_admin_1_states_provinces.geojson`;
const MAP_WIDTH = 1000;
const SIMPLIFY = 0.7;
const MIN_RING_AREA = 3;
/** Districts per province. */
const TOWNS = 5;
/** Provinces with fewer towns than this also get their city's quarters. */
const FEW_TOWNS = 3;
/** Height of the strip under the map that holds far-away provinces, and the gap in it. */
const INSET_HEIGHT = 150;
const INSET_GAP = 20;

/** Country id: Natural Earth code, and provinces (ISO codes) drawn in boxes under the map. */
const COUNTRIES = {
  us: { ne: 'USA', insets: [['US-AK'], ['US-HI']] },
  cn: { ne: 'CHN', insets: [] },
  de: { ne: 'DEU', insets: [] },
  jp: { ne: 'JPN', insets: [['JP-47']] },
  in: { ne: 'IND', insets: [['IN-AN'], ['IN-LD']] },
  gb: { ne: 'GBR', insets: [] },
  fr: { ne: 'FRA', insets: [['FR-GP'], ['FR-MQ'], ['FR-GF'], ['FR-RE'], ['FR-YT']] },
  it: { ne: 'ITA', insets: [] },
  ca: { ne: 'CAN', insets: [] },
  br: { ne: 'BRA', insets: [] },
  ru: { ne: 'RUS', insets: [] },
  es: { ne: 'ESP', insets: [['ES-TF', 'ES-GC']] },
};

/** The UK's regions and nations by Natural Earth's region names: [slug, Turkish name]. */
const UK_REGIONS = {
  'Greater London': ['greater-london', 'Londra'],
  'South East': ['south-east', 'Güneydoğu İngiltere'],
  'South West': ['south-west', 'Güneybatı İngiltere'],
  East: ['east', 'Doğu İngiltere'],
  'East Midlands': ['east-midlands', 'Doğu Midlands'],
  'West Midlands': ['west-midlands', 'Batı Midlands'],
  'North West': ['north-west', 'Kuzeybatı İngiltere'],
  'North East': ['north-east', 'Kuzeydoğu İngiltere'],
  'Yorkshire and the Humber': ['yorkshire', 'Yorkshire ve Humber'],
  Eastern: ['scotland', 'İskoçya'],
  'South Western': ['scotland', 'İskoçya'],
  'North Eastern': ['scotland', 'İskoçya'],
  'Highlands and Islands': ['scotland', 'İskoçya'],
  'East Wales': ['wales', 'Galler'],
  'West Wales and the Valleys': ['wales', 'Galler'],
  'Northern Ireland': ['northern-ireland', 'Kuzey İrlanda'],
};

/** Turkish province names where Natural Earth's own is missing, long or another place's. */
const PROVINCE_NAMES = {
  'IT-BZ': 'Güney Tirol',
  'IT-GE': 'Cenova',
  'IT-VE': 'Venedik',
  'IT-NA': 'Napoli',
  'IT-FI': 'Floransa',
  'ES-O': 'Asturias',
  'ES-BI': 'Biskaya',
  'ES-L': 'Lleida',
  'ES-GI': 'Girona',
  'ES-SS': 'Gipuzkoa',
  'RU-ALT': 'Altay Krayı',
  'RU-AL': 'Altay Cumhuriyeti',
  'RU-LEN': 'Leningrad Oblastı',
  'RU-MOW': 'Moskova Oblastı',
  'RU-ZAB': 'Zabaykalye',
  'RU-PRI': 'Primorye',
  'RU-YEV': 'Yahudi Özerk Oblastı',
  'CN-XJ': 'Sincan',
  'CN-XZ': 'Tibet',
  'CN-GX': 'Guangxi',
  'CN-NX': 'Ningxia',
  'IN-DH': 'Dadra ve Daman',
  'IN-AN': 'Andaman ve Nikobar',
  'IN-LD': 'Lakşadvip',
  'US-DC': 'Washington DC',
  'US-WA': 'Washington',
  'US-VA': 'Virginia',
  'CA-QC': 'Quebec',
  'IN-AR': 'Arunaçal Pradeş',
  'IN-HP': 'Himaçal Pradeş',
  'IN-CH': 'Çandigar',
  'IT-IM': 'Imperia',
  'IT-IS': 'Isernia',
  'RU-NIZ': 'Nijni Novgorod',
  'FR-21': "Côte-d'Or",
  'JP-26': 'Kyoto',
  'JP-28': 'Hyogo',
  'JP-39': 'Kochi',
  'JP-44': 'Oita',
  'JP-01': 'Hokkaido',
};
/** Ids where the English name alone is not unique. */
const PROVINCE_SLUGS = {
  'US-DC': 'district-of-columbia',
  'BR-DF': 'federal-district',
  'RU-MOW': 'moscow-oblast',
  'RU-ALT': 'altai-krai',
};
const SUFFIX =
  / (?:ili|İli|Prefecture|Prefektörlüğü|Oblastı|Krayı|Özerk Okrugu|Cumhuriyeti|eyaleti|Eyaleti|Prefektörlüğü)$/u;

/** Names Turkish readers know, by GeoNames name. */
const TOWN_NAMES = {
  'Washington, D.C.': 'Washington',
  London: 'Londra',
  'City of Westminster': 'Westminster',
  'The Bronx': 'Bronx',
  'Nishi-Tokyo-shi': 'Nishi-Tokyo',
  Cherëmushki: 'Çeryomuşki',
  Edinburgh: 'Edinburg',
  Beijing: 'Pekin',
  Shanghai: 'Şanghay',
  Munich: 'Münih',
  'Frankfurt am Main': 'Frankfurt',
  Moscow: 'Moskova',
  'Saint Petersburg': 'Sankt Petersburg',
  Rome: 'Roma',
  Milan: 'Milano',
  Naples: 'Napoli',
  Turin: 'Torino',
  Florence: 'Floransa',
  Genoa: 'Cenova',
  Venice: 'Venedik',
  Barcelona: 'Barselona',
  Marseille: 'Marsilya',
  Hiroshima: 'Hiroşima',
  Fukushima: 'Fukuşima',
  Mumbai: 'Mumbai',
  Kolkata: 'Kalküta',
  Montréal: 'Montreal',
  Québec: 'Quebec',
  'Nizhniy Novgorod': 'Nijni Novgorod',
  Yekaterinburg: 'Yekaterinburg',
  Voronezh: 'Voronej',
  Chelyabinsk: 'Çelyabinsk',
  Astrakhan: 'Astrahan',
  Khabarovsk: 'Habarovsk',
  Groznyy: 'Grozni',
  Makhachkala: 'Mahaçkale',
};

/** Whole cities whose boroughs are listed too, and towns merged into another long ago. */
const LEFT_OUT = new Set(['US|New York City', 'JP|Yono']);

/** Provinces that are one city, whose own population already counts its listed boroughs. */
const ONE_CITY = new Set(['gb-greater-london']);

const plain = (s) =>
  s
    .replace(/ı/g, 'i')
    .replace(/ß/g, 'ss')
    .replace(/[øØ]/g, 'o')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const slugOf = (s) =>
  plain(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
/** A readable town name: no transliteration marks (macrons, soft signs). */
const townName = (s) =>
  TOWN_NAMES[s] ??
  s
    .normalize('NFD')
    .replace(/[\u0304\u0323\u0331\u0307]/g, '')
    .normalize('NFC')
    .replace(/[’'ʼ]$/u, '')
    .replace(/’/g, "'");

async function naturalEarth() {
  mkdirSync(CACHE, { recursive: true });
  const file = join(CACHE, `${NATURAL_EARTH_COMMIT}.geojson`);
  if (!existsSync(file)) {
    const res = await fetch(NATURAL_EARTH_URL);
    if (!res.ok) throw new Error(`${NATURAL_EARTH_URL}: HTTP ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return JSON.parse(readFileSync(file, 'utf8')).features;
}

function towns() {
  const dir = join(CACHE, 'npm');
  if (!existsSync(join(dir, 'node_modules', 'all-the-cities'))) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{"private":true}');
    execFileSync('npm', ['install', '--ignore-scripts', '--silent', 'all-the-cities@3.1.0'], {
      cwd: dir,
    });
  }
  return createRequire(join(dir, 'package.json'))('all-the-cities');
}

/** Outer and inner rings of a feature, longitudes past the date line continued beyond 180°. */
function ringsOf(feature, id) {
  const { type, coordinates } = feature.geometry;
  const polygons = type === 'Polygon' ? [coordinates] : coordinates;
  return polygons
    .flat()
    .map((ring) =>
      ring.slice(0, -1).map(([lng, lat]) => [id === 'ru' && lng < 0 ? lng + 360 : lng, lat]),
    );
}

/** Rings merged into one outline: edges that two members share cancel out. */
function dissolve(rings) {
  const key = ([x, y]) => `${x.toFixed(6)},${y.toFixed(6)}`;
  const next = new Map();
  for (const ring of rings) {
    // Every ring in the same direction, so a shared edge runs both ways.
    const turned = ringArea(ring) < 0 ? [...ring].reverse() : ring;
    turned.forEach((p, i) => {
      const q = turned[(i + 1) % turned.length];
      const [a, b] = [key(p), key(q)];
      if (a === b) return;
      const back = next.get(b)?.findIndex((e) => key(e.to) === a) ?? -1;
      if (back >= 0) next.get(b).splice(back, 1);
      else next.set(a, [...(next.get(a) ?? []), { from: p, to: q }]);
    });
  }
  const out = [];
  for (const edges of next.values()) {
    while (edges.length > 0) {
      const first = edges.pop();
      const ring = [first.from];
      let at = first.to;
      while (key(at) !== key(first.from)) {
        ring.push(at);
        const on = next.get(key(at));
        if (on === undefined || on.length === 0) break;
        at = on.pop().to;
      }
      if (ring.length >= 4) out.push(ring);
    }
  }
  return out;
}

const rad = Math.PI / 180;

/** Albers equal-area conic projection fitted to a box of latitudes and longitudes. */
function albers(rings) {
  let [w, e, s, n] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [lng, lat] of rings.flat()) {
    w = Math.min(w, lng);
    e = Math.max(e, lng);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  const [p1, p2] = [s + (n - s) / 6, n - (n - s) / 6].map((v) => v * rad);
  const cone = (Math.sin(p1) + Math.sin(p2)) / 2;
  const c = Math.cos(p1) ** 2 + 2 * cone * Math.sin(p1);
  const lng0 = (w + e) / 2;
  return ([lng, lat]) => {
    const rho = Math.sqrt(Math.max(0, c - 2 * cone * Math.sin(lat * rad))) / cone;
    const theta = cone * (lng - lng0) * rad;
    return [rho * Math.sin(theta), rho * Math.cos(theta)];
  };
}

function bounds(rings) {
  const xs = rings.flat().map((p) => p[0]);
  const ys = rings.flat().map((p) => p[1]);
  const min = (v) => v.reduce((a, b) => Math.min(a, b), Infinity);
  const max = (v) => v.reduce((a, b) => Math.max(a, b), -Infinity);
  return { x0: min(xs), x1: max(xs), y0: min(ys), y1: max(ys) };
}

/** The rings worth drawing: tiny islands go, but a province always keeps its largest ring. */
function bigRings(rings, minArea) {
  const sorted = [...rings].sort((a, b) => Math.abs(ringArea(b)) - Math.abs(ringArea(a)));
  return sorted.filter((r, i) => i === 0 || Math.abs(ringArea(r)) >= minArea);
}

/** A projection that draws `rings` into the box, and its scale. */
function fit(rings, box) {
  const raw = albers(rings);
  const b = bounds(
    bigRings(
      rings.map((r) => r.map(raw)),
      0,
    ),
  );
  const k = Math.min(box.width / (b.x1 - b.x0), box.height / (b.y1 - b.y0));
  const dx = box.x + (box.width - (b.x1 - b.x0) * k) / 2;
  const spare = box.height === Infinity ? 0 : box.height - (b.y1 - b.y0) * k;
  const dy = box.y + spare / 2;
  return {
    project: (p) => {
      const [x, y] = raw(p);
      return [(x - b.x0) * k + dx, (y - b.y0) * k + dy];
    },
    height: (b.y1 - b.y0) * k,
  };
}

const boxed = (ring) => ({ ring, ...bounds([ring]) });
function contains(rings, x, y) {
  let hit = false;
  for (const { ring, x0, x1, y0, y1 } of rings) {
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}

/** Distance in degrees from a point to the nearest vertex (for towns just off a rough coast). */
function vertexDistance(rings, x, y) {
  let best = Infinity;
  for (const { ring } of rings) {
    for (const [px, py] of ring) best = Math.min(best, Math.hypot(px - x, py - y));
  }
  return best;
}

function build(id, { ne, insets }, features, allTowns) {
  const groups = new Map();
  for (const f of features) {
    const p = f.properties;
    if (p.adm0_a3 !== ne || p.name === null) continue;
    if (p.iso_3166_2.startsWith('UA-') || p.iso_3166_2.includes('X01')) continue;
    let slug;
    let name;
    if (id === 'gb') {
      const region = UK_REGIONS[p.region];
      if (region === undefined) throw new Error(`UK region ${p.region}`);
      [slug, name] = region;
    } else {
      slug =
        PROVINCE_SLUGS[p.iso_3166_2] ??
        slugOf(p.name_en ?? p.name)
          .replace(/^(?:metropolitan-city-of|province-of|city-of)-/, '')
          .replace(/-(?:metropolitan-city|province|prefecture|oblast|krai|department|okrug)$/, '');
      name = PROVINCE_NAMES[p.iso_3166_2] ?? (p.name_tr ?? p.name).replace(SUFFIX, '');
    }
    const group = groups.get(slug);
    if (group !== undefined && id !== 'gb') throw new Error(`${id}: ${slug} twice`);
    const rings = ringsOf(f, id);
    if (group === undefined) groups.set(slug, { slug, name, iso: p.iso_3166_2, rings });
    else group.rings.push(...rings);
  }
  const provinces = [...groups.values()].sort((a, b) => (a.slug < b.slug ? -1 : 1));
  if (id === 'gb') for (const p of provinces) p.rings = dissolve(p.rings);

  // Towns fall into the province around them, or the nearest one within a quarter degree.
  for (const p of provinces) {
    p.boxed = p.rings.map(boxed);
    p.box = bounds(p.rings);
    p.towns = [];
  }
  const country = id.toUpperCase();
  const alone = { fr: { GP: 1, MQ: 1, GF: 1, RE: 1, YT: 1 } }[id] ?? {};
  for (const t of allTowns) {
    if ((t.country !== country && !alone[t.country]) || LEFT_OUT.has(`${t.country}|${t.name}`)) {
      continue;
    }
    if (['PPLH', 'PPLQ', 'PPLCH'].includes(t.featureCode) || t.population < 1_000) continue;
    const [rawLng, lat] = t.loc.coordinates;
    const lng = id === 'ru' && rawLng < 0 ? rawLng + 360 : rawLng;
    const near = provinces.filter(
      ({ box }) =>
        lng > box.x0 - 0.25 && lng < box.x1 + 0.25 && lat > box.y0 - 0.25 && lat < box.y1 + 0.25,
    );
    let home = near.find((p) => contains(p.boxed, lng, lat));
    if (home === undefined) {
      const ranked = near
        .map((p) => ({ p, d: vertexDistance(p.boxed, lng, lat) }))
        .sort((a, b) => a.d - b.d);
      if (ranked[0] !== undefined && ranked[0].d < 0.25) home = ranked[0].p;
    }
    home?.towns.push({ name: t.name, population: t.population, lng, lat, code: t.featureCode });
  }

  // The mainland fills the width; far-away provinces get boxes in a strip below it.
  const far = new Set(insets.flat());
  const mainland = provinces.filter((p) => !far.has(p.iso));
  const wide = { x: 0, y: 0, width: MAP_WIDTH, height: Infinity };
  // Remote islets do not count towards the frame.
  const frame = mainland.flatMap((p) => bigRings(p.rings, 0.02));
  const main = fit(frame, wide);
  let height = Math.ceil(main.height);
  const projection = new Map(mainland.map((p) => [p, main.project]));
  /** The part of the drawing each province stays in. */
  const frames = new Map(mainland.map((p) => [p, { x: 0, y: 0, width: MAP_WIDTH, height }]));
  const boxes = [];
  if (insets.length > 0) {
    const width = Math.min(220, (MAP_WIDTH - INSET_GAP) / insets.length - INSET_GAP);
    insets.forEach((isos, i) => {
      const box = {
        x: INSET_GAP + i * (width + INSET_GAP),
        y: height + INSET_GAP,
        width,
        height: INSET_HEIGHT,
      };
      boxes.push([box.x, box.y, box.width, box.height].map(Math.round));
      const members = provinces.filter((p) => isos.includes(p.iso));
      if (members.length !== isos.length) throw new Error(`${id}: inset ${isos}`);
      const pad = 8;
      const inner = {
        x: box.x + pad,
        y: box.y + pad,
        width: box.width - 2 * pad,
        height: box.height - 2 * pad,
      };
      const { project } = fit(
        // Alaska's islands past the date line stay on its left.
        members.flatMap((p) =>
          bigRings(p.rings, 0.02).map((r) =>
            r.map(([x, y]) => [x > 0 && id === 'us' ? x - 360 : x, y]),
          ),
        ),
        inner,
      );
      const turn = ([x, y]) => project([x > 0 && id === 'us' ? x - 360 : x, y]);
      for (const p of members) {
        projection.set(p, turn);
        frames.set(p, box);
      }
    });
    height += INSET_HEIGHT + 2 * INSET_GAP;
  }

  const outlines = [];
  const points = {};
  const records = [];
  for (const p of provinces) {
    const project = projection.get(p);
    const projected = p.rings.map((r) => r.map(project));
    const view = frames.get(p);
    const inView = ([x, y]) =>
      x > view.x - 1 &&
      x < view.x + view.width + 1 &&
      y > view.y - 1 &&
      y < view.y + view.height + 1;
    let tolerance = SIMPLIFY;
    let rings = [];
    while (rings.length === 0) {
      rings = bigRings(projected, MIN_RING_AREA)
        .filter((r) => r.every(inView))
        .map((r) => simplifyRing(r, tolerance))
        .filter((r) => r.length >= 4 || (tolerance < 0.02 && r.length >= 3));
      tolerance /= 2;
    }
    const isQuarter = (t) => t.code === 'PPLX';
    const cities = p.towns.filter((t) => !isQuarter(t)).sort((a, b) => b.population - a.population);
    const quarters = p.towns.filter(isQuarter).sort((a, b) => b.population - a.population);
    const used = new Set();
    const picked = [];
    for (const t of cities.length < FEW_TOWNS ? [...cities, ...quarters] : cities) {
      const slug = slugOf(t.name);
      if (slug === '' || used.has(slug) || picked.length === TOWNS) continue;
      used.add(slug);
      picked.push({ ...t, slug });
    }
    if (picked.length === 0) throw new Error(`${id}: no town in ${p.slug}`);
    const label = labelPoint(rings);
    const placed = placeDistricts(
      rings,
      label,
      picked.map((t) => {
        const [x, y] = project([t.lng, t.lat]);
        return { x, y };
      }),
    );
    const key = `${id}-${p.slug}`;
    outlines.push([key, ringsPath(rings), Math.round(label.x), Math.round(label.y)]);
    points[key] = picked.map((t, i) => [t.slug, ...placed[i]]);
    const urban = ONE_CITY.has(key) ? 0 : cities.reduce((sum, t) => sum + t.population, 0);
    records.push([
      p.slug,
      p.name,
      Math.max(urban, picked[0].population),
      picked.map((t) => [t.slug, townName(t.name), t.population]),
    ]);
  }
  const mapFile = join(ROOT, `apps/web/src/assets/map/${id}.ts`);
  writeFileSync(
    mapFile,
    `/**
 * Generated by packages/game-core/scripts/build-world.mjs. Do not edit by hand.
 *
 * Province outlines from Natural Earth 1:10m (public domain, commit ${NATURAL_EARTH_COMMIT.slice(0, 7)}), Albers-projected
 * and simplified, with far-away provinces in boxes below; markers at the towns' real positions
 * (GeoNames, CC BY 4.0), kept inside their province and apart from each other.
 */
import type { CountryMap } from './types';

export const MAP: CountryMap = ${JSON.stringify({
      viewBox: { x: 0, y: 0, width: MAP_WIDTH, height },
      insets: boxes,
      outlines,
      points,
    })};
`,
  );
  execFileSync('npx', ['prettier', '--write', '--log-level', 'warn', mapFile], { cwd: ROOT });
  console.log(
    `${id}: ${records.length} provinces, ${records.reduce((n, r) => n + r[3].length, 0)} districts, ${MAP_WIDTH}x${height}`,
  );
  return records;
}

const features = await naturalEarth();
const allTowns = towns();
const only = process.argv[2];
const world = {};
for (const [id, spec] of Object.entries(COUNTRIES)) {
  if (only !== undefined && only !== id) continue;
  world[id] = build(id, spec, features, allTowns);
}
if (only === undefined) {
  const dataFile = join(ROOT, 'packages/game-core/src/geo/world.data.ts');
  writeFileSync(
    dataFile,
    `/**
 * Generated by packages/game-core/scripts/build-world.mjs. Do not edit by hand.
 *
 * The provinces (first-level divisions) of the twelve countries abroad and their most populous
 * towns. Provinces: Natural Earth 1:10m (public domain). Towns and populations: GeoNames
 * (CC BY 4.0) as packed in all-the-cities@3.1.0.
 *
 * Province: [slug, name, people in its towns, districts]. District: [slug, name, population].
 */
export type TownRecord = readonly [string, string, number];
export type AbroadProvinceRecord = readonly [string, string, number, readonly TownRecord[]];

export const WORLD_RECORDS: Readonly<Record<string, readonly AbroadProvinceRecord[]>> = ${JSON.stringify(world)};
`,
  );
  execFileSync('npx', ['prettier', '--write', '--log-level', 'warn', dataFile], { cwd: ROOT });
}
