import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { PROVINCE_UNLOCK, formatTL } from '@tycoon/economy';
import {
  PROVINCES,
  buyPlot,
  findProvince,
  grantProvince,
  newGame,
  provinceDistricts,
  type GameState,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { TURKEY_VIEWBOX } from '../src/assets/map/turkey';
import { TURKEY } from '../src/game/maps';
import { boot, GameProvider } from '../src/game/GameContext';
import {
  closedProvinces,
  districtPoints,
  featuredDistricts,
  gameDistricts,
  openProvinces,
  ZOOM_ASPECT,
  provinceBox,
  provinceOutline,
  provinceStatus,
} from '../src/game/geo';
import { messageText } from '../src/game/messages';
import { forgetTarget, productName, rememberTarget, withTarget } from '../src/game/store';
import { storeTarget } from '../src/screens/StoreScreen';
import { BridgeProvider } from '../src/native/BridgeContext';
import { webBridge, type NativeBridge, type Storefront } from '../src/native/bridge';
import type { LastSeenStore } from '../src/native/lastSeen';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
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
  localStorage.clear();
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

function renderApp(server: MemoryServer, hash: string, store: Storefront | null = null) {
  const bridge: NativeBridge = { ...webBridge(), native: store !== null, store };
  window.location.hash = hash;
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

function rich(): GameState {
  return { ...newGame({ seed: 5, companyName: 'Test' }), cash: 10n ** 14n };
}

describe('map helpers', () => {
  it('frames a province at the map’s aspect ratio, and the whole map for unknown ids', () => {
    const box = provinceBox(TURKEY, 'istanbul');
    expect(box.width / box.height).toBeCloseTo(ZOOM_ASPECT);
    expect(box.width).toBeLessThan(TURKEY_VIEWBOX.width / 4);
    // A tall province widens its box instead.
    const tall = provinceBox(TURKEY, 'hatay');
    expect(tall.width / tall.height).toBeCloseTo(ZOOM_ASPECT);
    // Turkey's own shape when asked.
    const wide = provinceBox(
      TURKEY,
      'istanbul',
      0.12,
      TURKEY_VIEWBOX.width / TURKEY_VIEWBOX.height,
    );
    expect(wide.width / wide.height).toBeCloseTo(TURKEY_VIEWBOX.width / TURKEY_VIEWBOX.height);
    expect(provinceBox(TURKEY, 'atlantis')).toEqual(TURKEY_VIEWBOX);
    expect(provinceOutline(TURKEY, 'atlantis')).toBe('');
    // Every district marker of a province lies in its box.
    for (const p of districtPoints(TURKEY, 'istanbul')) {
      expect(p.x).toBeGreaterThan(box.x);
      expect(p.x).toBeLessThan(box.x + box.width);
      expect(p.y).toBeGreaterThan(box.y);
      expect(p.y).toBeLessThan(box.y + box.height);
    }
    expect(
      districtPoints(TURKEY, 'istanbul')
        .map((p) => p.id)
        .sort(),
    ).toEqual(
      provinceDistricts('istanbul')
        .map((d) => d.id)
        .sort(),
    );
    expect(districtPoints(TURKEY, 'atlantis')).toEqual([]);
  });

  it('knows the start, open and closed provinces', () => {
    const s = grantProvince(rich(), 'small', 'bayburt');
    expect(provinceStatus(s, 'istanbul')).toBe('start');
    expect(provinceStatus(s, 'bayburt')).toBe('open');
    expect(provinceStatus(s, 'ankara')).toBe('locked');
    expect(openProvinces(s).map((p) => p.id)).toEqual(['istanbul', 'bayburt']);
    expect(closedProvinces(s)).toHaveLength(PROVINCES.length - 2);
    expect(closedProvinces(s)[0]!.name).toBe('Adana');
    expect(gameDistricts(s, 'bayburt').map((d) => d.id)).toEqual(
      findProvince('bayburt')!.districtIds,
    );
    expect(openProvinces({ ...s, provinces: { start: 'x', unlocked: ['x'] } })).toEqual([]);
  });

  it('features the districts the company works in, or its starter district', () => {
    const s = rich();
    expect(featuredDistricts(s)).toEqual(['istanbul-esenyurt']);
    expect(featuredDistricts(s, 'istanbul-kadikoy')).toEqual([
      'istanbul-esenyurt',
      'istanbul-kadikoy',
    ]);
    expect(featuredDistricts(s, 'nowhere')).toEqual(['istanbul-esenyurt']);
    const plot = Object.values(s.plots).find((p) => p.districtId === 'istanbul-sisli')!;
    expect(featuredDistricts(buyPlot(s, plot.id))).toEqual(['istanbul-sisli']);
    expect(featuredDistricts({ ...s, plots: {} })).toEqual([]);
  });

  it('remembers the province of a province pack until it is delivered', () => {
    const storage = localStorage;
    const bought = { platform: 'android' as const, productId: 'province_small', token: 't' };
    expect(withTarget(storage, bought)).toBe(bought);
    rememberTarget(storage, 'province_small', 'bayburt');
    expect(withTarget(storage, bought)).toEqual({ ...bought, target: 'bayburt' });
    expect(withTarget(storage, { ...bought, target: 'tunceli' }).target).toBe('tunceli');
    forgetTarget(storage, 'province_small');
    expect(withTarget(storage, bought)).toBe(bought);
    expect(storeTarget('#/magaza/il/bayburt')).toBe('bayburt');
    expect(storeTarget('#/magaza')).toBeNull();
    expect(productName('province_large')).toBe('Büyük il paketi');
    expect(productName('region_karadeniz')).toBe('Karadeniz bölgesi');
  });

  it('writes the province-opened message with and without a price', () => {
    const s = rich();
    const base = { id: 'm1', atMs: 0, kind: 'province_opened' as const, read: false };
    expect(messageText(s, { ...base, refId: 'bayburt', amount: null })).toBe(
      'Bayburt artık senin pazarın: ilçeleri ve arsaları açıldı.',
    );
    expect(messageText(s, { ...base, refId: 'ankara', amount: 700_000_000n })).toContain(
      `Ankara açıldı (${formatTL(700_000_000n)})`,
    );
    expect(messageText(s, { ...base, refId: 'atlantis', amount: null })).toContain('atlantis');
  });
});

describe('a new player', () => {
  it('picks a company name and a start province before the first game', async () => {
    const server = memoryServer();
    let ask: (() => void) | null = null;
    const loading = boot(
      server,
      memoryTokens(),
      memorySave(null),
      memoryStorage(),
      () => 'k',
      () =>
        new Promise((resolve) => {
          ask = () => resolve({ companyName: 'Karadeniz Yapı', provinceId: 'trabzon' });
        }),
    );
    await waitFor(() => expect(ask).not.toBeNull());
    expect(server.calls).not.toContain('guest');
    ask!();
    const loaded = await loading;
    expect(loaded.snapshot.state.company.name).toBe('Karadeniz Yapı');
    expect(loaded.snapshot.state.provinces).toEqual({ start: 'trabzon', unlocked: ['trabzon'] });
  });

  it('sees the start screen, chooses on the map or the list, and starts there', async () => {
    const server = memoryServer();
    render(
      <GameProvider
        server={server}
        tokens={memoryTokens()}
        localSave={memorySave(null)}
        storage={memoryStorage()}
        askStart
      >
        <MarketProvider connect={quietFeed}>
          <App />
        </MarketProvider>
      </GameProvider>,
    );
    await screen.findByRole('heading', { name: 'Şirketini kur' });
    const facts = () => screen.getByTestId('start-province').textContent;
    expect(facts()).toContain('39 · Büyük il');
    fireEvent.click(screen.getByRole('button', { name: 'İzmir' }));
    expect(facts()).toContain('30 · Büyük il');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'bayburt' } });
    expect(facts()).toContain('Küçük il');
    const name = screen.getByRole('textbox');
    fireEvent.change(name, { target: { value: '   ' } });
    expect(screen.getByRole('button', { name: 'Başla' })).toHaveProperty('disabled', true);
    fireEvent.change(name, { target: { value: 'Bayburt İnşaat' } });
    fireEvent.click(screen.getByRole('button', { name: 'Başla' }));
    await screen.findByTestId('cash');
    const game = [...server.games.values()][0]!.state;
    expect(game.company.name).toBe('Bayburt İnşaat');
    expect(game.provinces.start).toBe('bayburt');
  });

  it('keeps the choice when the server cannot be reached, so a retry does not ask again', async () => {
    const server = memoryServer();
    render(
      <GameProvider
        server={server}
        tokens={memoryTokens()}
        localSave={memorySave(null)}
        storage={memoryStorage()}
        askStart
      >
        <MarketProvider connect={quietFeed}>
          <App />
        </MarketProvider>
      </GameProvider>,
    );
    await screen.findByRole('heading', { name: 'Şirketini kur' });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'izmir' } });
    server.failNext(1);
    fireEvent.click(screen.getByRole('button', { name: 'Başla' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tekrar dene' }));
    await screen.findByTestId('cash');
    expect(screen.queryByRole('heading', { name: 'Şirketini kur' })).toBeNull();
    expect([...server.games.values()][0]!.state.provinces.start).toBe('izmir');
  });
});

