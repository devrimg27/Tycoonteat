import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  applyIntent,
  applyPatch,
  decodeBigints,
  restoreGame,
  saveGame,
  type GameState,
  type Intent,
  type StatePatch,
} from '@tycoon/game-core';
import { askedBase, SYNC_TTL_MS } from '../src/sync';
import { auth, guest, useHarness } from './harness';

const h = useHarness();

interface Answer {
  status: number;
  sync: { id: string; from?: string };
  version: number;
  state?: unknown;
  patch?: StatePatch;
  error?: string;
  size: number;
}

async function send(
  token: string,
  base: string | null,
  request: { method: 'GET' | 'POST'; url: string; payload?: string },
): Promise<Answer> {
  const res = await h.app.inject({
    ...request,
    headers: {
      ...auth(token),
      ...(base === null ? {} : { 'x-sync-base': base }),
      ...(request.payload === undefined
        ? {}
        : { 'content-type': 'application/json', 'idempotency-key': randomUUID() }),
    },
  });
  const body = JSON.parse(res.body, decodeBigints) as Omit<Answer, 'status' | 'size'>;
  return { ...body, status: res.statusCode, size: res.body.length };
}

/** What the device holds: the state and the base id it was told. */
function hold(held: { state: GameState; base: string } | null, answer: Answer) {
  if (answer.patch !== undefined) {
    expect(held?.base).toBe(answer.sync.from);
    return { state: applyPatch(held!.state, answer.patch), base: answer.sync.id };
  }
  return { state: restoreGame(answer.state), base: answer.sync.id };
}

const game = { method: 'GET' as const, url: '/api/game' };
const action = (version: number, intent: Intent) => ({
  method: 'POST' as const,
  url: '/api/game/actions',
  payload: JSON.stringify({ version, intent }),
});

function marketPlot(state: GameState): string {
  return Object.values(state.plots).find((p) => {
    if (p.owner !== 'market') return false;
    try {
      applyIntent(state, { type: 'buyPlot', plotId: p.id });
      return true;
    } catch {
      return false;
    }
  })!.id;
}

describe('sync by changes', () => {
  it('sends the whole state first, then only what changed, and the device ends up equal', async () => {
    const token = await guest(h);
    const first = await send(token, null, game);
    expect(first.state).toBeDefined();
    let held = hold(null, first);
    h.clock.now += 5_000;
    const next = await send(token, held.base, game);
    expect(next.patch).toBeDefined();
    expect(next.state).toBeUndefined();
    // Five seconds of play change a few parts, not the whole game.
    expect(next.size * 5).toBeLessThan(first.size);
    held = hold(held, next);
    const full = await send(token, null, game);
    expect(saveGame(held.state)).toBe(saveGame(restoreGame(full.state)));
    held = hold(held, full);
    // Actions answer with changes too, refused ones included.
    const plotId = marketPlot(held.state);
    const bought = await send(token, held.base, action(full.version, { type: 'buyPlot', plotId }));
    expect(bought.status).toBe(200);
    expect(Object.keys(bought.patch!.set)).toContain(`plots/${plotId}`);
    held = hold(held, bought);
    const stale = await send(token, held.base, action(0, { type: 'buyPlot', plotId }));
    expect(stale.status).toBe(409);
    expect(stale.error).toBe('VERSION_CONFLICT');
    held = hold(held, stale);
    const truth = await send(token, null, game);
    expect(saveGame(held.state)).toBe(saveGame(restoreGame(truth.state)));
  });

  it('sends the whole state for an unknown, outdated, malformed or expired base', async () => {
    const token = await guest(h);
    const first = await send(token, null, game);
    const second = await send(token, first.sync.id, game);
    expect(second.patch).toBeDefined();
    // The first base was replaced by the second.
    expect((await send(token, first.sync.id, game)).state).toBeDefined();
    expect((await send(token, 'nonsense', game)).state).toBeDefined();
    expect((await send(token, 'bad base!', game)).state).toBeDefined();
    const last = await send(token, null, game);
    // Each session has its own base.
    const other = await guest(h);
    expect((await send(other, last.sync.id, game)).state).toBeDefined();
    const key = [...(await h.redis.keys('sync:*'))];
    expect(key.length).toBeGreaterThan(0);
    const ttl = await h.redis.pttl(key[0]!);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(SYNC_TTL_MS);
  });

  it('reads only well formed base ids', () => {
    expect(askedBase('abc_DEF-123')).toBe('abc_DEF-123');
    expect(askedBase(undefined)).toBeNull();
    expect(askedBase(['a', 'b'])).toBeNull();
    expect(askedBase('')).toBeNull();
    expect(askedBase('x'.repeat(33))).toBeNull();
  });

  it('lets the app send the base header across origins', async () => {
    const res = await h.app.inject({
      method: 'OPTIONS',
      url: '/api/game',
      headers: {
        origin: 'capacitor://localhost',
        'access-control-request-method': 'GET',
        'access-control-request-headers': 'authorization,x-sync-base',
      },
    });
    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-headers']).toContain('x-sync-base');
  });
});
