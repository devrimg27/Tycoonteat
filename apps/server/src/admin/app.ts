/**
 * The admin panel: the owner's page and its API, as a program of its own. It listens on this
 * computer only and answers only to this computer's own names, so neither the internet nor a web
 * page open in the owner's browser can reach it; a password guards it besides.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import { GIFT_LIMITS, isGift, isSupport } from '@tycoon/economy';
import { GameError, cleanCompanyName } from '@tycoon/game-core';
import type { AdminConfig } from '../config';
import type { Db } from '../db/client';
import { liveJson } from '../live';
import { underRateLimit } from '../sessions';
import {
  NotFound,
  TooMany,
  announce,
  ban,
  rename,
  setHidden,
  setMaintenance,
  startGift,
  stopAnnouncement,
  stopGift,
  support,
  unban,
} from './actions';
import { AlreadyDone, readLog, record, type Act } from './log';
import { findPlayers, noticesView, overview, playerView, salesView } from './views';

export interface AdminDeps {
  db: Db;
  redis: Redis;
  config: Pick<AdminConfig, 'password' | 'webDir' | 'backupDir'>;
  now: () => number;
}

export const ADMIN_SESSION_MS = 12 * 3_600_000;
export const ADMIN_LOGIN_LIMIT = 10;
const ADMIN_LOGIN_WINDOW_MS = 15 * 60_000;
export const REASON_LENGTH = 200;
export const ANNOUNCEMENT_LENGTH = 160;
export const ANNOUNCEMENT_MAX_MINUTES = 7 * 24 * 60;
export const BAN_MAX_DAYS = 365;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

declare module 'fastify' {
  interface FastifyRequest {
    admin: string;
  }
}

class Refused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

function refuse(status: number, code: string): never {
  throw new Refused(status, code);
}

const sha256 = (text: string) => createHash('sha256').update(text).digest();

function fieldOf(body: unknown, name: string): unknown {
  if (typeof body !== 'object' || body === null) refuse(400, 'BAD_REQUEST');
  return (body as Record<string, unknown>)[name];
}

function textOf(body: unknown, name: string, max: number): string {
  const value = fieldOf(body, name);
  const clean = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  if (clean === '' || clean.length > max) refuse(400, `BAD_${name.toUpperCase()}`);
  return clean;
}

function intOf(body: unknown, name: string, min: number, max: number): number {
  const value = fieldOf(body, name);
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    refuse(400, `BAD_${name.toUpperCase()}`);
  }
  return value;
}

/** The built page, by path (read once; the panel is a handful of small files). */
async function pageFiles(dir: string): Promise<Map<string, { body: Buffer; type: string }>> {
  const files = new Map<string, { body: Buffer; type: string }>();
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    const type = TYPES[extname(entry.name)];
    if (!entry.isFile() || type === undefined) continue;
    const path = join(entry.parentPath, entry.name);
    const url = `/${relative(dir, path).split(sep).join('/')}`;
    files.set(url, { body: await readFile(path), type });
  }
  const index = files.get('/index.html');
  if (index === undefined) throw new Error(`no admin page in ${dir}: build it first`);
  files.set('/', index);
  return files;
}

