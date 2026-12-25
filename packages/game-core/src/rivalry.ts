/**
 * Rival wars in the company's market.
 *
 * Every rival holding runs a construction company here (an arm). It buys the plots it wants in an
 * open auction, builds and sells on borrowed money and pays interest the whole time; a running
 * interest-rate shock adds to its rate. When its cash cannot cover the interest it goes bankrupt:
 * its unsold plots are auctioned off cheaply and the holding founds a new company some time later.
 *
 * Rivals hold grudges: a rival the company outbid bids higher next time, tries to hire away the
 * company's best managers and targets it in public tenders. Rival moves use their own generator
 * (rivalry.rngState), so they never shift the game's other rolls.
 */
import {
  AUCTIONS,
  POACHING,
  RIVALRY,
  armInterest,
  armRunwayMs,
  auctionMinBid,
  createRng,
  grudgeAfter,
  raiseGrudge,
  rivalById,
  rivalCounterBid,
  rollPoachDelayDays,
  titleDeedFee,
  type Personality,
  HOME_COUNTRY,
  applyBp,
  homeLevelBp,
  rivalCountry,
  rivalsOf,
  type CountryId,
} from '@tycoon/economy';
import { restartSalary } from './accounts';
import { daysToMs } from './clock';
import { GameError, mustFind } from './errors';
import { allocateId } from './ids';
import { withEntries } from './ledger';
import { crisisBp } from './mood';
import type { GameState, Hazards, InboxMessage, PlotAuction, RivalArm, Rivalry } from './types';

/** Mixed into the game seed for the rivals' own generator. */
const RIVALRY_SALT = 0x5a1d_7e93;

/** A rival's personality. */
export function armPersonality(rivalId: string): Personality {
  return rivalById(rivalId).personality;
}

/** What a rival's construction company starts with, at the price level of its country. */
export function armStartCash(rivalId: string): bigint {
  const cash = RIVALRY.startCash[armPersonality(rivalId)];
  return applyBp(cash, homeLevelBp(rivalCountry(rivalId)));
}

/** A fresh construction company of a rival, founded at `atMs`. */
export function newArm(rivalId: string, atMs: number, bankruptcies = 0): RivalArm {
  return {
    rivalId,
    status: 'active',
    cash: armStartCash(rivalId),
    debt: 0n,
    sinceMs: atMs,
    holdings: [],
    grudgeBp: 0,
    grudgeAtMs: atMs,
    refoundAtMs: null,
    bankruptcies,
  };
}

/**
 * A new company's rivals in its country: every rival's construction company, and the first poaching
 * attempt.
 */
export function newRivalry(
  seed: number,
  nowMs: number,
  msPerGameDay: number,
  country: CountryId = HOME_COUNTRY,
): Rivalry {
  const rng = createRng((seed ^ RIVALRY_SALT) >>> 0);
  const first = rollPoachDelayDays(rng, true);
  return {
    rngState: rng.state(),
    arms: Object.fromEntries(rivalsOf(country).map((r) => [r.id, newArm(r.id, nowMs)])),
    poach: null,
    nextPoachAtMs: nowMs + first * msPerGameDay,
  };
}

/** A rival's yearly interest rate at `atMs`: the base plus running rate shocks. */
export function armRateBp(hazards: Hazards, atMs: number): number {
  return RIVALRY.rateBp + crisisBp(hazards, atMs, 'loanRateBp');
}

/** Instants after `fromMs` where the rate changes (a crisis starts or ends), in order. */
function rateChanges(hazards: Hazards, fromMs: number): number[] {
  if (!hazards.active.some((c) => c.loanRateBp !== 0)) return [];
  const out = new Set<number>();
  for (const crisis of hazards.active) {
    if (crisis.loanRateBp === 0) continue;
    if (crisis.startMs > fromMs) out.add(crisis.startMs);
    if (crisis.untilMs > fromMs) out.add(crisis.untilMs);
  }
  return [...out].sort((a, b) => a - b);
}

/** Interest on `debt` from `fromMs` to `toMs`, rate by rate. */
export function armInterestBetween(
  debt: bigint,
  hazards: Hazards,
  fromMs: number,
  toMs: number,
  msPerGameDay: number,
): bigint {
  let total = 0n;
  let at = fromMs;
  for (const change of [...rateChanges(hazards, fromMs).filter((t) => t < toMs), toMs]) {
    total += armInterest(debt, armRateBp(hazards, at), change - at, msPerGameDay);
    at = change;
  }
  return total;
}

