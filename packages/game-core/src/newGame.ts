/**
 * Creates the initial state of a new game: company, cash and the five districts with their
 * market plots, generated deterministically from the seed.
 */
import { newHazards, noInsurance } from './hazards';
import { newRivalry } from './rivalry';
import { noAchievements, noCollections } from './collections';
import { newDesk } from './desk';
import { newStateWork } from './stateWork';
import {
  COUNTRIES,
  HOME_COUNTRY,
  UNIT_TYPES,
  applyBps,
  equilibriumPrices,
  createRng,
  listingPrices,
  rivalPlotInterest,
  TITLE_STATUSES,
  plotAskingPrice,
  randomInt,
  rollBp,
  SOIL_TYPES,
  type CountryId,
  type DistrictDemand,
  type Rng,
  type SoilType,
  BP_ONE,
  countryEffectBp,
  countryOfPlace,
} from '@tycoon/economy';
import {
  DEFAULT_MS_PER_GAME_DAY,
  DEFAULT_PROVINCE_ID,
  START_CASH,
  START_REPUTATION_BP,
  STARTER_PLOTS,
  TITLE_STATUS_WEIGHTS,
  UNIT_TYPE_PRICE_FACTOR_BP,
  type DistrictSeed,
} from './game.config';
import {
  DEFAULT_REAL_OFFSET_MS,
  newSeason,
  noCosmetics,
  noTasks,
  refreshCalendar,
  zeroStats,
} from './seasons';
import { GameError } from './errors';
import { DISTRICTS, findProvince, provinceDistricts, starterDistrictId } from './geo/provinces';
import { idNumber } from './ids';
import { openLedger } from './ledger';
import { noShares } from './stocks';
import { defaultPolicy } from './managers';
import { noMilestones } from './milestones';
import { createSeller } from './sellers';
import { noHoldings } from './trading';
import { emptyPremium } from './premiumState';
import { noSanctions } from './sanctionsState';
import { noHolding, noResearchState } from './research';
import type { District, GameState, Plot } from './types';

export const SCHEMA_VERSION = 21;

export interface NewGameOptions {
  seed: number;
  companyName: string;
  /** Real milliseconds per game day; defaults to one minute. */
  msPerGameDay?: number;
  /** Country the company works in; defaults to Türkiye. Only newBranch opens a game abroad. */
  country?: CountryId;
  /** Province of that country the company starts in; İstanbul, or the capital's, by default. */
  provinceId?: string;
  /**
   * Only these districts (ids from DISTRICTS) instead of the whole province, and no starter
   * plots; the provinces they belong to count as opened, the first one as the start.
   */
  districtIds?: readonly string[];
  /** Market plots per district; defaults to each district's own number. */
  plotsPerDistrict?: number;
  /** Cash at the start; defaults to START_CASH. */
  startCash?: bigint;
}

/**
 * The rival holding (if any) that wants a plot listed at `listedAtMs`, and when it buys it. Drawn
 * from its own generator seeded by the game seed and the plot's id, so it never shifts the game's
 * main random sequence.
 */
export function rivalInterestFor(
  seed: number,
  plotId: string,
  listedAtMs: number,
  msPerGameDay: number,
  country: CountryId = HOME_COUNTRY,
): Plot['rival'] {
  const interest = rivalPlotInterest(
    createRng((seed ^ Math.imul(idNumber(plotId), 0x9e3779b1)) >>> 0),
    country,
  );
  return interest === null
    ? null
    : { rivalId: interest.rivalId, atMs: listedAtMs + interest.delayDays * msPerGameDay };
}

/** Uniform integer in an inclusive range. */
export function randomInRange(rng: Rng, [low, high]: readonly [number, number]): number {
  return low + randomInt(rng, high - low + 1);
}

