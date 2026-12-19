import { describe, expect, it } from 'vitest';
import {
  SEASON,
  TASKS,
  adCashReward,
  adDay,
  adWeek,
  dailyTaskKinds,
  eventOfWeek,
  weekStartMs,
  weeklyTaskKinds,
  type StatKind,
} from '@tycoon/economy';
import {
  DEFAULT_REAL_OFFSET_MS,
  GameError,
  addSeasonXp,
  advance,
  anchorRealClock,
  applyIntent,
  buyCosmetic,
  buyPlot,
  calendarBoundaries,
  claimTask,
  countStat,
  currentEvent,
  encodeIntent,
  facilityQuote,
  grantProduct,
  grantSeasonPass,
  improvementQuote,
  migrateV12ToV13,
  netWorth,
  newChallengeGame,
  newSeason,
  noTasks,
  parseIntent,
  projectCost,
  refreshCalendar,
  rentQuote,
  rentUnit,
  startImprovement,
  startProject,
  taskProgress,
  wearCosmetic,
  type GameState,
  type Task,
  type TaskPeriod,
} from '../src/index';
import { bigPlot, build, calm, noRivals, plotIn, richGame } from './helpers';

const REAL_DAY = 86_400_000;
const KADIKOY = 'istanbul-kadikoy';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as GameError).code;
  }
  return 'none';
}

function task(state: GameState, stat: StatKind, target: number, xp = 40): Task {
  return { stat, target, xp, base: state.stats[stat], claimed: false };
}

function withTasks(state: GameState, period: TaskPeriod, list: Task[]): GameState {
  return { ...state, tasks: { ...state.tasks, [period]: list } };
}

/** The game with its clock at the real instant `realMs`. */
function atReal(state: GameState, realMs: number): GameState {
  return { ...state, realOffsetMs: realMs - state.nowMs };
}

/** Friday of the `n`-th week of the first season (n = 0..3), at noon. */
function eventDay(n: number): number {
  return eventOfWeek(SEASON.firstWeek + n).startMs + REAL_DAY / 2;
}

const project = (plotId: string) => ({
  plotId,
  mix: { '1+1': 2, '2+1': 0, '3+1': 0, luxury: 0 },
  quality: 'standard' as const,
  subcontractor: 'standard' as const,
  amenities: [],
  targetBuyer: 'family' as const,
  saleMode: 'hold' as const,
});

describe('a new game', () => {
  it('starts on the first season with today’s and this week’s tasks and no counters', () => {
    const s = richGame();
    expect(s.realOffsetMs).toBe(DEFAULT_REAL_OFFSET_MS);
    expect(s.season).toEqual(newSeason(0));
    expect(Object.values(s.stats).every((n) => n === 0)).toBe(true);
    const day = adDay(DEFAULT_REAL_OFFSET_MS);
    expect(s.tasks.day).toBe(day);
    expect(s.tasks.daily.map((t) => t.stat)).toEqual(dailyTaskKinds(day));
    expect(s.tasks.weekly.map((t) => t.stat)).toEqual(weeklyTaskKinds(SEASON.firstWeek));
    // A Monday: no weekend event yet.
    expect(s.tasks.event).toEqual([]);
    expect(currentEvent(s)).toBeNull();
    expect(s.cosmetics).toEqual({ owned: [], frame: null, title: null });
  });

  it('has no tasks, season or event in a challenge game', () => {
    const c = newChallengeGame('2026-W51', 'Yarış');
    expect(c.tasks).toEqual(noTasks());
    expect(refreshCalendar(c)).toBe(c);
    expect(calendarBoundaries(c, c.nowMs + 10 * REAL_DAY)).toEqual([]);
    expect(currentEvent(atReal(c, eventDay(0)))).toBeNull();
    expect(code(() => grantSeasonPass(c))).toBe('INVALID_INPUT');
  });
});

