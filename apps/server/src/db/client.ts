/** Postgres pool, Drizzle instance and migrations. */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import * as schema from './schema';

export type Db = NodePgDatabase<typeof schema>;

export interface Database {
  pool: pg.Pool;
  db: Db;
}

export function connectDb(url: string): Database {
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return { pool, db: drizzle(pool, { schema }) };
}

/** The migrations folder: beside dist/ in a build (dist/main.js), two levels up from src/db/. */
export function migrationsFolder(): string {
  for (const relative of ['../migrations', '../../migrations']) {
    const folder = fileURLToPath(new URL(relative, import.meta.url));
    if (existsSync(`${folder}/meta/_journal.json`)) return folder;
  }
  throw new Error('migrations folder not found');
}

export async function runMigrations(db: Db, folder = migrationsFolder()): Promise<void> {
  await migrate(db, { migrationsFolder: folder });
}
