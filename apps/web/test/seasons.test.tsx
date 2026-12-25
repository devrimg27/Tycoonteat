import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SEASON, TASKS, eventOfWeek, formatTL } from '@tycoon/economy';
import {
  addSeasonXp,
  countStat,
  newGame,
  type GameState,
  type InboxMessage,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import {
  claimableTasks,
  eventView,
  formatLeft,
  renewLeftMs,
  rewardText,
  seasonLeftMs,
  taskOf,
  taskReward,
  tierProgress,
} from '../src/game/seasons';
import { productName } from '../src/game/store';
import { tr } from '../src/i18n/tr';
import {
  memorySave,
  memoryServer,
  memoryStorage,
  memoryTokens,
  type MemoryServer,
} from './memoryServer';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

const REAL_DAY = 86_400_000;

function quietFeed(): () => FeedSocket {
  return () => ({ onopen: null, onmessage: null, onclose: null, close: () => undefined });
}

function renderGame(server: MemoryServer) {
  render(
    <GameProvider
      server={server}
      tokens={memoryTokens()}
      localSave={memorySave(null)}
      storage={memoryStorage()}
    >
      <MarketProvider connect={quietFeed()}>
        <App />
      </MarketProvider>
    </GameProvider>,
  );
  return server;
}

async function go(hash: string) {
  await act(async () => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

/** Every daily and weekly task reached, plus 300 XP (two tiers) and gold for a look. */
function busy(s: GameState): GameState {
  let next = s;
  for (const t of [...s.tasks.daily, ...s.tasks.weekly]) next = countStat(next, t.stat, t.target);
  next = addSeasonXp(next, 300);
  return { ...next, premium: { ...next.premium, gold: 150 } };
}

describe('task helpers', () => {
  it('read tasks named in messages', () => {
    expect(taskOf('daily:units_sold')).toEqual({
      period: 'daily',
      stat: 'units_sold',
      ...TASKS.daily.units_sold,
    });
    expect(taskOf('weekly:facilities_started')).toMatchObject({ target: 1, xp: 250 });
    expect(taskOf('event:projects_started')).toMatchObject({ target: 3, xp: 150 });
    expect(taskOf('event:nothing')).toBeNull();
    expect(taskOf('daily:facilities_started')).toBeNull();
    expect(taskOf('weekly:nothing')).toBeNull();
    expect(taskOf('monthly:units_sold')).toBeNull();
    expect(taskOf(undefined)).toBeNull();
    expect(taskReward('daily', 25_000_000n)).toBe(formatTL(25_000_000n));
    expect(taskReward('weekly', null)).toBe(tr.seasons.rewardGold(TASKS.weeklyGold));
  });

  it('count claimable tasks and tier progress', () => {
    const s = newGame({ seed: 1, companyName: 'X' });
    expect(claimableTasks(s)).toBe(0);
    expect(claimableTasks(busy(s))).toBe(6);
    expect(tierProgress(0)).toEqual({ tier: 0, inTier: 0, next: SEASON.xpPerTier });
    expect(tierProgress(SEASON.xpPerTier + 20)).toEqual({
      tier: 1,
      inTier: 20,
      next: SEASON.xpPerTier,
    });
    expect(tierProgress(10 ** 6).next).toBeNull();
  });

  it('time the season, the renewals and the weekend event from the game clock', () => {
    const s = newGame({ seed: 1, companyName: 'X' });
    // A new game starts on Monday 00:00 of the first season.
    expect(seasonLeftMs(s)).toBe(28 * REAL_DAY);
    expect(renewLeftMs(s)).toEqual({ daily: REAL_DAY, weekly: 7 * REAL_DAY });
    const event = eventView(s);
    expect(event).toMatchObject({
      kind: eventOfWeek(SEASON.firstWeek).kind,
      live: false,
      leftMs: 4 * REAL_DAY,
    });
    const friday = { ...s, nowMs: 5 * REAL_DAY };
    expect(eventView(friday)).toMatchObject({ live: true, leftMs: 2 * REAL_DAY });
    expect(formatLeft(2 * REAL_DAY + 3_600_000)).toBe('2 gün 1 sa');
    expect(formatLeft(3_900_000)).toBe('1 sa 5 dk');
    expect(formatLeft(59_000)).toBe('1 dk');
    expect(rewardText({ kind: 'cash', ads: 2 })).toBe('Nakit ×2');
    expect(rewardText({ kind: 'gold', gold: 15 })).toBe('15 altın');
    expect(rewardText({ kind: 'cosmetic', id: 'frame_ruby' })).toBe('Yakut çerçeve');
    expect(productName('season_pass')).toBe('Sezon Kartı');
  });

  it('word the new inbox messages', () => {
    const s = newGame({ seed: 1, companyName: 'X' });
    const msg = (kind: InboxMessage['kind'], detail: string, amount: bigint | null = null) =>
      messageText(s, { id: 'm1', atMs: 0, kind, refId: null, amount, read: false, detail });
    expect(msg('task_done', 'daily:units_sold', 25_000_000n)).toBe(
      tr.messages.taskDone('3 daire sat', formatTL(25_000_000n), 40),
    );
    expect(msg('task_done', 'weekly:units_rented')).toContain('10 altın');
    expect(msg('task_done', 'nope')).toBe(tr.messages.taskDoneShort);
    expect(msg('season_tier', '4')).toBe(tr.messages.seasonTier(4));
    expect(msg('season_pass', '0')).toBe(tr.messages.seasonPass(1));
  });
});

describe('Görevler screen', () => {
  it('lists today’s and this week’s tasks and claims a reached one', async () => {
    const server = renderGame(memoryServer(3, 1_000, busy));
    await go('#/gorevler');
    expect(await screen.findByRole('heading', { name: tr.seasons.title })).toBeTruthy();
    expect(screen.getByText(/Sezon 1 · Bitişe 28 gün/)).toBeTruthy();
    // Six tasks, and the achievements their counters reach.
    const ready = Number(screen.getByTestId('tasks-ready').textContent);
    expect(ready).toBeGreaterThanOrEqual(6);
    const claim = screen.getByTestId('claim-daily-0');
    expect((claim as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(claim);
    await waitFor(() =>
      expect(screen.getByTestId('task-daily-0').textContent).toContain(tr.seasons.claimed),
    );
    expect(server.calls).toContain('act');
    expect(screen.getByTestId('tasks-ready').textContent).toBe(String(ready - 1));
  });

  it('shows the weekend event, the season track and the looks', async () => {
    renderGame(memoryServer(3, 1_000, busy));
    await go('#/gorevler');
    const event = await screen.findByTestId('event-card');
    expect(within(event).getByText(tr.seasons.events.build_fair.name)).toBeTruthy();
    expect(screen.getByTestId('event-status').textContent).toContain('4 gün');
    expect(screen.getByTestId('season-tier').textContent).toBe(tr.seasons.tier(2, SEASON.tiers));
    expect(screen.getByTestId('tier-2').className).toContain('reached');
    expect(screen.getByTestId('tier-3').className).toContain('next');
    expect(screen.getByTestId('pass-buy').getAttribute('href')).toBe('#/magaza');
    // Buy and wear a frame for gold: it rings the avatar in the top bar.
    fireEvent.click(screen.getByTestId('buy-look-frame_bronze'));
    fireEvent.click(await screen.findByTestId('wear-frame_bronze'));
    await waitFor(() =>
      expect(screen.getByTestId('brand-avatar').className).toContain('frame-frame_bronze'),
    );
    fireEvent.click(screen.getByTestId('takeoff-frame_bronze'));
    await waitFor(() =>
      expect(screen.getByTestId('brand-avatar').className).not.toContain('frame-'),
    );
    expect((screen.getByTestId('buy-look-frame_gold') as HTMLButtonElement).disabled).toBe(true);
  });

  it('wears a title in the top bar', async () => {
    renderGame(
      memoryServer(3, 1_000, (s) => ({
        ...s,
        cosmetics: { owned: ['title_tycoon'], frame: null, title: 'title_tycoon' },
      })),
    );
    expect(await screen.findByText(/Emlak Kralı · İtibar/)).toBeTruthy();
  });

  it('says a challenge game has no tasks', async () => {
    renderGame(
      memoryServer(3, 1_000, (s) => ({ ...s, challenge: { week: '2026-W51', endsAtMs: 10 ** 9 } })),
    );
    await go('#/gorevler');
    expect(await screen.findByTestId('tasks-challenge')).toBeTruthy();
  });
});
