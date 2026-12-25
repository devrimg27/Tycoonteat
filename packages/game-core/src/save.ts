/**
 * Save/load as JSON with a schema version and a migration hook. Bigints are encoded as
 * {"$bigint": "<digits>"} so no money ever passes through a float.
 */
import { noHolding, noResearchState } from './research';
import { newHazards, noInsurance } from './hazards';
import { newRivalry } from './rivalry';
import { collectionsSoFar, noAchievements } from './collections';
import { newDesk } from './desk';
import { noWaste } from './waste';
import { newStateWork } from './stateWork';
import {
  BP_ONE,
  HOME_COUNTRY,
  buildingPoints,
  createRng,
  equilibriumPrices,
  facilityPoints,
  isAbroadCountry,
  isCountryId,
  plotAskingPrice,
  listingPrices,
  type Quality,
} from '@tycoon/economy';
import { openLedger } from './ledger';
import { noShares } from './stocks';
import { DEFAULT_REAL_OFFSET_MS, newSeason, noCosmetics, noTasks, zeroStats } from './seasons';
import { GameError } from './errors';
import { idNumber } from './ids';
import { defaultPolicy } from './managers';
import { SCHEMA_VERSION, districtOf, listDistrictPlots, rivalInterestFor } from './newGame';
import { findDistrict, provinceDistricts, starterDistrictId } from './geo/provinces';
import { noSanctions } from './sanctionsState';
import { createSeller } from './sellers';
import { noHoldings } from './trading';
import { emptyPremium } from './premiumState';
import type { DistrictSeed } from './game.config';
import type { Building, DevSource, District, Facility, GameState, Plot } from './types';

/** A migration upgrades a raw save of version N to version N + 1. */
export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Version 1 → 2 (Part 4): plots gain a title status, a landowner share and an NPC seller.
 * Version 1 asking prices were computed for a clean title, so plots migrate as clean. Each market
 * plot's seller is rolled from a generator seeded by the game seed and the plot's id number, so the
 * same save always migrates to the same sellers.
 */
export function migrateV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  const seed = raw['seed'] as number;
  const plots = raw['plots'] as Record<string, Record<string, unknown>>;
  const upgraded: Record<string, Record<string, unknown>> = {};
  for (const [id, plot] of Object.entries(plots)) {
    const seller =
      plot['owner'] === 'market'
        ? createSeller(createRng((seed ^ idNumber(id)) | 0), plot['askingPrice'] as bigint)
        : null;
    upgraded[id] = { ...plot, titleStatus: 'clean', landShareBp: 0, seller };
  }
  return { ...raw, plots: upgraded };
}

/**
 * Version 2 → 3 (Part 5): projects gain a target buyer, a sale mode, a planned finish and site
 * events; units gain a buyer fit and a defect slot; sales gain disclosure and complaint fields.
 * Version 2 projects had no events, fit or defects, so they migrate as neutral: family buyers,
 * held units, planned finish = actual finish, neutral fit, no defects and no complaints.
 */
export function migrateV2ToV3(raw: Record<string, unknown>): Record<string, unknown> {
  const projects: Record<string, Record<string, unknown>> = {};
  for (const [id, project] of Object.entries(
    raw['projects'] as Record<string, Record<string, unknown>>,
  )) {
    projects[id] = {
      ...project,
      targetBuyer: 'family',
      saleMode: 'hold',
      plannedFinishAtMs: project['finishAtMs'],
      siteEvents: [],
    };
  }
  const units: Record<string, Record<string, unknown>> = {};
  for (const [id, unit] of Object.entries(
    raw['units'] as Record<string, Record<string, unknown>>,
  )) {
    const sale = unit['sale'] as Record<string, unknown> | null;
    units[id] = {
      ...unit,
      fitPriceBp: BP_ONE,
      fitDemandBp: BP_ONE,
      defect: null,
      sale: sale === null ? null : { ...sale, disclosed: false, complaint: null },
    };
  }
  return { ...raw, projects, units };
}

/**
 * Version 3 → 4 (Part 6): projects gain per-type asking premiums (0) and a sales office slot
 * (none); sales are marked as broker sales; the company gains a loan book (empty), a credit
 * history (clean) and milestones. Milestones already reached in the save are recorded at the time
 * they happened and marked as seen, so no old moment pops up as new.
 */
