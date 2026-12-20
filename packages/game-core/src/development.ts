/**
 * District development. A district keeps the list of what develops it (finished buildings, opened
 * facilities, neighbourhood projects), each from the time it counts. Its level, population and
 * market at any time follow from that list analytically: nothing is stepped day by day.
 */
import {
  IMPROVEMENT_KINDS,
  MAX_DEVELOPMENT_LEVEL,
  DEVELOPMENT,
  developedDemand,
  developedLandPrice,
  developmentLevel,
  districtPopulation,
  eventImprovementCost,
  improvementCost,
  improvementSpec,
  isImprovementKind,
  applyBp,
  moodDemand,
  type MarketMood,
  nextLevelPoints,
  type ActiveSource,
  type EventKind,
  type ImprovementKind,
} from '@tycoon/economy';
import { GameError, mustFind } from './errors';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { moodAt, neutralMood } from './mood';
import { currentEvent } from './seasons';
import type { DevSource, District, GameState, InboxMessage } from './types';

/** Development points of a district from the sources that count by `atMs`. */
export function districtPoints(district: District, atMs: number): number {
  let points = 0;
  for (const source of district.dev) {
    if (source.atMs <= atMs) points += source.points;
  }
  return points;
}

/** Development level (0 to 5) of a district at `atMs`. */
export function districtLevel(district: District, atMs: number): number {
  return developmentLevel(districtPoints(district, atMs));
}

function activeSources(district: District, atMs: number, msPerGameDay: number): ActiveSource[] {
  const out: ActiveSource[] = [];
  for (const source of district.dev) {
    if (source.atMs <= atMs) {
      out.push({ points: source.points, days: Math.floor((atMs - source.atMs) / msPerGameDay) });
    }
  }
  return out;
}

/** Population of a district at `atMs`. */
export function populationAt(district: District, atMs: number, msPerGameDay: number): number {
  return districtPopulation(district.basePopulation, activeSources(district, atMs, msPerGameDay));
}

/** Population the district heads for once every source, started or not, has worked in full. */
export function longRunPopulation(district: District): number {
  return districtPopulation(
    district.basePopulation,
    district.dev.map((s) => ({ points: s.points, days: DEVELOPMENT.populationRampDays })),
  );
}

/**
 * The district as its market stands at `atMs`: demand after population and level, land after the
 * level, then prices and demand moved by the market's mood (the property cycle and crises).
 */
export function marketDistrictAt(
  district: District,
  atMs: number,
  msPerGameDay: number,
  mood: MarketMood = { priceBp: 10_000, demandBp: 10_000 },
): District {
  let market = district;
  if (district.dev.length > 0) {
    const level = districtLevel(district, atMs);
    const population = populationAt(district, atMs, msPerGameDay);
    market = {
      ...district,
      landBasePricePerM2: developedLandPrice(district.landBasePricePerM2, level),
      demand: developedDemand(district.demand, district.basePopulation, population, level),
    };
  }
  if (neutralMood(mood)) return market;
  return {
    ...market,
    landBasePricePerM2: applyBp(market.landBasePricePerM2, mood.priceBp),
    demand: moodDemand(market.demand, mood),
  };
}

/** The district's market now. */
export function marketDistrict(state: GameState, districtId: string): District {
  const district = mustFind(state.districts, districtId, 'District');
  return marketDistrictAt(
    district,
    state.nowMs,
    state.msPerGameDay,
    moodAt(state.hazards, state.nowMs, state.msPerGameDay),
  );
}

/** A district with one more development source. */
export function withDevSource(district: District, source: DevSource): District {
  return { ...district, dev: [...district.dev, source] };
}

export type ImprovementStatus = 'none' | 'building' | 'done';

export interface ImprovementView {
  kind: ImprovementKind;
  status: ImprovementStatus;
  points: number;
  buildDays: number;
  /** Cost of starting it now (also shown once it is under way or done). */
  cost: bigint;
  /** Completion time, once started. */
  doneAtMs: number | null;
}

/** Everything the development card shows about a district. */
export interface DistrictDevelopment {
  districtId: string;
  level: number;
  points: number;
  /** Points needed for the next level, or null at the top. */
  nextPoints: number | null;
  basePopulation: number;
  population: number;
  longRunPopulation: number;
  /** 2+1 and luxury price per m² now, and their monthly demand. */
  market: District['demand'];
  improvements: ImprovementView[];
}

