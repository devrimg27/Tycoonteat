/**
 * Daily, weekly and weekend-event tasks, the season track and looks.
 *
 * Tasks follow the Turkey calendar, read from the game clock plus `realOffsetMs` (the server sets
 * it on every request). A task tracks one company counter (see `stats`): its progress is the
 * counter now minus the counter when it was given. When its day, week or event ends, a task that
 * was reached but not claimed is paid anyway. Days spent away give no tasks: advance() closes the
 * old ones at the first calendar boundary and opens new ones only at the last.
 *
 * Claimed tasks give season XP. Every tier reached pays its free-track reward, and with the Sezon
 * Kartı its premium-track reward too (gold and looks only, never cash). Challenge games have no
 * tasks, seasons or events.
 */
import {
  SEASON,
  STAT_KINDS,
  TASKS,
  adCashReward,
  adDay,
  adWeek,
  cosmeticGoldPrice,
  cosmeticKind,
  dailyTaskKinds,
  dayStartMs,
  eventAt,
  eventTask,
  isCosmeticId,
  seasonAt,
  seasonReward,
  seasonTier,
  taskSpec,
  weekStartMs,
  weeklyTaskKinds,
  type CosmeticId,
  type CosmeticKind,
  type EventKind,
  type SeasonTrack,
  type StatKind,
} from '@tycoon/economy';
import { GameError } from './errors';
import { allocateId } from './ids';
import { isSideGame } from './sideGame';
import { withEntries } from './ledger';
import { netWorth } from './wealth';
import type {
  Cosmetics,
  GameState,
  InboxMessage,
  SeasonState,
  Task,
  TaskPeriod,
  Tasks,
} from './types';

/** Real time of game time 0 until the server anchors the clock: the start of the first season. */
export const DEFAULT_REAL_OFFSET_MS = weekStartMs(SEASON.firstWeek);

export function zeroStats(): Record<StatKind, number> {
  return Object.fromEntries(STAT_KINDS.map((kind) => [kind, 0])) as Record<StatKind, number>;
}

/** No tasks given. */
export function noTasks(): Tasks {
  return { day: -1, daily: [], week: -1, weekly: [], eventWeek: -1, eventKind: null, event: [] };
}

export function newSeason(index: number): SeasonState {
  return { index, xp: 0, freeTier: 0, premiumTier: 0, pass: false };
}

export function noCosmetics(): Cosmetics {
  return { owned: [], frame: null, title: null };
}

/** The real instant of game time `atMs`. */
export function realAt(state: Pick<GameState, 'realOffsetMs'>, atMs: number): number {
  return atMs + state.realOffsetMs;
}

/** The weekend event running now, or null (always null in a side game). */
export function currentEvent(state: GameState): EventKind | null {
  if (isSideGame(state)) return null;
  return eventAt(realAt(state, state.nowMs))?.kind ?? null;
}

/** Adds `n` to a counter. */
export function countStat(state: GameState, stat: StatKind, n = 1): GameState {
  return { ...state, stats: { ...state.stats, [stat]: state.stats[stat] + n } };
}

/** Progress of a task, at most its target. */
export function taskProgress(state: Pick<GameState, 'stats'>, task: Task): number {
  return Math.min(task.target, state.stats[task.stat] - task.base);
}

function given(state: GameState, stat: StatKind, target: number, xp: number): Task {
  return { stat, target, xp, base: state.stats[stat], claimed: false };
}

function message(
  state: GameState,
  kind: InboxMessage['kind'],
  amount: bigint | null,
  detail: string,
): GameState {
  const { state: next, id } = allocateId(state, 'm');
  const sent: InboxMessage = {
    id,
    atMs: state.nowMs,
    kind,
    refId: null,
    amount,
    read: false,
    detail,
  };
  return { ...next, inbox: [...next.inbox, sent] };
}

function addGold(state: GameState, gold: number): GameState {
  return { ...state, premium: { ...state.premium, gold: state.premium.gold + gold } };
}

/**
 * One rewarded ad's cash for the company, priced once per action: net worth walks every unit, and
 * one settlement can pay several tasks and tiers.
 */
export type AdCash = () => bigint;

export function adCashOf(state: GameState): AdCash {
  let cash: bigint | null = null;
  return () => (cash ??= adCashReward(netWorth(state).total));
}

