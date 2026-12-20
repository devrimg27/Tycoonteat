/**
 * View models of the Ar-Ge tree and the holding card, from the game state and packages/economy.
 * They only show what the server will do; starting research and founding the holding are intents.
 */
import {
  HOLDING,
  RESEARCH,
  RESEARCH_IDS,
  centreCutBp,
  researchEffectBp,
  researchRequirement,
  type ResearchId,
} from '@tycoon/economy';
import {
  holdingQuote,
  openCentres,
  researchQuote,
  researchSpeedUpCost,
  type GameState,
  type HoldingQuote,
  type ResearchQuote,
} from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import { formatPercentBp } from './format';

export interface ResearchRow {
  id: ResearchId;
  name: string;
  level: number;
  /** Effect at the current level, or null at level 0. */
  now: string | null;
  /** Effect at the next level, or null when the branch is done. */
  next: string | null;
  quote: ResearchQuote;
  /** Why it cannot start now (locked branch, another research running), or null. */
  blocked: string | null;
  running: boolean;
}

/** A branch's effect text at `level`. */
export function effectText(id: ResearchId, level: number): string {
  return tr.research.branches[id].effect(formatPercentBp(researchEffectBp(id, level)));
}

/** One row per branch of the tree. */
export function researchRows(state: GameState): ResearchRow[] {
  const active = state.research.active;
  return RESEARCH_IDS.map((id) => {
    const level = state.research.levels[id];
    const quote = researchQuote(state, id);
    const need = researchRequirement(id);
    let blocked: string | null = null;
    if (quote.level !== null && !quote.unlocked && need !== null) {
      blocked = tr.research.needs(tr.research.branches[need.id].name, need.level);
    } else if (quote.level !== null && active !== null) {
      blocked = tr.research.busy;
    }
    return {
      id,
      name: tr.research.branches[id].name,
      level,
      now: level === 0 ? null : effectText(id, level),
      next: level >= RESEARCH.maxLevel ? null : effectText(id, level + 1),
      quote,
      blocked,
      running: active?.id === id,
    };
  });
}

/** What the open Ar-Ge centres do to research time. */
export function centresText(state: GameState): string {
  const count = openCentres(state);
  return tr.research.centres(count, formatPercentBp(centreCutBp(count)));
}

export interface ActiveView {
  name: string;
  level: number;
  /** Game ms left (game ms are real ms). */
  leftMs: number;
  /** Share done, 0 to 100. */
  pct: number;
  gold: number;
}

/** The research running now, or null. */
export function activeView(state: GameState): ActiveView | null {
  const active = state.research.active;
  if (active === null || active.finishAtMs <= state.nowMs) return null;
  const total = active.finishAtMs - active.startedAtMs;
  return {
    name: tr.research.branches[active.id].name,
    level: active.level,
    leftMs: active.finishAtMs - state.nowMs,
    pct: Math.floor(((state.nowMs - active.startedAtMs) * 100) / total),
    gold: researchSpeedUpCost(state),
  };
}

export interface HoldingView {
  quote: HoldingQuote;
  /** What the stars give now, or null with no star. */
  bonus: string | null;
  /** Share of the next threshold reached, 0 to 100 (100 after the last star). */
  pct: number;
}

/** The holding card: stars, their bonus, the next threshold and what stops a reset now. */
export function holdingView(state: GameState): HoldingView {
  const quote = holdingQuote(state);
  const stars = quote.stars;
  const bonus =
    stars === 0
      ? null
      : tr.research.holding.bonus(
          formatPercentBp(stars * HOLDING.incomeBpPerStar),
          formatPercentBp(stars * HOLDING.salePriceBpPerStar),
        );
  let pct = 100;
  if (quote.threshold !== null) {
    const worth = quote.netWorth < 0n ? 0n : quote.netWorth;
    pct = worth >= quote.threshold ? 100 : Number((worth * 100n) / quote.threshold);
  }
  return { quote, bonus, pct };
}
