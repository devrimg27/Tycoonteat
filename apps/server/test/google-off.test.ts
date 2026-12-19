import { describe, expect, it } from 'vitest';
import { act, auth, getGame, guest, useHarness } from './harness';

const h = useHarness({}, false);

describe('without Google configured', () => {
  it('turns Google sign-in off', async () => {
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/auth/google',
      payload: { idToken: 'x' },
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: 'GOOGLE_DISABLED' });
    expect((await h.app.inject({ method: 'GET', url: '/api/config' })).json()).toEqual({
      googleClientId: null,
      store: false,
    });
    const token = await guest(h);
    const me = await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
    expect(me.json()).toMatchObject({ googleClientId: null });
  });

  it('refuses purchases while the store is not configured, never granting them', async () => {
    const token = await guest(h);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/store/purchase',
      headers: auth(token),
      payload: { platform: 'android', productId: 'gold_80', purchaseToken: 'anything' },
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'STORE_DISABLED' });
    expect((await getGame(h, token)).state.premium.gold).toBe(0);
  });

  it('applies gold speed-ups as ordinary intents', async () => {
    const token = await guest(h);
    const game = await getGame(h, token);
    const res = await act(h, token, game.version, {
      type: 'goldSpeedUp',
      projectId: 'nope',
      days: 1,
    });
    expect(res.status).toBe(422);
    expect(res.body.error).toBe('NOT_FOUND');
  });
});
