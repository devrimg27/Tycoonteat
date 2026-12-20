/**
 * What the screens show of rival construction companies: open auctions on plots, the companies
 * themselves (money, grudge, plots) and a rival's offer to one of the company's managers. All read
 * from game-core state; nothing here changes the game.
 */
import { RIVALRY, RIVALS, type Personality } from '@tycoon/economy';
import {
  armEquity,
  armGrudge,
  auctionLeader,
  auctionTotal,
  leadingBid,
  minPlayerBid,
  settleArm,
  tenderRival,
  type GameState,
  type Plot,
} from '@tycoon/game-core';
import { rivalName } from './plots';

export interface AuctionView {
  kind: 'rival' | 'liquidation';
  rivalName: string;
  leader: 'player' | 'rival' | null;
  /** The leading bid, or the opening price while nobody bid. */
  leading: bigint;
  opening: bigint;
  minBid: bigint;
  /** What winning at the minimum bid costs, title-deed fee included. */
  minTotal: bigint;
  leftMs: number;
  /** Inside the last game day: each bid moves the end a day on. */
  lastDay: boolean;
}

/** The plot's open auction, or null. */
export function auctionView(state: GameState, plot: Plot): AuctionView | null {
  const a = plot.auction;
  if (a === null) return null;
  const minBid = minPlayerBid(a);
  const leftMs = Math.max(0, a.endsAtMs - state.nowMs);
  return {
    kind: a.kind,
    rivalName: a.rivalId === null ? '' : rivalName(a.rivalId),
    leader: auctionLeader(a),
    leading: leadingBid(a) ?? a.opening,
    opening: a.opening,
    minBid,
    minTotal: auctionTotal(minBid),
    leftMs,
    lastDay: leftMs <= state.msPerGameDay,
  };
}

export interface RivalRow {
  id: string;
  name: string;
  personality: Personality;
  status: 'active' | 'bankrupt';
  cash: bigint;
  debt: bigint;
  equity: bigint;
  plots: number;
  grudgeBp: number;
  /** Game days until a bankrupt company is founded again. */
  refoundDays: number | null;
  bankruptcies: number;
  /** It answers the company's tender bids with sharp ones of its own. */
  targets: boolean;
}

/** Every rival's construction company, interest paid up to now, the angriest first. */
export function rivalRows(state: GameState): RivalRow[] {
  const target = tenderRival(state);
  const rows: RivalRow[] = [];
  for (const r of RIVALS) {
    const raw = state.rivalry.arms[r.id];
    if (raw === undefined) continue;
    const arm =
      raw.status === 'active'
        ? settleArm(raw, state.hazards, state.nowMs, state.msPerGameDay)
        : raw;
    rows.push({
      id: r.id,
      name: r.name,
      personality: r.personality,
      status: arm.status,
      cash: arm.cash,
      debt: arm.debt,
      equity: armEquity(arm),
      plots: arm.holdings.length,
      grudgeBp: armGrudge(arm, state.nowMs, state.msPerGameDay),
      refoundDays:
        arm.refoundAtMs === null
          ? null
          : Math.max(0, Math.ceil((arm.refoundAtMs - state.nowMs) / state.msPerGameDay)),
      bankruptcies: arm.bankruptcies,
      targets: target === r.id,
    });
  }
  return rows.sort((a, b) =>
    a.grudgeBp === b.grudgeBp ? (a.equity > b.equity ? -1 : 1) : b.grudgeBp - a.grudgeBp,
  );
}

/** Grudge as a share of the targeting threshold, for a meter (0-100). */
export function grudgePercent(grudgeBp: number): number {
  return Math.min(100, Math.round((grudgeBp * 100) / (RIVALRY.targetGrudgeBp * 2)));
}

export interface PoachView {
  managerName: string;
  rivalName: string;
  salary: bigint;
  current: bigint;
  raiseBp: number;
  daysLeft: number;
}

/** A rival's offer to one of the company's managers waiting for an answer, or null. */
export function poachView(state: GameState): PoachView | null {
  const offer = state.rivalry.poach;
  if (offer === null || state.nowMs >= offer.expiresAtMs) return null;
  const manager = state.managers[offer.managerId];
  if (manager === undefined) return null;
  return {
    managerName: manager.name,
    rivalName: rivalName(offer.rivalId),
    salary: offer.salary,
    current: manager.monthlySalary,
    raiseBp: offer.raiseBp,
    daysLeft: Math.floor((offer.expiresAtMs - state.nowMs) / state.msPerGameDay),
  };
}

/** A whole-lira amount typed by the player, as kuruş, or null. */
export function liraInput(text: string): bigint | null {
  return /^[1-9][0-9]{0,13}$/.test(text) ? BigInt(text) * 100n : null;
}

/** The suggested next bid: the minimum, rounded up to whole lira. */
export function suggestedBid(view: AuctionView): bigint {
  return ((view.minBid + 99n) / 100n) * 100n;
}

/** Not used for money: shown as "%25" in the poach card. */
export function raisePercent(raiseBp: number): string {
  return (raiseBp / 100).toLocaleString('tr-TR', { maximumFractionDigits: 0 });
}
