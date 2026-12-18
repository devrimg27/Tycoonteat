/** Where the tests find PostgreSQL and Redis. */
export const ADMIN_URL =
  process.env['TEST_ADMIN_DATABASE_URL'] ?? 'postgres://tycoon:tycoon@localhost:5432/tycoon';
export const TEST_DB = 'tycoon_test';
export const DATABASE_URL =
  process.env['TEST_DATABASE_URL'] ?? `postgres://tycoon:tycoon@localhost:5432/${TEST_DB}`;
export const REDIS_URL = process.env['TEST_REDIS_URL'] ?? 'redis://localhost:6379/15';
