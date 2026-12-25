/**
 * Opening provinces. A company starts in one province; each other province is opened with
 * in-game money (a price that follows the company's profit, plus a reputation level) or bought in
 * the store (one province, or a whole region). Opening lists the province's districts and their
 * market plots.
 */
import {
  createRng,
  provinceUnlockPrice,
  provinceUnlockReputation,
  type ProvinceSize,
  type Region,
} from '@tycoon/economy';
import { GameError } from './errors';
import {
  findProvince,
  provinceDistricts,
  regionProvinces,
  type ProvinceInfo,
} from './geo/provinces';
import { allocateId } from './ids';
import { flowOf, withEntries } from './ledger';
import { isSideGame } from './sideGame';
import { defaultPolicy } from './managers';
import { districtOf, listDistrictPlots, rivalInterestFor } from './newGame';
import { incomeStatement, periodFlows, periodRange } from './statements';
import type { GameState, InboxMessage } from './types';

/**
 * The company's average operating profit per game day over the last twelve months (or since the
 * start, if younger), counting the running month as a whole one.
 */
export function dailyOperatingProfit(state: GameState): bigint {
  return perDay(state, incomeStatement(state, 'last_12').operatingProfit);
}

/**
 * The same average without what was spent on opening provinces: what the company's business earns,
 * whatever it grows into.
 */
export function earningPower(state: GameState): bigint {
  const spent = -flowOf(periodFlows(state, 'last_12'), 'expansion');
  return perDay(state, incomeStatement(state, 'last_12').operatingProfit + spent);
}

/** An amount of the last twelve months as an average per game day of that period. */
function perDay(state: GameState, amount: bigint): bigint {
  const { fromMs, toMs } = periodRange(state, 'last_12');
  return amount / BigInt(Math.floor((toMs - fromMs) / state.msPerGameDay));
}

/** What opening a province in game takes, and whether the company has it. */
export interface ProvinceQuote {
  provinceId: string;
  size: ProvinceSize;
  price: bigint;
  minReputationBp: number;
  reputationOk: boolean;
  cashOk: boolean;
}

/** A province of the country the company works in. */
function provinceOrThrow(state: Pick<GameState, 'country'>, provinceId: unknown): ProvinceInfo {
  const province = findProvince(provinceId);
  if (province === null || province.country !== state.country) {
    throw new GameError('NOT_FOUND', `province ${String(provinceId)} not found`);
  }
  return province;
}

/** Whether the company has opened this province. */
export function hasProvince(state: Pick<GameState, 'provinces'>, provinceId: string): boolean {
  return state.provinces.unlocked.includes(provinceId);
}

/** The in-game price and conditions of opening a province now. */
export function provinceQuote(state: GameState, provinceId: string): ProvinceQuote {
  const province = provinceOrThrow(state, provinceId);
  const price = provinceUnlockPrice(province.size, dailyOperatingProfit(state));
  const minReputationBp = provinceUnlockReputation(province.size);
  return {
    provinceId: province.id,
    size: province.size,
    price,
    minReputationBp,
    reputationOk: state.reputationBp >= minReputationBp,
    cashOk: state.cash >= price,
  };
}

/** Adds a province's districts, market plots and district policies, and an inbox message. */
function addProvince(state: GameState, province: ProvinceInfo, paid: bigint | null): GameState {
  const seeds = provinceDistricts(province.id);
  const rng = createRng(state.rngState);
  const listed = listDistrictPlots(rng, seeds, state.nextId, state.nowMs, undefined, null);
  const plots = { ...state.plots };
  for (const [id, plot] of Object.entries(listed.plots)) {
    plots[id] = {
      ...plot,
      rival: rivalInterestFor(state.seed, id, state.nowMs, state.msPerGameDay, state.country),
    };
  }
  const districts = { ...state.districts };
  const policies = { ...state.policies };
  for (const seed of seeds) {
    districts[seed.id] = districtOf(seed);
    policies[seed.id] = defaultPolicy();
  }
  const opened: GameState = {
    ...state,
    rngState: rng.state(),
    nextId: listed.nextId,
    provinces: { ...state.provinces, unlocked: [...state.provinces.unlocked, province.id] },
    districts,
    plots,
    policies,
  };
  const { state: withId, id } = allocateId(opened, 'm');
  const sent: InboxMessage = {
    id,
    atMs: state.nowMs,
    kind: 'province_opened',
    refId: province.id,
    amount: paid,
    read: false,
  };
  return { ...withId, inbox: [...withId.inbox, sent] };
}

function assertCanOpen(state: GameState, province: ProvinceInfo): void {
  if (state.challenge !== null) {
    throw new GameError('INVALID_INPUT', 'a challenge game stays in its own district');
  }
  if (hasProvince(state, province.id)) {
    throw new GameError('ALREADY_OWNED', `province ${province.id} is already open`);
  }
}

/**
 * Opens a province with in-game money: the company needs the size's reputation and pays the
 * price of the quote (booked as an expansion expense).
 */
export function unlockProvince(state: GameState, provinceId: string): GameState {
  const province = provinceOrThrow(state, provinceId);
  assertCanOpen(state, province);
  const quote = provinceQuote(state, province.id);
  if (!quote.reputationOk) {
    throw new GameError(
      'TIER_REQUIREMENTS',
      `opening ${province.id} needs reputation ${quote.minReputationBp}`,
    );
  }
  if (!quote.cashOk) {
    throw new GameError('INSUFFICIENT_CASH', `opening ${province.id} costs ${quote.price}`);
  }
  const paid = withEntries(state, [{ flow: 'expansion', amount: -quote.price }]);
  return addProvince(paid, province, quote.price);
}

/** Opens a province bought in the store; it must be of the size that was bought. */
export function grantProvince(
  state: GameState,
  size: ProvinceSize,
  provinceId: unknown,
): GameState {
  const province = provinceOrThrow(state, provinceId);
  if (province.size !== size) {
    throw new GameError('INVALID_INPUT', `${province.id} is ${province.size}, not ${size}`);
  }
  assertCanOpen(state, province);
  return addProvince(state, province, null);
}

/** Opens every province of a region bought in the store; at least one must still be closed. */
export function grantRegion(state: GameState, region: Region): GameState {
  if (isSideGame(state)) {
    throw new GameError('INVALID_INPUT', 'regions are opened in the main game only');
  }
  const closed = regionProvinces(region).filter((p) => !hasProvince(state, p.id));
  if (closed.length === 0) {
    throw new GameError('ALREADY_OWNED', `every province of ${region} is already open`);
  }
  let next = state;
  for (const province of closed) next = addProvince(next, province, null);
  return next;
}
