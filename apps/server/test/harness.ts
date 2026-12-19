/** A server on the test database with a hand-driven clock and a local Google key pair. */
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from 'jose';
import { afterAll, beforeAll } from 'vitest';
import {
  decodeBigints,
  encodeIntent,
  restoreGame,
  type GameState,
  type Intent,
} from '@tycoon/game-core';
import { buildApp, type AppDeps } from '../src/app';
import { loadConfig, type Config } from '../src/config';
import { connectDb, type Database } from '../src/db/client';
import { googleVerifier } from '../src/google';
import { ensureMarket } from '../src/market';
import { ensureStocks } from '../src/stocks';
import { DATABASE_URL, REDIS_URL } from './env';

export const GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';

export interface Harness {
  app: FastifyInstance;
  database: Database;
  redis: Redis;
  config: Config;
  clock: { now: number };
  /** Signs a Google-style ID token with the harness key. */
  googleToken: (claims: Record<string, unknown>, audience?: string) => Promise<string>;
}

export interface Snapshot {
  version: number;
  serverNowMs: number;
  state: GameState;
  error?: string;
  replayed?: boolean;
}

/** Parses a game response the way the client does. */
export function snapshot(body: string): Snapshot {
  const parsed = JSON.parse(body, decodeBigints) as Snapshot & { state: unknown };
  // Error answers without a game (a reused key, a bad request) carry only the error.
  if (parsed.state === undefined) return parsed;
  return { ...parsed, state: restoreGame(parsed.state) };
}

/** Starts a harness for one test file and closes it afterwards. */
export function useHarness(
  overrides: Partial<Config> = {},
  google = true,
  deps: Partial<Pick<AppDeps, 'play' | 'adKeys'>> = {},
): Harness {
  const h = {} as Harness;
  beforeAll(async () => {
    const config = {
      ...loadConfig({ DATABASE_URL, REDIS_URL }),
      googleClientId: google ? GOOGLE_CLIENT_ID : null,
      ...overrides,
    };
    const database = connectDb(DATABASE_URL);
    const redis = new Redis(REDIS_URL);
    await redis.flushdb();
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
    const clock = { now: Date.UTC(2026, 0, 1) };
    const verifier = googleVerifier(
      createLocalJWKSet({ keys: [jwk] }),
      GOOGLE_CLIENT_ID,
      () => clock.now,
    );
    await ensureMarket(database.db, clock.now);
    await ensureStocks(database.db, clock.now);
    const app = await buildApp({
      db: database.db,
      redis,
      config,
      now: () => clock.now,
      google: google ? verifier : null,
      play: null,
      adKeys: async () => new Map(),
      ...deps,
    });
    Object.assign(h, {
      app,
      database,
      redis,
      config,
      clock,
      googleToken: (claims: Record<string, unknown>, audience = GOOGLE_CLIENT_ID) =>
        new SignJWT(claims)
          .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
          .setIssuer('https://accounts.google.com')
          .setAudience(audience)
          .setIssuedAt(Math.floor(clock.now / 1000))
          .setExpirationTime(Math.floor(clock.now / 1000) + 3600)
          .sign(privateKey),
    });
  });
  afterAll(async () => {
    await h.app.close();
    await h.database.pool.end();
    h.redis.disconnect();
  });
  return h;
}

export function auth(token: string): Record<string, string> {
  return { authorization: `Bearer ${token}` };
}

export async function guest(h: Harness): Promise<string> {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/auth/guest',
    payload: { companyName: 'Test İnşaat' },
  });
  if (res.statusCode !== 200) throw new Error(res.body);
  return (res.json() as { token: string }).token;
}

export async function getGame(h: Harness, token: string): Promise<Snapshot> {
  const res = await h.app.inject({ method: 'GET', url: '/api/game', headers: auth(token) });
  if (res.statusCode !== 200) throw new Error(res.body);
  return snapshot(res.body);
}

/** Sends an intent the way the client does: JSON body, version, a fresh idempotency key. */
export async function act(
  h: Harness,
  token: string,
  version: number,
  intent: Intent,
  key: string = randomUUID(),
): Promise<{ status: number; body: Snapshot }> {
  const res = await h.app.inject({
    method: 'POST',
    url: '/api/game/actions',
    headers: { ...auth(token), 'idempotency-key': key, 'content-type': 'application/json' },
    payload: `{"version":${version},"intent":${encodeIntent(intent)}}`,
  });
  return { status: res.statusCode, body: snapshot(res.body) };
}