describe('Arsalar across Turkey', () => {
  it('zooms into the start province, filters by district and opens a province in game', async () => {
    const server = memoryServer(3, 1_000, (s) => ({ ...s, cash: 10n ** 13n }));
    renderApp(server, '#/arsalar');
    await screen.findByTestId('cash');
    expect(screen.getByRole('group', { name: 'İstanbul haritası: ilçe seç' })).toBeTruthy();
    // A district on the map filters the plots.
    fireEvent.click(screen.getByRole('button', { name: 'Kadıköy' }));
    expect(screen.getByText(/^Kadıköy · \d+ arsa$/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'İlçe' }), {
      target: { value: 'istanbul-sisli' },
    });
    expect(screen.getByText(/^Şişli · \d+ arsa$/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'İlçe' }), { target: { value: '' } });
    // More plots than a page: the rest on request.
    const before = screen.getAllByRole('button', { name: 'Pazarlık et' }).length;
    expect(before).toBeLessThanOrEqual(24);
    fireEvent.click(screen.getByRole('button', { name: 'Daha fazla göster' }));
    expect(screen.getAllByRole('button', { name: 'Pazarlık et' }).length).toBeGreaterThan(before);
    // The whole country: a closed province shows how to open it.
    fireEvent.click(screen.getByTestId('map-country'));
    expect(screen.getByRole('group', { name: 'Türkiye haritası: il seç' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bayburt' }));
    const card = screen.getByTestId('province-card');
    expect(card.textContent).toContain('Küçük il');
    expect(screen.getByText('Kapalı: Bayburt')).toBeTruthy();
    expect(within(card).getByTestId('buy-province').getAttribute('href')).toBe(
      '#/magaza/il/bayburt',
    );
    const unlock = within(card).getByTestId('unlock-province');
    expect(unlock.textContent).toContain(formatTL(PROVINCE_UNLOCK.small.floor));
    fireEvent.click(unlock);
    await waitFor(() =>
      expect([...server.games.values()][0]!.state.provinces.unlocked).toContain('bayburt'),
    );
    await waitFor(() => expect(screen.queryByText('Kapalı: Bayburt')).toBeNull());
    fireEvent.click(
      within(screen.getByTestId('province-card')).getByRole('button', {
        name: 'İlçelere git',
      }),
    );
    expect(screen.getByRole('group', { name: 'Bayburt haritası: ilçe seç' })).toBeTruthy();
    // A large province needs reputation for the in-game route.
    fireEvent.change(screen.getByRole('combobox', { name: 'İl' }), {
      target: { value: 'ankara' },
    });
    const ankara = screen.getByTestId('province-card');
    expect(within(ankara).getByTestId('unlock-province')).toHaveProperty('disabled', true);
    expect(ankara.textContent).toContain('En az %60 itibar gerekir');
  });

  it('shows the market of one province at a time', async () => {
    const server = memoryServer(3, 1_000, (s) => grantProvince(s, 'small', 'bayburt'));
    renderApp(server, '#/piyasa/konut');
    await screen.findByTestId('cash');
    const select = await screen.findByRole('combobox', { name: 'İl' });
    expect(screen.getAllByText('Kadıköy').length).toBeGreaterThan(0);
    fireEvent.change(select, { target: { value: 'bayburt' } });
    expect(screen.queryAllByText('Kadıköy')).toHaveLength(0);
    expect(screen.getAllByText('Bayburt Merkez').length).toBeGreaterThan(0);
  });
});

describe('Mağaza: provinces and regions', () => {
  function fakeStore(): Storefront & { bought: string[] } {
    const bought: string[] = [];
    return {
      bought,
      platform: 'android',
      prices: async () => ({}),
      buy: async (productId) => {
        bought.push(productId);
        return { platform: 'android', productId, token: `tok-${productId}` };
      },
      pending: async () => [],
      rewardedAd: async () => true,
    };
  }

  it('opens the province a store link asks for, then a whole region', async () => {
    const tokens = new Map([
      ['tok-province_small', 'province_small'],
      ['tok-region_karadeniz', 'region_karadeniz'],
    ]);
    const server = memoryServer(3, 1_000, (s) => s, tokens);
    const store = fakeStore();
    renderApp(server, '#/magaza/il/bayburt', store);
    const pack = await screen.findByTestId('pack-province_small');
    expect(pack.className).toContain('highlight');
    expect((within(pack).getByRole('combobox') as HTMLSelectElement).value).toBe('bayburt');
    const buy = within(pack).getByTestId('buy-province_small');
    await waitFor(() => expect(buy).toHaveProperty('disabled', false));
    await act(async () => {
      fireEvent.click(buy);
    });
    await waitFor(() =>
      expect([...server.games.values()][0]!.state.provinces.unlocked).toContain('bayburt'),
    );
    expect(localStorage.length).toBe(0);
    const region = screen.getByTestId('pack-region_karadeniz');
    expect(region.textContent).toContain('17 kapalı ili birden açar');
    await act(async () => {
      fireEvent.click(within(region).getByRole('button'));
    });
    await waitFor(() =>
      expect([...server.games.values()][0]!.state.provinces.unlocked).toContain('trabzon'),
    );
    await waitFor(() =>
      expect(screen.getByTestId('pack-region_karadeniz').textContent).toContain(
        'Bölgenin bütün illeri açık.',
      ),
    );
    expect(store.bought).toEqual(['province_small', 'region_karadeniz']);
  });

  it('sends an interrupted province purchase again with the province it was for', async () => {
    const server = memoryServer(3, 1_000, (s) => s, new Map([['tok-p', 'province_medium']]));
    localStorage.setItem('tycoon.storeTarget.province_medium', 'samsun');
    const store = {
      ...fakeStore(),
      pending: async () => [
        { platform: 'android' as const, productId: 'province_medium', token: 'tok-p' },
      ],
    };
    renderApp(server, '#/magaza', store);
    await waitFor(() =>
      expect([...server.games.values()][0]!.state.provinces.unlocked).toContain('samsun'),
    );
    await waitFor(() => expect(localStorage.length).toBe(0));
  });
});
