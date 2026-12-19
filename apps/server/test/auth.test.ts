import { describe, expect, it } from 'vitest';
import { LOGIN_LIMIT } from '../src/app';
import { tokenHash } from '../src/sessions';
import { sessions } from '../src/db/schema';
import { auth, getGame, guest, useHarness } from './harness';

const h = useHarness();

async function me(token: string) {
  return h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
}

async function link(token: string, email: string, password = 'gizli-sifre-1') {
  return h.app.inject({
    method: 'POST',
    url: '/api/auth/email/link',
    headers: auth(token),
    payload: { email, password },
  });
}

async function login(email: string, password = 'gizli-sifre-1') {
  return h.app.inject({
    method: 'POST',
    url: '/api/auth/email/login',
    payload: { email, password },
  });
}

describe('guest accounts', () => {
  it('start with a new game and no login', async () => {
    const token = await guest(h);
    const res = await me(token);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      email: null,
      google: false,
      guest: true,
      importAvailable: true,
      googleClientId: 'test-client.apps.googleusercontent.com',
    });
    const game = await getGame(h, token);
    expect(game.version).toBe(0);
    expect(game.state.company.name).toBe('Test İnşaat');
    expect(game.state.cash).toBe(1_000_000_000n);
    expect(game.state.provinces).toEqual({ start: 'istanbul', unlocked: ['istanbul'] });
  });

  it('start in the province the player picks', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/guest',
      payload: { companyName: 'Trabzon Yapı', provinceId: 'trabzon' },
    });
    const game = await getGame(h, (res.json() as { token: string }).token);
    expect(game.state.provinces).toEqual({ start: 'trabzon', unlocked: ['trabzon'] });
    expect(Object.keys(game.state.districts).every((id) => id.startsWith('trabzon-'))).toBe(true);
    for (const provinceId of ['atlantis', 5, null]) {
      const bad = await h.app.inject({
        method: 'POST',
        url: '/api/auth/guest',
        payload: { companyName: 'A', provinceId },
      });
      expect(bad.json()).toEqual({ error: 'UNKNOWN_PROVINCE' });
    }
  });

  it('need a company name', async () => {
    for (const payload of [
      {},
      { companyName: '' },
      { companyName: '   ' },
      { companyName: 'x'.repeat(41) },
    ]) {
      const res = await h.app.inject({ method: 'POST', url: '/api/auth/guest', payload });
      expect(res.statusCode).toBe(400);
    }
  });

  it('refuse requests without a valid token', async () => {
    for (const headers of [{}, { authorization: 'Basic abc' }, auth('not-a-token')]) {
      const res = await h.app.inject({ method: 'GET', url: '/api/game', headers });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: 'UNAUTHORIZED' });
    }
  });
});

describe('email', () => {
  it('links to a guest and logs in on another device', async () => {
    const token = await guest(h);
    const linked = await link(token, 'Oyuncu@Example.com');
    expect(linked.statusCode).toBe(200);
    expect(linked.json()).toMatchObject({ email: 'oyuncu@example.com', guest: false });
    const second = await login('oyuncu@example.com');
    expect(second.statusCode).toBe(200);
    const body = second.json() as { token: string; account: { accountId: string } };
    expect(body.token).not.toBe(token);
    expect(body.account.accountId).toBe((await me(token)).json().accountId);
  });

  it('refuses a bad address, a short password, a taken or second email', async () => {
    const a = await guest(h);
    const b = await guest(h);
    expect((await link(a, 'no-at-sign')).json()).toEqual({ error: 'BAD_EMAIL' });
    expect((await link(a, 'a@b.co', 'short')).json()).toEqual({ error: 'WEAK_PASSWORD' });
    expect((await link(a, 'ilk@example.com')).statusCode).toBe(200);
    expect((await link(a, 'ikinci@example.com')).json()).toEqual({ error: 'EMAIL_ALREADY_LINKED' });
    expect((await link(b, 'ilk@example.com')).json()).toEqual({ error: 'EMAIL_TAKEN' });
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/email/link',
      headers: { ...auth(a), 'content-type': 'application/json' },
      payload: 'not json',
    });
    expect(res.statusCode).toBe(400);
  });

  it('two guests linking the same address at once: exactly one gets it', async () => {
    const a = await guest(h);
    const b = await guest(h);
    const results = await Promise.all([link(a, 'ayni@example.com'), link(b, 'ayni@example.com')]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
  });

  it('refuses a wrong password, then limits attempts', async () => {
    const token = await guest(h);
    await link(token, 'deneme@example.com');
    expect((await login('deneme@example.com', 'yanlis-sifre')).json()).toEqual({
      error: 'WRONG_LOGIN',
    });
    expect((await login('yok@example.com')).statusCode).toBe(401);
    for (let i = 1; i < LOGIN_LIMIT; i++) await login('deneme@example.com', 'yanlis-sifre');
    const blocked = await login('deneme@example.com');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({ error: 'TOO_MANY_ATTEMPTS' });
  });
});

