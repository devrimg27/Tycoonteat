import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { RIVALS, STOCKS, TENDERS, formatTL } from '@tycoon/economy';
import {
  advance,
  balanceSheet,
  newGame,
  type GameState,
  type InboxMessage,
} from '@tycoon/game-core';
import { App } from '../src/App';
import {
  ApiError,
  httpServer,
  parseChallengeBoard,
  parseRichList,
  parseStockBoard,
  parseStockFill,
  parseTenderBoard,
} from '../src/game/api';
import { formatCountdown, formatMinutesLeft } from '../src/game/boards';
import { GameProvider } from '../src/game/GameContext';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { messageText } from '../src/game/messages';
import { mapDistricts, rivalInterest, rivalName } from '../src/game/plots';
import { parseShares } from '../src/components/StocksView';
import { parseLira } from '../src/components/TendersView';
import { richTab } from '../src/screens/RichListScreen';
import { companyTab } from '../src/screens/CompanyScreen';
import { marketTab } from '../src/screens/MarketScreen';
import {
  memorySave,
  memoryServer,
  memoryStorage,
  memoryTokens,
  type MemoryServer,
} from './memoryServer';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.location.hash = '';
});

const DAY = 60_000;

function quietFeed(): () => FeedSocket {
  return () => ({ onopen: null, onmessage: null, onclose: null, close: () => undefined });
}

