/** Wires the API to its database, Redis and Google, and starts listening. */
import { Redis } from 'ioredis';
import { buildApp } from './app';
import { cleanup } from './cleanup';
import type { Config } from './config';
import { connectDb, runMigrations } from './db/client';
import { googleVerifier, remoteGoogleKeys } from './google';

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
  const app = await buildApp({ db, redis, config, now, google });
  const sweep = setInterval(() => {
    cleanup(db, now(), config.idempotencyTtlHours).catch((e: unknown) => app.log.error(e));
  }, HOUR);
  await app.listen({ port: config.port, host: config.host });
  console.log(`tycoon server listening on ${config.host}:${config.port}`);
  return {
    async close() {
      clearInterval(sweep);
      await app.close();
      await pool.end();
      redis.disconnect();
    },
  };
}