function improvementRef(kind: ImprovementKind): string {
  return `i:${kind}`;
}

/**
 * Cost of a neighbourhood project in a district (at its 2+1 price before development), under the
 * weekend event running (Kentsel Dönüşüm lowers it).
 */
export function improvementQuote(
  district: District,
  kind: ImprovementKind,
  event: EventKind | null = null,
): bigint {
  return eventImprovementCost(improvementCost(kind, district.demand['2+1'].pricePerM2), event);
}

/** A district's development now. */
export function districtDevelopment(state: GameState, districtId: string): DistrictDevelopment {
  const district = mustFind(state.districts, districtId, 'District');
  const level = districtLevel(district, state.nowMs);
  const improvements = IMPROVEMENT_KINDS.map((kind): ImprovementView => {
    const source = district.dev.find((s) => s.ref === improvementRef(kind));
    const spec = improvementSpec(kind);
    return {
      kind,
      status: source === undefined ? 'none' : source.atMs <= state.nowMs ? 'done' : 'building',
      points: spec.points,
      buildDays: spec.buildDays,
      cost: improvementQuote(district, kind, currentEvent(state)),
      doneAtMs: source?.atMs ?? null,
    };
  });
  return {
    districtId,
    level,
    points: districtPoints(district, state.nowMs),
    nextPoints: level < MAX_DEVELOPMENT_LEVEL ? nextLevelPoints(level) : null,
    basePopulation: district.basePopulation,
    population: populationAt(district, state.nowMs, state.msPerGameDay),
    longRunPopulation: longRunPopulation(district),
    market: marketDistrict(state, districtId).demand,
    improvements,
  };
}

/**
 * Pays for a neighbourhood project in a district. It counts for the district's development once
 * finished, after its build days; each kind is built once per district.
 */
export function startImprovement(state: GameState, districtId: string, kind: unknown): GameState {
  if (!isImprovementKind(kind)) {
    throw new GameError('INVALID_INPUT', `unknown neighbourhood project ${String(kind)}`);
  }
  const district = mustFind(state.districts, districtId, 'District');
  if (district.dev.some((s) => s.ref === improvementRef(kind))) {
    throw new GameError('ALREADY_OWNED', `${kind} is already built in ${districtId}`);
  }
  const cost = improvementQuote(district, kind, currentEvent(state));
  if (state.cash < cost) {
    throw new GameError('INSUFFICIENT_CASH', `${kind} costs ${cost}`);
  }
  const spec = improvementSpec(kind);
  const source: DevSource = {
    ref: improvementRef(kind),
    atMs: state.nowMs + spec.buildDays * state.msPerGameDay,
    points: spec.points,
  };
  const paid = withEntries(state, [{ flow: 'development', amount: -cost }]);
  const { state: withId, id } = allocateId(
    { ...paid, districts: { ...paid.districts, [districtId]: withDevSource(district, source) } },
    'm',
  );
  const message: InboxMessage = {
    id,
    atMs: state.nowMs,
    kind: 'improvement_started',
    refId: districtId,
    detail: kind,
    amount: cost,
    read: false,
  };
  return {
    ...withId,
    inbox: [...withId.inbox, message],
    stats: { ...withId.stats, improvements_started: withId.stats.improvements_started + 1 },
  };
}

/** Neighbourhood projects of a district that finish after `fromMs`, up to and with `toMs`. */
export function improvementsDue(
  districts: Record<string, District>,
  fromMs: number,
  toMs: number,
): { districtId: string; atMs: number; kind: ImprovementKind }[] {
  const out: { districtId: string; atMs: number; kind: ImprovementKind }[] = [];
  for (const district of Object.values(districts)) {
    for (const source of district.dev) {
      const kind = source.ref.slice(2);
      if (source.ref.startsWith('i:') && isImprovementKind(kind)) {
        if (source.atMs > fromMs && source.atMs <= toMs) {
          out.push({ districtId: district.id, atMs: source.atMs, kind });
        }
      }
    }
  }
  return out;
}

/** Whether the district's level rose at exactly `atMs` (sources that start then). */
export function levelRoseAt(district: District, atMs: number): boolean {
  return districtLevel(district, atMs) > districtLevel(district, atMs - 1);
}