function renderGame(server: MemoryServer = memoryServer(3, 1_000)) {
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

function rich(s: GameState): GameState {
  const cash = 10n ** 14n;
  return {
    ...s,
    cash,
    ledger: { ...s.ledger, openingCash: s.ledger.openingCash + cash - s.cash },
  };
}

describe('Part 11 helpers', () => {
  it('reads hashes, amounts and countdowns', () => {
    expect(marketTab('#/piyasa/borsa')).toBe('stocks');
    expect(marketTab('#/piyasa/ihale')).toBe('tenders');
    expect(companyTab('#/sirketim/finans')).toBe('finance');
    expect(richTab('#/zenginler/yarisma')).toBe('challenge');
    expect(richTab('#/zenginler')).toBe('list');
    expect(parseShares('1200')).toBe(1_200n);
    expect(parseShares('012')).toBeNull();
    expect(parseLira('1500')).toBe(150_000n);
    expect(parseLira('')).toBeNull();
    expect(formatCountdown(3_723_000)).toBe('1 sa 02 dk');
    expect(formatCountdown(125_000)).toBe('2 dk 05 sn');
    expect(formatCountdown(9_000)).toBe('9 sn');
    expect(formatCountdown(-5)).toBe('0 sn');
    expect(formatMinutesLeft(61 * 60_000)).toBe('1 sa 01 dk');
    expect(formatMinutesLeft(30_001)).toBe('1 dk');
    expect(formatMinutesLeft(-1)).toBe('0 dk');
  });

  it('names rivals and their interest in plots, and leaves their plots off the map count', () => {
    const s = advance(newGame({ seed: 33, companyName: 'A' }), 60 * DAY);
    const wanted = Object.values(s.plots).find((p) => p.owner === 'market' && p.rival !== null)!;
    const interest = rivalInterest(s, wanted)!;
    expect(interest.name).toBe(rivalName(wanted.rival!.rivalId));
    expect(interest.daysLeft).toBe(Math.ceil((wanted.rival!.atMs - s.nowMs) / DAY));
    const bought = Object.values(s.plots).find((p) => p.owner === 'rival')!;
    expect(rivalInterest(s, bought)).toBeNull();
    expect(rivalName('nobody')).toBe('');
    const market = Object.values(s.plots).filter((p) => p.owner === 'market').length;
    expect(mapDistricts(s).reduce((n, d) => n + d.marketPlots, 0)).toBe(market);
  });

  it('writes the new inbox messages', () => {
    const s = advance(newGame({ seed: 33, companyName: 'A' }), 60 * DAY);
    const rivalMsg = s.inbox.find((m) => m.kind === 'rival_bought')!;
    const plot = s.plots[rivalMsg.refId!]!;
    expect(messageText(s, rivalMsg)).toContain(rivalName(plot.rival!.rivalId));
    expect(messageText(s, rivalMsg)).toContain('senden önce aldı');
    const msg = (kind: InboxMessage['kind'], extra: Partial<InboxMessage> = {}): InboxMessage => ({
      id: 'm0',
      atMs: 0,
      kind,
      refId: null,
      amount: 500_000_000n,
      read: false,
      ...extra,
    });
    expect(messageText(s, msg('dividend', { detail: 'KYCAM' }))).toBe(
      `KYCAM temettüsü hesabına yattı: ${formatTL(500_000_000n)}.`,
    );
    expect(messageText(s, msg('contract_won', { refId: 'c9' }))).toContain('İhaleyi kazandın');
    expect(messageText(s, msg('contract_done', { refId: 'c9' }))).toContain('teslim edildi');
    expect(messageText(s, msg('rival_bought', { refId: 'p999' }))).toContain('aldı');
    expect(messageText(s, { ...msg('dividend'), amount: null })).toBe(
      ' temettüsü hesabına yattı: ₺0.',
    );
  });
});

describe('API client for the shared boards', () => {
  function fakeFetch(responses: Record<string, unknown>, status = 200) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      const body = responses[url.replace(/\?.*$/, '')] ?? {};
      return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
    }) as unknown as typeof fetch;
    return { fn, calls };
  }

  it('parses the rich list, stocks, tenders and challenge boards', async () => {
    const entry = {
      rank: 1,
      name: 'Lodos Holding',
      kind: 'rival',
      you: false,
      netWorth: '1000',
      netWorthUsdCents: '25',
    };
    const { fn, calls } = fakeFetch({
      '/api/richlist': {
        entries: [entry],
        you: { ...entry, rank: 70, you: true },
        kurusPerUsd: '4000',
      },
      '/api/stocks': {
        atMs: 5,
        companies: [
          {
            symbol: 'KYCAM',
            price: '1800',
            fair: '1800',
            book: '9',
            lastMoveBp: 3,
            payoutBp: 7000,
            lastProfit: '-4',
            quarterEndsAtMs: 9,
            freeFloat: '100',
            depth: '50',
            controller: null,
            holders: [{ kind: 'rival', id: 'npc-tas', name: 'T', shares: '7', you: false }],
            history: [[1, '1700']],
          },
        ],
        shares: {},
      },
      '/api/tenders': {
        atMs: 1,
        minReputationBp: 4000,
        intervalMs: 1_200_000,
        tenders: [
          {
            id: 4,
            kind: 'school',
            districtId: 'istanbul-kadikoy',
            m2: 3000,
            durationDays: 60,
            estimate: '100',
            ceiling: '120',
            floor: '85',
            opensAtMs: 0,
            closesAtMs: 9,
            status: 'awarded',
            bidders: 3,
            yourBid: '90',
            winner: { name: 'Sen', you: true, rival: false },
            winningBid: '90',
          },
        ],
      },
      '/api/challenge': {
        atMs: 3,
        week: '2026-W51',
        cash: '5000000000',
        days: 30,
        districtId: 'istanbul-kadikoy',
        entries: [],
        you: { rank: 1, name: 'A', you: true, score: '7', finished: true },
        yourEndsAtRealMs: 99,
      },
    });
    const api = httpServer('/api', fn);
    const list = await api.richList(null);
    expect(list.entries[0]!.netWorth).toBe(1000n);
    expect(list.you!.rank).toBe(70);
    expect(list.kurusPerUsd).toBe(4000n);
    const stocks = await api.stocks('t');
    expect(stocks.companies[0]!.lastProfit).toBe(-4n);
    expect(stocks.companies[0]!.history).toEqual([[1, 1700n]]);
    expect(stocks.companies[0]!.holders[0]!.shares).toBe(7n);
    const tenders = await api.tenders('t');
    expect(tenders.tenders[0]!.yourBid).toBe(90n);
    expect(tenders.tenders[0]!.winningBid).toBe(90n);
    const board = await api.challenge('t');
    expect(board.cash).toBe(5_000_000_000n);
    expect(board.you!.score).toBe(7n);
    expect(calls.map((c) => c.url)).toEqual([
      '/api/richlist',
      '/api/stocks',
      '/api/tenders',
      '/api/challenge',
    ]);
    expect(parseRichList({ entries: [], you: null, kurusPerUsd: '1' }).you).toBeNull();
    expect(parseStockFill(null)).toBeNull();
    expect(
      parseTenderBoard({ atMs: 0, minReputationBp: 0, intervalMs: 1, tenders: [] }).tenders,
    ).toEqual([]);
    expect(
      parseChallengeBoard({
        atMs: 0,
        week: 'w',
        cash: '1',
        days: 1,
        districtId: 'x',
        entries: [],
        you: null,
        yourEndsAtRealMs: null,
      }).you,
    ).toBeNull();
    expect(parseStockBoard({ atMs: 0, companies: [] }).companies).toEqual([]);
  });

  it('sends slots, stock orders, payouts, bids and the challenge join', async () => {
    const { fn, calls } = fakeFetch({}, 500);
    const api = httpServer('/api', fn);
    await expect(api.getGame('t', 'challenge')).rejects.toBeInstanceOf(ApiError);
    await expect(api.setPayout('t', 'KYCAM', 5_000)).rejects.toBeInstanceOf(ApiError);
    await expect(api.bid('t', 4, 9_000n)).rejects.toBeInstanceOf(ApiError);
    await expect(api.stockTrade('t', 2, 'KYCAM', -5n, 'k')).rejects.toBeInstanceOf(ApiError);
    await expect(api.joinChallenge('t')).rejects.toBeInstanceOf(ApiError);
    await expect(
      api.act('t', 1, { type: 'markAllRead' }, 'k2', 'challenge'),
    ).rejects.toBeInstanceOf(ApiError);
    expect(calls.map((c) => c.url)).toEqual([
      '/api/game?slot=challenge',
      '/api/stocks/payout',
      '/api/tenders/bids',
      '/api/stocks/orders',
      '/api/challenge/join',
      '/api/game/actions?slot=challenge',
    ]);
    expect(calls[1]!.init.body).toBe('{"symbol":"KYCAM","payoutBp":5000}');
    expect(calls[2]!.init.body).toBe('{"tenderId":4,"amount":"9000"}');
    expect(calls[3]!.init.body).toBe('{"version":2,"symbol":"KYCAM","quantity":"-5"}');
  });
});

