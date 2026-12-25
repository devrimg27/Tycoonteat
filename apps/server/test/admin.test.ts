import { randomUUID } from 'node:crypto';
import { mkdtemp, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { eq } from 'drizzle-orm';
import { GIFT_LIMITS, SUPPORT_LIMITS, adCashReward, tl } from '@tycoon/economy';
import { buildAdminApp } from '../src/admin/app';
import { loadAdminConfig, loadConfig } from '../src/config';
import { accounts, adRewards, adminLog, announcements, gifts, purchases } from '../src/db/schema';
import { lastBackup } from '../src/admin/views';
import {
  SEEN_EVERY_MS,
  addressKey,
  removeServer,
  reportServer,
  serversRunning,
} from '../src/presence';
import { act, auth, getGame, guest, useHarness } from './harness';

const PASSWORD = 'correct-horse-battery';
const h = useHarness({ guestsPerHour: 1_000 });
let panel: FastifyInstance;
let backupDir: string;
let token = '';

beforeAll(async () => {
  const webDir = await mkdtemp(join(tmpdir(), 'panel-'));
  await writeFile(join(webDir, 'index.html'), '<title>Panel</title>');
  await writeFile(join(webDir, 'app.js'), '1');
  await writeFile(join(webDir, 'secret.txt'), 'no');
  backupDir = await mkdtemp(join(tmpdir(), 'backups-'));
  panel = await buildAdminApp({
    db: h.database.db,
    redis: h.redis,
    config: { password: PASSWORD, webDir, backupDir },
    now: () => h.clock.now,
  });
});
afterAll(async () => {
  // The other files share this database: their players must get no gift and no announcement.
  await h.database.db.update(gifts).set({ endsAtMs: 0 });
  await h.database.db.update(announcements).set({ endsAtMs: 0 });
  await panel.close();
});
beforeEach(async () => {
  await h.redis.del('rl:admin');
  const res = await panel.inject({
    method: 'POST',
    url: '/admin/api/login',
    payload: { name: 'Patron', password: PASSWORD },
  });
  token = (res.json() as { token: string }).token;
});

async function look(path: string) {
  const res = await panel.inject({ url: `/admin/api/${path}`, headers: auth(token) });
  return { status: res.statusCode, body: res.json() as Record<string, unknown> };
}
async function does(path: string, body: Record<string, unknown> = {}) {
  const res = await panel.inject({
    method: 'POST',
    url: `/admin/api/${path}`,
    headers: auth(token),
    payload: { requestId: randomUUID(), ...body },
  });
  return { status: res.statusCode, body: res.json() as { error?: string } };
}
async function account(player: string): Promise<string> {
  const res = await h.app.inject({ url: '/api/auth/me', headers: auth(player) });
  return (res.json() as { accountId: string }).accountId;
}
async function newPlayer(companyName = 'Test İnşaat') {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/auth/guest',
    payload: { companyName },
  });
  const session = res.json() as { token: string; account: { accountId: string } };
  return { player: session.token, id: session.account.accountId };
}
/** Waits until every running server has read the notices again. */
async function until(check: () => Promise<boolean>) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('waited too long');
}

