/**
 * Rival events inside advance(): a rival opening an auction, an auction ending, a rival company
 * selling a building, running out of cash, being founded again, and its attempts to hire away the
 * company's managers. They work on advance()'s working copy (see RivalWorld) and say which events
 * they set going, so advance() can queue them.
 */
import {
  AUCTIONS,
  POACHING,
  armCanBuy,
  armDebtPart,
  armMaxPrice,
  armProjectCost,
  armSaleValue,
  createRng,
  poachSalary,
  randomInt,
  rollAuctionMax,
  rollBuildDays,
  rollLiquidationPrice,
  rollLiquidationRival,
  rollPoachDelayDays,
  rollPoachRaiseBp,
  rollRefoundDays,
  type Rng,
  countryOfPlace,
  rivalsOf,
  type LocalRival,
} from '@tycoon/economy';
import { restartSalary } from './accounts';
import { idNumber } from './ids';
import { cashOf, type Entry } from './ledger';
import { moodAt } from './mood';
import {
  armDefaultAtMs,
  armGrudge,
  armPersonality,
  armRateBp,
  auctionLeader,
  armStartCash,
  auctionTotal,
  newArm,
  poachable,
  settleArm,
} from './rivalry';
import { createSeller } from './sellers';
import type {
  District,
  GameState,
  Hazards,
  InboxMessage,
  Manager,
  Plot,
  PlotAuction,
  RivalArm,
  Rivalry,
} from './types';

export type RivalDueKind =
  'auctionEnd' | 'armSale' | 'armDefault' | 'armRefound' | 'poach' | 'poachEnd';

/** An event a rival move sets going: its kind, when, and the plot or rival it is about. */
export interface RivalDue {
  kind: RivalDueKind;
  atMs: number;
  id: string;
}

/** The parts of advance()'s working copy rival events read and change. */
export interface RivalWorld {
  base: Pick<GameState, 'provinces' | 'country'>;
  districts: Record<string, District>;
  cash: bigint;
  nextId: number;
  msPerGameDay: number;
  plots: Record<string, Plot>;
  managers: Record<string, Manager>;
  rivalry: Rivalry;
  hazards: Hazards;
  inbox: InboxMessage[];
  ledger: { add(atMs: number, entry: Entry): void };
  stats: GameState['stats'];
}

function notify(
  world: RivalWorld,
  atMs: number,
  kind: InboxMessage['kind'],
  refId: string,
  amount: bigint | null,
  detail: string,
): void {
  world.inbox.push({ id: `m${world.nextId}`, atMs, kind, refId, amount, read: false, detail });
  world.nextId += 1;
}

/** Runs `fn` with the rivals' generator and keeps its state. */
function withRng<T>(world: RivalWorld, fn: (rng: Rng) => T): T {
  const rng = createRng(world.rivalry.rngState);
  const out = fn(rng);
  world.rivalry = { ...world.rivalry, rngState: rng.state() };
  return out;
}

function setArm(world: RivalWorld, arm: RivalArm): void {
  world.rivalry = { ...world.rivalry, arms: { ...world.rivalry.arms, [arm.rivalId]: arm } };
}

function armOf(world: RivalWorld, rivalId: string): RivalArm {
  return world.rivalry.arms[rivalId] as RivalArm;
}

/**
 * A company as it stands at `atMs`, interest paid. Only a move that is stored with its new default
 * check may keep it: settling alone moves the check by rounding.
 */
function settledView(world: RivalWorld, rivalId: string, atMs: number): RivalArm {
  return settleArm(armOf(world, rivalId), world.hazards, atMs, world.msPerGameDay);
}

/** The default check of a company, if it pays interest. */
function defaultDue(
  world: Pick<RivalWorld, 'hazards' | 'msPerGameDay'>,
  arm: RivalArm,
): RivalDue[] {
  const at = armDefaultAtMs(arm, world.hazards, world.msPerGameDay);
  return at === null ? [] : [{ kind: 'armDefault', atMs: at, id: arm.rivalId }];
}