describe('Borsa', () => {
  it('buys shares at the server price, lists holders and the portfolio', async () => {
    renderGame(memoryServer(3, 1_000, rich));
    await screen.findByTestId('cash');
    await go('#/piyasa/borsa');
    fireEvent.click(await screen.findByTestId('stock-KYCAM'));
    const ticket = screen.getByTestId('stock-ticket');
    fireEvent.change(within(ticket).getByRole('textbox'), { target: { value: '1000000' } });
    expect(screen.getByTestId('stock-total').textContent).toMatch(/^₺/);
    fireEvent.click(screen.getByTestId('stock-submit'));
    await within(ticket).findByText(/1\.000\.000 hisse alındı/);
    await waitFor(() =>
      expect(screen.getByTestId('share-portfolio').textContent).toContain('KYCAM'),
    );
    await waitFor(() => expect(screen.getByTestId('stock-holders').textContent).toContain('Sen'));
    // Selling more than held, or buying past the free float, is blocked before sending.
    fireEvent.click(within(ticket).getByRole('radio', { name: 'Sat' }));
    fireEvent.change(within(ticket).getByRole('textbox'), { target: { value: '2000000' } });
    expect(within(ticket).getByText('Elinde bu kadar yok.')).toBeTruthy();
    fireEvent.click(within(ticket).getByRole('radio', { name: 'Al' }));
    fireEvent.change(within(ticket).getByRole('textbox'), { target: { value: '59000000' } });
    expect(within(ticket).getByText('Piyasada bu kadar serbest hisse yok.')).toBeTruthy();
    fireEvent.change(within(ticket).getByRole('textbox'), { target: { value: '15000000' } });
    expect(within(ticket).getByText(/Şu an en fazla/)).toBeTruthy();
    // Sell back part of it.
    fireEvent.click(within(ticket).getByRole('radio', { name: 'Sat' }));
    fireEvent.change(within(ticket).getByRole('textbox'), { target: { value: '400000' } });
    fireEvent.click(screen.getByTestId('stock-submit'));
    await within(ticket).findByText(/400\.000 hisse satıldı/);
  });

  it('the controlling shareholder sets the payout; others are refused', async () => {
    // A controlling stake (held on both sides, as the server would after many orders).
    const stake = (STOCKS.KYCAM.shares * 52n) / 100n;
    const server = memoryServer(3, 1_000, (s) => ({
      ...rich(s),
      shares: { ...s.shares, KYCAM: { quantity: stake, cost: 1n } },
    }));
    const id = 'a1';
    server.positions.set(id, new Map([['KYCAM', stake]]));
    renderGame(server);
    await screen.findByTestId('cash');
    await go('#/piyasa/borsa');
    fireEvent.click(await screen.findByTestId('stock-KYCAM'));
    await waitFor(() =>
      expect(screen.getByTestId('stock-controller').textContent).toContain('Kontrol sende'),
    );
    const card = screen.getByTestId('payout-card');
    fireEvent.change(within(card).getByRole('slider'), { target: { value: '30' } });
    fireEvent.click(within(card).getByRole('button', { name: 'Kaydet' }));
    await within(card).findByText('Temettü oranı güncellendi.');
    expect(server.payouts.get('KYCAM')).toBe(3_000);
    // Losing control between screens: the server refuses.
    server.positions.delete(id);
    fireEvent.click(within(card).getByRole('button', { name: 'Kaydet' }));
    await within(card).findByText('Bu şirketin kontrolü sende değil.');
  });

  it('a stock buy that takes control says so', async () => {
    const near = (STOCKS.YSLTK.shares * 50n) / 100n;
    const server = memoryServer(3, 1_000, (s) => ({
      ...rich(s),
      shares: { ...s.shares, YSLTK: { quantity: near, cost: 1n } },
    }));
    server.positions.set('a1', new Map([['YSLTK', near]]));
    renderGame(server);
    await screen.findByTestId('cash');
    await go('#/piyasa/borsa');
    fireEvent.click(await screen.findByTestId('stock-YSLTK'));
    const ticket = screen.getByTestId('stock-ticket');
    fireEvent.change(within(ticket).getByRole('textbox'), { target: { value: '1600000' } });
    fireEvent.click(screen.getByTestId('stock-submit'));
    await waitFor(() =>
      expect(ticket.textContent).toContain('Artık YSLTK şirketinin kontrolü sende!'),
    );
    fireEvent.click(within(ticket).getByRole('radio', { name: 'Sat' }));
    fireEvent.change(within(ticket).getByRole('textbox'), { target: { value: '1600000' } });
    fireEvent.click(screen.getByTestId('stock-submit'));
    await waitFor(() =>
      expect(ticket.textContent).toContain('YSLTK şirketinin kontrolünü kaybettin'),
    );
  });
});