export function migrateV3ToV4(raw: Record<string, unknown>): Record<string, unknown> {
  const projects: Record<string, Record<string, unknown>> = {};
  let firstProject: number | null = null;
  for (const [id, project] of Object.entries(
    raw['projects'] as Record<string, Record<string, unknown>>,
  )) {
    projects[id] = {
      ...project,
      pricing: { '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 },
      salesOffice: null,
    };
    const started = project['startedAtMs'] as number;
    firstProject = firstProject === null ? started : Math.min(firstProject, started);
  }
  let firstBuilding: number | null = null;
  for (const building of Object.values(
    raw['buildings'] as Record<string, Record<string, unknown>>,
  )) {
    const done = building['completedAtMs'] as number;
    firstBuilding = firstBuilding === null ? done : Math.min(firstBuilding, done);
  }
  const units: Record<string, Record<string, unknown>> = {};
  for (const [id, unit] of Object.entries(
    raw['units'] as Record<string, Record<string, unknown>>,
  )) {
    const sale = unit['sale'] as Record<string, unknown> | null;
    units[id] = { ...unit, sale: sale === null ? null : { ...sale, channel: 'broker' } };
  }
  const seen = (atMs: number | null) => (atMs === null ? null : { atMs, seen: true });
  return {
    ...raw,
    projects,
    units,
    loans: [],
    credit: { repaidLoans: 0, latePayments: 0 },
    milestones: {
      first_project: seen(firstProject),
      first_building: seen(firstBuilding),
      first_million: null,
    },
  };
}

/**
 * Version 4 → 5 (Part 8): projects gain an overtime count, a pace and a manager slot (none: the
 * player started them); the company gains managers (none), candidates (none), the default policy in
 * every district and an empty decision log.
 */
export function migrateV4ToV5(raw: Record<string, unknown>): Record<string, unknown> {
  const projects: Record<string, Record<string, unknown>> = {};
  for (const [id, project] of Object.entries(
    raw['projects'] as Record<string, Record<string, unknown>>,
  )) {
    projects[id] = { ...project, speedUps: 0, pace: null, managerId: null };
  }
  const policies: Record<string, unknown> = {};
  for (const id of Object.keys(raw['districts'] as Record<string, unknown>)) {
    policies[id] = defaultPolicy();
  }
  return { ...raw, projects, managers: {}, candidates: [], policies, decisions: [] };
}

/**
 * Version 5 → 6 (Part 10): the game gains the shared market's prices (at equilibrium until the
 * server quotes them) and empty holdings.
 */
export function migrateV5ToV6(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, market: equilibriumPrices(), holdings: noHoldings() };
}

/**
 * Version 6 → 7 (Part 11): the books open at the current cash (earlier history was not kept);
 * stocks, shares, tender contracts and the challenge marker start empty; plots gain a listing time
 * and market plots may draw a rival, as if listed now.
 */
export function migrateV6ToV7(raw: Record<string, unknown>): Record<string, unknown> {
  const seed = raw['seed'] as number;
  const nowMs = raw['nowMs'] as number;
  const msPerGameDay = raw['msPerGameDay'] as number;
  const added = {
    stocks: listingPrices(),
    shares: noShares(),
    contracts: {},
    ledger: openLedger(raw['cash'] as bigint),
    challenge: null,
  };
  const source = raw['plots'];
  // A broken save without plots is left for the shape check to refuse.
  if (typeof source !== 'object' || source === null) return { ...raw, ...added };
  const plots: Record<string, Record<string, unknown>> = {};
  for (const [id, plot] of Object.entries(source as Record<string, Record<string, unknown>>)) {
    const market = plot['owner'] === 'market';
    plots[id] = {
      ...plot,
      listedAtMs: market ? nowMs : 0,
      rival: market ? rivalInterestFor(seed, id, nowMs, msPerGameDay) : null,
    };
  }
  return { ...raw, plots, ...added };
}

/** Version 7 → 8 (Part 13): investments start at tier 1 with no facilities. */
export function migrateV7ToV8(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, investmentTier: 1, facilities: {} };
}

/** Version 8 → 9 (Part 14): no gold, boosts or ads yet. */
export function migrateV8ToV9(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, premium: emptyPremium() };
}

/** District ids before Part 15, when the world was five İstanbul districts. */
export const LEGACY_DISTRICT_IDS = ['kadikoy', 'uskudar', 'besiktas', 'atasehir', 'esenyurt'];

/**
 * Version 9 → 10 (Part 15): the world becomes Turkey's provinces. District ids gain their
 * province (kadikoy → istanbul-kadikoy) everywhere they appear, the company has started in and
 * opened İstanbul, and a normal game gets İstanbul's other districts with fresh market plots
 * (drawn from a generator of their own, so the game's random sequence is not disturbed). A
 * challenge game keeps its single district.
 */
