import { describe, expect, it } from 'vitest';
import { auth, guest, useHarness } from './harness';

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
    });
    const token = await guest(h);
    const me = await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
    expect(me.json()).toMatchObject({ googleClientId: null });
  });
});
