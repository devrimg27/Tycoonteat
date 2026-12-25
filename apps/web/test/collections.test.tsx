import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  ACHIEVEMENT_IDS,
  LUXURY_IDS,
  SET_IDS,
  formatTL,
  luxuriesOf,
  luxuryPrice,
} from '@tycoon/economy';
import { newGame, type GameState, type InboxMessage } from '@tycoon/game-core';
import { App } from '../src/App';
import {
  achievementFigure,
  achievementViews,
  bonusView,
  claimableAchievements,
  claimableRewards,
  claimableSets,
  landmarkSets,
  lookSource,
  luxurySets,
} from '../src/game/collections';
import { formatPercentBp } from '../src/game/format';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import { claimableTasks } from '../src/game/seasons';
import { tr } from '../src/i18n/tr';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from './memoryServer';

afterEach(() => {
  cleanup();
  window.location.hash = '';
});

/** Marmara full, one good short of the car set, five projects finished. */
function collector(s: GameState): GameState {
  return {
    ...s,
    cash: 3_000_000_000n,
    stats: { ...s.stats, projects_finished: 25 },
    collections: {
      ...s.collections,
      builds: { ...s.collections.builds, marmara: 17, ege: 4 },
      luxuries: luxuriesOf('cars').slice(0, 2),
    },
    achievements: { ...s.achievements, builder: 1 },
  };
}

const base = () => collector(newGame({ seed: 3, companyName: 'Albüm Yapı' }));

function quietFeed(): () => FeedSocket {
  return () => ({ onopen: null, onmessage: null, onclose: null, close: () => undefined });
}

function renderAt(hash: string) {
  window.location.hash = hash;
  render(
    <GameProvider
      server={memoryServer(3, 1_000, collector)}
      tokens={memoryTokens()}
      localSave={memorySave(null)}
      storage={memoryStorage()}
    >
      <MarketProvider connect={quietFeed()}>
        <App />
      </MarketProvider>
    </GameProvider>,
  );
}

describe('collection views', () => {
  it('show cards earned and what the next one needs', () => {
    const [marmara, ege] = landmarkSets(base());
    expect(marmara).toMatchObject({ have: 5, nextAt: null, ready: true, claimed: false });
    expect(ege).toMatchObject({ have: 2, need: 5, builds: 4, nextAt: 6, ready: false });
    expect(ege!.cards.map((c) => c.earned)).toEqual([true, true, false, false, false]);
  });

  it('show goods owned and affordable', () => {
    const [cars] = luxurySets(base());
    expect(cars!.goods.map((g) => [g.owned, g.affordable])).toEqual([
      [true, true],
      [true, true],
      [false, true],
      [false, false],
    ]);
  });

  it('keep the reward a claimed set gave, and offer more gold past the limit', () => {
    const s = base();
    const sets = [...SET_IDS.slice(1, 7)];
    const full = { ...s, collections: { ...s.collections, sets } };
    const views = landmarkSets(full);
    expect(views[1]!.reward).toEqual({ bonusBp: 100, gold: 20 });
    expect(views[0]!.reward).toEqual({ bonusBp: 0, gold: 40 });
    expect(bonusView(full)).toMatchObject({ total: 500, max: 500 });
    expect(bonusView(s).total).toBe(0);
  });

  it('count rewards that wait, and none in a challenge', () => {
    const s = base();
    expect(claimableSets(s)).toBe(1);
    expect(claimableAchievements(s)).toBe(1);
    expect(claimableRewards(s)).toBe(claimableTasks(s) + 2);
    const challenge = { ...s, challenge: { week: 1, endsAtMs: 1 } } as unknown as GameState;
    expect(claimableSets(challenge) + claimableAchievements(challenge)).toBe(0);
  });

  it('show an achievement’s next tier, or that it is complete', () => {
    const s = base();
    const builder = achievementViews(s)[0]!;
    expect(builder).toMatchObject({ claimed: 1, ready: true, pct: 100, titleOwned: false });
    expect(builder.next).toEqual({ tier: 2, target: 25, gold: 10 });
    const done = { ...s, achievements: { ...s.achievements, builder: 3 } };
    expect(achievementViews(done)[0]).toMatchObject({ next: null, ready: false, pct: 100 });
    expect(achievementFigure('seller', 1_500)).toBe('1.500');
    expect(achievementFigure('wealth', 100)).toBe('₺100 Mn');
    expect(achievementFigure('wealth', 10_000)).toBe('₺10 Mr');
    expect(achievementFigure('wealth', 1_000_000)).toBe('₺1 Tn');
  });

  it('say where a look that is not on sale comes from', () => {
    expect(lookSource('frame_atlas')).toBe(tr.collections.lookFromSet);
    expect(lookSource('frame_collector')).toBe(tr.collections.lookFromSet);
    expect(lookSource('title_mason')).toBe(tr.achievements.lookFromAchievement);
    expect(lookSource('frame_marble')).toBe(tr.seasons.seasonOnly);
  });
});

describe('messages', () => {
  const text = (kind: InboxMessage['kind'], detail: string) =>
    messageText(base(), {
      id: 'x',
      kind,
      atMs: 0,
      refId: null,
      amount: null,
      read: false,
      detail,
    } as InboxMessage);

  it('name the card, the set and the tier', () => {
    expect(text('card_earned', 'galata_tower')).toContain('Galata Kulesi');
    expect(text('set_done', 'marmara:20')).toBe(tr.messages.setDone('Marmara', 20));
    expect(text('set_done', 'yachts:40')).toBe(tr.messages.setDone('Yatlar', 40));
    expect(text('achievement', 'builder:2:10')).toBe(
      tr.messages.achievement('Müteahhit', 'Gümüş', 10),
    );
    expect(text('achievement', '')).toContain('Başarım');
  });
});

describe('Görevler tabs', () => {
  it('claim a full set and buy a luxury good after a second tap', async () => {
    renderAt('#/gorevler/koleksiyon');
    const claim = await screen.findByTestId('claim-set-marmara');
    expect(document.querySelectorAll('.collection-art')).toHaveLength(35 + LUXURY_IDS.length);
    fireEvent.click(claim);
    await waitFor(() =>
      expect(screen.getByTestId('collection-total').textContent).toContain(formatPercentBp(100)),
    );
    expect(screen.queryByTestId('claim-set-marmara')).toBeNull();
    const buy = screen.getByTestId('buy-car_limousine');
    expect(buy.textContent).toBe(formatTL(luxuryPrice('car_limousine')));
    fireEvent.click(buy);
    expect(buy.textContent).toBe(tr.collections.confirm);
    fireEvent.click(buy);
    const good = screen.getByTestId('luxury-car_limousine');
    await waitFor(() => expect(good.textContent).toContain(tr.collections.yours));
    expect((screen.getByTestId('buy-car_racer') as HTMLButtonElement).disabled).toBe(true);
  });

  it('claim a tier and wear the title it gives', async () => {
    renderAt('#/gorevler/basarimlar');
    const card = await screen.findByTestId('ach-builder');
    expect(document.querySelectorAll('.achievement')).toHaveLength(ACHIEVEMENT_IDS.length);
    fireEvent.click(within(card).getByTestId('claim-ach-builder'));
    fireEvent.click(await within(card).findByTestId('title-builder'));
    await waitFor(() =>
      expect(document.querySelector('.brand-sub')!.textContent).toContain('Temel Atan'),
    );
    fireEvent.click(within(card).getByTestId('title-builder'));
    await waitFor(() =>
      expect(document.querySelector('.brand-sub')!.textContent).not.toContain('Temel Atan'),
    );
  });
});