describe('counters', () => {
  it('count plots, projects, lets, facilities and neighbourhood projects', () => {
    let s = noRivals(richGame());
    const plot = plotIn(s, KADIKOY);
    s = buyPlot(s, plot.id);
    expect(s.stats.plots_bought).toBe(1);
    s = startProject(s, project(plot.id));
    expect(s.stats.projects_started).toBe(1);
    s = build(s, 'park');
    expect(s.stats.facilities_started).toBe(1);
    s = startImprovement(s, KADIKOY, 'streets');
    expect(s.stats.improvements_started).toBe(1);
    s = calm(s);
    const p = Object.values(s.projects)[0]!;
    s = advance(s, p.finishAtMs - s.nowMs);
    expect(s.stats.projects_finished).toBe(1);
    s = rentUnit(s, p.unitIds[0]!);
    expect(s.stats.units_rented).toBe(1);
    expect(countStat(s, 'units_sold', 3).stats.units_sold).toBe(3);
  });

  it('count a unit sold when its sale closes', () => {
    let s = noRivals(richGame());
    const plot = plotIn(s, KADIKOY);
    s = calm(startProject(buyPlot(s, plot.id), { ...project(plot.id), saleMode: 'presale' }));
    const unit = Object.values(s.units).find((u) => u.status === 'listed')!;
    s = advance(s, unit.sale!.closesAtMs - s.nowMs);
    expect(s.stats.units_sold).toBeGreaterThan(0);
  });
});

describe('claiming tasks', () => {
  it('pays a daily task in cash and XP once it is reached', () => {
    let s = withTasks(richGame(), 'daily', [task(richGame(), 'plots_bought', 1)]);
    expect(code(() => claimTask(s, 'daily', 0))).toBe('INVALID_INPUT');
    expect(code(() => claimTask(s, 'daily', 3))).toBe('NOT_FOUND');
    s = buyPlot(noRivals(s), plotIn(s, KADIKOY).id);
    expect(taskProgress(s, s.tasks.daily[0]!)).toBe(1);
    const cash = adCashReward(netWorth(s).total);
    const claimed = claimTask(s, 'daily', 0);
    expect(claimed.cash).toBe(s.cash + cash);
    expect(claimed.ledger.total.season_reward).toBe(cash);
    expect(claimed.season.xp).toBe(40);
    expect(claimed.tasks.daily[0]!.claimed).toBe(true);
    expect(claimed.inbox.at(-1)).toMatchObject({ kind: 'task_done', detail: 'daily:plots_bought' });
    expect(code(() => claimTask(claimed, 'daily', 0))).toBe('ALREADY_OWNED');
  });

  it('pays a weekly or event task in gold and XP', () => {
    const base = richGame();
    const s = countStat(
      withTasks(base, 'weekly', [task(base, 'units_sold', 2, 200)]),
      'units_sold',
      5,
    );
    expect(taskProgress(s, s.tasks.weekly[0]!)).toBe(2);
    const claimed = claimTask(s, 'weekly', 0);
    expect(claimed.premium.gold).toBe(TASKS.weeklyGold);
    expect(claimed.season.xp).toBe(200);
    // 200 XP reaches tier 1, which pays two ads' cash on the free track.
    expect(claimed.cash - s.cash).toBe(adCashReward(netWorth(s).total) * 2n);
    const e = countStat(
      withTasks(base, 'event', [task(base, 'units_rented', 1, 150)]),
      'units_rented',
    );
    expect(claimTask(e, 'event', 0).premium.gold).toBe(TASKS.weeklyGold);
  });

  it('is an intent', () => {
    const base = richGame();
    const s = countStat(withTasks(base, 'weekly', [task(base, 'units_sold', 1)]), 'units_sold');
    const intent = parseIntent(
      JSON.parse(encodeIntent({ type: 'claimTask', period: 'weekly', index: 0 })),
    );
    expect(applyIntent(s, intent).season.xp).toBe(40);
    expect(() => parseIntent({ type: 'claimTask', period: 'monthly', index: 0 })).toThrow(
      GameError,
    );
    expect(() => parseIntent({ type: 'claimTask', period: 'daily', index: 10 })).toThrow(GameError);
  });
});