/** The most a company bids at `atMs` for a plot opening at `opening` (its grudge included). */
function auctionMax(world: RivalWorld, arm: RivalArm, opening: bigint, atMs: number, rng: Rng) {
  const personality = armPersonality(arm.rivalId);
  const want = rollAuctionMax(rng, personality, opening, armGrudge(arm, atMs, world.msPerGameDay));
  const can = armMaxPrice(arm.cash, arm.debt, armRateBp(world.hazards, atMs), personality);
  return want < can ? want : can;
}

/** Every event of the rivals stored in the state that is due at or before `targetMs`. */
export function rivalryDue(state: GameState, targetMs: number): RivalDue[] {
  const out: RivalDue[] = [];
  for (const plot of Object.values(state.plots)) {
    if (plot.owner === 'market' && plot.auction !== null && plot.auction.endsAtMs <= targetMs) {
      out.push({ kind: 'auctionEnd', atMs: plot.auction.endsAtMs, id: plot.id });
    }
  }
  for (const arm of Object.values(state.rivalry.arms)) {
    for (const h of arm.holdings) {
      if (h.sellAtMs <= targetMs) out.push({ kind: 'armSale', atMs: h.sellAtMs, id: h.plotId });
    }
    for (const due of defaultDue(state, arm)) {
      if (due.atMs <= targetMs) out.push(due);
    }
    if (arm.refoundAtMs !== null && arm.refoundAtMs <= targetMs) {
      out.push({ kind: 'armRefound', atMs: arm.refoundAtMs, id: arm.rivalId });
    }
  }
  const { poach, nextPoachAtMs } = state.rivalry;
  if (nextPoachAtMs <= targetMs) out.push({ kind: 'poach', atMs: nextPoachAtMs, id: 'poach' });
  if (poach !== null && poach.expiresAtMs <= targetMs) {
    out.push({ kind: 'poachEnd', atMs: poach.expiresAtMs, id: 'poach' });
  }
  return out;
}

/**
 * Whether the company hears of rival moves on plots in this district: its start province and
 * districts where it holds a plot. (A company open all over Turkey would hear of every move.)
 */
function watched(world: RivalWorld, districtId: string): boolean {
  if (world.districts[districtId]?.provinceId === world.base.provinces.start) return true;
  for (const p of Object.values(world.plots)) {
    if (p.owner === 'player' && p.districtId === districtId) return true;
  }
  return false;
}

/**
 * A rival's interest in a market plot comes due: if its company is running and can carry the
 * plot, it opens an auction at the asking price; otherwise the interest lapses.
 */
export function rivalBids(world: RivalWorld, plotId: string, atMs: number): RivalDue[] {
  const plot = world.plots[plotId] as Plot;
  const rivalId = (plot.rival as { rivalId: string }).rivalId;
  if (armOf(world, rivalId).status !== 'active') {
    world.plots[plotId] = { ...plot, rival: null };
    return [];
  }
  const arm = settledView(world, rivalId, atMs);
  const opening = plot.askingPrice;
  const max = withRng(world, (rng) => auctionMax(world, arm, opening, atMs, rng));
  if (max < opening) {
    world.plots[plotId] = { ...plot, rival: null };
    return [];
  }
  const auction: PlotAuction = {
    kind: 'rival',
    opening,
    rivalId,
    rivalMax: max,
    rivalBid: opening,
    playerBid: null,
    endsAtMs: atMs + AUCTIONS.days * world.msPerGameDay,
  };
  world.plots[plotId] = { ...plot, auction };
  if (watched(world, plot.districtId))
    notify(world, atMs, 'auction_open', plotId, opening, rivalId);
  return [{ kind: 'auctionEnd', atMs: auction.endsAtMs, id: plotId }];
}