export function migrateV9ToV10(raw: Record<string, unknown>): Record<string, unknown> {
  const rename = (id: unknown): unknown =>
    typeof id === 'string' && LEGACY_DISTRICT_IDS.includes(id) ? `istanbul-${id}` : id;
  const renameAll = (key: string, field: string): Record<string, unknown> => {
    // Missing collections stay empty; the shape check after migrating refuses such a save.
    const items = (raw[key] ?? {}) as Record<string, Record<string, unknown>>;
    return Object.fromEntries(
      Object.entries(items).map(([id, item]) => [id, { ...item, [field]: rename(item[field]) }]),
    );
  };
  const districts: Record<string, Record<string, unknown>> = {};
  for (const [id, d] of Object.entries(
    (raw['districts'] ?? {}) as Record<string, Record<string, unknown>>,
  )) {
    const renamed = rename(id) as string;
    districts[renamed] = { ...d, id: renamed, provinceId: 'istanbul' };
  }
  const policies: Record<string, unknown> = {};
  for (const [id, policy] of Object.entries((raw['policies'] ?? {}) as Record<string, unknown>)) {
    policies[rename(id) as string] = policy;
  }
  const decisions = ((raw['decisions'] ?? []) as Record<string, unknown>[]).map((d) => ({
    ...d,
    districtId: rename(d['districtId']),
  }));
  let plots = renameAll('plots', 'districtId');
  let nextId = raw['nextId'] as number;
  if (raw['challenge'] === null) {
    const seed = raw['seed'] as number;
    const nowMs = raw['nowMs'] as number;
    const missing = provinceDistricts('istanbul').filter((d) => districts[d.id] === undefined);
    const rng = createRng((seed ^ 0x15ab_1e10) >>> 0);
    const listed = listDistrictPlots(rng, missing, nextId, nowMs, undefined, null);
    for (const plot of Object.values(listed.plots)) {
      plot.rival = rivalInterestFor(seed, plot.id, nowMs, raw['msPerGameDay'] as number);
    }
    plots = { ...plots, ...listed.plots };
    nextId = listed.nextId;
    for (const seedDistrict of missing) {
      districts[seedDistrict.id] = { ...districtOf(seedDistrict) };
      policies[seedDistrict.id] = defaultPolicy();
    }
  }
  return {
    ...raw,
    nextId,
    provinces: { start: 'istanbul', unlocked: ['istanbul'] },
    districts,
    policies,
    decisions,
    plots,
    projects: renameAll('projects', 'districtId'),
    buildings: renameAll('buildings', 'districtId'),
    units: renameAll('units', 'districtId'),
    managers: renameAll('managers', 'districtId'),
    contracts: renameAll('contracts', 'districtId'),
  };
}

/**
 * Version 10 → 11 (Part 16): facilities get a district (the start province's starter district,
 * or the game's first district where that one is not open, as in a challenge game), no protest,
 * halt or seal, and the company has a clean record.
 */
export function migrateV10ToV11(raw: Record<string, unknown>): Record<string, unknown> {
  const districts = (raw['districts'] ?? {}) as Record<string, unknown>;
  const start = (raw['provinces'] as { start?: unknown } | undefined)?.start;
  const starter = typeof start === 'string' ? starterDistrictId(start) : '';
  const home = districts[starter] === undefined ? (Object.keys(districts)[0] ?? '') : starter;
  const facilities = (raw['facilities'] ?? {}) as Record<string, Record<string, unknown>>;
  return {
    ...raw,
    facilities: Object.fromEntries(
      Object.entries(facilities).map(([id, f]) => [
        id,
        { ...f, districtId: home, haltedAtMs: null, sealedUntilMs: null, protest: null },
      ]),
    ),
    sanctions: noSanctions(),
  };
}

/**
 * v11 → v12: districts learn their base population and what already develops them (finished
 * buildings and opened facilities, from when they counted; a sealed facility from its opening or
 * now, whichever is earlier). Existing leases keep their rent: asked at the market, always full.
 */
