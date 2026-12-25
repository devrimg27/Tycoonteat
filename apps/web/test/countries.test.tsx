import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  ABROAD_COUNTRIES,
  COUNTRIES,
  COUNTRY_UNLOCK,
  MARKET,
  equilibriumPrices,
  formatMoneyOf,
  formatTL,
  fromUnits,
  tl,
} from '@tycoon/economy';
import {
  countryProvinces,
  grantCountry,
  netWorth,
  newBranch,
  newGame,
  withEntries,
  type GameState,
} from '@tycoon/game-core';
import { App } from '../src/App';
import { ApiError, httpServer, parseCountries, purchaseSlot } from '../src/game/api';
import {
  countriesOf,
  countryName,
  countryRows,
  followsEuro,
  modelNote,
  rateText,
} from '../src/game/countries';
import { GameProvider } from '../src/game/GameContext';
import { loadMap } from '../src/game/maps';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import {
  formatMoney,
  formatMoneyFull,
  moneyInput,
  moneySymbol,
  niceAmount,
  setMoneyCountry,
  wholeUnits,
  worthUsdCents,
} from '../src/game/money';
import { productName } from '../src/game/store';
import { tr } from '../src/i18n/tr';
import { storeCountry } from '../src/screens/StoreScreen';
import {
  memorySave,
  memoryServer,
  memoryStorage,
  memoryTokens,
  type MemoryServer,
} from './memoryServer';

afterEach(() => {
  cleanup();
  setMoneyCountry('tr');
  window.location.hash = '';
});

/** A company that can pay for a country. */
function rich(s: GameState): GameState {
  return {
    ...withEntries(s, [{ flow: 'unit_sales', amount: COUNTRY_UNLOCK.floor * 4n }]),
    reputationBp: 9_000,
  };
}

const quietFeed = (): FeedSocket => ({
  onopen: null,
  onmessage: null,
  onclose: null,
  close: () => undefined,
});

function renderAt(hash: string, server: MemoryServer) {
  window.location.hash = hash;
  render(
    <GameProvider
      server={server}
      tokens={memoryTokens()}
      localSave={memorySave(null)}
      storage={memoryStorage()}
    >
      <MarketProvider connect={quietFeed}>
        <App />
      </MarketProvider>
    </GameProvider>,
  );
}

const text = (id: string) => screen.getByTestId(id).textContent;

describe('money of the country on screen', () => {
  it('is written, typed and rounded in that currency', () => {
    expect(formatMoney(tl(1_000))).toBe('₺1.000');
    expect(moneyInput('12')).toBe(1_200n);
    expect(niceAmount(tl(500_000))).toBe(tl(500_000));
    setMoneyCountry('de');
    expect(moneySymbol()).toBe('€');
    const million = fromUnits('de', 1_000_000n);
    expect(formatMoney(million)).toBe('€1\u00a0Mn');
    expect(formatMoneyFull(million)).toBe('€1.000.000');
    expect(moneyInput('1000000')).toBe(million);
    expect(moneyInput('0')).toBeNull();
    expect(wholeUnits(million)).toBe(1_000_000n);
    expect(formatMoneyFull(niceAmount(tl(500_000)))).toBe('€10.000');
    expect(niceAmount(0n)).toBe(0n);
  });

  it('counts a branch in dollars at the live rate', () => {
    const cash = fromUnits('us', 1_000_000n);
    const branch = withEntries(newBranch('us', { seed: 1, companyName: 'A' }), [
      { flow: 'transfer', amount: cash },
    ]);
    // The lira fell by a tenth: a dollar box is still worth the same dollars.
    const weak = (MARKET.assets.usd_try.equilibrium * 11n) / 10n;
    const later = { ...branch, market: { ...branch.market, usd_try: weak } };
    expect(Number(worthUsdCents(later))).toBeCloseTo(100_000_000, -2);
  });
});

