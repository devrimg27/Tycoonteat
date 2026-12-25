/**
 * The waste business (Atık işi), a line of its own beside building: the company opens it once (with
 * game money or in the store), builds a recycling centre in one of its districts, signs contracts
 * with municipalities to collect their people's waste, and sells the sorted materials from its yard
 * when the price suits. Waste of its own finished sites comes in too. In Türkiye's main game only.
 */
import {
  BP_ONE,
  WASTE,
  WASTE_MAX_LEVEL,
  density,
  districtWaste,
  isWasteTarget,
  perMaterial,
  wasteCapacity,
  wasteContractFee,
  wasteFilterCost,
  wasteLevelCost,
  wasteUnlockPrice,
  wasteYardCost,
  type WasteMaterial,
  type WasteTerm,
} from '@tycoon/economy';
import { populationAt } from './development';
import { GameError, mustFind } from './errors';
import { findDistrict } from './geo/provinces';
import type { DistrictSeed } from './game.config';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { dailyOperatingProfit } from './provinces';
import { isSideGame } from './sideGame';
import { marketCostIndexBp } from './trading';
import type { GameState, InboxMessage, Waste, WasteCentre } from './types';
import { dayNumber, settleCentre, wasteIntake, wastePriceOn } from './wasteCentre';

/** No waste business yet. */
export function noWaste(): Waste {
  return { openedAtMs: null, centre: null };
}

function message(state: GameState, kind: InboxMessage['kind'], amount: bigint | null): GameState {
  const { state: next, id } = allocateId(state, 'm');
  const sent: InboxMessage = { id, atMs: state.nowMs, kind, refId: null, amount, read: false };
  return { ...next, inbox: [...next.inbox, sent] };
}

/** What opening the business takes in game. */
export interface WasteQuote {
  price: bigint;
  minReputationBp: number;
  reputationOk: boolean;
  cashOk: boolean;
}

export function wasteQuote(state: GameState): WasteQuote {
  const price = wasteUnlockPrice(dailyOperatingProfit(state));
  const minReputationBp = WASTE.unlock.reputationBp;
  return {
    price,
    minReputationBp,
    reputationOk: state.reputationBp >= minReputationBp,
    cashOk: state.cash >= price,
  };
}

function assertClosed(state: GameState): void {
  if (isSideGame(state)) {
    throw new GameError('INVALID_INPUT', 'the waste business is run from the main game');
  }
  if (state.waste.openedAtMs !== null) {
    throw new GameError('ALREADY_OWNED', 'the waste business is already open');
  }
}

function opened(state: GameState, paid: bigint | null): GameState {
  const waste = { ...state.waste, openedAtMs: state.nowMs };
  return message({ ...state, waste }, 'waste_opened', paid);
}

/** Opens the business with in-game money. */
export function openWaste(state: GameState): GameState {
  assertClosed(state);
  const quote = wasteQuote(state);
  if (!quote.reputationOk) {
    throw new GameError(
      'TIER_REQUIREMENTS',
      `the waste business needs reputation ${quote.minReputationBp}`,
    );
  }
  if (!quote.cashOk) {
    throw new GameError('INSUFFICIENT_CASH', `the waste business costs ${quote.price}`);
  }
  return opened(withEntries(state, [{ flow: 'waste_build', amount: -quote.price }]), quote.price);
}

/** Opens the business bought in the store: the same business, without the price and reputation. */
export function grantWaste(state: GameState): GameState {
  assertClosed(state);
  return opened(state, null);
}

/** People per km² in the district the centre stands (or would stand) in. */
export function wasteDensity(districtId: string): number {
  const { population, areaKm2 } = findDistrict(districtId) as DistrictSeed;
  return density(population, areaKm2);
}

