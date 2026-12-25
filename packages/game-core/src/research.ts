/**
 * The Ar-Ge (R&D) tree and the holding reset.
 *
 * Research: one level of one branch at a time, paid in cash when it starts, done after game days
 * (fewer with open Ar-Ge centres; gold can finish it at once). Its effects apply to what is
 * started, quoted or sold from then on.
 *
 * Holding: a company worth the next threshold may start over as a holding. Plots, projects,
 * buildings, units, loans, managers and big investments go; the company starts again with START_CASH
 * in every province it has opened. Kept: provinces, the opened waste business, gold and boosts, looks, the season and tasks,
 * the Ar-Ge tree, milestones and sanctions. Each reset adds a permanent star.
 */
import {
  RESEARCH,
  canResearch,
  createRng,
  goldSpeedUpCost,
  holdingThreshold,
  noResearch,
  researchCost,
  researchDays,
  type ResearchId,
} from '@tycoon/economy';
import { newDesk } from './desk';
import { newRivalry } from './rivalry';
import { noInsurance } from './hazards';
import { START_CASH, START_REPUTATION_BP } from './game.config';
import { GameError } from './errors';
import { provinceDistricts, starterDistrictId } from './geo/provinces';
import { allocateId } from './ids';
import { openLedger, withEntries } from './ledger';
import { defaultPolicy } from './managers';
import { districtOf, listDistrictPlots, rivalInterestFor } from './newGame';
import { isSideGame } from './sideGame';
import { netWorth } from './wealth';
import type {
  ActiveResearch,
  District,
  GameState,
  HoldingState,
  InboxMessage,
  Plot,
  Research,
} from './types';

/** No research done and none running. */
export function noResearchState(): Research {
  return { levels: noResearch(), active: null };
}

/** A company that has never founded a holding. */
export function noHolding(): HoldingState {
  return { stars: 0, foundedAtMs: null };
}

/** Ar-Ge centres open now. */
export function openCentres(state: GameState): number {
  let count = 0;
  for (const f of Object.values(state.facilities)) {
    if (f.kind === 'rnd_center' && f.status === 'open') count += 1;
  }
  return count;
}

export interface ResearchQuote {
  id: ResearchId;
  /** The level it would research (current + 1), or null when the branch is done. */
  level: number | null;
  cost: bigint;
  days: number;
  /** The required branch level is done. */
  unlocked: boolean;
  cashOk: boolean;
}

/** What researching the next level of `id` costs and takes now. */
export function researchQuote(state: GameState, id: ResearchId): ResearchQuote {
  const current = state.research.levels[id];
  if (current >= RESEARCH.maxLevel) {
    return { id, level: null, cost: 0n, days: 0, unlocked: true, cashOk: true };
  }
  const level = current + 1;
  const cost = researchCost(level);
  return {
    id,
    level,
    cost,
    days: researchDays(level, openCentres(state)),
    unlocked: canResearch(state.research.levels, id),
    cashOk: state.cash >= cost,
  };
}

function send(
  state: GameState,
  kind: InboxMessage['kind'],
  atMs: number,
  amount: bigint | null,
  detail: string,
): GameState {
  const { state: next, id } = allocateId(state, 'm');
  const sent: InboxMessage = { id, atMs, kind, refId: null, amount, read: false };
  sent.detail = detail;
  return { ...next, inbox: [...next.inbox, sent] };
}

/** Starts researching the next level of `id`: paid now, done after its game days. */
export function startResearch(state: GameState, id: ResearchId): GameState {
  if (state.challenge !== null) {
    throw new GameError('INVALID_INPUT', 'a challenge game has no Ar-Ge');
  }
  if (state.research.active !== null) {
    throw new GameError('RESEARCH_BUSY', 'another research is running');
  }
  const quote = researchQuote(state, id);
  if (quote.level === null) {
    throw new GameError('ALREADY_OWNED', `${id} is fully researched`);
  }
  if (!quote.unlocked) {
    throw new GameError('TIER_REQUIREMENTS', `${id} needs another branch first`);
  }
  if (!quote.cashOk) {
    throw new GameError('INSUFFICIENT_CASH', `researching ${id} costs ${quote.cost}`);
  }
  const paid = withEntries(state, [{ flow: 'research', amount: -quote.cost }]);
  const active: ActiveResearch = {
    id,
    level: quote.level,
    startedAtMs: state.nowMs,
    finishAtMs: state.nowMs + quote.days * state.msPerGameDay,
    cost: quote.cost,
  };
  return { ...paid, research: { ...paid.research, active } };
}

/** The research running when it is done at its finish time: its level counts from then on. */
export function finishResearch(state: GameState): GameState {
  const active = state.research.active as ActiveResearch;
  const levels = { ...state.research.levels, [active.id]: active.level };
  const done = { ...state, research: { levels, active: null } };
  return send(done, 'research_done', active.finishAtMs, null, `${active.id}:${active.level}`);
}