describe('the door', () => {
  it('opens to this computer only', async () => {
    const page = await panel.inject({ url: '/', headers: { host: 'localhost:8091' } });
    expect(page.body).toContain('Panel');
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect((await panel.inject({ url: '/app.js' })).headers['content-type']).toContain(
      'javascript',
    );
    expect((await panel.inject({ url: '/secret.txt' })).statusCode).toBe(404);
    for (const host of ['evil.example', '192.168.1.5:8091', 'localhost.evil.example']) {
      const res = await panel.inject({ url: '/', headers: { host } });
      expect(res.json()).toEqual({ error: 'LOCAL_ONLY' });
    }
    // The game's own server has no panel.
    expect((await h.app.inject({ url: '/admin/api/overview' })).statusCode).toBe(404);
  });

  it('needs the password, and slows down guessing', async () => {
    const login = (password: unknown, name: unknown = 'Patron') =>
      panel.inject({ method: 'POST', url: '/admin/api/login', payload: { name, password } });
    expect((await login('nope')).statusCode).toBe(401);
    expect((await login(7)).statusCode).toBe(401);
    expect((await login(PASSWORD, ' ')).json()).toEqual({ error: 'BAD_NAME' });
    for (let i = 0; i < 8; i++) await login('nope');
    expect((await login(PASSWORD)).statusCode).toBe(429);
  });

  it('is shut without a session, and after signing out', async () => {
    const without = await panel.inject({ url: '/admin/api/overview' });
    expect(without.statusCode).toBe(401);
    const mutation = await panel.inject({
      method: 'POST',
      url: '/admin/api/maintenance',
      payload: { requestId: randomUUID(), on: true, text: 'x' },
    });
    expect(mutation.statusCode).toBe(401);
    // A player's session is not the owner's.
    const { player } = await newPlayer();
    const asPlayer = await panel.inject({ url: '/admin/api/overview', headers: auth(player) });
    expect(asPlayer.statusCode).toBe(401);
    expect((await does('logout')).status).toBe(200);
    expect((await look('overview')).status).toBe(401);
  });

  it('reads its settings', () => {
    const env = { DATABASE_URL: 'a', REDIS_URL: 'b', ADMIN_PASSWORD: PASSWORD, ADMIN_WEB_DIR: 'w' };
    expect(loadAdminConfig(env)).toMatchObject({ port: 3001, host: '127.0.0.1', backupDir: null });
    expect(() => loadAdminConfig({ ...env, ADMIN_PASSWORD: 'short' })).toThrow('12');
    expect(() => loadAdminConfig({ ...env, ADMIN_PASSWORD: '' })).toThrow('required');
    expect(loadConfig({ DATABASE_URL: 'a', REDIS_URL: 'b' }).guestsPerHour).toBe(60);
  });
});

describe('overview', () => {
  it('counts players, servers and shows the last backup', async () => {
    const { player } = await newPlayer();
    await getGame(h, player);
    await writeFile(join(backupDir, 'tycoon-1.sql.gz'), 'old');
    await writeFile(join(backupDir, 'tycoon-2.sql.gz'), 'newest');
    await writeFile(join(backupDir, 'other.txt'), 'x');
    await utimes(join(backupDir, 'tycoon-1.sql.gz'), 1_000, 1_000);
    await utimes(join(backupDir, 'tycoon-2.sql.gz'), 2_000, 2_000);
    await reportServer(h.redis, 'one', h.clock.now);
    await reportServer(h.redis, 'two', h.clock.now);
    const { body } = await look('overview');
    expect(body).toMatchObject({
      servers: 2,
      backup: { atMs: 2_000_000, bytes: 6 },
      maintenance: null,
    });
    expect(Number(body['online'])).toBeGreaterThan(0);
    expect(Number(body['today'])).toBeGreaterThanOrEqual(Number(body['online']));
    expect(Number(body['databaseBytes'])).toBeGreaterThan(0);
    await removeServer(h.redis, 'one');
    expect(await serversRunning(h.redis, h.clock.now)).toBe(1);
    expect(await serversRunning(h.redis, h.clock.now + 2 * SEEN_EVERY_MS)).toBe(0);
    expect(await lastBackup('/nowhere')).toBeNull();
  });
});

describe('players', () => {
  it('are found by name or email, whatever the letters', async () => {
    const { player, id } = await newPlayer('IŞIK Yapı%');
    await h.app.inject({
      method: 'POST',
      url: '/api/auth/email/link',
      headers: auth(player),
      payload: { email: 'isik@example.com', password: 'longenough' },
    });
    const ids = async (q: string) =>
      ((await look(`players?q=${encodeURIComponent(q)}`)).body['players'] as { id: string }[]).map(
        (p) => p.id,
      );
    expect(await ids('ışık yapi')).toEqual([id]);
    expect(await ids('ISIK@example')).toEqual([id]);
    expect(await ids('yapı%')).toEqual([id]);
    expect(await ids('no such company')).toEqual([]);
    expect((await ids('')).length).toBeGreaterThan(0);
    expect((await look('players')).status).toBe(400);
  });

  it('show their company, purchases and record', async () => {
    const { id } = await newPlayer('Defter A.Ş.');
    await h.database.db.insert(purchases).values({
      tokenHash: randomUUID(),
      platform: 'android',
      accountId: id,
      productId: 'gold_80',
      orderId: 'GPA.1',
    });
    const { body } = await look(`players/${id}`);
    expect(body).toMatchObject({
      companyName: 'Defter A.Ş.',
      gold: 0,
      hidden: false,
      ban: null,
      provinces: 1,
      countries: [],
      purchases: [{ productId: 'gold_80', orderId: 'GPA.1' }],
      adsWatched: 0,
      log: [],
    });
    expect(BigInt(body['cash'] as string)).toBeGreaterThan(0n);
    expect((await look(`players/${randomUUID()}`)).status).toBe(404);
    expect((await look('players/x')).status).toBe(404);
  });
});

