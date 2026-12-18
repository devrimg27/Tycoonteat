/** Net worth and the rich list. */
import { BP_ONE, REFERENCE_USD_TRY_KURUS, kurusToUsdCents } from '@tycoon/economy';
import { RICH_LIST_NPCS } from './game.config';
import { unitValue } from './market';
import { receivables } from './selectors';
import type { GameState } from './types';

/** Breakdown of the company's net worth in kuruş. */
export interface NetWorth {
  cash: bigint;
  /** Unpaid sale payments (presales and closings still to be paid). */
  receivables: bigint;
  /** Owned plots without a completed building, at their market asking price. */
  land: bigint;
  /** Construction cost already spent, for the share of units not yet sold or listed. */
  construction: bigint;
  /** Finished units that are unsold or rented, at market value without saturation. */
  units: bigint;
  total: bigint;
}

/**
 * Net worth: cash + receivables + land + work in progress + finished stock. A listed or sold unit
 * is counted only through its payments, never twice.
 */
export function netWorth(state: GameState): NetWorth {
  let land = 0n;
  let construction = 0n;
  let units = 0n;
  for (const plot of Object.values(state.plots)) {
    const completed =
      plot.projectId !== null && state.projects[plot.projectId]?.status === 'completed';
    if (plot.owner === 'player' && !completed) {
      // Under a floor-for-land deal only the company's share of the land is its own.
      land += (plot.askingPrice * BigInt(BP_ONE - plot.landShareBp)) / BigInt(BP_ONE);
    }
  }
  for (const project of Object.values(state.projects)) {
    if (project.status === 'under_construction') {
      const open = project.unitIds.filter((id) => state.units[id]?.status === 'unsold').length;
      construction += (project.cost * BigInt(open)) / BigInt(project.unitIds.length);
    }
  }
  for (const unit of Object.values(state.units)) {
    if (unit.built && (unit.status === 'unsold' || unit.status === 'rented')) {
      units += unitValue(state, unit, false);
    }
  }
  const owed = receivables(state);
  return {
    cash: state.cash,
    receivables: owed,
    land,
    construction,
    units,
    total: state.cash + owed + land + construction + units,
  };
}

/** Net worth in US dollar cents at the reference rate. */
export function netWorthUsdCents(state: GameState): bigint {
  return kurusToUsdCents(netWorth(state).total, REFERENCE_USD_TRY_KURUS);
}

export interface RichListEntry {
  rank: number;
  id: string;
  name: string;
  netWorthUsdCents: bigint;
  isPlayer: boolean;
}

/** The rich list with the player placed by net worth (ties rank the NPC first). */
export function richList(state: GameState): RichListEntry[] {
  const player = {
    id: 'player',
    name: state.company.name,
    netWorthUsdCents: netWorthUsdCents(state),
    isPlayer: true,
  };
  const npcs = RICH_LIST_NPCS.map((npc) => ({ ...npc, isPlayer: false }));
  const insertAt = npcs.findIndex((npc) => npc.netWorthUsdCents < player.netWorthUsdCents);
  const ordered =
    insertAt === -1
      ? [...npcs, player]
      : [...npcs.slice(0, insertAt), player, ...npcs.slice(insertAt)];
  return ordered.map((entry, i) => ({ ...entry, rank: i + 1 }));
}

/** The player's rank on the rich list (1 = richest). */
export function playerRank(state: GameState): number {
  return (richList(state).find((entry) => entry.isPlayer) as RichListEntry).rank;
}