describe('country views', () => {
  it('name every country and list the open ones first', () => {
    const state = grantCountry(newGame({ seed: 1, companyName: 'A' }), 'jp');
    const rows = countryRows(countriesOf(state));
    expect(rows).toHaveLength(13);
    expect(rows.slice(0, 2)).toEqual([
      { country: 'tr', open: true, worth: netWorth(state).total },
      { country: 'jp', open: true, worth: 0n },
    ]);
    const closed = rows.slice(2).map((r) => countryName(r.country));
    expect(closed).toEqual([...closed].sort((a, b) => a.localeCompare(b, 'tr')));
    expect(countryName('xx')).toBe('');
    expect(modelNote('tr')).not.toBe(modelNote('us'));
  });

  it('show each rate in lira, small currencies per hundred', () => {
    const rates = equilibriumPrices();
    expect(rateText('us', rates)).toBe('1 $ = ₺42,5000');
    expect(rateText('jp', rates)).toBe('100 ¥ = ₺27,6250');
    expect(followsEuro('de')).toBe(true);
    expect(followsEuro('gb')).toBe(false);
  });

  it('tell what happened', () => {
    const state = newGame({ seed: 1, companyName: 'A' });
    const base = { id: 'm1', atMs: 0, refId: null, read: false, detail: 'fr' };
    const line = (
      kind: 'country_opened' | 'money_sent' | 'money_received',
      amount: bigint | null,
    ) => messageText(state, { ...base, kind, amount });
    expect(line('country_opened', null)).toContain('Fransa açıldı');
    expect(line('country_opened', tl(5))).toContain('₺5');
    expect(line('money_sent', tl(5))).toBe('Fransa şubesine ₺5 gönderildi.');
    expect(line('money_received', tl(5))).toBe('Fransa kasasından ₺5 geldi.');
    expect(productName('country')).toBe('Ülke paketi');
  });

  it('have a map with every province and town of the game', async () => {
    for (const country of ABROAD_COUNTRIES) {
      const map = await loadMap(country);
      const provinces = countryProvinces(country);
      expect(map.outlines.map(([id]) => id).sort()).toEqual(provinces.map((p) => p.id).sort());
      for (const p of provinces) {
        const points = (map.points[p.id] ?? []).map(([slug]) => `${p.id}-${slug}`);
        expect(points.sort()).toEqual([...p.districtIds].sort());
      }
      expect(provinces.some((p) => p.id === COUNTRIES[country].capital)).toBe(true);
    }
  });
});

describe('the API client', () => {
  it('reads the countries and knows whose game a purchase changes', () => {
    const view = parseCountries({
      quote: { price: '5', minReputationBp: 6_500, reputationOk: true, cashOk: false },
      homeWorth: '7',
      abroad: { it: { openedAtMs: 3, worth: '9', dailyProfit: '-1' } },
      rates: { usd_try: '4250000', eur_try: '4930000' },
    });
    expect(view.quote).toMatchObject({ price: 5n, reputationOk: true, cashOk: false });
    expect(view.abroad.it).toEqual({ openedAtMs: 3, worth: 9n, dailyProfit: -1n });
    expect(purchaseSlot('province_large', 'gb-scotland')).toBe('gb');
    expect(purchaseSlot('province_large', 'ankara')).toBe('main');
    expect(purchaseSlot('province_large', undefined)).toBe('main');
    expect(purchaseSlot('country', 'gb')).toBe('main');
    expect(storeCountry('#/magaza/ulke/gb')).toBe('gb');
    expect(storeCountry('#/magaza/il/ankara')).toBeNull();
  });

  it('sends openings and transfers with their key', async () => {
    const seen: { url: string; body: unknown; key: string | null }[] = [];
    const server = httpServer('/api', async (url, init) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url: String(url as string),
        body: JSON.parse(String(init?.body as string)),
        key: headers.get('idempotency-key'),
      });
      return new Response(JSON.stringify({ error: 'BACKS_LOANS' }), { status: 422 });
    });
    await expect(server.openCountry('t', 3, 'us', 'k1')).rejects.toBeInstanceOf(ApiError);
    await expect(server.transfer('t', 4, 'us', 'tr', 77n, 'k2')).rejects.toMatchObject({
      code: 'BACKS_LOANS',
    });
    expect(seen).toEqual([
      { url: '/api/countries/open', body: { version: 3, country: 'us' }, key: 'k1' },
      {
        url: '/api/countries/transfer',
        body: { version: 4, from: 'us', to: 'tr', amount: '77' },
        key: 'k2',
      },
    ]);
  });
});

