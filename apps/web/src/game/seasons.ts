/** View helpers for tasks, the season track and looks (all figures come from the game state). */
import {
  EVENT_KINDS,
  SEASON,
  TASKS,
  adDay,
  adWeek,
  currentOrNextEvent,
  dayStartMs,
  eventTask,
  formatTL,
  seasonEndMs,
  seasonReward,
  seasonTier,
  taskSpec,
  weekStartMs,
  type SeasonReward,
  type SeasonTrack,
  type StatKind,
} from '@tycoon/economy';
import {
  realAt,
  taskProgress,
  type GameState,
  type Task,
  type TaskPeriod,
} from '@tycoon/game-core';
import { formatCount } from './format';
import { tr } from '../i18n/tr';

/** The real instant of the game clock. */
export function realNow(state: GameState): number {
  return realAt(state, state.nowMs);
}

/** Target and XP of a task named in a message (period:stat). */
export function taskOf(detail: string | undefined): {
  period: TaskPeriod;
  stat: StatKind;
  target: number;
  xp: number;
} | null {
  const [period, stat] = (detail ?? '').split(':') as [TaskPeriod, StatKind];
  if (period === 'event') {
    const kind = EVENT_KINDS.find((k) => eventTask(k).stat === stat);
    if (kind === undefined) return null;
    const spec = eventTask(kind);
    return { period, stat, target: spec.target, xp: spec.xp };
  }
  if (period !== 'daily' && period !== 'weekly') return null;
  if (period === 'daily' && !(stat in TASKS.daily)) return null;
  if (!(stat in TASKS.weekly)) return null;
  return { period, stat, ...taskSpec(period, stat) };
}

/** A task's wording ("3 daire sat"). */
export function taskName(stat: StatKind, target: number): string {
  return tr.seasons.task[stat](target);
}

/** What a task pays (cash for a daily one, gold for the others), in words. */
export function taskReward(period: TaskPeriod, cash: bigint | null): string {
  return period === 'daily' && cash !== null
    ? formatTL(cash)
    : tr.seasons.rewardGold(TASKS.weeklyGold);
}

export interface TaskRow {
  period: TaskPeriod;
  index: number;
  task: Task;
  progress: number;
  done: boolean;
}

/** Every task given now, with its progress. */
export function taskRows(state: GameState): TaskRow[] {
  const rows: TaskRow[] = [];
  for (const period of ['daily', 'weekly', 'event'] as const) {
    state.tasks[period].forEach((task, index) => {
      const progress = taskProgress(state, task);
      rows.push({ period, index, task, progress, done: progress >= task.target });
    });
  }
  return rows;
}

/** Tasks reached and not claimed yet. */
export function claimableTasks(state: GameState): number {
  return taskRows(state).filter((r) => r.done && !r.task.claimed).length;
}

/** XP progress inside the current tier. */
export function tierProgress(xp: number): { tier: number; inTier: number; next: number | null } {
  const tier = seasonTier(xp);
  if (tier >= SEASON.tiers) return { tier, inTier: SEASON.xpPerTier, next: null };
  return { tier, inTier: xp - tier * SEASON.xpPerTier, next: SEASON.xpPerTier };
}

/** Real milliseconds until the season ends. */
export function seasonLeftMs(state: GameState): number {
  return Math.max(0, seasonEndMs(state.season.index) - realNow(state));
}

/** Real milliseconds until the daily and weekly tasks renew. */
export function renewLeftMs(state: GameState): { daily: number; weekly: number } {
  const now = realNow(state);
  return {
    daily: dayStartMs(adDay(now) + 1) - now,
    weekly: weekStartMs(adWeek(now) + 1) - now,
  };
}

/** The weekend event running or the next one, and whether it runs now. */
export function eventView(state: GameState) {
  const now = realNow(state);
  const event = currentOrNextEvent(now);
  const live = now >= event.startMs;
  return { ...event, live, leftMs: live ? event.endMs - now : event.startMs - now };
}

/** A season reward in words. */
export function rewardText(reward: SeasonReward): string {
  if (reward.kind === 'cash') return tr.seasons.cashTier(reward.ads);
  if (reward.kind === 'gold') return tr.seasons.rewardGold(reward.gold);
  return tr.seasons.cosmetics[reward.id];
}

/** The tiers of the season on both tracks. */
export function trackTiers(state: GameState) {
  return Array.from({ length: SEASON.tiers }, (_, i) => {
    const tier = i + 1;
    const reward = (track: SeasonTrack) => seasonReward(state.season.index, tier, track);
    return { tier, free: reward('free'), premium: reward('premium') };
  });
}

/** "2 gün 4 sa" / "3 sa 10 dk" / "12 dk": a real duration for countdowns. */
export function formatLeft(ms: number): string {
  const minutes = Math.max(0, Math.ceil(ms / 60_000));
  const days = Math.floor(minutes / 1_440);
  const hours = Math.floor((minutes % 1_440) / 60);
  if (days > 0) return `${formatCount(days)} gün ${hours} sa`;
  if (hours > 0) return `${hours} sa ${minutes % 60} dk`;
  return `${minutes} dk`;
}