/** Picks an item by integer weights. */
export function pickWeighted<K extends string>(
  rng: Rng,
  weights: Record<K, number>,
  keys: readonly K[],
): K {
  const total = keys.reduce((sum, key) => sum + weights[key], 0);
  let roll = randomInt(rng, total);
  const last = keys.length - 1;
  for (let i = 0; i < last; i++) {
    const key = keys[i] as K;
    roll -= weights[key];
    if (roll < 0) {
      return key;
    }
  }
  return keys[last] as K;
}

/** District demand profile derived from its 2+1 price and per-type factors. */
export function districtDemand(seed: DistrictSeed): DistrictDemand {
  const luxuryBp = countryEffectBp(countryOfPlace(seed.id), 'luxury_price');
  const entries = UNIT_TYPES.map((type) => [
    type,
    {
      pricePerM2: applyBps(seed.unitPricePerM2, [
        UNIT_TYPE_PRICE_FACTOR_BP[type],
        type === 'luxury' ? luxuryBp : BP_ONE,
      ]),
      monthlyDemand: seed.monthlyDemand[type],
    },
  ]);
  return Object.fromEntries(entries) as DistrictDemand;
}

/** Generates one market plot of a district, listed at `listedAtMs` (no rival interest yet). */
export function generatePlot(rng: Rng, seed: DistrictSeed, id: string, listedAtMs = 0): Plot {
  const spec = {
    areaM2: randomInRange(rng, seed.plotAreaM2),
    emsalBp: seed.emsalChoicesBp[randomInt(rng, seed.emsalChoicesBp.length)] as number,
    floorLimit: randomInRange(rng, seed.floorLimit),
    metroDistanceM: randomInRange(rng, seed.metroDistanceM),
    isCorner: rollBp(rng, seed.cornerChanceBp),
  };
  const trueSoil: SoilType = pickWeighted(rng, seed.soilWeights, SOIL_TYPES);
  const titleStatus = pickWeighted(rng, TITLE_STATUS_WEIGHTS, TITLE_STATUSES);
  const askingPrice = plotAskingPrice(spec, seed.landBasePricePerM2, titleStatus);
  return {
    id,
    districtId: seed.id,
    spec,
    titleStatus,
    askingPrice,
    seller: createSeller(rng, askingPrice, countryOfPlace(seed.id)),
    landShareBp: 0,
    trueSoil,
    owner: 'market',
    listedAtMs,
    rival: null,
    auction: null,
    purchasedAtMs: null,
    purchasePrice: null,
    survey: null,
    projectId: null,
  };
}

/** A district of the world as it enters a game. */
export function districtOf(seed: DistrictSeed): District {
  return {
    id: seed.id,
    provinceId: seed.provinceId,
    name: seed.name,
    landBasePricePerM2: seed.landBasePricePerM2,
    demand: districtDemand(seed),
    basePopulation: seed.population,
    dev: [],
  };
}

/**
 * Lists the market plots of newly opened districts, numbered from `nextId`, plus the starter
 * plots in `starterId` (if given). Returns the plots and the next free id number.
 */
export function listDistrictPlots(
  rng: Rng,
  seeds: readonly DistrictSeed[],
  nextId: number,
  listedAtMs: number,
  perDistrict: number | undefined,
  starterId: string | null,
): { plots: Record<string, Plot>; nextId: number } {
  const plots: Record<string, Plot> = {};
  let next = nextId;
  for (const seed of seeds) {
    const count = perDistrict ?? seed.plots;
    for (let i = 0; i < count; i++) {
      const id = `p${next++}`;
      plots[id] = generatePlot(rng, seed, id, listedAtMs);
    }
    if (seed.id === starterId) {
      const starterSeed: DistrictSeed = {
        ...seed,
        plotAreaM2: STARTER_PLOTS.plotAreaM2,
        emsalChoicesBp: STARTER_PLOTS.emsalChoicesBp,
      };
      for (let i = 0; i < STARTER_PLOTS.count; i++) {
        const id = `p${next++}`;
        plots[id] = generatePlot(rng, starterSeed, id, listedAtMs);
      }
    }
  }
  return { plots, nextId: next };
}

