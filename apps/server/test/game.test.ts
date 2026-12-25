import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adDay } from '@tycoon/economy';
import { eq } from 'drizzle-orm';
import {
  applyIntent,
  grantProduct,
  loadGame,
  newGame,
  passTime,
  saveGame,
  type GameState,
  type Intent,
} from '@tycoon/game-core';
import { accounts, games } from '../src/db/schema';
import { passFrom } from '../src/games';
import { act, auth, getGame, guest, snapshot, useHarness } from './harness';

const h = useHarness({ checkpointMs: 60_000 });
const MINUTE = 60_000;

/** A market plot of the district that the company can buy at the asking price right now. */
function marketPlot(state: GameState, districtId = 'istanbul-esenyurt'): string {
  return Object.values(state.plots).find((p) => {
    if (p.districtId !== districtId || p.owner !== 'market') return false;
    try {
      applyIntent(state, { type: 'buyPlot', plotId: p.id });
      return true;
    } catch {
      return false;
    }
  })!.id;
}

async function post(
  token: string,
  url: string,
  payload: string,
  key: string | null = randomUUID(),
) {
  return h.app.inject({
    method: 'POST',
    url,
    headers: {
      ...auth(token),
      'content-type': 'application/json',
      ...(key === null ? {} : { 'idempotency-key': key }),
    },
    payload,
  });
}

async function stored(token: string) {
  const me = (
    await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) })
  ).json() as {
    accountId: string;
  };
  const [row] = await h.database.db.select().from(games).where(eq(games.accountId, me.accountId));
  return { accountId: me.accountId, row: row! };
}

describe('the clock', () => {
  it('runs on the server: a sync returns the state advanced by the real time that passed', async () => {
    const token = await guest(h);
    const start = await getGame(h, token);
    h.clock.now += 3 * MINUTE + 500;
    const later = await getGame(h, token);
    expect(later.state.nowMs - start.state.nowMs).toBe(3 * MINUTE + 500);
    expect(later.state).toEqual(passTime(start.state, 3 * MINUTE + 500));
    expect(later.version).toBe(0);
  });

  it('ties the game clock to the real clock, so tasks follow the Turkey calendar', async () => {
    const token = await guest(h);
    const game = await getGame(h, token);
    expect(game.state.nowMs + game.state.realOffsetMs).toBe(h.clock.now);
    expect(game.state.tasks.day).toBe(adDay(h.clock.now));
    expect(game.state.tasks.daily).toHaveLength(3);
    // A day later the day's tasks are new ones.
    h.clock.now += 24 * 60 * MINUTE;
    const tomorrow = await getGame(h, token);
    expect(tomorrow.state.tasks.day).toBe(adDay(h.clock.now));
    expect(tomorrow.state.nowMs + tomorrow.state.realOffsetMs).toBe(h.clock.now);
  });

  it('writes a checkpoint after a minute without changing the version', async () => {
    const token = await guest(h);
    const { row: before } = await stored(token);
    h.clock.now += 30_000;
    await getGame(h, token);
    expect((await stored(token)).row.savedAtRealMs).toBe(before.savedAtRealMs);
    h.clock.now += 40_000;
    const synced = await getGame(h, token);
    const { row } = await stored(token);
    expect(row.savedAtRealMs).toBe(h.clock.now);
    expect(row.version).toBe(0);
    // Time passing in two steps equals one step: a checkpoint never changes the game.
    h.clock.now += 5 * MINUTE;
    expect((await getGame(h, token)).state).toEqual(passTime(synced.state, 5 * MINUTE));
  });

  it('stores a newly reached milestone at once, so its time never moves', async () => {
    const token = await guest(h);
    const { accountId, row } = await stored(token);
    // A company that is already a million above its start: the next sync notices it.
    const rich = { ...loadGame(row.state), cash: 5_000_000_000n };
    await h.database.db
      .update(games)
      .set({ state: saveGame(rich) })
      .where(eq(games.accountId, accountId));
    h.clock.now += 5_000;
    const seen = await getGame(h, token);
    expect(seen.state.milestones.first_million).toEqual({ atMs: rich.nowMs + 5_000, seen: false });
    expect((await stored(token)).row.savedAtRealMs).toBe(h.clock.now);
    h.clock.now += 5_000;
    expect((await getGame(h, token)).state.milestones.first_million).toEqual(
      seen.state.milestones.first_million,
    );
  });
});