/** A rival company buys a plot at `price`: it starts a project on it, partly on borrowed money. */
function armBuys(world: RivalWorld, arm: RivalArm, plot: Plot, price: bigint, atMs: number) {
  const cost = armProjectCost(price);
  const debtPart = armDebtPart(cost, armPersonality(arm.rivalId));
  const days = withRng(world, rollBuildDays);
  const bought: RivalArm = {
    ...arm,
    cash: arm.cash - (cost - debtPart),
    debt: arm.debt + debtPart,
    holdings: [
      ...arm.holdings,
      { plotId: plot.id, price, cost, debtPart, sellAtMs: atMs + days * world.msPerGameDay },
    ],
  };
  setArm(world, bought);
  world.plots[plot.id] = {
    ...plot,
    owner: 'rival',
    seller: null,
    auction: null,
    rival: { rivalId: arm.rivalId, atMs },
  };
  return [
    { kind: 'armSale' as const, atMs: atMs + days * world.msPerGameDay, id: plot.id },
    ...defaultDue(world, bought),
  ];
}

/**
 * An auction ends. The company wins with the leading bid if it can pay it (bid plus title deed
 * fee); otherwise the rival's bid, if it still can carry it; otherwise the plot stays on the
 * market at its opening price. `relist` is true when a rival won a plot it wanted, so a new plot
 * comes on the market in its place.
 */
export function endAuction(
  world: RivalWorld,
  plotId: string,
  atMs: number,
): { due: RivalDue[]; relist: boolean } {
  const plot = world.plots[plotId] as Plot;
  const auction = plot.auction as PlotAuction;
  if (auctionLeader(auction) === 'player') {
    const price = auction.playerBid as bigint;
    const total = auctionTotal(price, countryOfPlace(plot.districtId));
    if (world.cash >= total) {
      world.cash -= total;
      world.ledger.add(atMs, { flow: 'land', amount: -total, plot: plotId });
      world.plots[plotId] = {
        ...plot,
        owner: 'player',
        seller: null,
        auction: null,
        rival: null,
        landShareBp: 0,
        purchasedAtMs: atMs,
        purchasePrice: total,
      };
      world.stats.plots_bought += 1;
      notify(world, atMs, 'auction_won', plotId, total, auction.rivalId ?? '');
      return { due: [], relist: false };
    }
  }
  if (auction.rivalId !== null && auction.rivalBid !== null) {
    const rivalId = auction.rivalId;
    const price = auction.rivalBid;
    if (armOf(world, rivalId).status === 'active') {
      const arm = settledView(world, rivalId, atMs);
      const rate = armRateBp(world.hazards, atMs);
      if (armCanBuy(arm.cash, arm.debt, rate, armPersonality(rivalId), price)) {
        const due = armBuys(world, arm, plot, price, atMs);
        if (auction.playerBid !== null) {
          notify(world, atMs, 'auction_lost', plotId, price, rivalId);
        } else if (watched(world, plot.districtId)) {
          notify(world, atMs, 'rival_bought', plotId, price, rivalId);
        }
        return { due, relist: auction.kind === 'rival' };
      }
    }
  }
  world.plots[plotId] = { ...plot, auction: null, rival: null, askingPrice: auction.opening };
  return { due: [], relist: false };
}

/** A rival company sells a finished building: it repays the borrowed part and keeps the rest. */
export function armSells(world: RivalWorld, plotId: string, atMs: number): RivalDue[] {
  const plot = world.plots[plotId] as Plot;
  const rivalId = plot.rival?.rivalId;
  const arm = rivalId === undefined ? undefined : world.rivalry.arms[rivalId];
  const holding = arm?.holdings.find((h) => h.plotId === plotId && h.sellAtMs === atMs);
  if (arm === undefined || holding === undefined) return [];
  const paid = settledView(world, arm.rivalId, atMs);
  const mood = moodAt(world.hazards, atMs, world.msPerGameDay);
  const value = armSaleValue(holding.cost, armPersonality(arm.rivalId), mood);
  const sold: RivalArm = {
    ...paid,
    cash: paid.cash + value - holding.debtPart,
    debt: paid.debt - holding.debtPart,
    holdings: paid.holdings.filter((h) => h !== holding),
  };
  setArm(world, sold);
  if (sold.cash < 0n) return goBankrupt(world, sold.rivalId, atMs);
  return defaultDue(world, sold);
}