export async function buildAdminApp(deps: AdminDeps): Promise<FastifyInstance> {
  const { db, redis, config, now } = deps;
  const app = Fastify({ bodyLimit: 16_384, logger: false });
  const files = await pageFiles(config.webDir);

  // A web page can point its own name at this computer (DNS rebinding): only local names pass.
  app.addHook('onRequest', async (request, reply) => {
    const host = (request.headers.host ?? '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1', '[::1]'].includes(host)) refuse(403, 'LOCAL_ONLY');
    reply.headers({
      'cache-control': 'no-store',
      'content-security-policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
  });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof Refused) return reply.code(error.status).send({ error: error.code });
    if (error instanceof AlreadyDone) return reply.code(409).send({ error: 'ALREADY_DONE' });
    if (error instanceof NotFound) return reply.code(404).send({ error: 'NOT_FOUND' });
    if (error instanceof TooMany) return reply.code(409).send({ error: 'TOO_MANY' });
    if (error instanceof GameError) return reply.code(422).send({ error: error.code });
    const status = (error as { statusCode?: number }).statusCode;
    if (status !== undefined && status < 500) {
      return reply.code(status).send({ error: 'BAD_REQUEST' });
    }
    console.error(error);
    return reply.code(500).send({ error: 'INTERNAL' });
  });

  const sessionKey = (request: FastifyRequest) => {
    const header = request.headers.authorization ?? '';
    return `admin:${sha256(header.replace(/^Bearer /, '')).toString('hex')}`;
  };

  async function signedIn(request: FastifyRequest): Promise<void> {
    const admin = await redis.get(sessionKey(request));
    if (admin === null) refuse(401, 'UNAUTHORIZED');
    request.admin = admin;
  }
  const guard = { preHandler: signedIn };

  /** Who acts, when, and on which form (required: it keeps a double click from acting twice). */
  function actOf(request: FastifyRequest): Act {
    const requestId = fieldOf(request.body, 'requestId');
    if (typeof requestId !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(requestId)) {
      refuse(400, 'BAD_REQUEST');
    }
    return { admin: request.admin, atMs: now(), requestId };
  }

  const reasonOf = (request: FastifyRequest) => textOf(request.body, 'reason', REASON_LENGTH);

  function playerId(request: FastifyRequest): string {
    const { id } = request.params as { id: string };
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) refuse(404, 'NOT_FOUND');
    return id;
  }

  function rowId(request: FastifyRequest): number {
    const { id } = request.params as { id: string };
    if (!/^[1-9][0-9]{0,14}$/.test(id)) refuse(404, 'NOT_FOUND');
    return Number(id);
  }

  for (const [url, file] of files) {
    app.get(url, async (_request, reply) => reply.type(file.type).send(file.body));
  }
  app.get('/health', async () => ({ ok: true }));

  app.post('/admin/api/login', async (request) => {
    const name = textOf(request.body, 'name', 30);
    const password = fieldOf(request.body, 'password');
    if (!(await underRateLimit(redis, 'admin', ADMIN_LOGIN_LIMIT, ADMIN_LOGIN_WINDOW_MS))) {
      refuse(429, 'TOO_MANY_ATTEMPTS');
    }
    if (
      typeof password !== 'string' ||
      !timingSafeEqual(sha256(password), sha256(config.password))
    ) {
      refuse(401, 'WRONG_LOGIN');
    }
    const token = randomBytes(32).toString('base64url');
    const key = `admin:${sha256(token).toString('hex')}`;
    await redis.set(key, name, 'PX', ADMIN_SESSION_MS);
    await redis.del('rl:admin');
    await record(db, { admin: name, atMs: now(), requestId: null }, { action: 'login' });
    return { token, name };
  });
  app.post('/admin/api/logout', guard, async (request) => {
    await redis.del(sessionKey(request));
    return { ok: true };
  });

  const show = (path: string, view: (request: FastifyRequest) => Promise<unknown>) =>
    app.get(`/admin/api/${path}`, guard, async (request, reply) =>
      reply.type('application/json').send(liveJson(await view(request))),
    );
  show('overview', () => overview(db, redis, config.backupDir, now()));
  show('players', async (request) => {
    const { q } = request.query as { q?: unknown };
    if (typeof q !== 'string' || q.length > 254) refuse(400, 'BAD_REQUEST');
    return { players: await findPlayers(db, q, now()) };
  });
  show(
    'players/:id',
    async (request) => (await playerView(db, playerId(request), now())) ?? refuse(404, 'NOT_FOUND'),
  );
  show('notices', () => noticesView(db, now()));
  show('sales', () => salesView(db, now()));
  show('log', async (request) => {
    const { before } = request.query as { before?: unknown };
    if (before === undefined) return { entries: await readLog(db) };
    if (typeof before !== 'string' || !/^[1-9][0-9]{0,14}$/.test(before))
      refuse(400, 'BAD_REQUEST');
    return { entries: await readLog(db, { beforeId: Number(before) }) };
  });

  const does = (path: string, action: (request: FastifyRequest) => Promise<void>) =>
    app.post(`/admin/api/${path}`, guard, async (request) => {
      await action(request);
      return { ok: true };
    });
  does('players/:id/support', async (request) => {
    const gold = fieldOf(request.body, 'gold');
    const raw = fieldOf(request.body, 'cash');
    const cash = typeof raw === 'string' && /^[0-9]{1,18}$/.test(raw) ? BigInt(raw) : null;
    if (typeof gold !== 'number' || cash === null || !isSupport(gold, cash)) {
      refuse(400, 'BAD_AMOUNT');
    }
    await support(db, actOf(request), playerId(request), gold, cash, reasonOf(request));
  });
  does('players/:id/ban', async (request) => {
    const days =
      fieldOf(request.body, 'days') === null ? null : intOf(request.body, 'days', 1, BAN_MAX_DAYS);
    await ban(db, redis, actOf(request), playerId(request), days, reasonOf(request));
  });
  does('players/:id/unban', (request) =>
    unban(db, actOf(request), playerId(request), reasonOf(request)),
  );
  does('players/:id/hidden', (request) => {
    const hidden = fieldOf(request.body, 'hidden');
    if (typeof hidden !== 'boolean') refuse(400, 'BAD_REQUEST');
    return setHidden(db, actOf(request), playerId(request), hidden, reasonOf(request));
  });
  does('players/:id/rename', async (request) => {
    const raw = fieldOf(request.body, 'name');
    const name = typeof raw === 'string' ? cleanCompanyName(raw) : null;
    if (name === null) refuse(400, 'BAD_NAME');
    await rename(db, actOf(request), playerId(request), name, reasonOf(request));
  });
  does('announcements', (request) =>
    announce(
      db,
      redis,
      actOf(request),
      textOf(request.body, 'text', ANNOUNCEMENT_LENGTH),
      intOf(request.body, 'minutes', 1, ANNOUNCEMENT_MAX_MINUTES),
    ),
  );
  does('announcements/:id/stop', (request) =>
    stopAnnouncement(db, redis, actOf(request), rowId(request)),
  );
  does('maintenance', (request) =>
    setMaintenance(
      db,
      redis,
      actOf(request),
      fieldOf(request.body, 'on') === true
        ? textOf(request.body, 'text', ANNOUNCEMENT_LENGTH)
        : null,
    ),
  );
  does('gifts', (request) => {
    const gold = fieldOf(request.body, 'gold');
    const cashRewards = fieldOf(request.body, 'cashRewards');
    if (typeof gold !== 'number' || typeof cashRewards !== 'number' || !isGift(gold, cashRewards)) {
      refuse(400, 'BAD_AMOUNT');
    }
    return startGift(db, redis, actOf(request), {
      title: textOf(request.body, 'title', GIFT_LIMITS.titleLength),
      gold,
      cashRewards,
      days: intOf(request.body, 'days', 1, GIFT_LIMITS.days),
    });
  });
  does('gifts/:id/stop', (request) => stopGift(db, redis, actOf(request), rowId(request)));

  return app;
}