describe('the season track', () => {
  it('pays cash, gold and looks on the free track as tiers are reached', () => {
    const s = richGame();
    const cash = adCashReward(netWorth(s).total);
    const next = addSeasonXp(s, SEASON.xpPerTier * 10);
    expect(next.season.freeTier).toBe(10);
    expect(next.season.premiumTier).toBe(0);
    // Tier 5 gold, tier 10 a frame, eight cash tiers of two ads each.
    expect(next.premium.gold).toBe(SEASON.freeGold);
    expect(next.cosmetics.owned).toEqual(['frame_emerald']);
    expect(next.cash - s.cash).toBe(cash * 2n * 8n);
    expect(next.inbox.at(-1)).toMatchObject({ kind: 'season_tier', detail: '10' });
    // XP that reaches no new tier pays nothing and sends nothing.
    const more = addSeasonXp(next, 10);
    expect(more.inbox).toHaveLength(next.inbox.length);
    expect(more.season.xp).toBe(next.season.xp + 10);
    // The track ends at the last tier.
    expect(addSeasonXp(next, SEASON.xpPerTier * 100).season.freeTier).toBe(SEASON.tiers);
  });

  it('pays the Sezon Kartı track in gold and looks only, back to tier 1 when bought late', () => {
    const s = addSeasonXp(richGame(), SEASON.xpPerTier * 10);
    const passed = grantProduct(s, 'season_pass');
    expect(passed.season.pass).toBe(true);
    expect(passed.season.premiumTier).toBe(10);
    expect(passed.cash).toBe(s.cash);
    expect(passed.premium.gold - s.premium.gold).toBe(SEASON.premiumGold * 9);
    expect(passed.cosmetics.owned).toEqual(['frame_emerald', 'frame_ruby']);
    expect(passed.inbox.at(-1)).toMatchObject({ kind: 'season_pass', detail: '0' });
    expect(code(() => grantSeasonPass(passed))).toBe('ALREADY_OWNED');
    // Later tiers pay both tracks.
    const later = addSeasonXp(passed, SEASON.xpPerTier);
    expect(later.season.premiumTier).toBe(11);
    expect(later.premium.gold - passed.premium.gold).toBe(SEASON.premiumGold);
  });

  it('gives gold instead of a look already owned', () => {
    const s = {
      ...richGame(),
      cosmetics: { owned: ['frame_emerald' as const], frame: null, title: null },
    };
    const next = addSeasonXp(s, SEASON.xpPerTier * 10);
    expect(next.cosmetics.owned).toEqual(['frame_emerald']);
    expect(next.premium.gold).toBe(SEASON.freeGold + SEASON.duplicateGold);
  });
});