/** A company's default check: interest has eaten its cash, so it goes bankrupt. */
export function armDefaults(world: RivalWorld, rivalId: string, atMs: number): RivalDue[] {
  // A check queued before the company bought or sold is out of date: only its current one counts.
  const current = armDefaultAtMs(armOf(world, rivalId), world.hazards, world.msPerGameDay);
  if (current !== atMs) return [];
  return goBankrupt(world, rivalId, atMs);
}

/**
 * A company goes bankrupt: its debt is written off, and each plot it has not sold goes to an open
 * auction at a discount, where another rival may bid. The holding founds a new company later.
 */
function goBankrupt(world: RivalWorld, rivalId: string, atMs: number): RivalDue[] {
  const arm = armOf(world, rivalId);
  const refound = withRng(world, rollRefoundDays);
  setArm(world, {
    ...arm,
    status: 'bankrupt',
    cash: 0n,
    debt: 0n,
    sinceMs: atMs,
    holdings: [],
    grudgeBp: 0,
    grudgeAtMs: atMs,
    refoundAtMs: atMs + refound * world.msPerGameDay,
    bankruptcies: arm.bankruptcies + 1,
  });
  const due: RivalDue[] = [
    { kind: 'armRefound', atMs: atMs + refound * world.msPerGameDay, id: rivalId },
  ];
  for (const holding of arm.holdings) {
    due.push(liquidate(world, holding.plotId, holding.price, rivalId, atMs));
  }
  notify(world, atMs, 'rival_bankrupt', rivalId, BigInt(arm.holdings.length), rivalId);
  return due;
}

/** A bankrupt company's plot goes on the market in an open auction at a discount. */
function liquidate(
  world: RivalWorld,
  plotId: string,
  paid: bigint,
  bankruptId: string,
  atMs: number,
): RivalDue {
  const plot = world.plots[plotId] as Plot;
  const country = countryOfPlace(plot.districtId);
  const { opening, seller, bidder } = withRng(world, (rng) => {
    const opening = rollLiquidationPrice(rng, paid);
    const seller = createSeller(rng, opening, country);
    const others = rivalsOf(country).filter(
      (r) => r.id !== bankruptId && world.rivalry.arms[r.id]?.status === 'active',
    );
    const bidder =
      others.length > 0 && rollLiquidationRival(rng)
        ? (others[randomInt(rng, others.length)] as LocalRival).id
        : null;
    return { opening, seller, bidder };
  });
  let rivalId: string | null = null;
  let rivalMax = 0n;
  if (bidder !== null) {
    const arm = settledView(world, bidder, atMs);
    const max = withRng(world, (rng) => auctionMax(world, arm, opening, atMs, rng));
    if (max >= opening) {
      rivalId = bidder;
      rivalMax = max;
    }
  }
  const auction: PlotAuction = {
    kind: 'liquidation',
    opening,
    rivalId,
    rivalMax,
    rivalBid: rivalId === null ? null : opening,
    playerBid: null,
    endsAtMs: atMs + AUCTIONS.days * world.msPerGameDay,
  };
  world.plots[plotId] = {
    ...plot,
    owner: 'market',
    seller,
    askingPrice: opening,
    rival: null,
    auction,
    listedAtMs: atMs,
  };
  return { kind: 'auctionEnd', atMs: auction.endsAtMs, id: plotId };
}

/** A bankrupt rival founds a new construction company. */
export function armRefounds(world: RivalWorld, rivalId: string, atMs: number): void {
  const arm = armOf(world, rivalId);
  setArm(world, newArm(rivalId, atMs, arm.bankruptcies));
  notify(world, atMs, 'rival_refounded', rivalId, armStartCash(rivalId), rivalId);
}

