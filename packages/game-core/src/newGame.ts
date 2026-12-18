/**
 * Creates the initial state of a new game: company, cash and the five districts with their
 * market plots, generated deterministically from the seed.
 */
import {
  UNIT_TYPES,
  applyBp,
  equilibriumPrices,
  createRng,
  TITLE_STATUSES,
  plotAskingPrice,
  randomInt,
  rollBp,
  SOIL_TYPES,
  type DistrictDemand,
  type Rng,
  type SoilType,
} from '@tycoon/economy';
import {
  DEFAULT_MS_PER_GAME_DAY,
  DISTRICTS,
  PLOTS_PER_DISTRICT,
  START_CASH,
  START_REPUTATION_BP,
  STARTER_PLOTS,
  TITLE_STATUS_WEIGHTS,
  UNIT_TYPE_PRICE_FACTOR_BP,
  type DistrictSeed,
} from './game.config';
import { GameError } from './errors';
import { defaultPolicy } from './managers';
import { noMilestones } from './milestones';
import { createSeller } from './sellers';
import { noHoldings } from './trading';
import type { District, GameState, Plot } from './types';

export const SCHEMA_VERSION = 6;

export interface NewGameOptions {
  seed: number;
  companyName: string;
  /** Real milliseconds per game day; defaults to one minute. */
  msPerGameDay?: number;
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
  const entries = UNIT_TYPES.map((type) => [
    type,
    {
      pricePerM2: applyBp(seed.unitPricePerM2, UNIT_TYPE_PRICE_FACTOR_BP[type]),
      monthlyDemand: seed.monthlyDemand[type],
    },
  ]);
  return Object.fromEntries(entries) as DistrictDemand;
}

/** Generates one market plot of a district. */
export function generatePlot(rng: Rng, seed: DistrictSeed, id: string): Plot {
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
    seller: createSeller(rng, askingPrice),
    landShareBp: 0,
    trueSoil,
    owner: 'market',
    purchasedAtMs: null,
    purchasePrice: null,
    survey: null,
    projectId: null,
  };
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
  const districts: Record<string, District> = {};
  const plots: Record<string, Plot> = {};
  let nextId = 1;
  for (const seed of DISTRICTS) {
    districts[seed.id] = {
      id: seed.id,
      name: seed.name,
      landBasePricePerM2: seed.landBasePricePerM2,
      demand: districtDemand(seed),
    };
    for (let i = 0; i < PLOTS_PER_DISTRICT; i++) {
      const id = `p${nextId++}`;
      plots[id] = generatePlot(rng, seed, id);
    }
    if (seed.id === STARTER_PLOTS.districtId) {
      const starterSeed: DistrictSeed = {
        ...seed,
        plotAreaM2: STARTER_PLOTS.plotAreaM2,
        emsalChoicesBp: STARTER_PLOTS.emsalChoicesBp,
      };
      for (let i = 0; i < STARTER_PLOTS.count; i++) {
        const id = `p${nextId++}`;
        plots[id] = generatePlot(rng, starterSeed, id);
      }
    }
  }
  return {
    schemaVersion: SCHEMA_VERSION,
    seed: options.seed,
    rngState: rng.state(),
    msPerGameDay,
    nowMs: 0,
    nextId: nextId + 1,
    company: { name },
    cash: START_CASH,
    reputationBp: START_REPUTATION_BP,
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
  };
}
