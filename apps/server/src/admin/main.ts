/** Starts the admin panel from the environment (see config.ts). The game server migrates. */
import { Redis } from 'ioredis';
import { loadAdminConfig } from '../config';
import { connectDb } from '../db/client';
import { buildAdminApp } from './app';

const config = loadAdminConfig();
const { db, pool } = connectDb(config.databaseUrl);
const redis = new Redis(config.redisUrl);
const app = await buildAdminApp({ db, redis, config, now: Date.now });
await app.listen({ port: config.port, host: config.host });
console.log(`admin panel on http://localhost:${config.port}`);
const stop = () =>
  void app.close().then(async () => {
    await pool.end();
    redis.disconnect();
  });
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