/** The company with interest paid up to `atMs` (its cash may go below zero). */
export function settleArm(
  arm: RivalArm,
  hazards: Hazards,
  atMs: number,
  msPerGameDay: number,
): RivalArm {
  if (atMs <= arm.sinceMs) return arm;
  const interest = armInterestBetween(arm.debt, hazards, arm.sinceMs, atMs, msPerGameDay);
  return { ...arm, cash: arm.cash - interest, sinceMs: atMs };
}

/**
 * When an active company's cash runs out on interest, rate by rate from where it stands (null if
 * it pays none). Its cash already below zero: now.
 */
export function armDefaultAtMs(
  arm: RivalArm,
  hazards: Hazards,
  msPerGameDay: number,
): number | null {
  if (arm.status !== 'active' || arm.debt === 0n) return null;
  if (arm.cash < 0n) return arm.sinceMs;
  let cash = arm.cash;
  let at = arm.sinceMs;
  for (const change of rateChanges(hazards, at)) {
    const rate = armRateBp(hazards, at);
    const interest = armInterest(arm.debt, rate, change - at, msPerGameDay);
    if (interest > cash) return at + (armRunwayMs(cash, arm.debt, rate, msPerGameDay) as number);
    cash -= interest;
    at = change;
  }
  const runway = armRunwayMs(cash, arm.debt, armRateBp(hazards, at), msPerGameDay) as number;
  return Math.min(Number.MAX_SAFE_INTEGER, at + runway);
}

/** A rival's grudge against the company at `atMs`. */
export function armGrudge(arm: RivalArm, atMs: number, msPerGameDay: number): number {
  const days = Math.max(0, Math.floor((atMs - arm.grudgeAtMs) / msPerGameDay));
  return grudgeAfter(arm.grudgeBp, days);
}

/** The company with its grudge raised by `bp` at `atMs`. */
export function withGrudge(
  arm: RivalArm,
  atMs: number,
  msPerGameDay: number,
  bp: number,
): RivalArm {
  return {
    ...arm,
    grudgeBp: raiseGrudge(armGrudge(arm, atMs, msPerGameDay), bp),
    grudgeAtMs: atMs,
  };
}

/** What a company is worth: cash, less debt, plus its unsold projects at cost. */
export function armEquity(arm: RivalArm): bigint {
  let projects = 0n;
  for (const h of arm.holdings) projects += h.cost;
  return arm.cash - arm.debt + projects;
}

/** Who leads an auction: the higher bid, the rival on a tie (it bid first); null before any bid. */
export function auctionLeader(auction: PlotAuction): 'player' | 'rival' | null {
  const { rivalBid, playerBid } = auction;
  if (playerBid !== null && (rivalBid === null || playerBid > rivalBid)) return 'player';
  return rivalBid === null ? null : 'rival';
}

/** The leading bid of an auction, null before any bid. */
export function leadingBid(auction: PlotAuction): bigint | null {
  const leader = auctionLeader(auction);
  return leader === null ? null : leader === 'player' ? auction.playerBid : auction.rivalBid;
}

/** The lowest bid the player may place: the opening price, or a step over the leading bid. */
export function minPlayerBid(auction: PlotAuction): bigint {
  const leading = leadingBid(auction);
  return leading === null ? auction.opening : auctionMinBid(leading);
}

/** What winning at `amount` costs the company: the bid plus the buyer's title deed fee. */
export function auctionTotal(amount: bigint, country: CountryId = HOME_COUNTRY): bigint {
  return amount + titleDeedFee(amount, country).buyer;
}

/**
 * The company bids `amount` on a plot in an open auction. A rival bidding answers at once while it
 * still can beat the bid; once the company passes the most it will pay, the rival's grudge rises.
 * A bid in the last game day moves the end to one game day after it.
 */
