/** Wires the API to its database, Redis and Google, and starts listening. */
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { buildApp } from './app';
import { cleanup } from './cleanup';
import type { Config } from './config';
import { connectDb, runMigrations } from './db/client';
import { remoteAdKeys } from './ads';
import { googleVerifier, remoteGoogleKeys } from './google';
import { googlePlay } from './play';
import { backfillSummaries } from './leaderboards';
import { publish } from './live';
import { ensureMarket, runTick } from './market';
import { removeServer, reportServer } from './presence';
import { ensureStocks, payDividends, runStockTick } from './stocks';
import { runTenders } from './tenders';
import { MARKET } from '@tycoon/economy';

const HOUR = 3_600_000;

export interface RunningServer {
  close(): Promise<void>;
}

/** Migrates the database, then serves the API with the given real clock. */
export async function startServer(
  config: Config,
  now: () => number = Date.now,
): Promise<RunningServer> {
  const { db, pool } = connectDb(config.databaseUrl);
  await runMigrations(db);
  const redis = new Redis(config.redisUrl);
  const google =
    config.googleClientId === null
      ? null
      : googleVerifier(remoteGoogleKeys(config.googleJwksUrl), config.googleClientId, now);
  await ensureMarket(db, now());
  await ensureStocks(db, now());
  await backfillSummaries(db);
  const play =
    config.playPackageName === null || config.playServiceAccount === null
      ? null
      : googlePlay(config.playPackageName, config.playServiceAccount, fetch, now);
  const adKeys = remoteAdKeys(config.adKeysUrl, fetch, now);
  const app = await buildApp({ db, redis, config, now, google, play, adKeys });
  // Every server ticks; the tick number in the market rows makes each tick apply once.
  const serverId = randomUUID();
  await reportServer(redis, serverId, now());
  const ticker = setInterval(() => {
    reportServer(redis, serverId, now()).catch((e: unknown) => app.log.error(e));
    marketTick(db, redis, now()).catch((e: unknown) => app.log.error(e));
  }, MARKET.tickMs);
  const sweep = setInterval(() => {
    cleanup(db, now(), config.idempotencyTtlHours).catch((e: unknown) => app.log.error(e));
  }, HOUR);
  await app.listen({ port: config.port, host: config.host });
  console.log(`tycoon server listening on ${config.host}:${config.port}`);
  return {
    async close() {
      clearInterval(sweep);
      clearInterval(ticker);
      await app.close();
      await removeServer(redis, serverId);
      await pool.end();
      redis.disconnect();
    },
  };
}

/**
 * One market tick, published to every server's live clients: FX and commodities, then the stocks
 * (quarters, prices, rival orders), dividends owed to players, and the tenders.
 */
export async function marketTick(
  db: Parameters<typeof runTick>[0],
  redis: Redis,
  nowMs: number,
): Promise<void> {
  const outcome = await runTick(db, nowMs);
  if (outcome !== null) {
    await publish(redis, { type: 'tick', view: outcome.view });
    for (const item of outcome.news) await publish(redis, { type: 'news', item });
  }
  const stocks = await runStockTick(db, nowMs);
  if (stocks !== null) await publish(redis, { type: 'stocks', atMs: nowMs, prices: stocks.prices });
  await payDividends(db, nowMs);
  const tenders = await runTenders(db, nowMs);
  if (tenders.length > 0) await publish(redis, { type: 'tenders', atMs: nowMs });
}
