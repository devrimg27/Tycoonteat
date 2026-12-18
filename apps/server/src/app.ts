/** The HTTP API. Every game change is an intent; the server owns the state. */
import compress from '@fastify/compress';
import { eq } from 'drizzle-orm';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import { GameError, parseIntent } from '@tycoon/game-core';
import type { Config } from './config';
import type { Db } from './db/client';
import { accounts } from './db/schema';
import {
  applyAction,
  createGame,
  importLocalSave,
  importOpen,
  requestHash,
  snapshotJson,
  syncGame,
  type GameSnapshot,
} from './games';
import type { GoogleVerifier } from './google';
import { hashPassword, verifyPassword } from './passwords';
import { createSession, deleteSession, resolveSession, underRateLimit } from './sessions';

export interface AppDeps {
  db: Db;
  redis: Redis;
  config: Config;
  /** Real clock (ms since epoch); injectable for tests. */
  now: () => number;
  /** Null when Google sign-in is not configured. */
  google: GoogleVerifier | null;
}

/** Login attempts allowed per email and per address in one window. */
export const LOGIN_LIMIT = 10;
export const LOGIN_WINDOW_MS = 15 * 60_000;
export const MIN_PASSWORD_LENGTH = 8;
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
  ) {
    super(code);
  }
}

function fail(status: number, code: string): never {
  throw new ApiError(status, code);
}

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

function sendSnapshot(
  reply: FastifyReply,
  status: number,
  snapshot: GameSnapshot,
  extra: Record<string, unknown> = {},
): FastifyReply {
  return reply.code(status).type('application/json').send(snapshotJson(snapshot, extra));
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { db, redis, config, now } = deps;
  const app = Fastify({ bodyLimit: MAX_BODY, logger: false, trustProxy: config.trustProxy });
  await app.register(compress, { threshold: 4_096 });

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ApiError) {
      return reply.code(error.status).send({ error: error.code });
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

  async function newAccount(companyName: string, linked: Partial<typeof accounts.$inferInsert>) {
    return db.transaction(async (tx) => {
      const [row] = await tx.insert(accounts).values(linked).returning({ id: accounts.id });
      if (row === undefined) throw new Error('account insert returned no row');
      await createGame(tx, row.id, companyName, now());
      return row.id;
    });
  }

  async function session(accountId: string) {
    const token = await createSession(db, redis, accountId, config.sessionTtlDays, now());
    return { token, account: await account(accountId) };
  }

  function companyName(body: unknown): string {
    return text(body, 'companyName', 40).trim() || fail(400, 'BAD_REQUEST');
  }

  async function limitLogin(request: FastifyRequest, key: string): Promise<void> {
    const byKey = await underRateLimit(redis, `login:${key}`, LOGIN_LIMIT, LOGIN_WINDOW_MS);
    const byIp = await underRateLimit(redis, `ip:${request.ip}`, LOGIN_LIMIT * 5, LOGIN_WINDOW_MS);
    if (!byKey || !byIp) fail(429, 'TOO_MANY_ATTEMPTS');
  }

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/config', async () => ({ googleClientId: config.googleClientId }));

  app.post('/api/auth/guest', async (request) => {
    const id = await newAccount(companyName(request.body), {});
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
    await limitLogin(request, 'google');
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
    const id = await newAccount(companyName(request.body), { googleSub: identity.sub });
    return session(id);
  });

  app.get('/api/game', { preHandler: authenticate }, async (request, reply) => {
    const snapshot = await syncGame(db, request.accountId, now(), config.checkpointMs);
    return sendSnapshot(reply, 200, snapshot);
  });

  app.post('/api/game/actions', { preHandler: authenticate }, async (request, reply) => {
    const key = idempotencyKey(request);
    exactBody(request.body, ['version', 'intent']);
    const version = field(request.body, 'version');
    if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) {
      fail(400, 'BAD_REQUEST');
    }
    const intent = parseIntent(field(request.body, 'intent'));
    const bodyHash = requestHash(JSON.stringify(request.body));
    const result = await applyAction(
      db,
      request.accountId,
      { key, bodyHash, version, intent },
      now(),
    );
    switch (result.kind) {
      case 'applied':
        return sendSnapshot(reply, 200, result.snapshot);
      case 'replayed':
        return sendSnapshot(reply, 200, result.snapshot, { replayed: true });
      case 'conflict':
        return sendSnapshot(reply, 409, result.snapshot, { error: 'VERSION_CONFLICT' });
      case 'refused':
        return sendSnapshot(reply, 422, result.snapshot, { error: result.code });
      case 'key_reused':
        return fail(422, 'IDEMPOTENCY_KEY_REUSED');
    }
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
          return sendSnapshot(reply, 200, result.snapshot);
        case 'replayed':
          return sendSnapshot(reply, 200, result.snapshot, { replayed: true });
        case 'closed':
          return fail(409, 'IMPORT_CLOSED');
        case 'key_reused':
          return fail(422, 'IDEMPOTENCY_KEY_REUSED');
      }
    },
  );

  return app;
}
