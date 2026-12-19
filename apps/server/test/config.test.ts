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
      corsOrigins: ['capacitor://localhost', 'https://localhost'],
    });
    expect(
      loadConfig({ ...base, CORS_ORIGINS: ' https://a.example , ,capacitor://localhost' }),
    ).toMatchObject({ corsOrigins: ['https://a.example', 'capacitor://localhost'] });
    expect(loadConfig({ ...base, CORS_ORIGINS: '' }).corsOrigins).toEqual([]);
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

  it('reads the Google Play and AdMob settings', () => {
    expect(loadConfig(base)).toMatchObject({
      playPackageName: null,
      playServiceAccount: null,
      adKeysUrl: 'https://www.gstatic.com/admob/reward/verifier-keys.json',
    });
    const key = JSON.stringify({ client_email: 'a@b.iam', private_key: 'PEM', type: 'x' });
    expect(
      loadConfig({
        ...base,
        PLAY_PACKAGE_NAME: 'com.example',
        PLAY_SERVICE_ACCOUNT_JSON: key,
        ADMOB_KEYS_URL: 'https://keys.example',
      }),
    ).toMatchObject({
      playPackageName: 'com.example',
      playServiceAccount: { clientEmail: 'a@b.iam', privateKey: 'PEM' },
      adKeysUrl: 'https://keys.example',
    });
    expect(() => loadConfig({ ...base, PLAY_SERVICE_ACCOUNT_JSON: '{' })).toThrow('JSON');
    expect(() => loadConfig({ ...base, PLAY_SERVICE_ACCOUNT_JSON: '{}' })).toThrow('client_email');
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

describe('cross-origin calls', () => {
  it('answers the mobile app web view and nobody else', async () => {
    const preflight = await h.app.inject({
      method: 'OPTIONS',
      url: '/api/game/actions',
      headers: {
        origin: 'https://localhost',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type,idempotency-key',
      },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://localhost');
    expect(preflight.headers['access-control-allow-headers']).toContain('idempotency-key');
    const ios = await h.app.inject({
      method: 'GET',
      url: '/api/market',
      headers: { origin: 'capacitor://localhost' },
    });
    expect(ios.headers['access-control-allow-origin']).toBe('capacitor://localhost');
    const other = await h.app.inject({
      method: 'GET',
      url: '/api/market',
      headers: { origin: 'https://evil.example' },
    });
    expect(other.headers['access-control-allow-origin']).toBeUndefined();
    const sameOrigin = await h.app.inject({ method: 'GET', url: '/api/market' });
    expect(sameOrigin.statusCode).toBe(200);
    expect(sameOrigin.headers['access-control-allow-origin']).toBeUndefined();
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
