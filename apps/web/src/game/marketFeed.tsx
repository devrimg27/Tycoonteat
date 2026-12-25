/**
 * The shared market as this screen sees it: a snapshot on connect, then live ticks, trades and
 * news over a WebSocket (reconnecting on its own). Prices here are for display and previews; the
 * server fills every order at its own price.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { MARKET_ASSETS, type MarketAsset, type MarketPrices } from '@tycoon/economy';
import { apiBase, liveUrl } from './endpoint';

export interface MarketNews {
  id: number;
  atMs: number;
  kind: 'trade' | 'intervention';
  asset: MarketAsset;
  side: 'buy' | 'sell';
  usdCents: bigint;
  moveBp: number;
}

/** A message from the game's owner to every player. */
export interface Announcement {
  id: number;
  text: string;
  endsAtMs: number;
}

export interface MarketSnapshot {
  atMs: number;
  prices: MarketPrices;
  depths: Record<MarketAsset, bigint>;
  activePlayers: number;
  history: Record<MarketAsset, [number, bigint][]>;
  news: MarketNews[];
  announcements: Announcement[];
}

/** Points kept per asset for the charts; news items kept for the list. */
export const HISTORY_LIMIT = 120;
export const NEWS_LIMIT = 20;

type Json = Record<string, unknown>;

function bigints(raw: unknown): Record<MarketAsset, bigint> {
  const out = {} as Record<MarketAsset, bigint>;
  for (const asset of MARKET_ASSETS) {
    const value = (raw as Record<string, string | undefined>)[asset];
    if (value === undefined) throw new Error(`market message without ${asset}`);
    out[asset] = BigInt(value);
  }
  return out;
}

export function parseNews(raw: unknown): MarketNews {
  const n = raw as Json;
  return {
    id: n['id'] as number,
    atMs: n['atMs'] as number,
    kind: n['kind'] as MarketNews['kind'],
    asset: n['asset'] as MarketAsset,
    side: n['side'] as MarketNews['side'],
    usdCents: BigInt(n['usdCents'] as string),
    moveBp: n['moveBp'] as number,
  };
}

function parseAnnouncements(raw: unknown): Announcement[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Json[]).map((a) => ({
    id: a['id'] as number,
    text: a['text'] as string,
    endsAtMs: a['endsAtMs'] as number,
  }));
}

/** Reads the server's market snapshot (bigints arrive as decimal strings). */
export function parseMarketSnapshot(raw: unknown): MarketSnapshot {
  const s = raw as Json;
  const history = {} as MarketSnapshot['history'];
  const rawHistory = s['history'] as Record<string, [number, string][]>;
  for (const asset of MARKET_ASSETS) {
    history[asset] = (rawHistory[asset] ?? []).map(([at, p]) => [at, BigInt(p)]);
  }
  return {
    atMs: s['atMs'] as number,
    prices: bigints(s['prices']),
    depths: bigints(s['depths']),
    activePlayers: s['activePlayers'] as number,
    history,
    news: (s['news'] as unknown[]).map(parseNews),
    announcements: parseAnnouncements(s['announcements']),
  };
}

function withPoint(
  history: MarketSnapshot['history'],
  asset: MarketAsset,
  point: [number, bigint],
): MarketSnapshot['history'] {
  return { ...history, [asset]: [...history[asset], point].slice(-HISTORY_LIMIT) };
}

/** Applies one live message to the snapshot. Unknown messages change nothing. */
export function applyLive(snapshot: MarketSnapshot | null, raw: unknown): MarketSnapshot | null {
  const m = raw as Json;
  if (m['type'] === 'snapshot') return parseMarketSnapshot(m['snapshot']);
  if (snapshot === null) return null;
  if (m['type'] === 'tick') {
    const view = m['view'] as Json;
    const prices = bigints(view['prices']);
    let history = snapshot.history;
    for (const asset of MARKET_ASSETS) {
      history = withPoint(history, asset, [view['atMs'] as number, prices[asset]]);
    }
    return {
      ...snapshot,
      atMs: view['atMs'] as number,
      prices,
      depths: bigints(view['depths']),
      activePlayers: view['activePlayers'] as number,
      history,
    };
  }
  if (m['type'] === 'trade') {
    const asset = m['asset'] as MarketAsset;
    const price = BigInt(m['price'] as string);
    return {
      ...snapshot,
      prices: { ...snapshot.prices, [asset]: price },
      history: withPoint(snapshot.history, asset, [m['atMs'] as number, price]),
    };
  }
  if (m['type'] === 'notices') {
    return { ...snapshot, announcements: parseAnnouncements(m['announcements']) };
  }
  if (m['type'] === 'news') {
    const item = parseNews(m['item']);
    if (snapshot.news.some((n) => n.id === item.id)) return snapshot;
    return { ...snapshot, news: [item, ...snapshot.news].slice(0, NEWS_LIMIT) };
  }
  return snapshot;
}

/** The part of a WebSocket the feed uses; injectable for tests. */
export interface FeedSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  close(): void;
}

export type ConnectFeed = () => FeedSocket;

export type FeedStatus = 'connecting' | 'live' | 'offline';

export interface MarketFeed {
  snapshot: MarketSnapshot | null;
  status: FeedStatus;
}

const FeedContext = createContext<MarketFeed>({ snapshot: null, status: 'connecting' });

/** Opens the live feed on the page's own origin (Vite proxies /api in development). */
export function connectLive(): FeedSocket {
  const ws = new WebSocket(liveUrl(apiBase(), window.location));
  const socket: FeedSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    close: () => ws.close(),
  };
  ws.onopen = () => socket.onopen?.();
  ws.onmessage = (event) => socket.onmessage?.({ data: event.data });
  ws.onclose = () => socket.onclose?.();
  return socket;
}

const RETRY_MS = [1_000, 2_000, 5_000, 10_000];

export function MarketProvider({
  children,
  connect = connectLive,
}: {
  children: ReactNode;
  connect?: ConnectFeed;
}) {
  const [feed, setFeed] = useState<MarketFeed>({ snapshot: null, status: 'connecting' });
  useEffect(() => {
    let socket: FeedSocket | null = null;
    let retry: number | undefined;
    let failures = 0;
    let stopped = false;
    const open = () => {
      socket = connect();
      socket.onopen = () => {
        failures = 0;
      };
      socket.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        const message = JSON.parse(event.data) as unknown;
        setFeed((current) => ({ snapshot: applyLive(current.snapshot, message), status: 'live' }));
      };
      socket.onclose = () => {
        if (stopped) return;
        setFeed((current) => ({ ...current, status: 'offline' }));
        retry = window.setTimeout(open, RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
        failures++;
      };
    };
    open();
    return () => {
      stopped = true;
      window.clearTimeout(retry);
      socket?.close();
    };
  }, [connect]);
  return <FeedContext.Provider value={feed}>{children}</FeedContext.Provider>;
}

/** The live market (a `connecting` feed with no snapshot outside a MarketProvider). */
export function useMarket(): MarketFeed {
  return useContext(FeedContext);
}