describe('actions', () => {
  it('apply an intent on the server and bump the version', async () => {
    const token = await guest(h);
    const game = await getGame(h, token);
    const plotId = marketPlot(game.state);
    h.clock.now += 10_000;
    const res = await act(h, token, 0, { type: 'buyPlot', plotId });
    expect(res.status).toBe(200);
    expect(res.body.version).toBe(1);
    const expected = applyIntent(passTime(game.state, 10_000), { type: 'buyPlot', plotId });
    expect(res.body.state).toEqual(expected);
    expect(res.body.state.plots[plotId]!.owner).toBe('player');
    expect((await getGame(h, token)).state).toEqual(expected);
  });

  it('a retried request with the same idempotency key is answered, not applied twice', async () => {
    const token = await guest(h);
    const game = await getGame(h, token);
    const loan: Intent = { type: 'takeLoan', principal: 100_000_000n, termMonths: 12 };
    const key = randomUUID();
    const first = await act(h, token, 0, loan, key);
    expect(first.status).toBe(200);
    const again = await act(h, token, 0, loan, key);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.version).toBe(1);
    expect(again.body.state.loans).toHaveLength(1);
    expect(again.body.state.cash).toBe(first.body.state.cash);
    // The loan arrived once (less the bank's fee).
    const gain = first.body.state.cash - game.state.cash;
    expect(gain > 90_000_000n && gain <= 100_000_000n).toBe(true);
    // The same key with a different body is refused.
    const other = await act(h, token, 1, { ...loan, termMonths: 24 }, key);
    expect(other.status).toBe(422);
    expect(other.body.error).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('two identical requests at the same moment apply once', async () => {
    const token = await guest(h);
    const key = randomUUID();
    const loan: Intent = { type: 'takeLoan', principal: 50_000_000n, termMonths: 6 };
    const results = await Promise.all([act(h, token, 0, loan, key), act(h, token, 0, loan, key)]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const game = await getGame(h, token);
    expect(game.version).toBe(1);
    expect(game.state.loans).toHaveLength(1);
  });

  it('refuse a stale version with the current state (another device acted first)', async () => {
    const token = await guest(h);
    const game = await getGame(h, token);
    const first = await act(h, token, 0, { type: 'buyPlot', plotId: marketPlot(game.state) });
    expect(first.body.error).toBeUndefined();
    const stale = await act(h, token, 0, {
      type: 'takeLoan',
      principal: 100_000_000n,
      termMonths: 12,
    });
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe('VERSION_CONFLICT');
    expect(stale.body.version).toBe(1);
    expect(Object.values(stale.body.state.plots).filter((p) => p.owner === 'player')).toHaveLength(
      1,
    );
    expect(stale.body.state.loans).toEqual([]);
  });

  it('a refused action changes nothing and names the reason', async () => {
    const token = await guest(h);
    const res = await act(h, token, 0, { type: 'repayLoan', loanId: 'l999' });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe('NOT_FOUND');
    expect((await getGame(h, token)).version).toBe(0);
  });

  it('need an idempotency key and a version', async () => {
    const token = await guest(h);
    const body = '{"version":0,"intent":{"type":"markAllRead"}}';
    expect((await post(token, '/api/game/actions', body, null)).json()).toEqual({
      error: 'IDEMPOTENCY_KEY_REQUIRED',
    });
    expect((await post(token, '/api/game/actions', body, 'short')).statusCode).toBe(400);
    for (const bad of [
      '{"intent":{"type":"markAllRead"}}',
      '{"version":-1,"intent":{"type":"markAllRead"}}',
      '{"version":"0","intent":{"type":"markAllRead"}}',
      '[]',
    ]) {
      expect((await post(token, '/api/game/actions', bad)).statusCode).toBe(400);
    }
  });
});

describe('a tampered request cannot change cash', () => {
  const attempts: [string, string][] = [
    ['a made-up intent', '{"version":0,"intent":{"type":"setCash","cash":"999999999999"}}'],
    [
      'an extra field on a real intent',
      '{"version":0,"intent":{"type":"markAllRead","cash":"999999999999"}}',
    ],
    [
      'a whole state next to the intent',
      '{"version":0,"intent":{"type":"markAllRead"},"state":{"cash":{"$bigint":"999999999999"}}}',
    ],
    [
      'a negative loan',
      '{"version":0,"intent":{"type":"takeLoan","principal":"-100000000","termMonths":12}}',
    ],
    [
      'a fractional amount',
      '{"version":0,"intent":{"type":"takeLoan","principal":1e12,"termMonths":12}}',
    ],
    ['an object as an id', '{"version":0,"intent":{"type":"buyPlot","plotId":{"$ne":null}}}'],
    ['a prototype key', '{"version":0,"intent":{"type":"buyPlot","plotId":"__proto__"}}'],
    ['not JSON', 'cash=999999999999'],
  ];
  for (const [name, body] of attempts) {
    it(`with ${name}`, async () => {
      const token = await guest(h);
      const before = await getGame(h, token);
      const res = await post(token, '/api/game/actions', body);
      expect([400, 422]).toContain(res.statusCode);
      const after = await getGame(h, token);
      expect(after.state.cash).toBe(before.state.cash);
      expect(after.version).toBe(0);
    });
  }

  it('a loan above the bank limit is refused by the game rules', async () => {
    const token = await guest(h);
    const res = await act(h, token, 0, { type: 'takeLoan', principal: 10n ** 20n, termMonths: 12 });
    expect(res.status).toBe(422);
    expect(res.body.state.cash).toBe(1_000_000_000n);
  });

  it("one player's token cannot touch another player's game", async () => {
    const a = await guest(h);
    const b = await guest(h);
    const before = await getGame(h, b);
    await act(h, a, 0, { type: 'takeLoan', principal: 100_000_000n, termMonths: 12 });
    expect((await getGame(h, b)).state.cash).toBe(before.state.cash);
  });
});

describe('a new device on the same account', () => {
  it('restores the exact state', async () => {
    const token = await guest(h);
    let game = await getGame(h, token);
    const plotId = marketPlot(game.state);
    const steps: Intent[] = [
      { type: 'buyPlot', plotId },
      { type: 'takeLoan', principal: 200_000_000n, termMonths: 24 },
      { type: 'searchCandidates' },
      { type: 'markAllRead' },
    ];
    for (const intent of steps) {
      h.clock.now += 7_000;
      game = (await act(h, token, game.version, intent)).body;
    }
    await h.app.inject({
      method: 'POST',
      url: '/api/auth/email/link',
      headers: auth(token),
      payload: { email: 'cihaz@example.com', password: 'gizli-sifre-1' },
    });
    h.clock.now += 90_000;
    const onFirst = await getGame(h, token);
    const login = await h.app.inject({
      method: 'POST',
      url: '/api/auth/email/login',
      payload: { email: 'cihaz@example.com', password: 'gizli-sifre-1' },
    });
    const second = (login.json() as { token: string }).token;
    const onSecond = await getGame(h, second);
    expect(onSecond.version).toBe(4);
    expect(saveGame(onSecond.state)).toBe(saveGame(onFirst.state));
    expect(onSecond.state).toEqual(onFirst.state);
  });
});

describe('importing a local save', () => {
  function localSave(): { state: GameState; savedAtRealMs: number } {
    const state = { ...newGame({ seed: 77, companyName: 'Yerel İnşaat' }), cash: 5_000_000_000n };
    return { state, savedAtRealMs: h.clock.now - 2 * MINUTE };
  }

  async function importSave(
    token: string,
    save: string,
    savedAtRealMs: number,
    key = randomUUID(),
  ) {
    return post(token, '/api/game/import', JSON.stringify({ save, savedAtRealMs }), key);
  }

  it('works once, before the first action, advanced by the time since it was saved', async () => {
    const token = await guest(h);
    const local = localSave();
    const key = randomUUID();
    const res = await importSave(token, saveGame(local.state), local.savedAtRealMs, key);
    expect(res.statusCode).toBe(200);
    const body = snapshot(res.body);
    expect(body.version).toBe(1);
    // Priced at the shared market's current quotes (other tests may have moved them).
    expect(body.state).toEqual({
      ...passFrom(local.state, local.savedAtRealMs, h.clock.now),
      market: body.state.market,
      stocks: body.state.stocks,
    });
    const replay = await importSave(token, saveGame(local.state), local.savedAtRealMs, key);
    expect(snapshot(replay.body)).toMatchObject({ replayed: true, version: 1 });
    const second = await importSave(token, saveGame(local.state), local.savedAtRealMs);
    expect(second.statusCode).toBe(409);
    expect(second.json()).toEqual({ error: 'IMPORT_CLOSED' });
    const reused = await importSave(token, saveGame(local.state), 0, key);
    expect(reused.json()).toEqual({ error: 'IDEMPOTENCY_KEY_REUSED' });
    const { accountId } = await stored(token);
    const [account] = await h.database.db.select().from(accounts).where(eq(accounts.id, accountId));
    expect(account!.importedLocalSave).toBe(true);
    const me = await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
    expect(me.json()).toMatchObject({ importAvailable: false });
  });

  it('never brings in gold or boosts', async () => {
    const token = await guest(h);
    const local = localSave();
    const forged = grantProduct(grantProduct(local.state, 'boost_patron_perm'), 'gold_2800');
    const res = await importSave(token, saveGame(forged), local.savedAtRealMs);
    expect(res.statusCode).toBe(200);
    const { premium } = snapshot(res.body).state;
    expect(premium.gold).toBe(0);
    expect(premium.boosts.patron).toBeNull();
  });

  it('brings in no Ar-Ge and no holding stars', async () => {
    const token = await guest(h);
    const local = localSave();
    const forged: GameState = {
      ...local.state,
      research: {
        ...local.state.research,
        levels: { ...local.state.research.levels, materials: 5 },
      },
      holding: { stars: 9, foundedAtMs: 0 },
    };
    const res = await importSave(token, saveGame(forged), local.savedAtRealMs);
    const { research, holding } = snapshot(res.body).state;
    expect(research.levels.materials).toBe(0);
    expect(holding.stars).toBe(0);
  });

  it('brings in no state trust: public work is awarded on the server only', async () => {
    const token = await guest(h);
    const local = localSave();
    const forged: GameState = {
      ...local.state,
      stateWork: { ...local.state.stateWork, onTime: 9, nextOfferAtMs: local.state.nowMs },
    };
    const res = await importSave(token, saveGame(forged), local.savedAtRealMs);
    const { stateWork } = snapshot(res.body).state;
    expect(stateWork.onTime).toBe(0);
    expect(stateWork.offer).toBeNull();
  });

  it('opens the contract desk afresh: no order comes in at a made-up price', async () => {
    const token = await guest(h);
    const local = localSave();
    const forged: GameState = {
      ...local.state,
      desk: {
        ...local.state.desk,
        offers: [
          {
            id: 'order-1',
            kind: 'villa',
            client: 'Hayalî Müşteri',
            districtId: 'istanbul-kadikoy',
            m2: 200,
            durationDays: 45,
            price: 10n ** 15n,
            atMs: local.state.nowMs,
            expiresAtMs: Number.MAX_SAFE_INTEGER,
          },
        ],
      },
    };
    const res = await importSave(token, saveGame(forged), local.savedAtRealMs);
    const { offers } = snapshot(res.body).state.desk;
    expect(offers.filter((o) => o.client === 'Hayalî Müşteri')).toEqual([]);
  });

  it('starts the record behind collections and achievements empty: they give gold', async () => {
    const token = await guest(h);
    const local = localSave();
    const forged: GameState = {
      ...local.state,
      stats: { ...local.state.stats, projects_finished: 1_000 },
      collections: {
        ...local.state.collections,
        builds: { ...local.state.collections.builds, marmara: 15 },
        sets: ['cars'],
      },
      achievements: { ...local.state.achievements, seller: 2 },
    };
    const res = await importSave(token, saveGame(forged), local.savedAtRealMs);
    const { state } = snapshot(res.body);
    expect(state.stats.projects_finished).toBe(0);
    expect(state.collections).toMatchObject({ sets: [], luxuries: [] });
    expect(state.collections.builds.marmara).toBeLessThan(15);
    expect(state.achievements.seller).toBe(0);
  });

  it('cannot put crises off or bring in insurance', async () => {
    const token = await guest(h);
    const local = localSave();
    const forged: GameState = {
      ...local.state,
      hazards: { ...local.state.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER, active: [] },
      insurance: {
        dask: { b1: { startMs: 0, untilMs: 10 ** 12, premium: 1n, insuredValue: 10n ** 15n } },
        site: {},
        damage: {},
      },
    };
    const res = await importSave(token, saveGame(forged), local.savedAtRealMs);
    const { hazards, insurance } = snapshot(res.body).state;
    expect(hazards.nextCrisisAtMs).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(hazards.cycle.periodDays).toBe(local.state.hazards.cycle.periodDays);
    expect(insurance.dask).toEqual({});
  });

  it('lets a company worth enough found a holding, whose star shows on the rich list', async () => {
    const token = await guest(h);
    const local = localSave();
    const worthy = { ...local.state, cash: 30_000_000_000n };
    const imported = snapshot(
      (await importSave(token, saveGame(worthy), local.savedAtRealMs)).body,
    );
    const res = await act(h, token, imported.version, { type: 'foundHolding' });
    expect(res.status).toBe(200);
    const founded = res.body.state;
    expect(founded.holding.stars).toBe(1);
    expect(founded.cash).toBe(1_000_000_000n);
    const r = await h.app.inject({ method: 'GET', url: '/api/richlist', headers: auth(token) });
    const body = r.json() as {
      entries: { you: boolean; stars: number }[];
      you: { stars: number } | null;
    };
    expect((body.you ?? body.entries.find((e) => e.you)!).stars).toBe(1);
  });

  it('is closed once the player has acted', async () => {
    const token = await guest(h);
    await act(h, token, 0, { type: 'markAllRead' });
    const local = localSave();
    expect((await importSave(token, saveGame(local.state), local.savedAtRealMs)).statusCode).toBe(
      409,
    );
  });

  it('never runs time backwards for a save from the future', async () => {
    const token = await guest(h);
    const local = localSave();
    const res = await importSave(token, saveGame(local.state), h.clock.now + 10 * MINUTE);
    const imported = snapshot(res.body).state;
    // Market and stock prices are the server's own: other test files move them in parallel.
    expect(imported).toEqual({
      ...passFrom(local.state, h.clock.now, h.clock.now),
      market: imported.market,
      stocks: imported.stocks,
    });
    expect(snapshot(res.body).state.nowMs).toBe(local.state.nowMs);
  });

  it('refuses a broken save and extra fields', async () => {
    const token = await guest(h);
    expect((await importSave(token, '{"schemaVersion":5}', h.clock.now)).statusCode).toBe(400);
    expect((await importSave(token, 'not json', h.clock.now)).statusCode).toBe(400);
    const extra = await post(
      token,
      '/api/game/import',
      JSON.stringify({ save: '{}', savedAtRealMs: 0, cash: 1 }),
    );
    expect(extra.json()).toEqual({ error: 'UNKNOWN_FIELD' });
    const noTime = await post(
      token,
      '/api/game/import',
      JSON.stringify({ save: '{}', savedAtRealMs: 1.5 }),
    );
    expect(noTime.statusCode).toBe(400);
    expect((await getGame(h, token)).version).toBe(0);
  });
});