export function migrateV11ToV12(raw: Record<string, unknown>): Record<string, unknown> {
  const nowMs = raw['nowMs'] as number;
  const projects = (raw['projects'] ?? {}) as Record<string, { quality: Quality }>;
  const buildings = (raw['buildings'] ?? {}) as Record<string, Building>;
  const facilities = (raw['facilities'] ?? {}) as Record<string, Facility>;
  const sources = new Map<string, DevSource[]>();
  const add = (districtId: string, source: DevSource) => {
    if (source.points === 0) return;
    sources.set(districtId, [...(sources.get(districtId) ?? []), source]);
  };
  for (const building of Object.values(buildings)) {
    const project = projects[building.projectId];
    if (project !== undefined) {
      add(building.districtId, {
        ref: `b:${building.id}`,
        atMs: building.completedAtMs,
        points: buildingPoints(project.quality),
      });
    }
  }
  for (const facility of Object.values(facilities)) {
    if (facility.status !== 'building') {
      add(facility.districtId, {
        ref: `f:${facility.id}`,
        atMs: Math.min(facility.opensAtMs, nowMs),
        points: facilityPoints(facility.kind),
      });
    }
  }
  const districts = (raw['districts'] ?? {}) as Record<string, Record<string, unknown>>;
  const units = (raw['units'] ?? {}) as Record<string, Record<string, unknown>>;
  return {
    ...raw,
    districts: Object.fromEntries(
      Object.entries(districts).map(([id, d]) => [
        id,
        { ...d, basePopulation: findDistrict(id)?.population ?? 1, dev: sources.get(id) ?? [] },
      ]),
    ),
    units: Object.fromEntries(
      Object.entries(units).map(([id, u]) => {
        const lease = u['lease'] as { monthlyRent: bigint } | null;
        return [
          id,
          lease === null
            ? u
            : {
                ...u,
                lease: {
                  ...lease,
                  askedRent: lease.monthlyRent,
                  premiumBp: 0,
                  occupancyBp: 10_000,
                },
              },
        ];
      }),
    ),
  };
}

/**
 * Version 12 to 13: task counters start at zero, no tasks are given yet, the first season starts
 * without XP and no looks are owned. The real clock is anchored on the server's next request
 * (anchorRealClock), which also gives the tasks of the day.
 */
export function migrateV12ToV13(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    realOffsetMs: DEFAULT_REAL_OFFSET_MS,
    stats: zeroStats(),
    tasks: noTasks(),
    season: newSeason(0),
    cosmetics: noCosmetics(),
  };
}

/** Schema 13 → 14: the Ar-Ge tree and the holding arrive; nothing is researched, no stars. */
export function migrateV13ToV14(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, research: noResearchState(), holding: noHolding() };
}

/**
 * Version 14 → 15: the property cycle and crises (rolled from the seed, the first crisis counted
 * from the saved clock) and insurance (none bought yet).
 */
export function migrateV14ToV15(raw: Record<string, unknown>): Record<string, unknown> {
  const { seed, nowMs, msPerGameDay } = raw;
  const valid =
    Number.isSafeInteger(seed) &&
    Number.isSafeInteger(nowMs) &&
    Number.isSafeInteger(msPerGameDay) &&
    (msPerGameDay as number) > 0;
  // A broken save gets no hazards, so the shape check refuses it.
  if (!valid) return { ...raw, insurance: noInsurance() };
  const hazards = newHazards(seed as number, nowMs as number, msPerGameDay as number);
  return { ...raw, hazards, insurance: noInsurance() };
}

/**
 * Schema 15 → 16: rival construction companies arrive (fresh, at the saved clock), no plot is in
 * an auction, every contract so far is the company's own (a full share) and due when it finishes,
 * and the state starts its record of the company.
 */
export function migrateV15ToV16(raw: Record<string, unknown>): Record<string, unknown> {
  const { seed, nowMs, msPerGameDay, plots, contracts } = raw;
  const valid =
    Number.isSafeInteger(seed) &&
    Number.isSafeInteger(nowMs) &&
    Number.isSafeInteger(msPerGameDay) &&
    (msPerGameDay as number) > 0 &&
    isRecord(plots) &&
    isRecord(contracts);
  // A broken save gets no rivals, so the shape check refuses it.
  if (!valid) return raw;
  return {
    ...raw,
    rivalry: newRivalry(seed as number, nowMs as number, msPerGameDay as number),
    stateWork: newStateWork(seed as number, nowMs as number, msPerGameDay as number),
    plots: Object.fromEntries(
      Object.entries(plots).map(([id, plot]) => [id, { ...(plot as object), auction: null }]),
    ),
    contracts: Object.fromEntries(
      Object.entries(contracts).map(([id, c]) => [
        id,
        { ...(c as object), shareBp: 10_000, dueAtMs: (c as { finishAtMs: unknown }).finishAtMs },
      ]),
    ),
  };
}