describe('support', () => {
  it('gives gold and cash once per form, with a reason', async () => {
    const { player, id } = await newPlayer();
    const before = await getGame(h, player);
    const requestId = randomUUID();
    const help = { requestId, gold: 50, cash: tl(5_000).toString(), reason: 'Kayıp altın' };
    expect((await does(`players/${id}/support`, help)).status).toBe(200);
    expect((await does(`players/${id}/support`, help)).body).toEqual({ error: 'ALREADY_DONE' });
    const after = await getGame(h, player);
    expect(after.state.premium.gold).toBe(before.state.premium.gold + 50);
    expect(after.state.cash).toBe(before.state.cash + tl(5_000));
    expect(after.version).toBe(before.version);
    expect(after.state.inbox.at(-1)?.kind).toBe('support');
    // The player's next action is not in the way.
    const done = await act(h, player, before.version, { type: 'markAllRead' });
    expect(done.status).toBe(200);
    const log = (await look(`players/${id}`)).body['log'] as Record<string, unknown>[];
    expect(log).toMatchObject([
      {
        action: 'support',
        admin: 'Patron',
        reason: 'Kayıp altın',
        detail: { gold: 50, cash: '500000' },
      },
    ]);
  });

  it('refuses no reason, too much, and nobody', async () => {
    const { id } = await newPlayer();
    const path = `players/${id}/support`;
    const ok = { gold: 1, cash: '0', reason: 'x' };
    expect((await does(path, { ...ok, reason: '  ' })).body.error).toBe('BAD_REASON');
    expect((await does(path, { ...ok, gold: SUPPORT_LIMITS.gold + 1 })).body.error).toBe(
      'BAD_AMOUNT',
    );
    const cash = (SUPPORT_LIMITS.cash + 1n).toString();
    expect((await does(path, { ...ok, cash })).body.error).toBe('BAD_AMOUNT');
    expect((await does(path, { ...ok, cash: '-5' })).body.error).toBe('BAD_AMOUNT');
    expect((await does(path, { ...ok, requestId: 'x' })).body.error).toBe('BAD_REQUEST');
    expect((await does(`players/${randomUUID()}/support`, ok)).status).toBe(404);
    expect((await look(`players/${id}`)).body['log']).toEqual([]);
  });
});

