import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { newGame, saveGame } from '@tycoon/game-core';
import { ApiError, httpServer, localTokenStore, parseSnapshot, TOKEN_KEY } from '../src/game/api';
import { boot, GameProvider, IMPORT_KEY, useGame, type GameApi } from '../src/game/GameContext';
import { memorySave, memoryServer, memoryStorage, memoryTokens } from './memoryServer';

afterEach(cleanup);

let keys = 0;
const newKey = () => `key-${++keys}`;

describe('boot', () => {
  it('creates a guest the first time and reuses the token afterwards', async () => {
    const server = memoryServer();
    const tokens = memoryTokens();
    const first = await boot(server, tokens, memorySave(null), memoryStorage(), newKey);
    expect(first.account.guest).toBe(true);
    expect(first.snapshot.version).toBe(0);
    expect(tokens.value).toBe(first.token);
    const again = await boot(server, tokens, memorySave(null), memoryStorage(), newKey);
    expect(again.token).toBe(first.token);
    expect(server.calls.filter((c) => c === 'guest')).toHaveLength(1);
  });

  it('starts a new guest when the stored token is no longer valid', async () => {
    const server = memoryServer();
    const tokens = memoryTokens('expired');
    const loaded = await boot(server, tokens, memorySave(null), memoryStorage(), newKey);
    expect(loaded.token).not.toBe('expired');
    expect(tokens.value).toBe(loaded.token);
  });

  it('passes other errors on', async () => {
    const server = memoryServer();
    server.failNext(1);
    await expect(
      boot(server, memoryTokens('t1'), memorySave(null), memoryStorage(), newKey),
    ).rejects.toThrow('Failed to fetch');
  });

  it('imports the local save once, then clears it and its key', async () => {
    const server = memoryServer(3, 10 * 60_000);
    const local = memorySave({
      json: saveGame(newGame({ seed: 8, companyName: 'Eski' })),
      savedAtRealMs: 0,
    });
    const storage = memoryStorage();
    const loaded = await boot(server, memoryTokens(), local, storage, newKey);
    expect(loaded.snapshot.state.company.name).toBe('Eski');
    expect(loaded.snapshot.state.nowMs).toBe(10 * 60_000);
    expect(loaded.account.importAvailable).toBe(false);
    expect(local.value).toBeNull();
    expect(storage.values.has(IMPORT_KEY)).toBe(false);
  });

  it('reuses the import key of an import that may have reached the server', async () => {
    const server = memoryServer();
    const tokens = memoryTokens();
    const storage = memoryStorage();
    const json = saveGame(newGame({ seed: 8, companyName: 'Eski' }));
    // The first boot's import reached the server but the answer was lost.
    const first = await boot(server, tokens, memorySave(null), storage, newKey);
    await server.importSave(first.token, json, 0, 'kept-key');
    storage.setItem(IMPORT_KEY, 'kept-key');
    server.games.get(server.tokens.get(first.token)!)!.importOpen = true;
    server.games.get(server.tokens.get(first.token)!)!.version = 0;
    const local = memorySave({ json, savedAtRealMs: 0 });
    const loaded = await boot(server, tokens, local, storage, newKey);
    expect(loaded.snapshot.state.company.name).toBe('Eski');
    expect(local.value).toBeNull();
  });

  it('keeps the local save when the account no longer takes an import', async () => {
    const server = memoryServer();
    const tokens = memoryTokens();
    const first = await boot(server, tokens, memorySave(null), memoryStorage(), newKey);
    await server.act(first.token, 0, { type: 'markAllRead' }, 'k-read');
    const local = memorySave({
      json: saveGame(newGame({ seed: 8, companyName: 'X' })),
      savedAtRealMs: 0,
    });
    const loaded = await boot(server, tokens, local, memoryStorage(), newKey);
    expect(loaded.snapshot.state.company.name).not.toBe('X');
    expect(local.value).not.toBeNull();
  });
});

function Probe({ onApi }: { onApi: (api: GameApi) => void }) {
  onApi(useGame());
  return null;
}

async function mount(server = memoryServer()) {
  let api: GameApi | null = null;
  render(
    <GameProvider
      server={server}
      tokens={memoryTokens()}
      localSave={memorySave(null)}
      storage={memoryStorage()}
      newKey={newKey}
      sleep={async () => {}}
      syncMs={20}
    >
      <Probe onApi={(a) => (api = a)} />
    </GameProvider>,
  );
  await waitFor(() => expect(api).not.toBeNull());
  return { server, api: () => api! };
}