describe('the calendar', () => {
  it('finds the first and the last day that start in a window', () => {
    const s = richGame();
    expect(calendarBoundaries(s, REAL_DAY - 1)).toEqual([]);
    expect(calendarBoundaries(s, REAL_DAY)).toEqual([REAL_DAY]);
    expect(calendarBoundaries(s, REAL_DAY * 2 + 5)).toEqual([REAL_DAY, REAL_DAY * 2]);
  });

  it('settles a reached task when its day ends and gives the new day’s tasks', () => {
    const base = richGame();
    const s = countStat(withTasks(base, 'daily', [task(base, 'units_sold', 1)]), 'units_sold');
    const next = advance(s, REAL_DAY);
    expect(next.tasks.day).toBe(s.tasks.day + 1);
    expect(next.tasks.daily.map((t) => t.stat)).toEqual(dailyTaskKinds(s.tasks.day + 1));
    expect(next.tasks.daily.every((t) => t.base === next.stats[t.stat] && !t.claimed)).toBe(true);
    expect(next.season.xp).toBe(40);
    expect(next.inbox.some((m) => m.kind === 'task_done')).toBe(true);
    // The week goes on: its tasks stay.
    expect(next.tasks.weekly).toEqual(s.tasks.weekly);
  });

  it('gives no tasks for the days spent away, only for the last', () => {
    const base = richGame();
    const s = withTasks(base, 'daily', [task(base, 'units_sold', 1)]);
    // Away from Monday to Wednesday noon: Tuesday's tasks are never given.
    const closed = refreshCalendar(advanceRaw(s, REAL_DAY), false);
    expect(closed.tasks.day).toBe(-1);
    expect(closed.tasks.daily).toEqual([]);
    const next = advance(s, REAL_DAY * 2.5);
    expect(next.tasks.day).toBe(s.tasks.day + 2);
    expect(next.season.xp).toBe(0);
  });

  it('closes the week, opens the weekend event and starts a new season', () => {
    const s = richGame();
    const friday = advance(s, 4 * REAL_DAY + 1);
    expect(currentEvent(friday)).toBe(eventOfWeek(SEASON.firstWeek).kind);
    expect(friday.tasks.eventKind).toBe('build_fair');
    expect(friday.tasks.event).toHaveLength(1);
    expect(friday.tasks.event[0]!.stat).toBe('projects_started');
    const monday = advance(friday, 3 * REAL_DAY);
    expect(monday.tasks.eventKind).toBeNull();
    expect(monday.tasks.event).toEqual([]);
    expect(monday.tasks.week).toBe(SEASON.firstWeek + 1);
    const nextSeason = advance(monday, 21 * REAL_DAY);
    expect(nextSeason.season.index).toBe(1);
    expect(adWeek(nextSeason.nowMs + nextSeason.realOffsetMs)).toBe(SEASON.firstWeek + 4);
  });

  it('settles a reached event task when the weekend ends', () => {
    const friday = advance(richGame(), 4 * REAL_DAY + 1);
    const done = countStat(friday, 'projects_started', 3);
    const monday = advance(done, 3 * REAL_DAY);
    expect(monday.premium.gold).toBe(TASKS.weeklyGold);
  });

  it('anchors the game clock to the real clock', () => {
    const s = richGame();
    const later = weekStartMs(SEASON.firstWeek + 5);
    const anchored = anchorRealClock(s, later);
    expect(anchored.realOffsetMs).toBe(later - s.nowMs);
    expect(anchored.season.index).toBe(1);
    expect(anchored.tasks.week).toBe(SEASON.firstWeek + 5);
    expect(anchorRealClock(anchored, later)).toEqual(anchored);
    expect(code(() => anchorRealClock(s, -1))).toBe('INVALID_INPUT');
    expect(code(() => anchorRealClock(s, 1.5))).toBe('INVALID_INPUT');
  });

  it('migrates older saves with no tasks until the clock is anchored', () => {
    expect(migrateV12ToV13({ a: 1 })).toEqual({
      a: 1,
      realOffsetMs: DEFAULT_REAL_OFFSET_MS,
      stats: richGame().stats,
      tasks: noTasks(),
      season: newSeason(0),
      cosmetics: { owned: [], frame: null, title: null },
    });
  });
});

/** advance() without the calendar: only for looking at a state mid-window. */
function advanceRaw(state: GameState, ms: number): GameState {
  return { ...state, nowMs: state.nowMs + ms };
}