describe('closing an account', () => {
  it('takes hold at once, tells the player why, and ends by itself', async () => {
    const { player, id } = await newPlayer();
    await h.app.inject({
      method: 'POST',
      url: '/api/auth/email/link',
      headers: auth(player),
      payload: { email: 'closed@example.com', password: 'longenough' },
    });
    expect((await does(`players/${id}/ban`, { days: 3, reason: 'Hile' })).status).toBe(200);
    const untilMs = h.clock.now + 3 * 86_400_000;
    const refused = { error: 'BANNED', reason: 'Hile', untilMs };
    for (let i = 0; i < 2; i++) {
      const res = await h.app.inject({ url: '/api/game', headers: auth(player) });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual(refused);
    }
    const login = await h.app.inject({
      method: 'POST',
      url: '/api/auth/email/login',
      payload: { email: 'closed@example.com', password: 'longenough' },
    });
    expect(login.json()).toEqual(refused);
    const start = h.clock.now;
    h.clock.now = untilMs;
    await getGame(h, player);
    h.clock.now = start;
  });

  it('for good lasts until it is opened again', async () => {
    const { player, id } = await newPlayer();
    await does(`players/${id}/ban`, { days: null, reason: 'Hile' });
    const res = await h.app.inject({ url: '/api/game', headers: auth(player) });
    expect(res.json()).toEqual({ error: 'BANNED', reason: 'Hile', untilMs: null });
    expect((await look(`players/${id}`)).body['ban']).toEqual({ untilMs: null, reason: 'Hile' });
    expect((await does(`players/${id}/unban`, { reason: 'Yanlışlık' })).status).toBe(200);
    await getGame(h, player);
    expect((await does(`players/${id}/ban`, { days: 0, reason: 'x' })).body.error).toBe('BAD_DAYS');
    const [row] = await h.database.db.select().from(accounts).where(eq(accounts.id, id));
    expect(row?.bannedUntilMs).toBeNull();
  });

  it('takes the company off the boards, and hiding does too', async () => {
    const { player, id } = await newPlayer('Zengin Yapı');
    await does(`players/${id}/support`, {
      gold: 0,
      cash: SUPPORT_LIMITS.cash.toString(),
      reason: 'test',
    });
    await h.app.inject({ method: 'POST', url: '/api/challenge/join', headers: auth(player) });
    const names = async (path: string, headers = {}) => {
      const res = await h.app.inject({ url: `/api/${path}`, headers });
      return (res.json() as { entries: { name: string }[] }).entries.map((e) => e.name);
    };
    const listed = async () => [
      (await names('richlist')).includes('Zengin Yapı'),
      (await names('challenge')).includes('Zengin Yapı'),
    ];
    expect(await listed()).toEqual([true, true]);
    await does(`players/${id}/hidden`, { hidden: true, reason: 'Uygunsuz' });
    expect(await listed()).toEqual([false, false]);
    // The player still sees their own place.
    const mine = await h.app.inject({ url: '/api/richlist', headers: auth(player) });
    expect((mine.json() as { you: { name: string } }).you.name).toBe('Zengin Yapı');
    expect(await names('challenge', auth(player))).toContain('Zengin Yapı');
    await does(`players/${id}/hidden`, { hidden: false, reason: 'Düzeltildi' });
    expect(await listed()).toEqual([true, true]);
    await does(`players/${id}/ban`, { days: 1, reason: 'x' });
    expect(await listed()).toEqual([false, false]);
    expect((await does(`players/${id}/hidden`, { reason: 'x' })).body.error).toBe('BAD_REQUEST');
  });
});

describe('renaming', () => {
  it('changes the name in every game and tells the player', async () => {
    const { player, id } = await newPlayer('Kötü İsim');
    await h.app.inject({ method: 'POST', url: '/api/challenge/join', headers: auth(player) });
    const rename = { name: '  Yeni   Yapı ', reason: 'Uygunsuz isim' };
    expect((await does(`players/${id}/rename`, rename)).status).toBe(200);
    const main = await getGame(h, player);
    expect(main.state.company.name).toBe('Yeni Yapı');
    expect(main.state.inbox.at(-1)?.kind).toBe('renamed');
    const board = await h.app.inject({ url: '/api/challenge', headers: auth(player) });
    expect(board.body).toContain('Yeni Yapı');
    expect(board.body).not.toContain('Kötü İsim');
    expect((await does(`players/${id}/rename`, { ...rename, name: ' ' })).body.error).toBe(
      'BAD_NAME',
    );
  });
});