/**
 * Schema 16 → 17: the contract desk opens (its first order some days after the saved clock); every
 * contract so far is public work without a setback.
 */
export function migrateV16ToV17(raw: Record<string, unknown>): Record<string, unknown> {
  const { seed, nowMs, msPerGameDay, contracts } = raw;
  const valid =
    Number.isSafeInteger(seed) &&
    Number.isSafeInteger(nowMs) &&
    Number.isSafeInteger(msPerGameDay) &&
    (msPerGameDay as number) > 0 &&
    isRecord(contracts);
  // A broken save gets no desk, so the shape check refuses it.
  if (!valid) return raw;
  return {
    ...raw,
    desk: newDesk(seed as number, nowMs as number, msPerGameDay as number),
    contracts: Object.fromEntries(
      Object.entries(contracts).map(([id, c]) => [
        id,
        { ...(c as object), client: null, setback: null },
      ]),
    ),
  };
}

/**
 * Schema 17 → 18: collections and achievements arrive. Work finished so far counts for the cards
 * of its region; no set or tier is claimed yet.
 */
export function migrateV17ToV18(raw: Record<string, unknown>): Record<string, unknown> {
  const { projects, contracts, facilities } = raw;
  // A broken save gets no collections, so the shape check refuses it.
  if (!isRecord(projects) || !isRecord(contracts) || !isRecord(facilities)) return raw;
  const work = { projects, contracts, facilities } as unknown as GameState;
  return { ...raw, collections: collectionsSoFar(work), achievements: noAchievements() };
}

/** Schema 18 → 19: countries abroad arrive. Every game so far is in Türkiye, with no branch. */
export function migrateV18ToV19(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, country: HOME_COUNTRY, abroad: {} };
}

/**
 * Schema 19 → 20: the countries abroad differ. A branch gets its country's prices, demand and local
 * rivals: plots on sale are priced and listed anew with local owners, plots Turkish rivals hold go
 * back on sale, and the desk's waiting orders make way for local clients. Games in Türkiye stay as
 * they are.
 */
export function migrateV19ToV20(raw: Record<string, unknown>): Record<string, unknown> {
  const { country, seed, nowMs, msPerGameDay, districts, plots } = raw;
  const valid =
    isAbroadCountry(country) &&
    Number.isSafeInteger(seed) &&
    Number.isSafeInteger(nowMs) &&
    Number.isSafeInteger(msPerGameDay) &&
    (msPerGameDay as number) > 0 &&
    isRecord(districts) &&
    isRecord(plots);
  // Türkiye needs nothing; a broken save is left for the shape check to refuse.
  if (!valid) return raw;
  const clock = [nowMs as number, msPerGameDay as number] as const;
  const land: Record<string, bigint> = {};
  const priced = Object.entries(districts as Record<string, District>).map(([id, old]) => {
    const { landBasePricePerM2, demand } = districtOf(findDistrict(id) as DistrictSeed);
    land[id] = landBasePricePerM2;
    return [id, { ...old, landBasePricePerM2, demand }];
  });
  const listed = Object.entries(plots as Record<string, Plot>).map(([id, plot]) => {
    if (plot.owner === 'player') return [id, plot];
    const askingPrice = plotAskingPrice(
      plot.spec,
      land[plot.districtId] as bigint,
      plot.titleStatus,
    );
    const rng = createRng(((seed as number) ^ idNumber(id)) >>> 0);
    const fresh: Plot = {
      ...plot,
      owner: 'market',
      askingPrice,
      seller: createSeller(rng, askingPrice, country),
      listedAtMs: clock[0],
      rival: rivalInterestFor(seed as number, id, ...clock, country),
      auction: null,
      purchasedAtMs: null,
      purchasePrice: null,
    };
    return [id, fresh];
  });
  return {
    ...raw,
    districts: Object.fromEntries(priced),
    plots: Object.fromEntries(listed),
    rivalry: newRivalry(seed as number, ...clock, country),
    desk: newDesk(seed as number, ...clock),
  };
}