export function bidPlot(state: GameState, plotId: string, amount: bigint): GameState {
  const plot = mustFind(state.plots, plotId, 'Plot');
  const auction = plot.auction;
  if (plot.owner !== 'market' || auction === null || auction.endsAtMs <= state.nowMs) {
    throw new GameError('NO_AUCTION', `No open auction on ${plotId}`);
  }
  if (amount < minPlayerBid(auction)) {
    throw new GameError('BID_TOO_LOW', `The lowest bid is ${minPlayerBid(auction)}`);
  }
  const total = auctionTotal(amount, state.country);
  if (state.cash < total) {
    throw new GameError('INSUFFICIENT_CASH', `A bid of ${amount} needs ${total}`);
  }
  const extendMs = daysToMs(state, AUCTIONS.extendDays);
  const next: PlotAuction = {
    ...auction,
    playerBid: amount,
    endsAtMs: Math.max(auction.endsAtMs, state.nowMs + extendMs),
  };
  let rivalry = state.rivalry;
  if (auction.rivalId !== null) {
    const arm = rivalry.arms[auction.rivalId] as RivalArm;
    const counter = arm.status === 'active' ? rivalCounterBid(auction.rivalMax, amount) : null;
    if (counter !== null) {
      next.rivalBid = counter;
    } else if (auctionLeader(auction) === 'rival') {
      // The rival led and cannot answer: it lost this one to the company.
      const angry = withGrudge(arm, state.nowMs, state.msPerGameDay, RIVALRY.grudgeOutbidBp);
      rivalry = { ...rivalry, arms: { ...rivalry.arms, [arm.rivalId]: angry } };
    }
  }
  return { ...state, rivalry, plots: { ...state.plots, [plotId]: { ...plot, auction: next } } };
}

/** The rival with the biggest grudge that targets the company in public tenders, if any. */
export function tenderRival(state: GameState): string | null {
  let best: string | null = null;
  let bestGrudge = RIVALRY.targetGrudgeBp - 1;
  for (const r of rivalsOf(state.country)) {
    const arm = state.rivalry.arms[r.id];
    if (arm?.status !== 'active') continue;
    const grudge = armGrudge(arm, state.nowMs, state.msPerGameDay);
    if (grudge > bestGrudge) {
      best = r.id;
      bestGrudge = grudge;
    }
  }
  return best;
}

/** The company's manager a rival is after, if an offer is waiting for an answer. */
function waitingOffer(state: GameState) {
  const offer = state.rivalry.poach;
  if (offer === null || offer.expiresAtMs <= state.nowMs) {
    throw new GameError('NO_POACH', 'No offer to answer');
  }
  return { offer, manager: mustFind(state.managers, offer.managerId, 'Manager') };
}

function message(
  state: GameState,
  kind: InboxMessage['kind'],
  refId: string,
  amount: bigint,
  detail: string,
) {
  const alloc = allocateId(state, 'm');
  const msg: InboxMessage = {
    id: alloc.id,
    atMs: state.nowMs,
    kind,
    refId,
    detail,
    amount,
    read: false,
  };
  return { ...alloc.state, inbox: [...state.inbox, msg] };
}

/**
 * The company matches a rival's offer: the manager stays on the offered salary from now on (the
 * salary so far is paid at the old rate) and the rival's grudge rises.
 */
export function matchPoach(state: GameState): GameState {
  const { offer, manager } = waitingOffer(state);
  const settled = restartSalary(manager, state.nowMs, state.msPerGameDay);
  const arm = state.rivalry.arms[offer.rivalId] as RivalArm;
  const kept = withEntries(state, settled.entries);
  return message(
    {
      ...kept,
      managers: {
        ...state.managers,
        [manager.id]: { ...settled.manager, monthlySalary: offer.salary },
      },
      rivalry: {
        ...state.rivalry,
        poach: null,
        arms: {
          ...state.rivalry.arms,
          [arm.rivalId]: withGrudge(arm, state.nowMs, state.msPerGameDay, RIVALRY.grudgeMatchBp),
        },
      },
    },
    'manager_kept',
    manager.id,
    offer.salary,
    offer.rivalId,
  );
}

/** The company lets the manager go to the rival now (salary paid up to now, no severance). */
export function declinePoach(state: GameState): GameState {
  const { offer, manager } = waitingOffer(state);
  return managerLeaves(state, manager.id, offer.rivalId);
}

/** A manager leaves for a rival at the state's clock: salary is paid up to now. */
export function managerLeaves(state: GameState, managerId: string, rivalId: string): GameState {
  const manager = state.managers[managerId];
  const rivalry = { ...state.rivalry, poach: null };
  if (manager === undefined) return { ...state, rivalry };
  const settled = restartSalary(manager, state.nowMs, state.msPerGameDay);
  const managers = Object.fromEntries(
    Object.entries(state.managers).filter(([id]) => id !== managerId),
  );
  return message(
    { ...withEntries(state, settled.entries), managers, rivalry },
    'manager_poached',
    managerId,
    manager.monthlySalary,
    `${rivalId}:${manager.name}`,
  );
}

/** Whether a manager is worth hiring away. */
export function poachable(level: number): boolean {
  return level >= POACHING.minLevel;
}