/** Gold that finishing the running research now costs (one gold per game day left, rounded up). */
export function researchSpeedUpCost(state: GameState): number {
  const active = state.research.active;
  if (active === null || active.finishAtMs <= state.nowMs) {
    throw new GameError('NOT_RESEARCHING', 'no research is running');
  }
  return goldSpeedUpCost(Math.ceil((active.finishAtMs - state.nowMs) / state.msPerGameDay));
}

/** Finishes the running research now for gold. */
export function speedUpResearch(state: GameState): GameState {
  const cost = researchSpeedUpCost(state);
  if (state.premium.gold < cost) {
    throw new GameError('INSUFFICIENT_GOLD', `finishing the research costs ${cost} gold`);
  }
  const active = state.research.active as ActiveResearch;
  const paid: GameState = {
    ...state,
    premium: { ...state.premium, gold: state.premium.gold - cost },
    research: { ...state.research, active: { ...active, finishAtMs: state.nowMs } },
  };
  return finishResearch(paid);
}

export type HoldingBlocker = 'side_game' | 'max_stars' | 'net_worth' | 'holdings' | 'contracts';

export interface HoldingQuote {
  stars: number;
  /** Net worth the next star needs, or null after the last one. */
  threshold: bigint | null;
  /** The company's net worth without its luxury goods. */
  netWorth: bigint;
  /** Why the holding cannot be founded now; empty when it can. */
  blockers: HoldingBlocker[];
}

/** Whether the company may start over as a holding now, and what stops it. */
export function holdingQuote(state: GameState): HoldingQuote {
  const stars = state.holding.stars;
  const threshold = holdingThreshold(stars);
  // Luxury goods stay with the owner through the reset, so they do not count towards it.
  const { total, luxuries } = netWorth(state);
  const worth = total - luxuries;
  const blockers: HoldingBlocker[] = [];
  if (isSideGame(state)) blockers.push('side_game');
  if (threshold === null) blockers.push('max_stars');
  else if (worth < threshold) blockers.push('net_worth');
  // Lots and shares in the shared markets are sold first, so nothing vanishes from them.
  const held = [...Object.values(state.holdings), ...Object.values(state.shares)];
  if (held.some((h) => h.quantity > 0n)) blockers.push('holdings');
  if (Object.values(state.contracts).some((c) => c.status === 'running')) {
    blockers.push('contracts');
  }
  return { stars, threshold, netWorth: worth, blockers };
}

/** Founds the holding: the company starts over and the holding earns a star (see the header). */
export function foundHolding(state: GameState): GameState {
  const quote = holdingQuote(state);
  if (quote.blockers.length > 0) {
    throw new GameError(
      'HOLDING_NOT_READY',
      `cannot found a holding: ${quote.blockers.join(', ')}`,
    );
  }
  const now = state.nowMs;
  const start = state.provinces.start;
  const seeds = state.provinces.unlocked.flatMap((id) => provinceDistricts(id));
  const rng = createRng(state.rngState);
  const listed = listDistrictPlots(
    rng,
    seeds,
    state.nextId,
    now,
    undefined,
    starterDistrictId(start),
  );
  const plots: Record<string, Plot> = {};
  for (const [id, plot] of Object.entries(listed.plots)) {
    plots[id] = { ...plot, rival: rivalInterestFor(state.seed, id, now, state.msPerGameDay) };
  }
  const districts: Record<string, District> = {};
  for (const seed of seeds) districts[seed.id] = districtOf(seed);
  const fresh: GameState = {
    ...state,
    rngState: rng.state(),
    nextId: listed.nextId,
    cash: START_CASH,
    reputationBp: START_REPUTATION_BP,
    districts,
    plots,
    projects: {},
    buildings: {},
    units: {},
    inbox: [],
    loans: [],
    credit: { repaidLoans: 0, latePayments: 0 },
    managers: {},
    candidates: [],
    policies: Object.fromEntries(Object.keys(districts).map((id) => [id, defaultPolicy()])),
    decisions: [],
    contracts: {},
    investmentTier: 1,
    facilities: {},
    // The centre goes; the business stays open (it may have been bought in the store).
    waste: { ...state.waste, centre: null },
    insurance: noInsurance(),
    // The plots are new, so rival companies start afresh in the new market too.
    rivalry: newRivalry(state.seed, now, state.msPerGameDay),
    // The state remembers the record; an offer to the old company lapses.
    stateWork: { ...state.stateWork, offer: null },
    desk: newDesk(state.seed, now, state.msPerGameDay),
    ledger: openLedger(START_CASH),
    holding: { stars: quote.stars + 1, foundedAtMs: now },
  };
  return send(fresh, 'holding_founded', now, quote.netWorth, String(quote.stars + 1));
}