/** Schema 20 → 21: the waste business arrives, not opened yet. */
export function migrateV20ToV21(raw: Record<string, unknown>): Record<string, unknown> {
  return { ...raw, waste: noWaste() };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Registered migrations keyed by the version they upgrade from. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: migrateV1ToV2,
  2: migrateV2ToV3,
  3: migrateV3ToV4,
  4: migrateV4ToV5,
  5: migrateV5ToV6,
  6: migrateV6ToV7,
  7: migrateV7ToV8,
  8: migrateV8ToV9,
  9: migrateV9ToV10,
  10: migrateV10ToV11,
  11: migrateV11ToV12,
  12: migrateV12ToV13,
  13: migrateV13ToV14,
  14: migrateV14ToV15,
  15: migrateV15ToV16,
  16: migrateV16ToV17,
  17: migrateV17ToV18,
  18: migrateV18ToV19,
  19: migrateV19ToV20,
  20: migrateV20ToV21,
};

const BIGINT_TAG = '$bigint';

/** JSON replacer that encodes bigints. */
export function encodeBigints(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? { [BIGINT_TAG]: value.toString() } : value;
}

/** JSON reviver that decodes bigints. */
export function decodeBigints(_key: string, value: unknown): unknown {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const tagged = record[BIGINT_TAG];
    if (typeof tagged === 'string' && Object.keys(record).length === 1) {
      return BigInt(tagged);
    }
  }
  return value;
}

/** Serialises a game state to a JSON string. */
export function saveGame(state: GameState): string {
  return JSON.stringify(state, encodeBigints);
}

/** Runs migrations until the save reaches `targetVersion`. */
export function migrate(
  raw: Record<string, unknown>,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  targetVersion: number = SCHEMA_VERSION,
): Record<string, unknown> {
  let current = raw;
  let version = current['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new GameError('INVALID_INPUT', 'Save has no valid schemaVersion');
  }
  if (version > targetVersion) {
    throw new GameError(
      'INVALID_INPUT',
      `Save version ${version} is newer than supported ${targetVersion}`,
    );
  }
  while (version < targetVersion) {
    const step = migrations[version];
    if (step === undefined) {
      throw new GameError('INVALID_INPUT', `No migration from schema version ${version}`);
    }
    current = { ...step(current), schemaVersion: version + 1 };
    version += 1;
  }
  return current;
}

/** Parses a saved game, migrating it to the current schema. */
export function loadGame(
  json: string,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
): GameState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json, decodeBigints);
  } catch {
    throw new GameError('INVALID_INPUT', 'Save is not valid JSON');
  }
  return restoreGame(parsed, migrations);
}

/**
 * A game state from an already parsed save (JSON parsed with decodeBigints), for a save that
 * arrives inside a larger JSON document: migrated to the current schema and shape-checked.
 */
export function restoreGame(
  parsed: unknown,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
): GameState {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new GameError('INVALID_INPUT', 'Save is not a JSON object');
  }
  const migrated = migrate(parsed as Record<string, unknown>, migrations);
  assertStateShape(migrated);
  return migrated;
}

const NUMBER_FIELDS = [
  'seed',
  'rngState',
  'msPerGameDay',
  'nowMs',
  'nextId',
  'reputationBp',
  'investmentTier',
] as const;
const RECORD_FIELDS = [
  'company',
  'provinces',
  'districts',
  'plots',
  'projects',
  'buildings',
  'units',
  'credit',
  'milestones',
  'managers',
  'policies',
  'stocks',
  'shares',
  'contracts',
  'facilities',
  'sanctions',
  'premium',
  'ledger',
  'hazards',
  'insurance',
  'rivalry',
  'stateWork',
  'desk',
  'collections',
  'achievements',
  'abroad',
  'waste',
] as const;

/** Checks the top-level shape of a migrated save so a corrupt file fails loudly on load. */
export function assertStateShape(
  raw: Record<string, unknown>,
): asserts raw is Record<string, unknown> & GameState {
  for (const field of NUMBER_FIELDS) {
    if (typeof raw[field] !== 'number' || !Number.isSafeInteger(raw[field])) {
      throw new GameError('INVALID_INPUT', `Save field ${field} must be an integer`);
    }
  }
  for (const field of RECORD_FIELDS) {
    const value = raw[field];
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new GameError('INVALID_INPUT', `Save field ${field} must be an object`);
    }
  }
  if (!isCountryId(raw['country'])) {
    throw new GameError('INVALID_INPUT', 'Save field country must be a country');
  }
  if (typeof raw['cash'] !== 'bigint') {
    throw new GameError('INVALID_INPUT', 'Save field cash must be a bigint');
  }
  for (const field of ['inbox', 'loans', 'candidates', 'decisions'] as const) {
    if (!Array.isArray(raw[field])) {
      throw new GameError('INVALID_INPUT', `Save field ${field} must be an array`);
    }
  }
}