/** Builds a fresh game state. */
export function newGame(options: NewGameOptions): GameState {
  const msPerGameDay = options.msPerGameDay ?? DEFAULT_MS_PER_GAME_DAY;
  if (!Number.isSafeInteger(msPerGameDay) || msPerGameDay < 1) {
    throw new GameError(
      'INVALID_INPUT',
      `msPerGameDay must be a positive integer, got ${msPerGameDay}`,
    );
  }
  const name = options.companyName.trim();
  if (name === '') {
    throw new GameError('INVALID_INPUT', 'companyName must not be empty');
  }
  const rng = createRng(options.seed);
  const country = options.country ?? HOME_COUNTRY;
  const only = options.districtIds;
  let seeds: DistrictSeed[];
  if (only === undefined) {
    const capital = country === HOME_COUNTRY ? DEFAULT_PROVINCE_ID : COUNTRIES[country].capital;
    const provinceId = options.provinceId ?? capital;
    if (findProvince(provinceId)?.country !== country) {
      throw new GameError('INVALID_INPUT', `unknown province ${provinceId}`);
    }
    seeds = provinceDistricts(provinceId);
  } else {
    seeds = DISTRICTS.filter((d) => only.includes(d.id));
    if (seeds.length !== only.length) throw new GameError('INVALID_INPUT', 'unknown district');
  }
  const unlocked = [...new Set(seeds.map((d) => d.provinceId))];
  const start = unlocked[0] as string;
  const districts: Record<string, District> = {};
  for (const seed of seeds) districts[seed.id] = districtOf(seed);
  const listed = listDistrictPlots(
    rng,
    seeds,
    1,
    0,
    options.plotsPerDistrict,
    only === undefined ? starterDistrictId(start) : null,
  );
  const plots = listed.plots;
  const nextId = listed.nextId;
  const startCash = options.startCash ?? START_CASH;
  for (const plot of Object.values(plots)) {
    plot.rival = rivalInterestFor(options.seed, plot.id, 0, msPerGameDay, country);
  }
  return refreshCalendar({
    schemaVersion: SCHEMA_VERSION,
    seed: options.seed,
    rngState: rng.state(),
    msPerGameDay,
    nowMs: 0,
    nextId: nextId + 1,
    company: { name },
    cash: startCash,
    reputationBp: START_REPUTATION_BP,
    provinces: { start, unlocked },
    districts,
    plots,
    projects: {},
    buildings: {},
    units: {},
    inbox: [{ id: `m${nextId}`, atMs: 0, kind: 'welcome', refId: null, amount: null, read: false }],
    loans: [],
    credit: { repaidLoans: 0, latePayments: 0 },
    milestones: noMilestones(),
    managers: {},
    candidates: [],
    policies: Object.fromEntries(Object.keys(districts).map((id) => [id, defaultPolicy()])),
    decisions: [],
    market: equilibriumPrices(),
    holdings: noHoldings(),
    stocks: listingPrices(),
    shares: noShares(),
    contracts: {},
    investmentTier: 1,
    facilities: {},
    sanctions: noSanctions(),
    premium: emptyPremium(),
    ledger: openLedger(startCash),
    challenge: null,
    country,
    abroad: {},
    realOffsetMs: DEFAULT_REAL_OFFSET_MS,
    stats: zeroStats(),
    tasks: noTasks(),
    season: newSeason(0),
    cosmetics: noCosmetics(),
    research: noResearchState(),
    holding: noHolding(),
    hazards: newHazards(options.seed, 0, msPerGameDay),
    insurance: noInsurance(),
    rivalry: newRivalry(options.seed, 0, msPerGameDay, country),
    stateWork: newStateWork(options.seed, 0, msPerGameDay),
    desk: newDesk(options.seed, 0, msPerGameDay),
    collections: noCollections(),
    achievements: noAchievements(),
    waste: { openedAtMs: null, centre: null },
  });
}
