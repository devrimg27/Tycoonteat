/** Applies the database migrations and exits. */
import { connectDb, runMigrations } from './db/client';

const url = process.env['DATABASE_URL'];
if (url === undefined || url === '') throw new Error('DATABASE_URL is required');
const { db, pool } = connectDb(url);
await runMigrations(db);
await pool.end();
console.log('migrations applied');
