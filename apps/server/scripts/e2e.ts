/**
 * The API for the browser tests (started by apps/web/playwright.config.ts): a fresh database
 * (tycoon_e2e), Redis database 14, the ordinary server on port 3100 and, for the tests only, a
 * clock that can be moved forward from a second port on 127.0.0.1 (POST /clock), so a test can
 * let game time pass without waiting. The admin panel runs on the third port. This file is test tooling; the server itself (src/main.ts)
 * has no way to move its clock.
 */
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Redis } from 'ioredis';
import pg from 'pg';
import { and, eq } from 'drizzle-orm';
import { buildAdminApp } from '../src/admin/app';
import { loadConfig } from '../src/config';
import { connectDb } from '../src/db/client';
import { games, stockCompanies } from '../src/db/schema';
import { MAIN, advanced, lockGame, readShared, store } from '../src/games';
import { countStat, grantProduct, type GameState } from '@tycoon/game-core';
import { startServer } from '../src/server';
import { fairNow } from '../src/stocks';

const admin =
  process.env['E2E_ADMIN_DATABASE_URL'] ?? 'postgres://tycoon:tycoon@localhost:5432/tycoon';
const database = 'tycoon_e2e';
const client = new pg.Client({ connectionString: admin });
await client.connect();
await client.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
await client.query(`CREATE DATABASE ${database}`);
await client.end();

const redisUrl = process.env['E2E_REDIS_URL'] ?? 'redis://localhost:6379/14';
const redis = new Redis(redisUrl);
await redis.flushdb();
redis.disconnect();

let offsetMs = 0;
const now = () => Date.now() + offsetMs;
const port = Number(process.env['PORT'] ?? 3100);
const databaseUrl = admin.replace(/\/[^/]+$/, `/${database}`);
await startServer(
  loadConfig({
    ...process.env,
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    PORT: String(port),
    HOST: '127.0.0.1',
    // Every test opens accounts from this one address.
    GUESTS_PER_HOUR: '100000',
  }),
  now,
);
const { db } = connectDb(databaseUrl);

/** The admin panel (built by apps/web, build:admin), on the third port. */
const E2E_ADMIN_PASSWORD = 'e2e-panel-password';
const panel = await buildAdminApp({
  db,
  redis: new Redis(redisUrl),
  config: {
    password: E2E_ADMIN_PASSWORD,
    webDir: fileURLToPath(new URL('../../web/dist-admin', import.meta.url)),
    backupDir: null,
  },
  now,
});
await panel.listen({ port: port + 2, host: '127.0.0.1' });

/** Puts every stock back at its fair value, as many quiet market ticks would. */
async function settleStocks(): Promise<void> {
  for (const row of await db.select().from(stockCompanies)) {
    await db
      .update(stockCompanies)
      .set({ price: fairNow(row, now()), lastMoveBp: 0 })
      .where(eq(stockCompanies.symbol, row.symbol));
  }
}

/**
 * Grants store products to the main games of companies named `companyName`, as the server does
 * after a verified purchase (the e2e server has no Google Play to verify one).
 */
async function grant(companyName: string, products: string[]): Promise<void> {
  const rows = await db
    .select({ accountId: games.accountId })
    .from(games)
    .where(and(eq(games.slot, MAIN), eq(games.companyName, companyName)));
  for (const { accountId } of rows) {
    await db.transaction(async (tx) => {
      const row = await lockGame(tx, accountId, MAIN);
      let state = advanced(row, now(), await readShared(tx));
      for (const id of products) state = grantProduct(state, id);
      await store(tx, accountId, state, row.version, now());
    });
  }
}

/** Changes the main games of companies named `companyName` directly in the database. */
async function change(companyName: string, edit: (state: GameState) => GameState): Promise<void> {
  const rows = await db
    .select({ accountId: games.accountId })
    .from(games)
    .where(and(eq(games.slot, MAIN), eq(games.companyName, companyName)));
  for (const { accountId } of rows) {
    await db.transaction(async (tx) => {
      const row = await lockGame(tx, accountId, MAIN);
      const state = advanced(row, now(), await readShared(tx));
      await store(tx, accountId, edit(state), row.version, now());
    });
  }
}

/**
 * Sets the state's record of on-time public work, as delivering that many contracts would (a
 * browser test cannot wait out years of public work).
 */
const stateRecord = (companyName: string, onTime: number) =>
  change(companyName, (s) => ({ ...s, stateWork: { ...s.stateWork, onTime } }));

/** Does the work of the first daily and weekly task and half that of the second weekly one. */
const workOnTasks = (companyName: string) =>
  change(companyName, (s) => {
    const [daily] = s.tasks.daily;
    const [weekly, second] = s.tasks.weekly;
    if (!daily || !weekly || !second) throw new Error('no tasks were given');
    let next = countStat(s, daily.stat, daily.target);
    next = countStat(next, weekly.stat, weekly.target);
    return countStat(next, second.stat, Math.floor(second.target / 2));
  });

// POST /clock {"addMs": n} moves the clock forward; {"offsetMs": 0} resets it;
// {"settleStocks": true} puts the stock prices back at fair value (so a test can build a
// controlling stake without waiting for the price to revert between orders);
// {"grant": {"companyName": "...", "products": ["gold_80"]}} grants store products;
// {"stateRecord": {"companyName": "...", "onTime": n}} sets the on-time public work record;
// {"workOnTasks": "company name"} reaches its first daily and weekly task.
createServer((req, res) => {
  let body = '';
  req.on('data', (chunk: Buffer) => (body += chunk.toString()));
  req.on('end', () => {
    void (async () => {
      const input = JSON.parse(body || '{}') as {
        addMs?: number;
        offsetMs?: number;
        settleStocks?: boolean;
        grant?: { companyName: string; products: string[] };
        stateRecord?: { companyName: string; onTime: number };
        workOnTasks?: string;
      };
      if (typeof input.offsetMs === 'number') offsetMs = input.offsetMs;
      if (typeof input.addMs === 'number') offsetMs += input.addMs;
      if (input.settleStocks === true) await settleStocks();
      if (input.grant !== undefined) await grant(input.grant.companyName, input.grant.products);
      if (input.stateRecord !== undefined) {
        await stateRecord(input.stateRecord.companyName, input.stateRecord.onTime);
      }
      if (input.workOnTasks !== undefined) await workOnTasks(input.workOnTasks);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ offsetMs, nowMs: now() }));
    })();
  });
}).listen(port + 1, '127.0.0.1');
