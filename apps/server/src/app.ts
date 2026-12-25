/** The HTTP API. Every game change is an intent; the server owns the state. */
import compress from '@fastify/compress';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import { eq } from 'drizzle-orm';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import {
  BP_ONE,
  HOME_COUNTRY,
  MARKET,
  MARKET_ASSETS,
  STOCKS,
  STOCK_SYMBOLS,
  MEGA_TENDERS,
  TENDERS,
  isAbroadCountry,
  isCountryId,
  isMarketAsset,
  findProduct,
  isStockSymbol,
  positionLimit,
} from '@tycoon/economy';
import {
  GameError,
  PROTOCOL_HEADER,
  checkProtocol,
  findProvince,
  parseIntent,
} from '@tycoon/game-core';
import type { Config } from './config';
import type { Db } from './db/client';
import { accounts } from './db/schema';
import {
  MAIN,
  applyAction,
  createGame,
  findGame,
  importLocalSave,
  importOpen,
  requestHash,
  syncGame,
  type ActionResult,
  type GameSnapshot,
} from './games';
import { countriesView, countrySlot, openCountryFor, transferMoney } from './countries';
import { AdCallbackError, redeemAd, verifyAdCallback, type AdKeys } from './ads';
import type { GoogleVerifier } from './google';
import type { PlayStore } from './play';
import { redeemPlayPurchase } from './purchases';
import { LiveHub, liveJson, publish } from './live';
import { challengeBoard, challengeWeek, joinChallenge, richList } from './leaderboards';
import { executeTrade, marketView, priceHistory, recentNews } from './market';
import { executeStockTrade, setPayout, stockViews } from './stocks';
import { placeBid, tenderViews } from './tenders';
import {
  bidConsortium,
  createConsortium,
  isInviteCode,
  joinConsortium,
  leaveConsortium,
  megaTenderViews,
  type ConsortiumResult,
} from './consortia';
import { GiftDesk } from './gifts';
import { Notices } from './notices';
import { hashPassword, verifyPassword } from './passwords';
import { addressKey, banAt, checkIn, type Ban } from './presence';
import { createSession, deleteSession, resolveSession, underRateLimit } from './sessions';
import { askedBase, SYNC_HEADER, syncedJson } from './sync';

export interface AppDeps {
  db: Db;
  redis: Redis;
  config: Config;
  /** Real clock (ms since epoch); injectable for tests. */
  now: () => number;
  /** Null when Google sign-in is not configured. */
  google: GoogleVerifier | null;
  /** Google Play purchase checks; null when the store is not configured (purchases refused). */
  play: PlayStore | null;
  /** Google's keys for AdMob reward callbacks. */
  adKeys: AdKeys;
}

/** The market chart covers this much real time, thinned to this many points per asset. */
export const HISTORY_WINDOW_MS = 60 * 60_000;
export const HISTORY_POINTS = 120;
export const NEWS_ON_OPEN = 20;
/** Largest order size accepted (lots); the band refuses far smaller orders anyway. */
const MAX_ORDER_DIGITS = 12;

/** Login attempts allowed per email and per address in one window. */
export const LOGIN_LIMIT = 10;
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const MIN_PASSWORD_LENGTH = 8;
/** How often a server reads the owner's notices again, besides when it is told to. */
export const NOTICES_EVERY_MS = 10_000;
const HOUR_MS = 3_600_000;
const MAX_BODY = 1_048_576;
const MAX_IMPORT_BODY = 64 * 1_048_576;

declare module 'fastify' {
  interface FastifyRequest {
    accountId: string;
    token: string;
  }
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** More about the refusal (why and until when an account is closed). */
    readonly info: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

function fail(status: number, code: string, info: Record<string, unknown> = {}): never {
  throw new ApiError(status, code, info);
}

function refuseBanned(ban: Ban | null): void {
  if (ban !== null) fail(403, 'BANNED', { reason: ban.reason, untilMs: ban.untilMs });
}

/** Paths that answer during maintenance: health checks and ads already watched. */
const OPEN_IN_MAINTENANCE = new Set(['/api/health', '/api/ads/reward']);

/** A request body with exactly these fields: anything else is refused, not ignored. */
function exactBody(body: unknown, names: readonly string[]): void {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) fail(400, 'BAD_REQUEST');
  if (Object.keys(body).some((key) => !names.includes(key))) fail(400, 'UNKNOWN_FIELD');
}

