import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  MARKET_ASSETS,
  equilibriumPrices,
  marketDepth,
  priceBand,
  type MarketAsset,
} from '@tycoon/economy';
import { App } from '../src/App';
import { sparkPoints } from '../src/components/Sparkline';
import {
  changeBp,
  formatChangeBp,
  formatLots,
  formatQuote,
  isFx,
  newsText,
  usdSize,
} from '../src/game/exchange';
import { GameProvider } from '../src/game/GameContext';
import {
  HISTORY_LIMIT,
  MarketProvider,
  NEWS_LIMIT,
  applyLive,
  parseMarketSnapshot,
  useMarket,
  type FeedSocket,
  type MarketNews,
} from '../src/game/marketFeed';
import { tickerItems } from '../src/game/ticker';
import { marketTab } from '../src/screens/MarketScreen';
import { newGame } from '@tycoon/game-core';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from './memoryServer';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.location.hash = '';
});

function perAsset(value: (asset: MarketAsset) => string): Record<string, string> {
  return Object.fromEntries(MARKET_ASSETS.map((a) => [a, value(a)]));
}

/** The server's snapshot JSON for these prices (bigints as decimal strings). */
function snapshotJson(
  prices: Record<MarketAsset, bigint> = equilibriumPrices(),
  extra: { news?: unknown[]; history?: Record<string, [number, string][]>; players?: number } = {},
) {
  return {
    atMs: 10_000,
    prices: perAsset((a) => prices[a].toString()),
    depths: perAsset((a) => marketDepth(a, extra.players ?? 1).toString()),
    activePlayers: extra.players ?? 1,
    tickMs: 10_000,
    history: extra.history ?? {},
    news: extra.news ?? [],
  };
}

function newsJson(id: number, over: Partial<Record<string, unknown>> = {}) {
  return {
    id,
    atMs: 20_000,
    kind: 'trade',
    asset: 'eur_try',
    side: 'buy',
    usdCents: '200000000000',
    moveBp: 300,
    ...over,
  };
}

function news(over: Partial<MarketNews> = {}): MarketNews {
  return {
    id: 1,
    atMs: 0,
    kind: 'trade',
    asset: 'eur_try',
    side: 'buy',
    usdCents: 200_000_000_000n,
    moveBp: 300,
    ...over,
  };
}

/** A hand-driven live feed: every connect makes a socket the test can talk through. */
function fakeFeed() {
  const sockets: (FeedSocket & { closed: boolean })[] = [];
  const connect = () => {
    const socket = {
      onopen: null,
      onmessage: null,
      onclose: null,
      closed: false,
      close() {
        socket.closed = true;
      },
    } as FeedSocket & { closed: boolean };
    sockets.push(socket);
    return socket;
  };
  const last = () => sockets[sockets.length - 1]!;
  const send = (message: unknown) =>
    act(() => {
      last().onmessage?.({ data: JSON.stringify(message) });
    });
  return { sockets, connect, last, send };
}

describe('exchange formatting', () => {
  it('quotes FX with four decimals and the rest per unit', () => {
    expect(isFx('usd_try')).toBe(true);
    expect(isFx('gold')).toBe(false);
    expect(formatQuote('usd_try', 4_250_000n)).toBe('₺42,5000');
    expect(formatQuote('eur_try', 4_950_123n)).toBe('₺49,5012');
    expect(formatQuote('gold', 545_000n)).toBe('₺5.450');
    expect(formatQuote('rebar', 2_500_000n)).toBe('₺25.000');
    expect(formatLots('usd_try', 1_250n)).toBe('1.250 bin $');
    expect(formatLots('cement', 3n)).toBe('3 ton');
  });

  it('formats signed changes and the change over the chart', () => {
    expect(formatChangeBp(123)).toBe('+%1,23');
    expect(formatChangeBp(-5)).toBe('−%0,05');
    expect(formatChangeBp(0)).toBe('%0,00');
    expect(changeBp([], 100n)).toBe(0);
    expect(changeBp([[0, 0n]], 100n)).toBe(0);
    expect(changeBp([[0, 100n]], 110n)).toBe(1_000);
    expect(changeBp([[0, 100n]], 97n)).toBe(-300);
  });

  it('writes dollar sizes in words', () => {
    expect(usdSize(200_000_000_000n)).toBe('2 milyar dolarlık');
    expect(usdSize(125_000_000n)).toBe('1,2 milyon dolarlık');
    expect(usdSize(150_000_000_000_000n)).toBe('1.500 milyar dolarlık');
    expect(usdSize(4_500_000n)).toBe('45 bin dolarlık');
    expect(usdSize(50_000n)).toBe('500 dolarlık');
  });

  it('turns market news into ticker sentences', () => {
    expect(newsText(news())).toBe('Bir oyuncu 2 milyar dolarlık euro aldı, kur %3 yükseldi.');
    expect(
      newsText(news({ asset: 'gold', side: 'sell', usdCents: 4_500_000n, moveBp: -125 })),
    ).toBe('Bir oyuncu 45 bin dolarlık altın sattı, fiyat %1,2 geriledi.');
    expect(
      newsText(news({ kind: 'intervention', asset: 'usd_try', side: 'sell', moveBp: -80 })),
    ).toBe('Merkez Bankası piyasaya girdi: dolar sattı, kur %0,8 geriledi.');
  });

  it('draws sparkline points across the box', () => {
    expect(sparkPoints([], 120, 32)).toBe('');
    expect(sparkPoints([5n], 120, 32)).toBe('0.0,16.0');
    expect(sparkPoints([7n, 7n], 120, 32)).toBe('0.0,16.0 120.0,16.0');
    expect(sparkPoints([10n, 20n, 15n], 120, 32)).toBe('0.0,30.0 60.0,2.0 120.0,16.0');
  });

  it('picks the Piyasa tab from the hash', () => {
    expect(marketTab('#/piyasa')).toBe('exchange');
    expect(marketTab('#/piyasa/konut')).toBe('housing');
    expect(marketTab('')).toBe('exchange');
  });
});