function payTier(state: GameState, tier: number, track: SeasonTrack, adCash: AdCash): GameState {
  const reward = seasonReward(state.season.index, tier, track);
  if (reward.kind === 'cash') {
    const cash = adCash() * BigInt(reward.ads);
    return withEntries(state, [{ flow: 'season_reward', amount: cash }]);
  }
  if (reward.kind === 'gold') return addGold(state, reward.gold);
  if (state.cosmetics.owned.includes(reward.id)) return addGold(state, SEASON.duplicateGold);
  return {
    ...state,
    cosmetics: { ...state.cosmetics, owned: [...state.cosmetics.owned, reward.id] },
  };
}

/** Pays every tier reached and not yet paid, on the free track and, with the pass, the premium one. */
function payTiers(state: GameState, adCash: AdCash = adCashOf(state)): GameState {
  const reached = seasonTier(state.season.xp);
  let next = state;
  for (let tier = state.season.freeTier + 1; tier <= reached; tier++) {
    next = payTier(next, tier, 'free', adCash);
  }
  if (state.season.pass) {
    for (let tier = state.season.premiumTier + 1; tier <= reached; tier++) {
      next = payTier(next, tier, 'premium', adCash);
    }
  }
  const season = {
    ...next.season,
    freeTier: reached,
    premiumTier: state.season.pass ? reached : state.season.premiumTier,
  };
  next = { ...next, season };
  return reached > state.season.freeTier
    ? message(next, 'season_tier', null, String(reached))
    : next;
}

/** Adds season XP and pays the tiers it reaches. */
export function addSeasonXp(
  state: GameState,
  xp: number,
  adCash: AdCash = adCashOf(state),
): GameState {
  return payTiers({ ...state, season: { ...state.season, xp: state.season.xp + xp } }, adCash);
}

function tasksOf(tasks: Tasks, period: TaskPeriod): Task[] {
  return period === 'daily' ? tasks.daily : period === 'weekly' ? tasks.weekly : tasks.event;
}

function withTasks(state: GameState, period: TaskPeriod, list: Task[]): GameState {
  return { ...state, tasks: { ...state.tasks, [period]: list } };
}

/** Pays a reached task: cash for a daily one, gold for a weekly or event one, XP for all. */
function payTask(state: GameState, period: TaskPeriod, index: number, adCash: AdCash): GameState {
  const list = tasksOf(state.tasks, period);
  const task = list[index] as Task;
  const marked = withTasks(
    state,
    period,
    list.map((t, i) => (i === index ? { ...t, claimed: true } : t)),
  );
  let paid: GameState;
  let cash: bigint | null = null;
  if (period === 'daily') {
    cash = adCash();
    paid = withEntries(marked, [{ flow: 'season_reward', amount: cash }]);
  } else {
    paid = addGold(marked, TASKS.weeklyGold);
  }
  return addSeasonXp(message(paid, 'task_done', cash, `${period}:${task.stat}`), task.xp, adCash);
}

/** Claims a reached task of today, this week or this weekend's event. */
export function claimTask(state: GameState, period: TaskPeriod, index: number): GameState {
  const task = tasksOf(state.tasks, period)[index];
  if (task === undefined) throw new GameError('NOT_FOUND', `no ${period} task ${index}`);
  if (task.claimed) throw new GameError('ALREADY_OWNED', `${period} task ${index} was claimed`);
  if (taskProgress(state, task) < task.target) {
    throw new GameError('INVALID_INPUT', `${period} task ${index} is not done yet`);
  }
  return payTask(state, period, index, adCashOf(state));
}

/** Pays every reached, unclaimed task of a period that is ending. */
function settle(state: GameState, period: TaskPeriod, adCash: AdCash): GameState {
  let next = state;
  tasksOf(state.tasks, period).forEach((task, index) => {
    if (!task.claimed && taskProgress(next, task) >= task.target) {
      next = payTask(next, period, index, adCash);
    }
  });
  return withTasks(next, period, []);
}

/**
 * Brings tasks, the season and the event task up to the calendar at the game clock: periods that
 * ended are settled and closed; with `open`, the current ones are given.
 */