/** Books what the centre earned and cost up to the current game day. */
function settled(state: GameState): { state: GameState; centre: WasteCentre } {
  const { centre } = state.waste;
  if (centre === null) throw new GameError('NOT_FOUND', 'there is no recycling centre');
  const today = dayNumber(state.nowMs, state.msPerGameDay);
  const next = settleCentre(centre, state.seed, today, state.msPerGameDay);
  return { state: withEntries(state, next.entries), centre: next.centre };
}

function withCentre(state: GameState, centre: WasteCentre): GameState {
  return { ...state, waste: { ...state.waste, centre } };
}

/** The settled state and its centre, which must be working (its first level built). */
function working(state: GameState): { state: GameState; centre: WasteCentre } {
  const next = settled(state);
  if (next.centre.level === 0) {
    throw new GameError('NOT_FOUND', 'the recycling centre is still being built');
  }
  return next;
}

function pay(state: GameState, cost: bigint, what: string): GameState {
  if (state.cash < cost) throw new GameError('INSUFFICIENT_CASH', `${what} costs ${cost}`);
  return withEntries(state, [{ flow: 'waste_build', amount: -cost }]);
}

/** What the centre's next level, filter and yard cost now; null where the last one is built. */
export interface WasteCosts {
  level: bigint | null;
  filter: bigint | null;
  yard: bigint | null;
}

export function wasteCosts(state: GameState): WasteCosts {
  const { centre } = state.waste;
  const index = marketCostIndexBp(state);
  if (centre === null) return { level: wasteLevelCost(1, index), filter: null, yard: null };
  const level = centre.building?.level ?? centre.level;
  return {
    level: level >= WASTE_MAX_LEVEL ? null : wasteLevelCost(level + 1, index),
    filter: centre.filter >= WASTE.filter.levels ? null : wasteFilterCost(centre.value),
    yard: centre.yard >= WASTE.yard.days.length - 1 ? null : wasteYardCost(centre.value),
  };
}

/** Mixed into the game seed for the inspectors' own generator. */
const WASTE_SALT = 0x5e21_9d43;

/** Starts building the recycling centre in an opened district; one centre per company. */
export function buildWasteCentre(state: GameState, districtId: string): GameState {
  if (state.waste.openedAtMs === null) {
    throw new GameError('TIER_LOCKED', 'the waste business is not open');
  }
  if (state.waste.centre !== null) {
    throw new GameError('ALREADY_OWNED', 'the company has a recycling centre');
  }
  mustFind(state.districts, districtId, 'District');
  const cost = wasteCosts(state).level as bigint;
  const paid = pay(state, cost, 'the recycling centre');
  const today = dayNumber(state.nowMs, state.msPerGameDay);
  return withCentre(paid, {
    districtId,
    level: 0,
    filter: 0,
    yard: 0,
    value: cost,
    building: { level: 1, doneDay: today + WASTE.buildDays },
    upkeep: true,
    conditionBp: BP_ONE,
    settledDay: today,
    contracts: [],
    stock: perMaterial(() => 0),
    targets: perMaterial(() => null),
    rngState: (state.seed ^ WASTE_SALT) >>> 0,
    nextInspectionDay: null,
    lastFinding: null,
  });
}

export const WASTE_PARTS = ['level', 'filter', 'yard'] as const;
export type WastePart = (typeof WASTE_PARTS)[number];

/** Improves the centre: the next level (built over some days), a filter or more yard (at once). */
export function improveWaste(state: GameState, part: WastePart): GameState {
  const { state: now, centre } = working(state);
  if (part === 'level' && centre.building !== null) {
    throw new GameError('INVALID_INPUT', 'the centre is already being enlarged');
  }
  const cost = wasteCosts(state)[part];
  if (cost === null) throw new GameError('ALREADY_OWNED', `the last ${part} is built`);
  const paid = pay(now, cost, `the next ${part}`);
  const value = centre.value + cost;
  if (part === 'level') {
    const building = { level: centre.level + 1, doneDay: centre.settledDay + WASTE.buildDays };
    return withCentre(paid, { ...centre, value, building });
  }
  return withCentre(paid, { ...centre, value, [part]: centre[part] + 1 });
}

