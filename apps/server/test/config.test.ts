import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { cleanup } from '../src/cleanup';
import { idempotencyKeys, sessions } from '../src/db/schema';
import { migrationsFolder } from '../src/db/client';
import { tokenHash } from '../src/sessions';
import { act, guest, useHarness } from './harness';

const h = useHarness();
const base = { DATABASE_URL: 'postgres://x', REDIS_URL: 'redis://x' };

describe('loadConfig', () => {
  it('reads defaults and overrides', () => {
    expect(loadConfig(base)).toMatchObject({
      port: 3000,
      host: '0.0.0.0',
      googleClientId: null,
      allowLocalImport: true,
      trustProxy: false,
      checkpointMs: 60_000,
    });
    expect(
      loadConfig({
        ...base,
        PORT: '8080',
        GOOGLE_CLIENT_ID: 'id',
        ALLOW_LOCAL_IMPORT: 'false',
        TRUST_PROXY: 'true',
      }),
    ).toMatchObject({
      port: 8080,
      googleClientId: 'id',
      allowLocalImport: false,
      trustProxy: true,
    });
  });

  it('refuses missing and malformed settings', () => {
    expect(() => loadConfig({ REDIS_URL: 'redis://x' })).toThrow('DATABASE_URL is required');
    expect(() => loadConfig({ ...base, PORT: 'eighty' })).toThrow('PORT');
    expect(() => loadConfig({ ...base, SESSION_TTL_DAYS: '-1' })).toThrow('SESSION_TTL_DAYS');
  });

  it('finds the migrations', () => {
    expect(migrationsFolder()).toMatch(/apps\/server\/migrations$/);
  });
});

describe('cleanup', () => {
  it('drops expired sessions and old idempotency records only', async () => {
    const token = await guest(h);
    await act(h, token, 0, { type: 'markAllRead' });
    const later = h.clock.now + 365 * 86_400_000;
    const live = (await h.database.db.select().from(sessions)).filter(
      (row) => row.expiresAt.getTime() > h.clock.now,
    );
    await cleanup(h.database.db, h.clock.now, 48);
    expect(await h.database.db.select().from(sessions)).toEqual(live);
    expect(live.some((row) => row.tokenHash === tokenHash(token))).toBe(true);
    expect((await h.database.db.select().from(idempotencyKeys)).length).toBeGreaterThan(0);
    await cleanup(h.database.db, later + Date.now(), 48);
    expect(await h.database.db.select().from(sessions)).toHaveLength(0);
    expect(await h.database.db.select().from(idempotencyKeys)).toHaveLength(0);
  });
});