export function refreshCalendar(
  state: GameState,
  open = true,
  adCash: AdCash = adCashOf(state),
): GameState {
  if (isSideGame(state)) return state;
  const real = realAt(state, state.nowMs);
  const day = adDay(real);
  const week = adWeek(real);
  const event = eventAt(real);
  let next = state;
  if (next.tasks.day !== -1 && next.tasks.day !== day) {
    next = settle(next, 'daily', adCash);
    next = { ...next, tasks: { ...next.tasks, day: -1 } };
  }
  if (next.tasks.week !== -1 && next.tasks.week !== week) {
    next = settle(next, 'weekly', adCash);
    next = { ...next, tasks: { ...next.tasks, week: -1 } };
  }
  if (next.tasks.eventWeek !== -1 && next.tasks.eventWeek !== (event?.week ?? -1)) {
    next = settle(next, 'event', adCash);
    next = { ...next, tasks: { ...next.tasks, eventWeek: -1, eventKind: null } };
  }
  const season = seasonAt(real);
  if (next.season.index !== season) next = { ...next, season: newSeason(season) };
  if (!open) return next;
  if (next.tasks.day === -1) {
    const daily = dailyTaskKinds(day).map((stat) => {
      const spec = taskSpec('daily', stat);
      return given(next, stat, spec.target, spec.xp);
    });
    next = { ...next, tasks: { ...next.tasks, day, daily } };
  }
  if (next.tasks.week === -1) {
    const weekly = weeklyTaskKinds(week).map((stat) => {
      const spec = taskSpec('weekly', stat);
      return given(next, stat, spec.target, spec.xp);
    });
    next = { ...next, tasks: { ...next.tasks, week, weekly } };
  }
  if (event !== null && next.tasks.eventWeek === -1) {
    const spec = eventTask(event.kind);
    const tasks = {
      ...next.tasks,
      eventWeek: event.week,
      eventKind: event.kind,
      event: [given(next, spec.stat, spec.target, spec.xp)],
    };
    next = { ...next, tasks };
  }
  return next;
}

/** Ties the game clock to the real instant `realMs` and brings the calendar up to it. */
export function anchorRealClock(state: GameState, realMs: number): GameState {
  if (!Number.isSafeInteger(realMs) || realMs < 0) {
    throw new GameError('INVALID_INPUT', `realMs must be a non-negative safe integer`);
  }
  return refreshCalendar({ ...state, realOffsetMs: realMs - state.nowMs });
}

/**
 * Game times of the calendar days that start after the clock and by `targetMs`: none, the first
 * and, when it differs, the last.
 */
export function calendarBoundaries(state: GameState, targetMs: number): number[] {
  if (isSideGame(state)) return [];
  const firstDay = adDay(realAt(state, state.nowMs)) + 1;
  const first = dayStartMs(firstDay) - state.realOffsetMs;
  if (first > targetMs) return [];
  const last = dayStartMs(adDay(realAt(state, targetMs))) - state.realOffsetMs;
  return last === first ? [first] : [first, last];
}

/** Buys the Sezon Kartı of the running season and pays the premium tiers already reached. */
export function grantSeasonPass(state: GameState): GameState {
  if (isSideGame(state)) {
    throw new GameError('INVALID_INPUT', 'only the main game has seasons');
  }
  if (state.season.pass) throw new GameError('ALREADY_OWNED', 'the season pass is owned');
  const passed = payTiers({ ...state, season: { ...state.season, pass: true } });
  return message(passed, 'season_pass', null, String(state.season.index));
}

/** Buys a look on sale for gold. */
export function buyCosmetic(state: GameState, id: unknown): GameState {
  if (!isCosmeticId(id)) throw new GameError('INVALID_INPUT', `unknown look ${String(id)}`);
  const price = cosmeticGoldPrice(id);
  if (price === null) throw new GameError('INVALID_INPUT', `${id} is not on sale`);
  if (state.cosmetics.owned.includes(id)) throw new GameError('ALREADY_OWNED', `${id} is owned`);
  if (state.premium.gold < price) {
    throw new GameError('INSUFFICIENT_GOLD', `${id} costs ${price} gold`);
  }
  const bought = addGold(state, -price);
  return { ...bought, cosmetics: { ...bought.cosmetics, owned: [...bought.cosmetics.owned, id] } };
}

/** Wears an owned frame or title, or takes it off (null). */
export function wearCosmetic(state: GameState, kind: CosmeticKind, id: unknown): GameState {
  if (id !== null) {
    if (!isCosmeticId(id) || cosmeticKind(id) !== kind) {
      throw new GameError('INVALID_INPUT', `${String(id)} is not a ${kind}`);
    }
    if (!state.cosmetics.owned.includes(id)) {
      throw new GameError('NOT_OWNED', `${id} is not owned`);
    }
  }
  return { ...state, cosmetics: { ...state.cosmetics, [kind]: id as CosmeticId | null } };
}
