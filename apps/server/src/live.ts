/**
 * Live market feed. Every server publishes market events to one Redis channel and forwards what
 * it hears on that channel to its own WebSocket clients, so players on any server see every
 * tick, trade and news item.
 */
import type { Redis } from 'ioredis';
import type { MarketAsset, StockPrices } from '@tycoon/economy';
import type { MarketView, NewsItem } from './market';
import type { Announcement } from './notices';

export const MARKET_CHANNEL = 'tycoon:market';

export type LiveMessage =
  | { type: 'tick'; view: MarketView }
  | { type: 'trade'; atMs: number; asset: MarketAsset; price: bigint }
  | { type: 'news'; item: NewsItem }
  | { type: 'stocks'; atMs: number; prices: StockPrices }
  | { type: 'tenders'; atMs: number }
  /** The owner changed maintenance, announcements or gifts; the running announcements. */
  | { type: 'notices'; announcements: Announcement[] };

/** JSON with bigints as decimal strings. */
export function liveJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));
}

export async function publish(redis: Redis, message: LiveMessage): Promise<void> {
  await redis.publish(MARKET_CHANNEL, liveJson(message));
}

export interface LiveSocket {
  send(data: string): void;
  readonly readyState: number;
}

const OPEN = 1;

/** The WebSocket clients of this server, fed from the Redis channel. */
export class LiveHub {
  private readonly clients = new Set<LiveSocket>();

  /** `onMessage` hears the type of every message, for what the server itself must do. */
  constructor(
    private readonly subscriber: Redis,
    private readonly onMessage: (type: LiveMessage['type']) => void = () => undefined,
  ) {}

  async start(): Promise<void> {
    this.subscriber.on('message', (channel: string, payload: string) => {
      if (channel !== MARKET_CHANNEL) return;
      this.onMessage((JSON.parse(payload) as LiveMessage).type);
      this.broadcast(payload);
    });
    await this.subscriber.subscribe(MARKET_CHANNEL);
  }

  add(socket: LiveSocket): void {
    this.clients.add(socket);
  }

  remove(socket: LiveSocket): void {
    this.clients.delete(socket);
  }

  get size(): number {
    return this.clients.size;
  }

  broadcast(payload: string): void {
    for (const socket of this.clients) {
      if (socket.readyState === OPEN) socket.send(payload);
    }
  }

  stop(): void {
    this.subscriber.disconnect();
  }
}