function field(body: unknown, name: string): unknown {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) fail(400, 'BAD_REQUEST');
  return (body as Record<string, unknown>)[name];
}

function text(body: unknown, name: string, max: number): string {
  const value = field(body, name);
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    fail(400, 'BAD_REQUEST');
  }
  return value;
}

function email(body: unknown): string {
  const value = text(body, 'email', 254).trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail(400, 'BAD_EMAIL');
  return value;
}

function password(body: unknown): string {
  const value = text(body, 'password', 200);
  if (value.length < MIN_PASSWORD_LENGTH) fail(400, 'WEAK_PASSWORD');
  return value;
}

function idempotencyKey(request: FastifyRequest): string {
  const key = request.headers['idempotency-key'];
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    fail(400, 'IDEMPOTENCY_KEY_REQUIRED');
  }
  return key;
}

function isUniqueViolation(error: unknown): boolean {
  const cause = (error as { cause?: { code?: string }; code?: string } | null) ?? {};
  return cause.code === '23505' || cause.cause?.code === '23505';
}

function bearer(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header === undefined || !header.startsWith('Bearer ')) return null;
  return header.slice('Bearer '.length);
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { db, redis, config, now } = deps;
  const app = Fastify({ bodyLimit: MAX_BODY, logger: false, trustProxy: config.trustProxy });
  await app.register(compress, { threshold: 4_096 });
  // The mobile app runs on its own web view origin; only the configured origins may call the API.
  const allowed = new Set(config.corsOrigins);
  await app.register(cors, {
    origin: (origin, done) => done(null, origin !== undefined && allowed.has(origin)),
    methods: ['GET', 'POST'],
    allowedHeaders: [
      'authorization',
      'content-type',
      'idempotency-key',
      SYNC_HEADER,
      PROTOCOL_HEADER,
    ],
    maxAge: 86_400,
  });

  await app.register(websocket);
  const notices = new Notices(db, now);
  await notices.reload();
  const reloadNotices = () => void notices.reload().catch((e: unknown) => app.log.error(e));
  const noticeTimer = setInterval(reloadNotices, NOTICES_EVERY_MS);
  const giftDesk = new GiftDesk(db);
  const hub = new LiveHub(redis.duplicate(), (type) => {
    if (type === 'notices') reloadNotices();
  });
  await hub.start();
  app.addHook('onClose', () => {
    clearInterval(noticeTimer);
    hub.stop();
  });

  app.addHook('onRequest', async (request) => {
    const { maintenance } = notices;
    if (maintenance === null || request.method === 'OPTIONS') return;
    if (OPEN_IN_MAINTENANCE.has(request.url.split('?', 1)[0] ?? '')) return;
    fail(503, 'MAINTENANCE', { reason: maintenance.text });
  });

  // An app that speaks another protocol gets nothing: it could misread the game. The app names its
  // protocol on every call; callers that name none (health checks, AdMob) are not apps.
  app.addHook('onRequest', async (request) => {
    const sent = request.headers[PROTOCOL_HEADER];
    if (typeof sent !== 'string') return;
    const check = checkProtocol(sent);
    if (check === 'app-old') fail(426, 'UPDATE_REQUIRED');
    if (check === 'server-old') fail(503, 'SERVER_OLD');
  });

  /**
   * A game answer for `slot` (the stored slot: MAIN or a challenge week): only the changes since
   * the base the device names, or the whole state.
   */
  async function sendSnapshot(
    request: FastifyRequest,
    reply: FastifyReply,
    slot: string,
    status: number,
    snapshot: GameSnapshot,
    extra: Record<string, unknown> = {},
  ): Promise<FastifyReply> {
    const head = { ...extra, version: snapshot.version, serverNowMs: snapshot.serverNowMs };
    const asked = askedBase(request.headers[SYNC_HEADER]);
    const body = await syncedJson(redis, request.token, slot, asked, snapshot.state, head);
    return reply.code(status).type('application/json').send(body);
  }

  /** Answers a versioned action on a game; `extra` goes with an applied one. */
  async function sendResult(
    request: FastifyRequest,
    reply: FastifyReply,
    slot: string,
    result: ActionResult,
    extra: Record<string, unknown> = {},
  ): Promise<FastifyReply> {
    switch (result.kind) {
      case 'applied':
        return sendSnapshot(request, reply, slot, 200, result.snapshot, extra);
      case 'replayed':
        return sendSnapshot(request, reply, slot, 200, result.snapshot, { replayed: true });
      case 'conflict':
        return sendSnapshot(request, reply, slot, 409, result.snapshot, {
          error: 'VERSION_CONFLICT',
        });
      case 'refused':
        return sendSnapshot(request, reply, slot, 422, result.snapshot, { error: result.code });
      case 'key_reused':
        return fail(422, 'IDEMPOTENCY_KEY_REUSED');
    }
  }

  /** The game version a request acted on. */
  function bodyVersion(body: unknown): number {
    const version = field(body, 'version');
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
      fail(400, 'BAD_REQUEST');
    }
    return version;
  }

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.status).send({ ...error.info, error: error.code });
    }
    if (error instanceof GameError) {
      return reply.code(400).send({ error: error.code });
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status !== undefined && status >= 400 && status < 500) {
      return reply.code(status).send({ error: 'BAD_REQUEST' });
    }
    app.log.error(error);
    return reply.code(500).send({ error: 'INTERNAL' });
  });

  async function authenticate(request: FastifyRequest): Promise<void> {
    const token = bearer(request);
    const accountId = token === null ? null : await resolveSession(db, redis, token, now());
    if (token === null || accountId === null) fail(401, 'UNAUTHORIZED');
    refuseBanned(await checkIn(db, redis, accountId, now()));
    request.accountId = accountId;
    request.token = token;
  }

  async function accountRow(accountId: string) {
    const [row] = await db.select().from(accounts).where(eq(accounts.id, accountId));
    if (row === undefined) fail(401, 'UNAUTHORIZED');
    return row;
  }

  async function account(accountId: string) {
    const row = await accountRow(accountId);
    return {
      accountId: row.id,
      email: row.email,
      google: row.googleSub !== null,
      guest: row.email === null && row.googleSub === null,
      importAvailable: config.allowLocalImport && (await importOpen(db, row.id)),
      googleClientId: deps.google === null ? null : config.googleClientId,
    };
  }

  async function newAccount(
    companyName: string,
    linked: Partial<typeof accounts.$inferInsert>,
    provinceId?: string,
  ) {
    return db.transaction(async (tx) => {
      const [row] = await tx.insert(accounts).values(linked).returning({ id: accounts.id });
      if (row === undefined) throw new Error('account insert returned no row');
      await createGame(tx, row.id, companyName, now(), provinceId);
      return row.id;
    });
  }

  async function session(accountId: string) {
    refuseBanned(banAt(await accountRow(accountId), now()));
    const token = await createSession(db, redis, accountId, config.sessionTtlDays, now());
    return { token, account: await account(accountId) };
  }

  function companyName(body: unknown): string {
    return text(body, 'companyName', 40).trim() || fail(400, 'BAD_REQUEST');
  }

  /** The province a new company starts in: optional (İstanbul), else a known province id. */
  function startProvince(body: unknown): string | undefined {
    const value = field(body, 'provinceId');
    if (value === undefined) return undefined;
    const province = findProvince(value);
    if (province?.country !== HOME_COUNTRY) fail(400, 'UNKNOWN_PROVINCE');
    return province.id;
  }

  /** Slows down password guessing: per email (when there is one) and per address. */
  async function limitLogin(request: FastifyRequest, key: string | null): Promise<void> {
    const byKey =
      key === null || (await underRateLimit(redis, `login:${key}`, LOGIN_LIMIT, LOGIN_WINDOW_MS));
    const byIp = await underRateLimit(redis, `ip:${request.ip}`, LOGIN_LIMIT * 5, LOGIN_WINDOW_MS);
    if (!byKey || !byIp) fail(429, 'TOO_MANY_ATTEMPTS');
  }

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/config', async () => ({
    googleClientId: config.googleClientId,
    store: deps.play !== null,
  }));

  /**
   * A store purchase made on a device: checked at the store, granted once per purchase token to
   * the main game (a province abroad to that country's game, which must be open). Only Google Play is supported; App Store receipts are refused.
   */
  app.post('/api/store/purchase', { preHandler: authenticate }, async (request, reply) => {
    exactBody(request.body, ['platform', 'productId', 'purchaseToken', 'target']);
    const platform = field(request.body, 'platform');
    if (platform === 'ios') fail(501, 'PLATFORM_UNSUPPORTED');
    if (platform !== 'android') fail(400, 'BAD_REQUEST');
    const product = findProduct(field(request.body, 'productId'));
    if (product === null) fail(400, 'UNKNOWN_PRODUCT');
    // A province is bought by size: the request names which province of that size to open.
    // A country names which one.
    let target: string | undefined;
    let slot = MAIN;
    if (product.type === 'province') {
      const province = findProvince(field(request.body, 'target'));
      if (province === null || province.size !== product.size) fail(400, 'BAD_TARGET');
      target = province.id;
      slot = countrySlot(province.country);
      if ((await findGame(db, request.accountId, slot)) === undefined) fail(409, 'NOT_OPENED');
    } else if (product.type === 'country') {
      const country = field(request.body, 'target');
      if (!isAbroadCountry(country)) fail(400, 'BAD_TARGET');
      target = country;
    } else if (field(request.body, 'target') !== undefined) {
      fail(400, 'UNKNOWN_FIELD');
    }
    const token = text(request.body, 'purchaseToken', 4_096);
    if (deps.play === null) fail(503, 'STORE_DISABLED');
    const result = await redeemPlayPurchase(
      db,
      deps.play,
      request.accountId,
      product,
      token,
      now(),
      (e) => app.log.error(e),
      target,
      slot,
    );
    switch (result.kind) {
      case 'granted':
        return sendSnapshot(request, reply, slot, 200, result.snapshot, { granted: product.id });
      case 'replayed':
        return sendSnapshot(request, reply, slot, 200, result.snapshot, { replayed: true });
      case 'invalid':
        return fail(402, result.code);
      case 'taken':
        return fail(409, 'PURCHASE_TAKEN');
      case 'refused':
        return fail(409, result.code);
    }
  });

  /**
   * AdMob's signed reward callback (server-side verification). Answers 200 once handled, also
   * when the game refuses the reward, so AdMob stops retrying; 400 for a callback that is not
   * Google's.
   */
  app.get('/api/ads/reward', async (request, reply) => {
    const url = request.raw.url ?? '';
    const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
    let callback;
    try {
      callback = await verifyAdCallback(query, deps.adKeys);
    } catch (e) {
      if (e instanceof AdCallbackError) return reply.code(400).send({ error: 'BAD_CALLBACK' });
      throw e;
    }
    return { outcome: await redeemAd(db, callback, now()) };
  });

  app.post('/api/auth/guest', async (request) => {
    const name = companyName(request.body);
    const province = startProvince(request.body);
    const key = `guest:${addressKey(request.ip)}`;
    if (!(await underRateLimit(redis, key, config.guestsPerHour, HOUR_MS))) {
      fail(429, 'TOO_MANY_ACCOUNTS');
    }
    const id = await newAccount(name, {}, province);
    return session(id);
  });

  app.get('/api/auth/me', { preHandler: authenticate }, async (request) =>
    account(request.accountId),
  );

  app.post('/api/auth/logout', { preHandler: authenticate }, async (request) => {
    await deleteSession(db, redis, request.token);
    return { ok: true };
  });

  app.post('/api/auth/email/link', { preHandler: authenticate }, async (request) => {
    const address = email(request.body);
    const hash = await hashPassword(password(request.body));
    const row = await accountRow(request.accountId);
    if (row.email !== null) fail(409, 'EMAIL_ALREADY_LINKED');
    const [taken] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.email, address));
    if (taken !== undefined) fail(409, 'EMAIL_TAKEN');
    try {
      await db
        .update(accounts)
        .set({ email: address, passwordHash: hash })
        .where(eq(accounts.id, row.id));
    } catch (e) {
      // Two accounts linking the same address at once: the unique index decides.
      if (isUniqueViolation(e)) fail(409, 'EMAIL_TAKEN');
      throw e;
    }
    return account(row.id);
  });

  app.post('/api/auth/email/login', async (request) => {
    const address = email(request.body);
    const secret = text(request.body, 'password', 200);
    await limitLogin(request, address);
    const [row] = await db.select().from(accounts).where(eq(accounts.email, address));
    if (
      row === undefined ||
      row.passwordHash === null ||
      !(await verifyPassword(secret, row.passwordHash))
    ) {
      fail(401, 'WRONG_LOGIN');
    }
    return session(row.id);
  });

  /**
   * Google sign-in. With a session, links Google to that account. Without one, logs in to the
   * account linked to this Google id, or starts a new account with it.
   */
  app.post('/api/auth/google', async (request) => {
    if (deps.google === null) fail(404, 'GOOGLE_DISABLED');
    const idToken = text(request.body, 'idToken', 8_192);
    await limitLogin(request, null);
    let identity;
    try {
      identity = await deps.google(idToken);
    } catch {
      fail(401, 'WRONG_LOGIN');
    }
    const [linked] = await db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.googleSub, identity.sub));
    const token = bearer(request);
    if (token !== null) {
      await authenticate(request);
      if (linked !== undefined && linked.id !== request.accountId) fail(409, 'GOOGLE_TAKEN');
      const own = await accountRow(request.accountId);
      if (own.googleSub !== null && own.googleSub !== identity.sub) {
        fail(409, 'GOOGLE_ALREADY_LINKED');
      }
      try {
        await db
          .update(accounts)
          .set({ googleSub: identity.sub })
          .where(eq(accounts.id, request.accountId));
      } catch (e) {
        if (isUniqueViolation(e)) fail(409, 'GOOGLE_TAKEN');
        throw e;
      }
      return { token, account: await account(request.accountId) };
    }
    if (linked !== undefined) return session(linked.id);
    const id = await newAccount(
      companyName(request.body),
      { googleSub: identity.sub },
      startProvince(request.body),
    );
    return session(id);
  });

  /** The viewer's account when a valid session comes with the request (public routes). */
  async function viewer(request: FastifyRequest): Promise<string | null> {
    const token = bearer(request);
    return token === null ? null : resolveSession(db, redis, token, now());
  }

  /**
   * The game slot a request names: the main game, this week's challenge (?slot=challenge) or an
   * opened country (?slot=de).
   */
  async function slotOf(request: FastifyRequest): Promise<string> {
    const query = request.query as Record<string, unknown>;
    const asked = query['slot'];
    if (asked === undefined || asked === 'main') return MAIN;
    if (isAbroadCountry(asked)) {
      if ((await findGame(db, request.accountId, asked)) === undefined) fail(404, 'NOT_OPENED');
      return asked;
    }
    if (asked !== 'challenge') fail(400, 'BAD_REQUEST');
    const week = challengeWeek(now());
    if ((await findGame(db, request.accountId, week)) === undefined) fail(404, 'NOT_JOINED');
    return week;
  }

  app.get('/api/game', { preHandler: authenticate }, async (request, reply) => {
    const slot = await slotOf(request);
    if (slot === MAIN) await giftDesk.give(request.accountId, notices.gifts, now());
    const snapshot = await syncGame(db, request.accountId, now(), config.checkpointMs, slot);
    return sendSnapshot(request, reply, slot, 200, snapshot, slot === MAIN ? {} : { slot });
  });

  app.post('/api/game/actions', { preHandler: authenticate }, async (request, reply) => {
    const slot = await slotOf(request);
    const key = idempotencyKey(request);
    exactBody(request.body, ['version', 'intent']);
    const version = bodyVersion(request.body);
    const intent = parseIntent(field(request.body, 'intent'));
    const bodyHash = requestHash(JSON.stringify(request.body));
    const result = await applyAction(
      db,
      request.accountId,
      { key, bodyHash, version, intent },
      now(),
      slot,
    );
    return sendResult(request, reply, slot, result);
  });

  /** What the world screen shows: the next country's price, the branches and the rates. */
  app.get('/api/countries', { preHandler: authenticate }, async (request, reply) =>
    reply
      .type('application/json')
      .send(liveJson(await countriesView(db, request.accountId, now(), config.checkpointMs))),
  );

  /** Opens a country with in-game money (a bought one comes through the store). */
  app.post('/api/countries/open', { preHandler: authenticate }, async (request, reply) => {
    const key = idempotencyKey(request);
    exactBody(request.body, ['version', 'country']);
    const version = bodyVersion(request.body);
    const country = field(request.body, 'country');
    if (!isAbroadCountry(country)) fail(400, 'BAD_REQUEST');
    const bodyHash = requestHash(JSON.stringify(request.body));
    const input = { key, bodyHash, version, country };
    return sendResult(
      request,
      reply,
      MAIN,
      await openCountryFor(db, request.accountId, input, now()),
    );
  });

  /** Sends money between two of the player's countries; `version` is the sender's game's. */
  app.post('/api/countries/transfer', { preHandler: authenticate }, async (request, reply) => {
    const key = idempotencyKey(request);
    exactBody(request.body, ['version', 'from', 'to', 'amount']);
    const version = bodyVersion(request.body);
    const from = field(request.body, 'from');
    const to = field(request.body, 'to');
    const raw = field(request.body, 'amount');
    if (!isCountryId(from) || !isCountryId(to) || from === to) fail(400, 'BAD_REQUEST');
    if (typeof raw !== 'string' || !/^[1-9][0-9]{0,29}$/.test(raw)) fail(400, 'BAD_REQUEST');
    const slot = countrySlot(from);
    if ((await findGame(db, request.accountId, slot)) === undefined) fail(404, 'NOT_OPENED');
    const bodyHash = requestHash(JSON.stringify(request.body));
    const input = { key, bodyHash, version, from, to, amount: BigInt(raw) };
    const result = await transferMoney(db, request.accountId, input, now());
    if (result.kind === 'not_opened') return fail(404, 'NOT_OPENED');
    return sendResult(
      request,
      reply,
      slot,
      result,
      result.kind === 'applied' ? { quote: JSON.parse(liveJson(result.quote)) as unknown } : {},
    );
  });

  app.post(
    '/api/game/import',
    { preHandler: authenticate, bodyLimit: MAX_IMPORT_BODY },
    async (request, reply) => {
      if (!config.allowLocalImport) fail(403, 'IMPORT_DISABLED');
      const key = idempotencyKey(request);
      exactBody(request.body, ['save', 'savedAtRealMs']);
      const save = text(request.body, 'save', MAX_IMPORT_BODY);
      const savedAtRealMs = field(request.body, 'savedAtRealMs');
      if (typeof savedAtRealMs !== 'number' || !Number.isSafeInteger(savedAtRealMs)) {
        fail(400, 'BAD_REQUEST');
      }
      const bodyHash = requestHash(JSON.stringify(request.body));
      const result = await importLocalSave(
        db,
        request.accountId,
        { key, bodyHash, save, savedAtRealMs },
        now(),
      );
      switch (result.kind) {
        case 'imported':
          return sendSnapshot(request, reply, MAIN, 200, result.snapshot);
        case 'replayed':
          return sendSnapshot(request, reply, MAIN, 200, result.snapshot, { replayed: true });
        case 'closed':
          return fail(409, 'IMPORT_CLOSED');
        case 'key_reused':
          return fail(422, 'IDEMPOTENCY_KEY_REUSED');
      }
    },
  );

  /** Everything a market screen needs on open: prices, depth, chart history, recent news. */
  async function marketSnapshot() {
    const nowMs = now();
    return {
      ...(await marketView(db, nowMs)),
      tickMs: MARKET.tickMs,
      lotSizes: Object.fromEntries(MARKET_ASSETS.map((a) => [a, MARKET.assets[a].lotSize])),
      positionLimits: Object.fromEntries(MARKET_ASSETS.map((a) => [a, positionLimit(a)])),
      history: await priceHistory(db, nowMs, HISTORY_WINDOW_MS, HISTORY_POINTS),
      news: await recentNews(db, NEWS_ON_OPEN),
      announcements: notices.announcements,
    };
  }

  app.get('/api/market', async (_request, reply) =>
    reply.type('application/json').send(liveJson(await marketSnapshot())),
  );

  /** Live prices and news. Public: the market is the same for everyone. */
  app.get('/api/market/live', { websocket: true }, (socket) => {
    hub.add(socket);
    socket.on('close', () => hub.remove(socket));
    marketSnapshot().then(
      (snapshot) => socket.send(liveJson({ type: 'snapshot', snapshot })),
      (e: unknown) => {
        app.log.error(e);
        socket.close(1011);
      },
    );
  });

  app.post('/api/market/orders', { preHandler: authenticate }, async (request, reply) => {
    const key = idempotencyKey(request);
    exactBody(request.body, ['version', 'asset', 'quantity']);
    const version = field(request.body, 'version');
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
      fail(400, 'BAD_REQUEST');
    }
    const asset = field(request.body, 'asset');
    if (!isMarketAsset(asset)) fail(400, 'BAD_REQUEST');
    const raw = field(request.body, 'quantity');
    const digits = new RegExp(`^-?[1-9][0-9]{0,${MAX_ORDER_DIGITS - 1}}$`);
    if (typeof raw !== 'string' || !digits.test(raw)) fail(400, 'BAD_REQUEST');
    const bodyHash = requestHash(JSON.stringify(request.body));
    const result = await executeTrade(
      db,
      request.accountId,
      { key, bodyHash, version, asset, quantity: BigInt(raw) },
      now(),
    );
    switch (result.kind) {
      case 'applied': {
        const { fill, news } = result;
        await publish(redis, {
          type: 'trade',
          atMs: result.snapshot.serverNowMs,
          asset,
          price: fill.newPrice,
        });
        if (news !== null) await publish(redis, { type: 'news', item: news });
        return sendSnapshot(request, reply, MAIN, 200, result.snapshot, {
          fill: JSON.parse(liveJson(fill)) as unknown,
        });
      }
      case 'replayed':
        return sendSnapshot(request, reply, MAIN, 200, result.snapshot, { replayed: true });
      case 'conflict':
        return sendSnapshot(request, reply, MAIN, 409, result.snapshot, {
          error: 'VERSION_CONFLICT',
        });
      case 'refused':
        return sendSnapshot(request, reply, MAIN, 422, result.snapshot, {
          error: result.code,
          ...(result.maxQuantity === null ? {} : { maxQuantity: result.maxQuantity.toString() }),
        });
      case 'key_reused':
        return fail(422, 'IDEMPOTENCY_KEY_REUSED');
    }
  });

  app.get('/api/richlist', async (request, reply) =>
    reply.type('application/json').send(liveJson(await richList(db, await viewer(request), now()))),
  );

  /** Everything the stock screen shows: companies, prices, owners, control and charts. */
  app.get('/api/stocks', async (request, reply) => {
    const companies = await stockViews(
      db,
      now(),
      await viewer(request),
      HISTORY_WINDOW_MS,
      HISTORY_POINTS,
    );
    const shares = Object.fromEntries(STOCK_SYMBOLS.map((s) => [s, STOCKS[s].shares]));
    return reply.type('application/json').send(liveJson({ atMs: now(), companies, shares }));
  });

  app.post('/api/stocks/orders', { preHandler: authenticate }, async (request, reply) => {
    const key = idempotencyKey(request);
    exactBody(request.body, ['version', 'symbol', 'quantity']);
    const version = field(request.body, 'version');
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
      fail(400, 'BAD_REQUEST');
    }
    const symbol = field(request.body, 'symbol');
    if (!isStockSymbol(symbol)) fail(400, 'BAD_REQUEST');
    const raw = field(request.body, 'quantity');
    const digits = new RegExp(`^-?[1-9][0-9]{0,${MAX_ORDER_DIGITS - 1}}$`);
    if (typeof raw !== 'string' || !digits.test(raw)) fail(400, 'BAD_REQUEST');
    const bodyHash = requestHash(JSON.stringify(request.body));
    const result = await executeStockTrade(
      db,
      request.accountId,
      { key, bodyHash, version, symbol, quantity: BigInt(raw) },
      now(),
    );
    switch (result.kind) {
      case 'applied': {
        await publish(redis, {
          type: 'stocks',
          atMs: result.snapshot.serverNowMs,
          prices: result.snapshot.state.stocks,
        });
        return sendSnapshot(request, reply, MAIN, 200, result.snapshot, {
          fill: JSON.parse(liveJson(result.fill)) as unknown,
        });
      }
      case 'replayed':
        return sendSnapshot(request, reply, MAIN, 200, result.snapshot, { replayed: true });
      case 'conflict':
        return sendSnapshot(request, reply, MAIN, 409, result.snapshot, {
          error: 'VERSION_CONFLICT',
        });
      case 'refused':
        return sendSnapshot(request, reply, MAIN, 422, result.snapshot, {
          error: result.code,
          ...(result.maxQuantity === null ? {} : { maxQuantity: result.maxQuantity.toString() }),
        });
      case 'key_reused':
        return fail(422, 'IDEMPOTENCY_KEY_REUSED');
    }
  });

  /** The controlling shareholder sets the dividend payout, in whole percent. */
  app.post('/api/stocks/payout', { preHandler: authenticate }, async (request) => {
    exactBody(request.body, ['symbol', 'payoutBp']);
    const symbol = field(request.body, 'symbol');
    const payoutBp = field(request.body, 'payoutBp');
    if (
      !isStockSymbol(symbol) ||
      typeof payoutBp !== 'number' ||
      !Number.isSafeInteger(payoutBp) ||
      payoutBp < 0 ||
      payoutBp > BP_ONE ||
      payoutBp % 100 !== 0
    ) {
      fail(400, 'BAD_REQUEST');
    }
    if (!(await setPayout(db, request.accountId, symbol, payoutBp))) fail(403, 'NOT_CONTROLLER');
    return { ok: true, symbol, payoutBp };
  });

  app.get('/api/tenders', async (request, reply) => {
    const list = await tenderViews(db, await viewer(request));
    return reply.type('application/json').send(
      liveJson({
        atMs: now(),
        minReputationBp: TENDERS.minReputationBp,
        intervalMs: TENDERS.intervalMs,
        tenders: list,
      }),
    );
  });

  app.post('/api/tenders/bids', { preHandler: authenticate }, async (request) => {
    exactBody(request.body, ['tenderId', 'amount']);
    const tenderId = field(request.body, 'tenderId');
    const amount = field(request.body, 'amount');
    if (typeof tenderId !== 'number' || !Number.isSafeInteger(tenderId) || tenderId < 0) {
      fail(400, 'BAD_REQUEST');
    }
    if (typeof amount !== 'string' || !/^[1-9][0-9]{0,17}$/.test(amount)) fail(400, 'BAD_REQUEST');
    const result = await placeBid(db, request.accountId, tenderId, BigInt(amount), now());
    if (result.kind === 'refused') fail(422, result.code);
    return { ok: true, replayed: result.kind === 'replayed' };
  });

  app.get('/api/consortium', async (request, reply) => {
    const list = await megaTenderViews(db, await viewer(request));
    return reply.type('application/json').send(
      liveJson({
        atMs: now(),
        minReputationBp: TENDERS.minReputationBp,
        intervalMs: MEGA_TENDERS.intervalMs,
        members: MEGA_TENDERS.members,
        minShareBp: MEGA_TENDERS.minShareBp,
        tenders: list,
      }),
    );
  });

  function consortiumReply(result: ConsortiumResult) {
    if (result.kind === 'refused') fail(422, result.code);
    return { ok: true, code: result.code };
  }

  function inviteCode(body: unknown): string {
    const code = field(body, 'code');
    if (!isInviteCode(code)) fail(400, 'BAD_REQUEST');
    return code;
  }

  app.post('/api/consortium/create', { preHandler: authenticate }, async (request) => {
    exactBody(request.body, ['tenderId']);
    const tenderId = field(request.body, 'tenderId');
    if (typeof tenderId !== 'number' || !Number.isSafeInteger(tenderId) || tenderId < 0) {
      fail(400, 'BAD_REQUEST');
    }
    return consortiumReply(await createConsortium(db, request.accountId, tenderId, now()));
  });

  app.post('/api/consortium/join', { preHandler: authenticate }, async (request) => {
    exactBody(request.body, ['code', 'shareBp']);
    const code = inviteCode(request.body);
    const shareBp = field(request.body, 'shareBp');
    if (typeof shareBp !== 'number' || !Number.isSafeInteger(shareBp)) fail(400, 'BAD_REQUEST');
    return consortiumReply(await joinConsortium(db, request.accountId, code, shareBp, now()));
  });

  app.post('/api/consortium/leave', { preHandler: authenticate }, async (request) => {
    exactBody(request.body, ['code']);
    return consortiumReply(
      await leaveConsortium(db, request.accountId, inviteCode(request.body), now()),
    );
  });

  app.post('/api/consortium/bid', { preHandler: authenticate }, async (request) => {
    exactBody(request.body, ['code', 'amount']);
    const code = inviteCode(request.body);
    const amount = field(request.body, 'amount');
    if (typeof amount !== 'string' || !/^[1-9][0-9]{0,17}$/.test(amount)) fail(400, 'BAD_REQUEST');
    return consortiumReply(await bidConsortium(db, request.accountId, code, BigInt(amount), now()));
  });

  app.get('/api/challenge', async (request, reply) =>
    reply
      .type('application/json')
      .send(liveJson({ atMs: now(), ...(await challengeBoard(db, await viewer(request), now())) })),
  );

  /** Joins this week's challenge (once a week) and returns its game. */
  app.post('/api/challenge/join', { preHandler: authenticate }, async (request, reply) => {
    const snapshot = await joinChallenge(db, request.accountId, now(), config.checkpointMs);
    const week = challengeWeek(now());
    return sendSnapshot(request, reply, week, 200, snapshot, { slot: week });
  });

  return app;
}