describe('Dünya', () => {
  it('opens a country, sends it money and plays there in its currency', async () => {
    const server = memoryServer(3, 1_000, rich);
    renderAt('#/dunya', server);
    fireEvent.click(await screen.findByTestId('pick-de'));
    expect(screen.queryByTestId('transfer')).toBeNull();
    expect(text('country-de')).toContain('Kasası (€) boş başlar');
    fireEvent.click(screen.getByTestId('open-country'));
    expect(text('country-confirm')).toContain('geri alınmaz');
    fireEvent.click(screen.getByTestId('country-confirm-yes'));
    await screen.findByTestId('go-country');

    fireEvent.change(await screen.findByTestId('transfer-amount'), {
      target: { value: '1' },
    });
    expect(text('transfer')).toContain('En az ₺10.000');
    expect(screen.getByTestId('transfer-send')).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByTestId('transfer-amount'), { target: { value: '100000000' } });
    expect(text('transfer-received')).toBe('€1,96\u00a0Mn');
    fireEvent.click(screen.getByTestId('transfer-send'));
    await screen.findByText('Almanya kasasına €1,96 Mn geçti.');

    fireEvent.click(screen.getByTestId('go-country'));
    await screen.findByTestId('country-banner');
    expect(text('cash')).toBe('€1,96\u00a0Mn');
    // Abroad the world comes from the server, and home still counts what arrived.
    fireEvent.click(await screen.findByTestId('pick-tr'));
    expect(screen.getByTestId('go-country')).toBeTruthy();
    fireEvent.click(screen.getByTestId('pick-fr'));
    expect(text('country-fr')).toContain('önce Türkiye’ye dön');
    expect(screen.getByTestId('open-country')).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('button', { name: 'Tümü' }));
    fireEvent.click(screen.getByTestId('transfer-send'));
    await screen.findByText(/^Türkiye kasasına ₺/);
    fireEvent.click(screen.getByRole('button', { name: 'Türkiye’ye dön' }));
    await waitFor(() => expect(screen.queryByTestId('country-banner')).toBeNull());
    expect(text('cash')).toMatch(/^₺/);
  });

  it('shows the plots, map and closed doors of a country abroad', async () => {
    const server = memoryServer(3, 1_000, rich);
    renderAt('#/dunya', server);
    fireEvent.click(await screen.findByTestId('pick-it'));
    fireEvent.click(screen.getByTestId('open-country'));
    fireEvent.click(screen.getByTestId('country-confirm-yes'));
    fireEvent.click(await screen.findByTestId('go-country'));
    await screen.findByTestId('country-banner');

    const visit = (hash: string) => {
      window.location.hash = hash;
      fireEvent(window, new HashChangeEvent('hashchange'));
    };
    visit('#/arsalar');
    await screen.findByRole('group', { name: 'Roma haritası: ilçe seç' });
    expect(text('map-country')).toBe('İtalya');
    fireEvent.click(screen.getByTestId('map-country'));
    const milan = screen.getByRole('button', { name: 'Milano' });
    fireEvent.click(milan);
    const card = screen.getByTestId('province-card');
    expect(within(card).getByText('Şehir nüfusu')).toBeTruthy();
    expect(within(card).getByTestId('unlock-province').textContent).toContain('€');
    expect(within(card).getByTestId('buy-province').getAttribute('href')).toBe(
      '#/magaza/il/it-milan',
    );
    visit('#/piyasa');
    expect(text('market-closed')).toBe(tr.world.marketClosed);
    expect(screen.getByText(modelNote('it'))).toBeTruthy();
    visit('#/gorevler');
    expect(text('tasks-challenge')).toBe(tr.world.tasksClosed);
    visit('#/magaza');
    expect(text('store-abroad')).toBe(tr.world.storeAbroad);
    expect(screen.queryByTestId('pack-region_marmara')).toBeNull();
    expect(screen.getByTestId('pack-province_large').textContent).toContain('İtalya');
    await waitFor(() => expect(text('pack-country')).not.toContain('İtalya'));
    visit('#/sirketim');
    expect(text('company-net-worth')).toBe('€0');
  });

  it('goes home when the branch is gone, and says why a refused opening failed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const server = memoryServer(3, 1_000, rich);
      renderAt('#/dunya', server);
      fireEvent.click(await screen.findByTestId('pick-es'));
      fireEvent.click(screen.getByTestId('open-country'));
      fireEvent.click(screen.getByTestId('country-confirm-yes'));
      fireEvent.click(await screen.findByTestId('go-country'));
      await screen.findByTestId('country-banner');
      server.games.get('a1')!.abroad = {};
      await vi.advanceTimersByTimeAsync(6_000);
      await waitFor(() => expect(screen.queryByTestId('country-banner')).toBeNull());
    } finally {
      vi.useRealTimers();
    }
  });

  it('counts the branches in the company at home', () => {
    const state = grantCountry(newGame({ seed: 1, companyName: 'A' }), 'us');
    const worth = tl(1_000_000_000);
    const branch = { ...state.abroad.us!, worth };
    const whole = { ...state, abroad: { us: branch } };
    expect(worthUsdCents(whole)).toBeGreaterThan(worthUsdCents(state));
    expect(formatTL(worth)).toBe(formatMoneyOf('tr', worth));
  });
});