describe('İhaleler', () => {
  it('places a sealed bid inside the range and shows it', async () => {
    const server = renderGame();
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    const card = await screen.findByTestId('open-tender');
    expect(screen.getByTestId('tender-estimate').textContent).toBe(
      formatTL(server.tender.spec.estimate),
    );
    const input = within(card).getByTestId('bid-amount');
    fireEvent.change(input, { target: { value: '1' } });
    expect(within(card).getByText('Teklif geçerli aralığın dışında.')).toBeTruthy();
    const floorLira = (server.tender.spec.floor + 99n) / 100n;
    fireEvent.change(input, { target: { value: floorLira.toString() } });
    fireEvent.click(within(card).getByTestId('bid-submit'));
    await within(card).findByText(/kapalı zarfta/);
    await waitFor(() => expect(screen.getByTestId('your-bid').textContent).toContain('₺'));
    expect(screen.getByTestId('contracts').textContent).toContain('Henüz kazandığın ihale yok.');
    expect(screen.getByTestId('recent-tenders').textContent).toContain(
      'Henüz sonuçlanan ihale yok.',
    );
  });

  it('shows the server refusal of a duplicate bid', async () => {
    const server = renderGame();
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    const card = await screen.findByTestId('open-tender');
    // A bid from another device arrived after this board was read.
    const [id] = [...server.games.keys()];
    server.tender.bids.set(id!, server.tender.spec.estimate);
    fireEvent.click(within(card).getByTestId('bid-submit'));
    await within(card).findByText('Bu ihaleye zaten teklif verdin.');
  });

  it('asks for reputation before a bid', async () => {
    renderGame(
      memoryServer(3, 1_000, (s) => ({ ...s, reputationBp: TENDERS.minReputationBp - 1 })),
    );
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    await screen.findByTestId('open-tender');
    expect(screen.getByText(/en az %40 itibar/)).toBeTruthy();
    expect(screen.queryByTestId('bid-submit')).toBeNull();
  });

  it('lists contracts in progress', async () => {
    renderGame(
      memoryServer(3, 1_000, (s) => ({
        ...rich(s),
        contracts: {
          c1: {
            id: 'c1',
            tenderId: '7',
            kind: 'hospital',
            districtId: 'istanbul-kadikoy',
            m2: 4000,
            shareBp: 10_000,
            bid: 1_100_000_000n,
            cost: 1_000_000_000n,
            startedAtMs: 0,
            finishAtMs: 100 * DAY,
            dueAtMs: 100 * DAY,
            client: null,
            setback: null,
            status: 'running',
          },
        },
      })),
    );
    await screen.findByTestId('cash');
    await go('#/piyasa/ihale');
    await waitFor(() =>
      expect(screen.getByTestId('contracts').textContent).toContain(
        'Kadıköy (İstanbul) hastane inşaatı',
      ),
    );
    expect(screen.getByTestId('contracts').textContent).toContain('+%10,00');
  });
});