describe('live market feed', () => {
  it('parses the snapshot and applies ticks, trades and news', () => {
    const prices = equilibriumPrices();
    const base = parseMarketSnapshot(
      snapshotJson(prices, { history: { gold: [[5_000, '540000']] }, news: [newsJson(1)] }),
    );
    expect(base.prices.usd_try).toBe(4_250_000n);
    expect(base.depths.usd_try).toBe(marketDepth('usd_try', 1));
    expect(base.history.gold).toEqual([[5_000, 540_000n]]);
    expect(base.history.usd_try).toEqual([]);
    expect(base.news[0]?.usdCents).toBe(200_000_000_000n);
    expect(applyLive(null, { type: 'tick' })).toBeNull();
    expect(applyLive(base, { type: 'other' })).toBe(base);
    expect(() =>
      applyLive(null, { type: 'snapshot', snapshot: { prices: {}, history: {} } }),
    ).toThrow('market message without usd_try');

    const ticked = applyLive(base, {
      type: 'tick',
      view: {
        atMs: 20_000,
        prices: perAsset((a) => (prices[a] + 1n).toString()),
        depths: perAsset((a) => marketDepth(a, 3).toString()),
        activePlayers: 3,
      },
    })!;
    expect(ticked.atMs).toBe(20_000);
    expect(ticked.activePlayers).toBe(3);
    expect(ticked.prices.cement).toBe(prices.cement + 1n);
    expect(ticked.history.gold).toEqual([
      [5_000, 540_000n],
      [20_000, 545_001n],
    ]);

    const traded = applyLive(ticked, {
      type: 'trade',
      asset: 'usd_try',
      price: '4300000',
      atMs: 21_000,
    })!;
    expect(traded.prices.usd_try).toBe(4_300_000n);
    expect(traded.prices.eur_try).toBe(ticked.prices.eur_try);
    expect(traded.history.usd_try.at(-1)).toEqual([21_000, 4_300_000n]);

    const withNews = applyLive(traded, {
      type: 'news',
      item: newsJson(2, { kind: 'intervention' }),
    })!;
    expect(withNews.news.map((n) => n.id)).toEqual([2, 1]);
    expect(applyLive(withNews, { type: 'news', item: newsJson(2) })).toBe(withNews);
  });

  it('keeps the chart and the news list bounded', () => {
    let s = parseMarketSnapshot(snapshotJson());
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
      s = applyLive(s, { type: 'trade', asset: 'gold', price: String(500_000 + i), atMs: i })!;
    }
    for (let i = 0; i < NEWS_LIMIT + 5; i++) {
      s = applyLive(s, { type: 'news', item: newsJson(100 + i) })!;
    }
    expect(s.history.gold).toHaveLength(HISTORY_LIMIT);
    expect(s.history.gold.at(-1)).toEqual([HISTORY_LIMIT + 4, BigInt(500_000 + HISTORY_LIMIT + 4)]);
    expect(s.news).toHaveLength(NEWS_LIMIT);
    expect(s.news[0]?.id).toBe(100 + NEWS_LIMIT + 4);
  });

  it('goes live on a message, reconnects with back-off and closes on unmount', async () => {
    vi.useFakeTimers();
    const feed = fakeFeed();
    const seen: string[] = [];
    function Probe() {
      const { snapshot, status } = useMarket();
      seen.push(status);
      return <p data-testid="probe">{`${status}:${snapshot?.prices.usd_try ?? '-'}`}</p>;
    }
    const view = render(
      <MarketProvider connect={feed.connect}>
        <Probe />
      </MarketProvider>,
    );
    const probe = () => screen.getByTestId('probe').textContent;
    expect(probe()).toBe('connecting:-');
    act(() => feed.last().onopen?.());
    await feed.send({ type: 'snapshot', snapshot: snapshotJson() });
    expect(probe()).toBe('live:4250000');
    act(() => feed.last().onmessage?.({ data: new ArrayBuffer(2) }));
    expect(probe()).toBe('live:4250000');

    act(() => feed.last().onclose?.());
    expect(probe()).toBe('offline:4250000');
    expect(feed.sockets).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(feed.sockets).toHaveLength(2);
    // Failing again waits longer each time, up to ten seconds.
    act(() => feed.last().onclose?.());
    act(() => {
      vi.advanceTimersByTime(1_999);
    });
    expect(feed.sockets).toHaveLength(2);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(feed.sockets).toHaveLength(3);
    for (const wait of [5_000, 10_000, 10_000]) {
      act(() => feed.last().onclose?.());
      act(() => {
        vi.advanceTimersByTime(wait);
      });
    }
    expect(feed.sockets).toHaveLength(6);
    await feed.send({ type: 'tick', view: { ...snapshotJson(), atMs: 30_000 } });
    expect(probe()).toBe('live:4250000');

    view.unmount();
    expect(feed.last().closed).toBe(true);
    act(() => feed.last().onclose?.());
    act(() => {
      vi.advanceTimersByTime(20_000);
    });
    expect(feed.sockets).toHaveLength(6);
  });

  it('defaults to connecting with no snapshot outside a provider', () => {
    function Probe() {
      const { snapshot, status } = useMarket();
      return <p data-testid="probe">{`${status}:${snapshot === null}`}</p>;
    }
    render(<Probe />);
    expect(screen.getByTestId('probe').textContent).toBe('connecting:true');
  });

  it('puts the two newest market news and both rates in the ticker', () => {
    const s = newGame({ seed: 4, companyName: 'Test' });
    const items = tickerItems(s, [news({ id: 3 }), news({ id: 2, asset: 'gold' }), news()]);
    // A new company: only the district of its starter plots.
    expect(items).toHaveLength(1 + 2 + 2 + 1);
    expect(items[1]).toBe('Bir oyuncu 2 milyar dolarlık euro aldı, kur %3 yükseldi.');
    expect(items[2]).toContain('altın aldı, fiyat %3 yükseldi');
    expect(items[3]).toBe('USD/TRY ₺42,5000');
  });
});