/** Every running company's interest paid up to `atMs` (before the crises it runs under change). */
export function settleArms(world: RivalWorld, atMs: number): void {
  const arms: Record<string, RivalArm> = {};
  for (const [id, arm] of Object.entries(world.rivalry.arms)) {
    arms[id] =
      arm.status === 'active' ? settleArm(arm, world.hazards, atMs, world.msPerGameDay) : arm;
  }
  world.rivalry = { ...world.rivalry, arms };
}

/** Default checks of every running company (after the rates they pay changed). */
export function armsDefaultDue(world: RivalWorld): RivalDue[] {
  return Object.values(world.rivalry.arms).flatMap((arm) => defaultDue(world, arm));
}

/** The manager a rival goes after: the highest level worth hiring away, the oldest id on a tie. */
function poachTarget(managers: Record<string, Manager>): Manager | null {
  let best: Manager | null = null;
  for (const m of Object.values(managers)) {
    if (!poachable(m.level)) continue;
    if (
      best === null ||
      m.level > best.level ||
      (m.level === best.level && idNumber(m.id) < idNumber(best.id))
    ) {
      best = m;
    }
  }
  return best;
}

/** The running rival with the biggest grudge (the first in the roster on a tie). */
function angriestRival(world: RivalWorld, atMs: number): RivalArm | null {
  let best: RivalArm | null = null;
  let grudge = -1;
  for (const r of rivalsOf(world.base.country)) {
    const arm = world.rivalry.arms[r.id];
    if (arm?.status !== 'active') continue;
    const g = armGrudge(arm, atMs, world.msPerGameDay);
    if (g > grudge) {
      best = arm;
      grudge = g;
    }
  }
  return best;
}

/**
 * A rival tries to hire away the company's best manager with a raise; the company has a few game
 * days to match it. The next attempt is planned either way.
 */
export function poachAttempt(world: RivalWorld, atMs: number): RivalDue[] {
  const gap = withRng(world, (rng) => rollPoachDelayDays(rng, false));
  const nextAt = atMs + gap * world.msPerGameDay;
  world.rivalry = { ...world.rivalry, nextPoachAtMs: nextAt };
  const due: RivalDue[] = [{ kind: 'poach', atMs: nextAt, id: 'poach' }];
  const manager = poachTarget(world.managers);
  if (manager === null || world.rivalry.poach !== null) return due;
  const rival = angriestRival(world, atMs);
  if (rival === null) return due;
  const raiseBp = withRng(world, rollPoachRaiseBp);
  const salary = poachSalary(manager.monthlySalary, raiseBp);
  const expiresAtMs = atMs + POACHING.answerDays * world.msPerGameDay;
  world.rivalry = {
    ...world.rivalry,
    poach: { managerId: manager.id, rivalId: rival.rivalId, salary, raiseBp, atMs, expiresAtMs },
  };
  notify(world, atMs, 'poach_offer', manager.id, salary, rival.rivalId);
  return [...due, { kind: 'poachEnd', atMs: expiresAtMs, id: 'poach' }];
}

/** No answer came: the manager leaves for the rival (salary paid up to now, no severance). */
export function poachEnds(world: RivalWorld, atMs: number): void {
  const offer = world.rivalry.poach;
  world.rivalry = { ...world.rivalry, poach: null };
  const manager = offer === null ? undefined : world.managers[offer.managerId];
  if (offer === null || manager === undefined) return;
  const paid = restartSalary(manager, atMs, world.msPerGameDay);
  world.cash += cashOf(paid.entries);
  for (const entry of paid.entries) world.ledger.add(atMs, entry);
  world.managers = Object.fromEntries(
    Object.entries(world.managers).filter(([id]) => id !== manager.id),
  );
  notify(
    world,
    atMs,
    'manager_poached',
    manager.id,
    manager.monthlySalary,
    `${offer.rivalId}:${manager.name}`,
  );
}