describe('announcements', () => {
  it('reach open games at once and new ones on connecting', async () => {
    await h.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = h.app.server.address() as { port: number };
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api/market/live`);
    const heard: Record<string, unknown>[] = [];
    ws.on('message', (data: Buffer) =>
      heard.push(JSON.parse(data.toString()) as Record<string, unknown>),
    );
    await until(async () => heard.some((m) => m['type'] === 'snapshot'));
    const text = "22.00'de bakım var";
    expect((await does('announcements', { text, minutes: 60 })).status).toBe(200);
    await until(async () => heard.some((m) => m['type'] === 'notices'));
    expect(heard.find((m) => m['type'] === 'notices')).toMatchObject({ announcements: [{ text }] });
    ws.close();
    const shown = async () =>
      (
        (await h.app.inject({ url: '/api/market' })).json() as {
          announcements: { text: string }[];
        }
      ).announcements.map((a) => a.text);
    await until(async () => (await shown()).includes(text));
    const running = (await look('notices')).body['announcements'] as { id: number }[];
    const id = running[0]?.id ?? 0;
    expect((await does(`announcements/${id}/stop`)).status).toBe(200);
    expect((await does(`announcements/${id}/stop`)).status).toBe(404);
    expect((await does('announcements/x/stop')).status).toBe(404);
    await until(async () => (await shown()).length === 0);
  });

  it('are few, short and end', async () => {
    const bad = await does('announcements', { text: 'x'.repeat(161), minutes: 5 });
    expect(bad.body.error).toBe('BAD_TEXT');
    expect((await does('announcements', { text: 'x', minutes: 0 })).body.error).toBe('BAD_MINUTES');
    for (let i = 0; i < 3; i++) await does('announcements', { text: `d${i}`, minutes: 1 });
    expect((await does('announcements', { text: 'd', minutes: 1 })).body.error).toBe('TOO_MANY');
    h.clock.now += 61_000;
    expect((await does('announcements', { text: 'd', minutes: 1 })).status).toBe(200);
    h.clock.now += 61_000;
  });
});

describe('maintenance', () => {
  it('closes the game with a message and opens it again', async () => {
    const { player } = await newPlayer();
    const status = async () =>
      (await h.app.inject({ url: '/api/game', headers: auth(player) })).statusCode;
    expect((await does('maintenance', { on: true })).body.error).toBe('BAD_TEXT');
    await does('maintenance', { on: true, text: 'Yarım saat bakım' });
    await until(async () => (await status()) === 503);
    const res = await h.app.inject({ url: '/api/game', headers: auth(player) });
    expect(res.json()).toEqual({ error: 'MAINTENANCE', reason: 'Yarım saat bakım' });
    expect((await h.app.inject({ url: '/api/health' })).statusCode).toBe(200);
    expect((await h.app.inject({ url: '/api/ads/reward?x=1' })).statusCode).toBe(400);
    expect((await look('overview')).body['maintenance']).toMatchObject({
      text: 'Yarım saat bakım',
    });
    await does('maintenance', { on: false });
    await until(async () => (await status()) === 200);
  });
});

describe('gifts', () => {
  it('reach everyone who comes by, once, until they end', async () => {
    const early = await newPlayer();
    const before = await getGame(h, early.player);
    const gift = { title: '29 Ekim hediyesi', gold: 29, cashRewards: 1, days: 2 };
    expect((await does('gifts', gift)).status).toBe(200);
    await until(async () => (await getGame(h, early.player)).state.premium.gold === 29);
    // Two requests at the same moment, and many after: still once.
    const late = await newPlayer();
    await Promise.all([getGame(h, late.player), getGame(h, late.player)]);
    for (const { player } of [early, late]) {
      const { state } = await getGame(h, player);
      expect(state.premium.gold).toBe(29);
      expect(state.inbox.filter((m) => m.kind === 'gift')).toHaveLength(1);
    }
    const after = await getGame(h, early.player);
    expect(after.state.cash).toBeGreaterThanOrEqual(before.state.cash + adCashReward(0n));
    const [shown] = (await look('notices')).body['gifts'] as { id: number; taken: number }[];
    expect(shown?.taken).toBe(2);
    expect((await does(`gifts/${shown?.id}/stop`)).status).toBe(200);
    expect((await does(`gifts/${shown?.id}/stop`)).status).toBe(404);
    const third = await newPlayer();
    await until(async () => {
      const fresh = await newPlayer();
      return (await getGame(h, fresh.player)).state.premium.gold === 0;
    });
    expect((await getGame(h, third.player)).state.premium.gold).toBe(0);
  });

  it('stay within the limits', async () => {
    const gift = { title: 'x', gold: 1, cashRewards: 0, days: 1 };
    const error = async (over: Record<string, unknown>) =>
      (await does('gifts', { ...gift, ...over })).body.error;
    expect(await error({ gold: GIFT_LIMITS.gold + 1 })).toBe('BAD_AMOUNT');
    expect(await error({ gold: 0 })).toBe('BAD_AMOUNT');
    expect(await error({ cashRewards: '1' })).toBe('BAD_AMOUNT');
    expect(await error({ days: GIFT_LIMITS.days + 1 })).toBe('BAD_DAYS');
    expect(await error({ title: '' })).toBe('BAD_TITLE');
    for (let i = 0; i < 3; i++) expect(await error({})).toBeUndefined();
    expect(await error({})).toBe('TOO_MANY');
    h.clock.now += 86_400_000;
  });
});

describe('sales', () => {
  it('adds up purchases at list price and ads watched', async () => {
    const { id } = await newPlayer('Müşteri A.Ş.');
    const before = (await look('sales')).body;
    for (const [i, productId] of ['gold_80', 'gold_80', 'retired_product'].entries()) {
      await h.database.db.insert(purchases).values({
        tokenHash: randomUUID(),
        platform: 'android',
        accountId: id,
        productId,
        orderId: `GPA.sales.${i}`,
      });
    }
    await h.database.db.insert(adRewards).values([
      { transactionId: randomUUID(), accountId: id, kind: 'cash', outcome: 'granted' },
      { transactionId: randomUUID(), accountId: id, kind: 'cash', outcome: 'AD_LIMIT' },
    ]);
    const { body } = await look('sales');
    const last = body['last'] as { productId: string; price: string; companyName: string }[];
    const price = BigInt(last.find((p) => p.productId === 'gold_80')?.price ?? '0');
    expect(price).toBeGreaterThan(0n);
    expect(BigInt(body['total'] as string) - BigInt(before['total'] as string)).toBe(2n * price);
    expect(last[0]?.companyName).toBe('Müşteri A.Ş.');
    expect((body['ads'] as { all: number }).all).toBe((before['ads'] as { all: number }).all + 1);
  });
});

describe('the record', () => {
  it('lists what was done, page by page, and cannot be changed', async () => {
    for (let i = 0; i < 10; i++) {
      await panel.inject({
        method: 'POST',
        url: '/admin/api/login',
        payload: { name: 'Patron', password: PASSWORD },
      });
    }
    const { entries } = (await look('log')).body as {
      entries: { id: number; action: string }[];
    };
    expect(entries).toHaveLength(50);
    expect(entries[0]?.action).toBe('login');
    const older = (await look(`log?before=${entries.at(-1)?.id}`)).body as {
      entries: { id: number }[];
    };
    expect(older.entries[0]?.id).toBeLessThan(entries.at(-1)?.id ?? 0);
    expect((await look('log?before=x')).status).toBe(400);
    const { db } = h.database;
    await expect(db.delete(adminLog)).rejects.toThrow();
    await expect(db.update(adminLog).set({ admin: 'x' })).rejects.toThrow();
  });
});

describe('new guest accounts', () => {
  it('are counted by address', () => {
    expect(addressKey('1.2.3.4')).toBe('1.2.3.4');
    expect(addressKey('::ffff:1.2.3.4')).toBe('1.2.3.4');
    expect(addressKey('2A02:0db8:0:1::5')).toBe('2a02:db8:0:1');
    expect(addressKey('2a02:db8:0:1:aa:bb:cc:dd')).toBe('2a02:db8:0:1');
    expect(addressKey('::1')).toBe('0:0:0:0');
    expect(addressKey('2a02::')).toBe('2a02:0:0:0');
  });
});

describe('presence', () => {
  it('is noted once a minute', async () => {
    const player = await guest(h);
    const id = await account(player);
    const seen = async () =>
      (await h.database.db.select().from(accounts).where(eq(accounts.id, id)))[0]?.lastSeenAtMs;
    const first = await seen();
    expect(first).toBe(h.clock.now);
    h.clock.now += 5_000;
    await getGame(h, player);
    expect(await seen()).toBe(first);
  });
});