/** Turns the centre's upkeep on or off. */
export function setWasteUpkeep(state: GameState, on: boolean): GameState {
  const { state: now, centre } = working(state);
  return withCentre(now, { ...centre, upkeep: on });
}

/** What a municipality offers the centre now. */
export interface WasteOffer {
  districtId: string;
  /** Tonnes a day the district's people make, and what the centre has room for of it. */
  waste: number;
  tonnes: number;
  /** A contract with it is running. */
  signed: boolean;
}

/** The opened districts' municipalities, those with the most waste first. */
export function wasteOffers(state: GameState): WasteOffer[] {
  const { centre } = state.waste;
  const free = centre === null || centre.level === 0 ? 0 : wasteFree(centre);
  return Object.values(state.districts)
    .map((district) => {
      const waste = districtWaste(populationAt(district, state.nowMs, state.msPerGameDay));
      const signed = centre?.contracts.some((c) => c.districtId === district.id) ?? false;
      return { districtId: district.id, waste, tonnes: Math.min(waste, free), signed };
    })
    .sort((a, b) => b.waste - a.waste || a.districtId.localeCompare(b.districtId));
}

/** Tonnes a day the centre could still take in. */
export function wasteFree(centre: WasteCentre): number {
  return wasteCapacity(centre.level) - wasteIntake(centre);
}

/** Signs a collection contract with a district's municipality, for as much as the centre can take. */
export function signWaste(state: GameState, districtId: string, term: WasteTerm): GameState {
  const { state: now, centre } = working(state);
  mustFind(state.districts, districtId, 'District');
  const offer = wasteOffers(now).find((o) => o.districtId === districtId) as WasteOffer;
  if (offer.signed) {
    throw new GameError('ALREADY_OWNED', `${districtId} already has a contract`);
  }
  if (state.reputationBp < WASTE.contract.reputationBp) {
    throw new GameError(
      'TIER_REQUIREMENTS',
      `municipalities want reputation ${WASTE.contract.reputationBp}`,
    );
  }
  if (offer.tonnes === 0) throw new GameError('WASTE_FULL', 'the centre has no capacity left');
  const contract = {
    districtId,
    tonnes: offer.tonnes,
    term,
    feePerDay: wasteContractFee(offer.tonnes, term),
    endsDay: centre.settledDay + term,
  };
  return withCentre(now, { ...centre, contracts: [...centre.contracts, contract] });
}

/** Ends a collection contract now. */
export function endWasteContract(state: GameState, districtId: string): GameState {
  const { state: now, centre } = working(state);
  const contracts = centre.contracts.filter((c) => c.districtId !== districtId);
  if (contracts.length === centre.contracts.length) {
    throw new GameError('NOT_FOUND', `no waste contract in ${districtId}`);
  }
  return withCentre(now, { ...centre, contracts });
}

/** Sells all of a material in the yard at today's price. */
export function sellWaste(state: GameState, material: WasteMaterial): GameState {
  const { state: now, centre } = working(state);
  const stock = centre.stock[material];
  if (stock === 0) throw new GameError('NOTHING_TO_SELL', `no ${material} in the yard`);
  const amount = BigInt(stock) * wastePriceOn(state.seed, material, centre.settledDay);
  return withCentre(withEntries(now, [{ flow: 'waste_income', amount }]), {
    ...centre,
    stock: { ...centre.stock, [material]: 0 },
  });
}

/** Sells a material on its own once its price reaches this share (bp) of the average; null: never. */
export function setWasteTarget(
  state: GameState,
  material: WasteMaterial,
  targetBp: number | null,
): GameState {
  if (targetBp !== null && !isWasteTarget(targetBp)) {
    throw new GameError('INVALID_INPUT', `cannot sell from ${targetBp}`);
  }
  const { state: now, centre } = working(state);
  return withCentre(now, { ...centre, targets: { ...centre.targets, [material]: targetBp } });
}
