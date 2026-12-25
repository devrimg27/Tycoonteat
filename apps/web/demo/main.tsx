/**
 * Preview build: the real app on a server that runs in the browser (test/memoryServer.ts), so the
 * game can be opened from a static page without apps/server. The game rules are game-core's; the
 * shared markets, rich list and tenders are a single-player copy (prices only move by your own
 * orders, one tender, rivals at their base wealth). The game is kept in this browser's
 * localStorage. Not part of the shipped app.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/rubik/400.css';
import '@fontsource/rubik/500.css';
import '@fontsource/rubik/700.css';
import '../src/styles.css';
import '../src/premium.css';
import { marketDepth, MARKET_ASSETS, type StockSymbol } from '@tycoon/economy';
import { loadGame, saveGame } from '@tycoon/game-core';
import { App } from '../src/App';
import { BridgeProvider } from '../src/native/BridgeContext';
import { deviceBridge } from '../src/native/device';
import { indexedDbLastSeen } from '../src/native/lastSeen';
import { GameProvider } from '../src/game/GameContext';
import type { GameServer } from '../src/game/api';
import { MarketProvider, type FeedSocket } from '../src/game/marketFeed';
import { tr } from '../src/i18n/tr';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from '../test/memoryServer';

const KEY = 'tycoon.preview.v1';

interface KeptGame {
  json: string;
  version: number;
  savedAt: number;
}

interface Kept {
  main: KeptGame;
  challenge?: KeptGame;
  /** The games of the countries abroad, by country. */
  abroad?: Record<string, KeptGame>;
  prices: Record<string, string>;
  stockPrices: Record<string, string>;
  positions: Record<string, string>;
}

function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`preview: no ${what}`);
  return value;
}

function read(): Kept | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null ? null : (JSON.parse(raw) as Kept);
  } catch {
    return null;
  }
}

const server = memoryServer(Date.now() % 1_000_000, Date.now());
const { token } = await server.guest(tr.defaultCompanyName);
const id = must(server.tokens.get(token), 'account');
const kept = read();
if (kept !== null) {
  try {
    const g = must(server.games.get(id), 'game');
    g.state = loadGame(kept.main.json);
    g.version = kept.main.version;
    g.savedAt = kept.main.savedAt;
    g.importOpen = false;
    const game = (k: KeptGame) => ({
      state: loadGame(k.json),
      version: k.version,
      savedAt: k.savedAt,
      importOpen: false,
      email: null,
      password: null,
      keys: new Map<string, number>(),
    });
    if (kept.challenge !== undefined) g.challenge = game(kept.challenge);
    g.abroad = Object.fromEntries(
      Object.entries(kept.abroad ?? {}).map(([country, k]) => [country, game(k)]),
    );
    for (const [k, v] of Object.entries(kept.prices))
      (server.prices as Record<string, bigint>)[k] = BigInt(v);
    for (const [k, v] of Object.entries(kept.stockPrices))
      (server.stockPrices as Record<string, bigint>)[k] = BigInt(v);
    const mine = new Map<StockSymbol, bigint>();
    for (const [k, v] of Object.entries(kept.positions)) mine.set(k as StockSymbol, BigInt(v));
    server.positions.set(id, mine);
  } catch {
    // An unreadable save starts a new game.
  }
}

function keep(): void {
  const g = must(server.games.get(id), 'game');
  const strings = (o: Record<string, bigint>) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.toString()]));
  const game = (of: { state: typeof g.state; version: number; savedAt: number }): KeptGame => ({
    json: saveGame(of.state),
    version: of.version,
    savedAt: of.savedAt,
  });
  const value: Kept = {
    main: game(g),
    abroad: Object.fromEntries(
      Object.entries(g.abroad ?? {}).map(([country, branch]) => [country, game(branch)]),
    ),
    prices: strings(server.prices),
    stockPrices: strings(server.stockPrices),
    positions: strings(Object.fromEntries(server.positions.get(id) ?? new Map())),
  };
  if (g.challenge !== undefined) value.challenge = game(g.challenge);
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // No storage in this browser: the game lasts until the page closes.
  }
}

/** Every call runs on the real clock and keeps the game afterwards. */
const live = new Proxy(server, {
  get(target, prop, receiver) {
    const value = Reflect.get(target, prop, receiver) as unknown;
    if (typeof value !== 'function') return value;
    return async (...args: unknown[]) => {
      target.clock.now = Date.now();
      const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(target, args);
      keep();
      return result;
    };
  },
}) as GameServer;

/** The market feed: this server's prices, sent again every 10 seconds. */
function feed(): FeedSocket {
  const socket: FeedSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    close: () => clearInterval(timer),
  };
  const send = () => {
    const strings = (f: (a: (typeof MARKET_ASSETS)[number]) => bigint) =>
      Object.fromEntries(MARKET_ASSETS.map((a) => [a, f(a).toString()]));
    socket.onmessage?.({
      data: JSON.stringify({
        type: 'snapshot',
        snapshot: {
          atMs: Date.now(),
          prices: strings((a) => server.prices[a]),
          depths: strings((a) => marketDepth(a, 1)),
          activePlayers: 1,
          history: {},
          news: [],
        },
      }),
    });
  };
  const timer = setInterval(send, 10_000);
  setTimeout(() => {
    socket.onopen?.();
    send();
  }, 0);
  return socket;
}

const bridge = await deviceBridge();

createRoot(must(document.getElementById('root'), '#root')).render(
  <StrictMode>
    <BridgeProvider bridge={bridge} lastSeen={indexedDbLastSeen()}>
      <GameProvider
        server={live}
        tokens={memoryTokens(token)}
        localSave={memorySave(null)}
        storage={memoryStorage()}
      >
        <MarketProvider connect={feed}>
          <App />
        </MarketProvider>
      </GameProvider>
    </BridgeProvider>
  </StrictMode>,
);