describe('GameProvider actions', () => {
  it('applies an action on the server and shows the new version', async () => {
    const { api } = await mount();
    let result: unknown;
    await act(async () => {
      result = await api().act({ type: 'markAllRead' });
    });
    expect(result).not.toBeNull();
    expect(api().version).toBe(1);
    expect(api().error).toBeNull();
  });

  it('shows the server game and the code when an action is refused', async () => {
    const { api } = await mount();
    let result: unknown;
    await act(async () => {
      result = await api().act({ type: 'buyPlot', plotId: 'nope' });
    });
    expect(result).toBeNull();
    expect(api().error).toBe('NOT_FOUND');
    act(() => api().dismissError());
    expect(api().error).toBeNull();
  });

  it('takes the current game on a version conflict', async () => {
    const { server, api } = await mount();
    const [token] = [...server.tokens.keys()];
    await server.act(token!, 0, { type: 'markAllRead' }, 'other-device');
    await act(async () => {
      await api().act({ type: 'markAllRead' });
    });
    expect(api().error).toBe('VERSION_CONFLICT');
    expect(api().version).toBe(1);
  });

  it('retries network failures with the same key and gives up after three tries', async () => {
    const { server, api } = await mount();
    server.failNext(2);
    await act(async () => {
      await api().act({ type: 'markAllRead' });
    });
    expect(api().version).toBe(1);
    server.failNext(3);
    let result: unknown;
    await act(async () => {
      result = await api().act({ type: 'markAllRead' });
    });
    expect(result).toBeNull();
    expect(api().error).toBe('NETWORK');
  });

  it('follows the server clock while visible', async () => {
    const { server, api } = await mount();
    server.clock.now += 3 * 60_000;
    await waitFor(() => expect(api().state.nowMs).toBe(3 * 60_000));
  });

  it('links an email, signs in elsewhere and signs out to a new guest', async () => {
    const { server, api } = await mount();
    let code: unknown;
    await act(async () => {
      code = await api().linkEmail('a@b.co', 'secret123');
    });
    expect(code).toBeNull();
    expect(api().account.email).toBe('a@b.co');
    const owner = api().account.accountId;
    await act(async () => {
      await api().signOut();
    });
    await waitFor(() => expect(api().account.accountId).not.toBe(owner));
    await act(async () => {
      code = await api().loginEmail('a@b.co', 'wrong');
    });
    expect(code).toBe('WRONG_LOGIN');
    await act(async () => {
      code = await api().loginEmail('a@b.co', 'secret123');
    });
    expect(code).toBeNull();
    expect(api().account.accountId).toBe(owner);
    await act(async () => {
      code = await api().signInWithGoogle('id-token');
    });
    expect(code).toBe('GOOGLE_DISABLED');
    expect(server.games.size).toBe(2);
  });
});

describe('httpServer', () => {
  const state = newGame({ seed: 2, companyName: 'H' });
  const body = `{"version":4,"serverNowMs":9,"state":${saveGame(state)}}`;

  it('sends the token, the idempotency key and the intent', async () => {
    const seen: [string, RequestInit][] = [];
    const server = httpServer('/x', async (url, init) => {
      seen.push([String(url), init!]);
      return new Response(body);
    });
    const snap = await server.act('tok', 4, { type: 'markAllRead' }, 'kkkkkkkk');
    expect(snap.version).toBe(4);
    expect(snap.state.company.name).toBe('H');
    expect(seen[0]![0]).toBe('/x/game/actions');
    expect(seen[0]![1].headers).toEqual({
      authorization: 'Bearer tok',
      'content-type': 'application/json',
      'idempotency-key': 'kkkkkkkk',
    });
    expect(seen[0]![1].body).toBe('{"version":4,"intent":{"type":"markAllRead"}}');
  });

  it('turns error answers into ApiError with the code and any game', async () => {
    const answers = [
      new Response(`{"error":"VERSION_CONFLICT",${body.slice(1)}`, { status: 409 }),
      new Response('{"error":"WRONG_LOGIN"}', { status: 401 }),
      new Response('<html>bad gateway</html>', { status: 502 }),
    ];
    const server = httpServer('/x', async () => answers.shift()!);
    const conflict = await server.getGame('t').catch((e: unknown) => e);
    expect(conflict).toBeInstanceOf(ApiError);
    expect((conflict as ApiError).code).toBe('VERSION_CONFLICT');
    expect((conflict as ApiError).snapshot?.version).toBe(4);
    const login = await server.loginEmail('a', 'b').catch((e: unknown) => e);
    expect((login as ApiError).status).toBe(401);
    expect((login as ApiError).snapshot).toBeNull();
    const proxy = await server.config().catch((e: unknown) => e);
    expect((proxy as ApiError).code).toBe('generic');
  });

  it('covers every route', async () => {
    const calls: string[] = [];
    const server = httpServer('/api', async (url, init) => {
      calls.push(`${init!.method} ${String(url)}`);
      if (String(url).endsWith('/game') || String(url).endsWith('/import'))
        return new Response(body);
      return new Response('{}');
    });
    await server.config();
    await server.guest('A');
    await server.me('t');
    await server.linkEmail('t', 'e', 'p');
    await server.loginEmail('e', 'p');
    await server.google('id', 'A', null);
    await server.logout('t');
    await server.getGame('t');
    await server.importSave('t', '{}', 1, 'kkkkkkkk');
    expect(calls).toEqual([
      'GET /api/config',
      'POST /api/auth/guest',
      'GET /api/auth/me',
      'POST /api/auth/email/link',
      'POST /api/auth/email/login',
      'POST /api/auth/google',
      'POST /api/auth/logout',
      'GET /api/game',
      'POST /api/game/import',
    ]);
  });

  it('parses snapshots with bigints and keeps the token on the device', () => {
    expect(parseSnapshot(body).state.cash).toBe(state.cash);
    const store = localTokenStore(localStorage);
    store.set('abc');
    expect(localStorage.getItem(TOKEN_KEY)).toBe('abc');
    expect(store.get()).toBe('abc');
    store.clear();
    expect(store.get()).toBeNull();
  });
});
