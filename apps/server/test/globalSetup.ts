/**
 * Creates a fresh test database and applies the migrations once for the whole run. Needs the
 * PostgreSQL and Redis of docker-compose.yml (docker compose up -d db redis), or the URLs in
 * TEST_ADMIN_DATABASE_URL / TEST_DATABASE_URL / TEST_REDIS_URL.
 */
import pg from 'pg';
import { connectDb, runMigrations } from '../src/db/client';
import { ADMIN_URL, DATABASE_URL, TEST_DB } from './env';

export default async function setup(): Promise<void> {
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${TEST_DB}`);
  await admin.end();
  const { db, pool } = connectDb(DATABASE_URL);
  await runMigrations(db);
  await pool.end();
}
