/**
 * Daily and weekly tasks, seasons and weekend events. Everything here follows the Turkey calendar
 * (see adDay and adWeek), so every company sees the same tasks, the same season and the same event
 * at the same time; nothing depends on a company's own seed.
 */
import {
  ADS,
  BP_ONE,
  COSMETIC_GOLD_PRICES,
  COSMETIC_IDS,
  EVENTS,
  EVENT_KINDS,
  SEASON,
  STAT_KINDS,
  TASKS,
} from './economy.config';
import { applyBp, type Kurus } from './money';
import { createRng, randomInt } from './rng';
import { adDay, adWeek } from './store';
import { assertInt } from './validate';

export type StatKind = (typeof STAT_KINDS)[number];
export type EventKind = (typeof EVENT_KINDS)[number];
export type CosmeticId = (typeof COSMETIC_IDS)[number];
export type CosmeticKind = 'frame' | 'title';
export type SeasonTrack = 'free' | 'premium';

export type SeasonReward =
  | { kind: 'cash'; ads: number }
  | { kind: 'gold'; gold: number }
  | { kind: 'cosmetic'; id: CosmeticId };

export interface EventWindow {
  kind: EventKind;
  /** Calendar week of the event. */
  week: number;
  startMs: number;
  endMs: number;
}

const DAY_MS = 24 * 60 * 60 * 1_000;

export function isStatKind(value: unknown): value is StatKind {
  return typeof value === 'string' && (STAT_KINDS as readonly string[]).includes(value);
}

export function isCosmeticId(value: unknown): value is CosmeticId {
  return typeof value === 'string' && (COSMETIC_IDS as readonly string[]).includes(value);
}

/** Whether a look is an avatar frame or a title. */
export function cosmeticKind(id: CosmeticId): CosmeticKind {
  return id.startsWith('frame_') ? 'frame' : 'title';
}

/** Gold price of a look, or null for one that only seasons give. */
export function cosmeticGoldPrice(id: CosmeticId): number | null {
  return (COSMETIC_GOLD_PRICES as Partial<Record<CosmeticId, number>>)[id] ?? null;
}

/** Real instant at which calendar day `day` starts (Turkey midnight). */
export function dayStartMs(day: number): number {
  assertInt(day, 'day');
  return day * DAY_MS - ADS.utcOffsetMs;
}

/** Real instant at which calendar week `week` starts (Monday, Turkey midnight). */
export function weekStartMs(week: number): number {
  assertInt(week, 'week', 1);
  return dayStartMs(week * 7 - 3);
}

/** Day of the week of `atMs` (0 = Monday … 6 = Sunday). */
export function weekday(atMs: number): number {
  return (adDay(atMs) + 3) % 7;
}

/** `count` distinct entries of `pool`, drawn with a generator seeded by `seed`. */
function draw<T>(pool: readonly T[], count: number, seed: number): T[] {
  const rng = createRng(seed >>> 0);
  const left = [...pool];
  const picked: T[] = [];
  while (picked.length < count) {
    const [one] = left.splice(randomInt(rng, left.length), 1) as [T];
    picked.push(one);
  }
  return picked;
}

/** Counters the tasks of calendar day `day` track. */
export function dailyTaskKinds(day: number): StatKind[] {
  assertInt(day, 'day');
  const pool = Object.keys(TASKS.daily) as StatKind[];
  return draw(pool, TASKS.dailyCount, Math.imul(day, 0x9e3779b1) ^ 0x5eed);
}

/** Counters the tasks of calendar week `week` track. */
export function weeklyTaskKinds(week: number): StatKind[] {
  assertInt(week, 'week');
  const pool = Object.keys(TASKS.weekly) as StatKind[];
  return draw(pool, TASKS.weeklyCount, Math.imul(week, 0x85ebca6b) ^ 0x3eed);
}

/** Target and XP of a daily or weekly task on `stat`. */
export function taskSpec(
  period: 'daily' | 'weekly',
  stat: StatKind,
): { target: number; xp: number } {
  if (period === 'weekly') return TASKS.weekly[stat];
  const spec = (TASKS.daily as Partial<Record<StatKind, { target: number; xp: number }>>)[stat];
  if (spec === undefined) throw new RangeError(`${stat} has no daily task`);
  return spec;
}

/** The event of calendar week `week`. */
export function eventOfWeek(week: number): EventWindow {
  assertInt(week, 'week', 1);
  const startMs = dayStartMs(week * 7 - 3 + EVENTS.startWeekday);
  return {
    kind: EVENT_KINDS[week % EVENT_KINDS.length] as EventKind,
    week,
    startMs,
    endMs: startMs + EVENTS.days * DAY_MS,
  };
}