describe('weekend events', () => {
  it('lower construction cost during the İnşaat Fuarı', () => {
    const s = noRivals(richGame());
    const plot = bigPlot(s);
    const owned = buyPlot(s, plot.id);
    const fair = atReal(owned, eventDay(0));
    expect(currentEvent(fair)).toBe('build_fair');
    expect(projectCost(fair, project(plot.id))).toBeLessThan(projectCost(owned, project(plot.id)));
  });

  it('halve the tenant search during the Kiracı Festivali', () => {
    let s = noRivals(richGame());
    const plot = plotIn(s, KADIKOY);
    s = calm(startProject(buyPlot(s, plot.id), project(plot.id)));
    s = advance(s, Object.values(s.projects)[0]!.finishAtMs - s.nowMs);
    const unit = Object.values(s.units)[0]!;
    const festival = atReal(s, eventDay(1));
    expect(currentEvent(festival)).toBe('tenant_festival');
    const normal = rentQuote(atReal(s, eventDay(1) - 3 * REAL_DAY), unit, 0).vacancyDays;
    expect(rentQuote(festival, unit, 0).vacancyDays).toBe(Math.ceil(normal / 2));
  });

  it('lower big investment costs during the Yatırım Zirvesi', () => {
    const s = richGame();
    const summit = atReal(s, eventDay(2));
    expect(currentEvent(summit)).toBe('investment_summit');
    expect(facilityQuote(summit, 'park').cost).toBeLessThan(facilityQuote(s, 'park').cost);
  });

  it('lower neighbourhood project costs during the Kentsel Dönüşüm', () => {
    const s = richGame();
    const renewal = atReal(s, eventDay(3));
    expect(currentEvent(renewal)).toBe('urban_renewal');
    const district = s.districts[KADIKOY]!;
    const cost = improvementQuote(district, 'streets', 'urban_renewal');
    expect(cost).toBeLessThan(improvementQuote(district, 'streets'));
    expect(s.cash - startImprovement(renewal, KADIKOY, 'streets').cash).toBe(cost);
  });
});

describe('looks', () => {
  it('are bought for gold and worn', () => {
    const s = { ...richGame(), premium: { ...richGame().premium, gold: 120 } };
    expect(code(() => buyCosmetic(s, 'crown'))).toBe('INVALID_INPUT');
    expect(code(() => buyCosmetic(s, 'frame_emerald'))).toBe('INVALID_INPUT');
    expect(code(() => buyCosmetic(s, 'frame_gold'))).toBe('INSUFFICIENT_GOLD');
    const bought = buyCosmetic(s, 'frame_bronze');
    expect(bought.premium.gold).toBe(20);
    expect(bought.cosmetics.owned).toEqual(['frame_bronze']);
    expect(code(() => buyCosmetic(bought, 'frame_bronze'))).toBe('ALREADY_OWNED');
    expect(code(() => wearCosmetic(bought, 'frame', 'frame_silver'))).toBe('NOT_OWNED');
    expect(code(() => wearCosmetic(bought, 'title', 'frame_bronze'))).toBe('INVALID_INPUT');
    expect(code(() => wearCosmetic(bought, 'frame', 'nope'))).toBe('INVALID_INPUT');
    const worn = wearCosmetic(bought, 'frame', 'frame_bronze');
    expect(worn.cosmetics.frame).toBe('frame_bronze');
    expect(wearCosmetic(worn, 'frame', null).cosmetics.frame).toBeNull();
  });

  it('are intents', () => {
    const s = { ...richGame(), premium: { ...richGame().premium, gold: 500 } };
    const buy = parseIntent({ type: 'buyCosmetic', id: 'title_builder' });
    const bought = applyIntent(s, buy);
    const wear = parseIntent({ type: 'wearCosmetic', kind: 'title', id: 'title_builder' });
    expect(applyIntent(bought, wear).cosmetics.title).toBe('title_builder');
    expect(parseIntent({ type: 'wearCosmetic', kind: 'frame', id: null })).toEqual({
      type: 'wearCosmetic',
      kind: 'frame',
      id: null,
    });
    expect(() => parseIntent({ type: 'buyCosmetic', id: 'crown' })).toThrow(GameError);
    expect(() => parseIntent({ type: 'wearCosmetic', kind: 'hat', id: null })).toThrow(GameError);
  });
});