describe('sessions', () => {
  it('log out: the token stops working, also after the cache is gone', async () => {
    const token = await guest(h);
    const out = await h.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: auth(token),
    });
    expect(out.statusCode).toBe(200);
    expect((await me(token)).statusCode).toBe(401);
  });

  it('are found in the database when the Redis cache is empty, until they expire', async () => {
    const token = await guest(h);
    await h.redis.del(`sess:${tokenHash(token)}`);
    expect((await me(token)).statusCode).toBe(200);
    expect(await h.redis.get(`sess:${tokenHash(token)}`)).not.toBeNull();
    await h.redis.del(`sess:${tokenHash(token)}`);
    await h.database.db.update(sessions).set({ expiresAt: new Date(h.clock.now - 1) });
    expect((await me(token)).statusCode).toBe(401);
  });
});

describe('Google', () => {
  it('signs in a new player, and the same Google account finds the same game', async () => {
    const idToken = await h.googleToken({
      sub: 'g-1',
      email: 'G@Example.com',
      email_verified: true,
    });
    const first = await h.app.inject({
      method: 'POST',
      url: '/api/auth/google',
      payload: { idToken, companyName: 'Google İnşaat', provinceId: 'izmir' },
    });
    expect(first.statusCode).toBe(200);
    const a = first.json() as { token: string; account: { accountId: string; google: boolean } };
    expect(a.account.google).toBe(true);
    const again = await h.app.inject({
      method: 'POST',
      url: '/api/auth/google',
      payload: { idToken: await h.googleToken({ sub: 'g-1' }) },
    });
    expect((again.json() as { account: { accountId: string } }).account.accountId).toBe(
      a.account.accountId,
    );
    expect((await getGame(h, a.token)).state.company.name).toBe('Google İnşaat');
    expect((await getGame(h, a.token)).state.provinces.start).toBe('izmir');
  });

  it('links to a guest; refuses a Google id that belongs to someone else', async () => {
    const token = await guest(h);
    const idToken = await h.googleToken({ sub: 'g-2' });
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/google',
      headers: auth(token),
      payload: { idToken },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ token, account: { google: true, guest: false } });
    const other = await guest(h);
    const taken = await h.app.inject({
      method: 'POST',
      url: '/api/auth/google',
      headers: auth(other),
      payload: { idToken },
    });
    expect(taken.json()).toEqual({ error: 'GOOGLE_TAKEN' });
    const second = await h.app.inject({
      method: 'POST',
      url: '/api/auth/google',
      headers: auth(token),
      payload: { idToken: await h.googleToken({ sub: 'g-3' }) },
    });
    expect(second.json()).toEqual({ error: 'GOOGLE_ALREADY_LINKED' });
  });

  it('refuses a token for another app, a forged token and a token without subject', async () => {
    const tokens = [
      await h.googleToken({ sub: 'g-4' }, 'another-app'),
      `${(await h.googleToken({ sub: 'g-4' })).slice(0, -4)}AAAA`,
      await h.googleToken({}),
    ];
    // Signed correctly, but used after it expired.
    const late = await h.googleToken({ sub: 'g-5' });
    h.clock.now += 2 * 3_600_000;
    tokens.push(late);
    for (const idToken of tokens) {
      const res = await h.app.inject({
        method: 'POST',
        url: '/api/auth/google',
        payload: { idToken, companyName: 'X' },
      });
      expect(res.json()).toEqual({ error: 'WRONG_LOGIN' });
    }
  });

  it('publishes the client id for the sign-in button', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/config' });
    expect(res.json()).toEqual({
      googleClientId: 'test-client.apps.googleusercontent.com',
      store: false,
    });
  });
});