describe('Şirketim → Finans', () => {
  it('shows the statements and switches periods', async () => {
    const server = renderGame();
    await screen.findByTestId('cash');
    await go('#/sirketim/finans');
    const state = [...server.games.values()][0]!.state;
    await screen.findByTestId('income-statement');
    expect(screen.getByTestId('balance-equity').textContent).toBe(
      formatTL(balanceSheet(state).equity),
    );
    expect(screen.getByTestId('project-profits').textContent).toContain('Henüz proje yok.');
    fireEvent.click(screen.getByRole('radio', { name: 'Tümü' }));
    expect(screen.getByTestId('cash-closing').textContent).toBe(formatTL(state.cash));
    expect(screen.getByRole('radio', { name: 'Tümü' }).getAttribute('aria-checked')).toBe('true');
  });
});

describe('Zenginler and the weekly challenge', () => {
  it('ranks the company among the rival holdings on the server list', async () => {
    renderGame();
    await screen.findByTestId('cash');
    await waitFor(() =>
      expect(screen.getByTestId('rank').textContent).toBe(`#${RIVALS.length + 1}`),
    );
    await go('#/zenginler');
    const me = await screen.findByTestId('rich-player');
    expect(me.textContent).toContain('₺');
    expect(me.textContent).toContain('$');
    expect(screen.getByTestId('my-rank').textContent).toBe(
      `${RIVALS.length + 1}. sıra / ${RIVALS.length + 1}`,
    );
    expect(screen.getByRole('row', { name: /Lodos Holding/ }).textContent).toContain('Holding');
  });

  it('joins the challenge, plays it with its own cash and returns to the main game', async () => {
    const server = renderGame();
    await screen.findByTestId('cash');
    await go('#/zenginler/yarisma');
    const card = await screen.findByTestId('challenge-card');
    expect(card.textContent).toContain(formatTL(5_000_000_000n));
    expect(card.textContent).toContain('Kadıköy');
    expect(card.textContent).toContain('Bu hafta henüz katılmadın.');
    fireEvent.click(within(card).getByTestId('challenge-join'));
    const banner = await screen.findByTestId('challenge-banner');
    expect(banner.textContent).toContain('Kalan süre: 30 dk');
    expect(screen.getByTestId('cash').textContent).toBe('₺50\u00a0Mn');
    expect(window.location.hash).toBe('#/sehrim');
    // The shared markets are closed in the challenge.
    await go('#/piyasa/borsa');
    expect(screen.getByTestId('market-closed')).toBeTruthy();
    await go('#/piyasa/konut');
    expect(screen.queryByTestId('market-closed')).toBeNull();
    // Actions go to the challenge game.
    const plot = Object.values([...server.games.values()][0]!.challenge!.state.plots)[0]!;
    await go('#/zenginler/yarisma');
    await waitFor(() =>
      expect(screen.getByTestId('challenge-board').textContent).toContain('Konteyner İnşaat'),
    );
    expect(screen.getByTestId('challenge-card').textContent).toContain('Şu an yarışmadasın');
    expect(plot.districtId).toBe('istanbul-kadikoy');
    fireEvent.click(within(banner).getByRole('button', { name: 'Ana oyuna dön' }));
    await waitFor(() => expect(screen.queryByTestId('challenge-banner')).toBeNull());
    expect(screen.getByTestId('cash').textContent).toBe('₺10\u00a0Mn');
  });

  it('a finished challenge says so and refuses actions', async () => {
    const server = renderGame();
    await screen.findByTestId('cash');
    await go('#/zenginler/yarisma');
    fireEvent.click(
      within(await screen.findByTestId('challenge-card')).getByTestId('challenge-join'),
    );
    await screen.findByTestId('challenge-banner');
    server.clock.now += 31 * DAY;
    await go('#/zenginler/yarisma');
    await waitFor(() =>
      expect(screen.getByTestId('challenge-time').textContent).toBe(
        'Yarışma bitti. Skorun kaydedildi.',
      ),
    );
  });
});