describe('Piyasa screen', () => {
  function renderGame() {
    const server = memoryServer(3, 1_000);
    const feed = fakeFeed();
    render(
      <GameProvider
        server={server}
        tokens={memoryTokens()}
        localSave={memorySave(null)}
        storage={memoryStorage()}
      >
        <MarketProvider connect={feed.connect}>
          <App />
        </MarketProvider>
      </GameProvider>,
    );
    return { server, feed };
  }

  async function openMarket() {
    const game = renderGame();
    await screen.findByTestId('cash');
    await act(async () => {
      window.location.hash = '#/piyasa';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    return game;
  }

  it('waits for the feed, then shows quotes, the cost index and the news', async () => {
    const { feed } = await openMarket();
    expect(screen.getByTestId('market-waiting')).toBeTruthy();
    expect(screen.getByTestId('head-rate').textContent).toBe('₺42,5000');
    const prices = { ...equilibriumPrices(), rebar: 3_000_000n, cement: 270_000n };
    await feed.send({
      type: 'snapshot',
      snapshot: snapshotJson(prices, {
        players: 4,
        news: [newsJson(1)],
        history: { usd_try: [[0, '4200000']], gold: [[0, '550000']] },
      }),
    });
    expect(screen.getByTestId('feed-status').textContent).toBe('Canlı');
    expect(screen.getByText('4 aktif oyuncu')).toBeTruthy();
    expect(screen.getByTestId('cost-index').textContent).toBe('İnşaat maliyet endeksi: +%1,60');
    expect(screen.getByTestId('price-rebar').textContent).toBe('₺30.000');
    expect(screen.getByTestId('quote-usd_try').textContent).toContain('+%1,19');
    expect(screen.getByTestId('quote-gold').textContent).toContain('−%0,90');
    expect(screen.getByTestId('quote-usd_try').querySelector('.sparkline.up')).toBeTruthy();
    expect(screen.getByTestId('quote-gold').querySelector('.sparkline.down')).toBeTruthy();
    expect(screen.getByTestId('quote-eur_try').querySelector('.sparkline.flat')).toBeTruthy();
    expect(screen.getByTestId('market-news').textContent).toContain(
      'Bir oyuncu 2 milyar dolarlık euro aldı, kur %3 yükseldi.',
    );
    expect(screen.getByTestId('portfolio').textContent).toContain('Henüz döviz');
    act(() => feed.last().onclose?.());
    expect(screen.getByTestId('feed-status').textContent).toContain('Bağlantı koptu');
  });

  it('previews, buys and sells at the server price and lists the position', async () => {
    const { feed, server } = await openMarket();
    await feed.send({ type: 'snapshot', snapshot: snapshotJson(server.prices) });
    expect(screen.getByTestId('order-total').textContent).toBe('₺425.000,10');
    const cashBefore = screen.getByTestId('cash').textContent;
    fireEvent.click(screen.getByTestId('trade-submit'));
    expect(await screen.findByText('10 bin $ alındı: ₺425.000,10')).toBeTruthy();
    expect(screen.getByTestId('cash').textContent).not.toBe(cashBefore);
    expect(server.prices.usd_try).toBeGreaterThan(4_250_000n);
    expect(screen.getByTestId('quote-usd_try').textContent).toContain('Elindeki: 10 bin $');
    expect(screen.getByTestId('portfolio').textContent).toContain('Dolar');

    // Typing keeps digits only; an empty field cannot be sent.
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: 'a' } });
    expect((input as HTMLInputElement).value).toBe('');
    expect(screen.getByTestId('trade-submit')).toHaveProperty('disabled', true);

    fireEvent.click(screen.getByRole('radio', { name: 'Sat' }));
    fireEvent.change(input, { target: { value: '11' } });
    expect(screen.getByText('Elinde bu kadar yok.')).toBeTruthy();
    expect(screen.getByTestId('trade-submit')).toHaveProperty('disabled', true);
    fireEvent.change(input, { target: { value: '10' } });
    fireEvent.click(screen.getByTestId('trade-submit'));
    expect(await screen.findByText(/^10 bin \$ satıldı: ₺42[0-9.]+,[0-9]{2}$/)).toBeTruthy();
    expect(screen.getByTestId('portfolio').textContent).toContain('Henüz döviz');
  });

  it('blocks orders beyond the band, the position limit or the cash', async () => {
    const { feed, server } = await openMarket();
    await feed.send({ type: 'snapshot', snapshot: snapshotJson(server.prices) });
    const input = screen.getByRole('textbox');
    fireEvent.change(input, { target: { value: '900000000' } });
    expect(screen.getByTestId('order-ticket').textContent).toContain('Şu an en fazla');
    fireEvent.change(input, { target: { value: '1000001' } });
    expect(screen.getByText('Bu varlıkta pozisyon sınırına ulaştın.')).toBeTruthy();
    fireEvent.change(input, { target: { value: '1000' } });
    expect(screen.getByText('Yeterli nakit yok.')).toBeTruthy();
    // Selecting another asset starts a fresh ticket for it.
    fireEvent.click(screen.getByTestId('quote-cement'));
    expect(screen.getByTestId('order-ticket').textContent).toContain('Çimento (ton)');
    expect((screen.getByRole('textbox') as HTMLInputElement).value).toBe('10');
  });

  it('reports a refusal when the price moved to the band edge after the preview', async () => {
    const { feed, server } = await openMarket();
    await feed.send({ type: 'snapshot', snapshot: snapshotJson(server.prices) });
    server.prices.usd_try = priceBand('usd_try').high;
    fireEvent.click(screen.getByTestId('trade-submit'));
    expect(await screen.findByText(/Şu an en fazla 0 bin \$\./)).toBeTruthy();
  });

  it('keeps quiet when the order fails for another reason', async () => {
    const { feed, server } = await openMarket();
    await feed.send({ type: 'snapshot', snapshot: snapshotJson(server.prices) });
    server.failNext(5);
    fireEvent.click(screen.getByTestId('trade-submit'));
    await waitFor(
      () => expect(screen.getByTestId('trade-submit')).toHaveProperty('disabled', false),
      {
        timeout: 10_000,
      },
    );
    expect(screen.queryByRole('status', { name: /alındı/ })).toBeNull();
    expect(screen.getByTestId('order-ticket').textContent).not.toContain('alındı');
  }, 15_000);

  it('shows the housing tab', async () => {
    await openMarket();
    await act(async () => {
      window.location.hash = '#/piyasa/konut';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByText('2+1 daire m² fiyatı')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Konut' }).getAttribute('aria-current')).toBe('page');
  });
});