/** The event running at the real instant `atMs`, or null. */
export function eventAt(atMs: number): EventWindow | null {
  const event = eventOfWeek(adWeek(atMs));
  return atMs >= event.startMs && atMs < event.endMs ? event : null;
}

/** The event running at `atMs`, or else the next one. */
export function currentOrNextEvent(atMs: number): EventWindow {
  const week = adWeek(atMs);
  const event = eventOfWeek(week);
  return atMs < event.endMs ? event : eventOfWeek(week + 1);
}

/** The task of an event: the counter it tracks, its target and XP. */
export function eventTask(kind: EventKind): { stat: StatKind; target: number; xp: number } {
  return TASKS.event[kind];
}

/** Construction cost per m² under an event (İnşaat Fuarı lowers it). */
export function eventBuildCost(costPerM2: Kurus, event: EventKind | null): Kurus {
  return event === 'build_fair' ? costPerM2 + applyBp(costPerM2, EVENTS.buildCostBp) : costPerM2;
}

/** Days to find a tenant under an event (Kiracı Festivali halves them, at least one day). */
export function eventVacancyDays(days: number, event: EventKind | null): number {
  assertInt(days, 'days');
  if (event !== 'tenant_festival') return days;
  return Math.max(1, Math.ceil((days * EVENTS.vacancyShareBp) / BP_ONE));
}

/** Build cost of a big investment under an event (Yatırım Zirvesi lowers it). */
export function eventFacilityCost(cost: Kurus, event: EventKind | null): Kurus {
  return event === 'investment_summit' ? cost + applyBp(cost, EVENTS.facilityCostBp) : cost;
}

/** Cost of a neighbourhood project under an event (Kentsel Dönüşüm lowers it). */
export function eventImprovementCost(cost: Kurus, event: EventKind | null): Kurus {
  return event === 'urban_renewal' ? cost + applyBp(cost, EVENTS.improvementCostBp) : cost;
}

/** Season index of calendar week `week` (0 is the first season; earlier weeks are negative). */
export function seasonOfWeek(week: number): number {
  assertInt(week, 'week');
  return Math.floor((week - SEASON.firstWeek) / SEASON.weeks);
}

/** Season index at the real instant `atMs`. */
export function seasonAt(atMs: number): number {
  return seasonOfWeek(adWeek(atMs));
}

/** First calendar week of season `index`. */
export function seasonFirstWeek(index: number): number {
  assertInt(index, 'index', Number.MIN_SAFE_INTEGER);
  return SEASON.firstWeek + index * SEASON.weeks;
}

/** Real instant at which season `index` ends. */
export function seasonEndMs(index: number): number {
  return weekStartMs(seasonFirstWeek(index + 1));
}

/** Season tiers reached with `xp` (0 to SEASON.tiers). */
export function seasonTier(xp: number): number {
  assertInt(xp, 'xp');
  return Math.min(SEASON.tiers, Math.floor(xp / SEASON.xpPerTier));
}

function rotate<T>(list: readonly T[], index: number): T {
  const n = list.length;
  return list[(((index % n) + n) % n) as number] as T;
}

/** What tier `tier` of season `index` pays on a track. */
export function seasonReward(index: number, tier: number, track: SeasonTrack): SeasonReward {
  assertInt(index, 'index', Number.MIN_SAFE_INTEGER);
  assertInt(tier, 'tier', 1);
  if (tier > SEASON.tiers) throw new RangeError(`tier must be <= ${SEASON.tiers}, got ${tier}`);
  if (track === 'free') {
    if (tier === SEASON.freeFrameTier) {
      return { kind: 'cosmetic', id: rotate(SEASON.seasonFrames, index) };
    }
    if (tier === SEASON.freeTitleTier) {
      return { kind: 'cosmetic', id: rotate(SEASON.seasonTitles, index) };
    }
    if ((SEASON.freeGoldTiers as readonly number[]).includes(tier)) {
      return { kind: 'gold', gold: SEASON.freeGold };
    }
    return { kind: 'cash', ads: SEASON.freeCashAds };
  }
  const frame = (SEASON.premiumFrameTiers as readonly number[]).indexOf(tier);
  if (frame >= 0) {
    return { kind: 'cosmetic', id: rotate(SEASON.seasonFrames, index + 1 + frame) };
  }
  if (tier === SEASON.premiumTitleTier) {
    return { kind: 'cosmetic', id: rotate(SEASON.seasonTitles, index + 1) };
  }
  return { kind: 'gold', gold: SEASON.premiumGold };
}
