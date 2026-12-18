/**
 * The API for the browser tests (started by apps/web/playwright.config.ts): a fresh database
 * (tycoon_e2e), Redis database 14, the ordinary server on port 3100 and, for the tests only, a
 * clock that can be moved forward from a second port on 127.0.0.1 (POST /clock), so a test can
 * let game time pass without waiting. This file is test tooling; the server itself (src/main.ts)
 * has no way to move its clock.
 */
import { createServer } from 'node:http';
import { Redis } from 'ioredis';
import pg from 'pg';
import { eq } from 'drizzle-orm';
import { loadConfig } from '../src/config';
import { connectDb } from '../src/db/client';
import { stockCompanies } from '../src/db/schema';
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
  }),
  now,
);
const { db } = connectDb(databaseUrl);

/** Puts every stock back at its fair value, as many quiet market ticks would. */
async function settleStocks(): Promise<void> {
  for (const row of await db.select().from(stockCompanies)) {
    await db
      .update(stockCompanies)
      .set({ price: fairNow(row, now()), lastMoveBp: 0 })
      .where(eq(stockCompanies.symbol, row.symbol));
  }
}

// POST /clock {"addMs": n} moves the clock forward; {"offsetMs": 0} resets it;
// {"settleStocks": true} puts the stock prices back at fair value (so a test can build a
// controlling stake without waiting for the price to revert between orders).
createServer((req, res) => {
  let body = '';
  req.on('data', (chunk: Buffer) => (body += chunk.toString()));
  req.on('end', () => {
    void (async () => {
      const input = JSON.parse(body || '{}') as {
        addMs?: number;
        offsetMs?: number;
        settleStocks?: boolean;
      };
      if (typeof input.offsetMs === 'number') offsetMs = input.offsetMs;
      if (typeof input.addMs === 'number') offsetMs += input.addMs;
      if (input.settleStocks === true) await settleStocks();
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ offsetMs, nowMs: now() }));
    })();
  });
}).listen(port + 1, '127.0.0.1');
