import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ADS, GOLD } from '@tycoon/economy';
import {
  buyPlot,
  grantProduct,
  newGame,
  startProject,
  type GameState,
  type InboxMessage,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import { boostTiers, productName, runningBoosts } from '../src/game/store';
import { BridgeProvider } from '../src/native/BridgeContext';
import { webBridge, type NativeBridge, type Storefront } from '../src/native/bridge';
import type { LastSeenStore } from '../src/native/lastSeen';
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

const quietFeed = (): FeedSocket => ({
  onopen: null,
  onmessage: null,
  onclose: null,
  close: () => undefined,
});

const lastSeen: LastSeenStore = {
  load: async () => null,
  save: async () => undefined,
  clear: async () => undefined,
};

/** A store whose purchase sheet answers with `token` (null: the player cancels). */
function fakeStore(over: Partial<Storefront> = {}): Storefront {
  return {
    platform: 'android',
    prices: async () => ({ gold_80: '€4,99' }),
    buy: async (productId) => ({ platform: 'android', productId, token: `tok-${productId}` }),
    pending: async () => [],
    rewardedAd: async () => true,
    ...over,
  };
}

function renderStore(server: MemoryServer, store: Storefront | null) {
  const bridge: NativeBridge = { ...webBridge(), native: store !== null, store };
  window.location.hash = '#/magaza';
  render(
    <BridgeProvider bridge={bridge} lastSeen={lastSeen}>
      <GameProvider
        server={server}
        tokens={memoryTokens()}
        localSave={memorySave(null)}
        storage={memoryStorage()}
      >
        <MarketProvider connect={quietFeed}>
          <App />
        </MarketProvider>
      </GameProvider>
    </BridgeProvider>,
  );
}

describe('Mağaza', () => {
  it('shows prices but sells nothing in a browser', async () => {
    renderStore(memoryServer(), null);
    expect((await screen.findByTestId('store-off')).textContent).toContain(tr.store.mobileOnly);
    const patron = screen.getByTestId('boost-patron');
    expect(within(patron).getByTestId('buy-boost_patron_15').textContent).toContain('15 dk');
    expect(within(patron).getByTestId('buy-boost_patron_perm').textContent).toContain('Kalıcı');
    expect(
      (within(patron).getByTestId('buy-boost_patron_perm') as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByTestId('watch-cash') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('store-gold').textContent).toContain('0 Altın');
    expect(screen.getByText(tr.store.fair)).toBeTruthy();
  });

  it('opens a bought country, then a bought province there from inside it', async () => {
    const tokens = new Map([
      ['tok-country', 'country'],
      ['tok-province_large', 'province_large'],
    ]);
    const server = memoryServer(3, 1_000, (s) => s, tokens);
    renderStore(server, fakeStore());
    const pack = await screen.findByTestId('pack-country');
    fireEvent.change(within(pack).getByRole('combobox'), { target: { value: 'fr' } });
    const buy = within(pack).getByTestId('buy-country') as HTMLButtonElement;
    await waitFor(() => expect(buy.disabled).toBe(false));
    fireEvent.click(buy);
    await screen.findByText('Ülke paketi hesabına geçti.');
    const game = server.games.get('a1')!;
    expect(Object.keys(game.state.abroad)).toEqual(['fr']);

    act(() => {
      window.location.hash = '#/dunya';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    fireEvent.click(await screen.findByTestId('pick-fr'));
    fireEvent.click(screen.getByTestId('go-country'));
    await screen.findByTestId('country-banner');
    act(() => {
      window.location.hash = '#/magaza';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const large = (await screen.findByTestId('buy-province_large')) as HTMLButtonElement;
    await waitFor(() => expect(large.disabled).toBe(false));
    fireEvent.click(large);
    await screen.findByText(/hesabına geçti/);
    expect(game.abroad!.fr!.state.provinces.unlocked).toHaveLength(2);
    expect(game.state.provinces.unlocked).toEqual(['istanbul']);
  });

  it('says so when the server has no store', async () => {
    renderStore(memoryServer(), fakeStore());
    expect((await screen.findByTestId('store-off')).textContent).toContain(tr.store.storeOff);
  });

  it('buys through the store and shows what the server granted', async () => {
    const server = memoryServer(3, 1_000, (s) => s, new Map([['tok-gold_80', 'gold_80']]));
    renderStore(server, fakeStore());
    const button = await screen.findByTestId('buy-gold_80');
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    // The store's own (localized) price replaces the catalogue price.
    await waitFor(() => expect(button.textContent).toContain('€4,99'));
    expect(button.textContent).toContain('€4,99');
    await act(async () => fireEvent.click(button));
    await waitFor(() => expect(screen.getByTestId('store-gold').textContent).toContain('80 Altın'));
    expect(screen.getByTestId('gold').textContent).toContain('80');
    expect(screen.getByText(tr.store.bought(tr.store.pack(80)))).toBeTruthy();
    // A token the store does not vouch for is refused by the server.
    await act(async () => fireEvent.click(screen.getByTestId('buy-gold_450')));
    expect(await screen.findByText(tr.errors.PURCHASE_INVALID)).toBeTruthy();
  });

  it('does nothing when the player cancels, and says so when the store fails', async () => {
    const server = memoryServer(3, 1_000, (s) => s, new Map());
    let fail = false;
    renderStore(
      server,
      fakeStore({
        buy: async () => {
          if (fail) throw new Error('billing unavailable');
          return null;
        },
      }),
    );
    const button = await screen.findByTestId('buy-starter_pack');
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false));
    await act(async () => fireEvent.click(button));
    expect(server.calls).not.toContain('redeem');
    fail = true;
    await act(async () => fireEvent.click(button));
    expect(await screen.findByText(tr.errors.STORE_FAILED)).toBeTruthy();
  });

  it('sends purchases the store still holds again on open', async () => {
    const server = memoryServer(3, 1_000, (s) => s, new Map([['left', 'gold_450']]));
    renderStore(
      server,
      fakeStore({
        pending: async () => [{ platform: 'android', productId: 'gold_450', token: 'left' }],
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('store-gold').textContent).toContain('450 Altın'),
    );
  });

  it('shows running boosts, owned boosts and the ad allowances', async () => {
    const server = memoryServer(3, 1_000, (s) =>
      grantProduct(grantProduct(s, 'boost_patron_perm'), 'boost_sales_30'),
    );
    renderStore(server, fakeStore());
    const active = await screen.findByTestId('active-boosts');
    expect(within(active).getByText(tr.store.forever)).toBeTruthy();
    expect(within(active).getByText(/30 dk kaldı/)).toBeTruthy();
    expect(within(screen.getByTestId('boost-patron')).getByText(tr.store.owned)).toBeTruthy();
    expect(screen.getByTestId('cash-ads-left').textContent).toContain(
      tr.store.cashAdsLeft(ADS.cashPerDay, ADS.cashPerDay),
    );
    // Patron for good: no Patron ads to watch.
    expect(screen.getByText(tr.store.patronAdForever)).toBeTruthy();
    expect((screen.getByTestId('watch-patron') as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows an ad and waits for the server to pay it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const server = memoryServer(3, 1_000, (s) => s, new Map());
      const rewardedAd = vi.fn(async () => true);
      renderStore(server, fakeStore({ rewardedAd }));
      const watch = await screen.findByTestId('watch-cash');
      await waitFor(() => expect((watch as HTMLButtonElement).disabled).toBe(false));
      await act(async () => fireEvent.click(watch));
      expect(rewardedAd).toHaveBeenCalledWith('cash', 'a1');
      expect(await screen.findByText(tr.store.pendingReward)).toBeTruthy();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(15_000);
      });
      expect(server.calls.filter((c) => c === 'getGame').length).toBeGreaterThan(1);
      expect(screen.queryByText(tr.store.pendingReward)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says so when an ad cannot be shown, and stays quiet when it is closed early', async () => {
    let fail = false;
    renderStore(
      memoryServer(3, 1_000, (s) => s, new Map()),
      fakeStore({
        rewardedAd: async () => {
          if (fail) throw new Error('no fill');
          return false;
        },
      }),
    );
    const watch = await screen.findByTestId('watch-patron');
    await waitFor(() => expect((watch as HTMLButtonElement).disabled).toBe(false));
    await act(async () => fireEvent.click(watch));
    expect(screen.queryByText(tr.store.pendingReward)).toBeNull();
    fail = true;
    await act(async () => fireEvent.click(watch));
    expect(await screen.findByText(tr.errors.AD_FAILED)).toBeTruthy();
  });
});

describe('store helpers', () => {
  it('names products and lists tiers', () => {
    expect(productName('boost_builder_60')).toBe('İnşaat Ustası · 1 saat');
    expect(productName('gold_1000')).toBe('1000 altın');
    expect(productName('starter_pack')).toBe(tr.store.starter);
    expect(productName('mystery')).toBe('mystery');
    expect(boostTiers('sales').map((t) => t.days)).toEqual([15, 30, 60, 120, 240, null]);
    expect(tr.store.tier(240)).toBe('4 saat');
  });

  it('lists running boosts and turns store messages into text', () => {
    const s = grantProduct(
      grantProduct(newGame({ seed: 3, companyName: 'Test' }), 'boost_builder_15'),
      'starter_pack',
    );
    expect(runningBoosts(s).map((b) => b.kind)).toEqual(['patron', 'builder']);
    expect(runningBoosts({ ...s, nowMs: s.nowMs + 10 ** 9 })).toEqual([]);
    const msg = (m: Partial<InboxMessage>): InboxMessage => ({
      id: 'm',
      atMs: 0,
      kind: 'purchase',
      refId: null,
      amount: null,
      read: false,
      ...m,
    });
    expect(messageText(s, msg({ detail: 'gold_80' }))).toBe(tr.messages.purchase('80 altın'));
    expect(messageText(s, msg({ kind: 'boost_ended', detail: 'sales' }))).toBe(
      tr.messages.boostEnded('Satış Uzmanı'),
    );
    expect(messageText(s, msg({ kind: 'boost_ended', detail: 'x' }))).toBe(
      tr.messages.boostEnded(''),
    );
    expect(messageText(s, msg({ kind: 'ad_reward', detail: 'patron' }))).toBe(
      tr.messages.adPatron(ADS.patronDays),
    );
    expect(messageText(s, msg({ kind: 'ad_reward', detail: 'cash', amount: 100n }))).toContain('₺');
    expect(GOLD.starter.gold).toBe(150);
  });
});

/** A game with one site under construction and 80 gold. */
function siteWithGold(start: GameState): GameState {
  const s = { ...start, cash: start.cash * 20n };
  const plot = Object.values(s.plots).find((p) => p.owner === 'market')!;
  const built = startProject(buyPlot(s, plot.id), {
    plotId: plot.id,
    mix: { '1+1': 2, '2+1': 0, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  return grantProduct(built, 'gold_80');
}

describe('gold and the crown elsewhere', () => {
  it('pulls a site closer for gold from the project page', async () => {
    const server = memoryServer(3, 1_000, siteWithGold);
    renderStore(server, null);
    await screen.findByTestId('store-gold');
    const project = Object.values(server.games.get('a1')!.state.projects)[0]!;
    await act(async () => {
      window.location.hash = `#/projeler/${project.id}`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const box = await screen.findByTestId('gold-speed-up');
    await act(async () => fireEvent.click(within(box).getByText('7')));
    expect(within(box).getByTestId('gold-speed-up-button').textContent).toBe(
      tr.store.speedUpText(7, 7),
    );
    await act(async () => fireEvent.click(within(box).getByTestId('gold-speed-up-button')));
    await waitFor(() => expect(screen.getByTestId('gold').textContent).toBe('73'));
    const after = server.games.get('a1')!.state.projects[project.id]!;
    expect(after.finishAtMs).toBeLessThan(project.finishAtMs);
  });

  it('sends a company short of gold to the store', async () => {
    const server = memoryServer(3, 1_000, (s) => {
      const g = siteWithGold(s);
      return { ...g, premium: { ...g.premium, gold: 0 } };
    });
    renderStore(server, null);
    await screen.findByTestId('store-gold');
    const project = Object.values(server.games.get('a1')!.state.projects)[0]!;
    await act(async () => {
      window.location.hash = `#/projeler/${project.id}`;
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const box = await screen.findByTestId('gold-speed-up');
    expect(within(box).getByRole('link').getAttribute('href')).toBe('#/magaza');
  });

  it('crowns boosted companies on the rich list', async () => {
    const server = memoryServer(3, 1_000, (s) => grantProduct(s, 'boost_patron_15'));
    renderStore(server, null);
    await screen.findByTestId('store-gold');
    await act(async () => {
      window.location.hash = '#/zenginler';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect((await screen.findAllByLabelText(tr.store.crown)).length).toBeGreaterThan(0);
  });
});
