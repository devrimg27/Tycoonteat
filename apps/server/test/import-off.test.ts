import { describe, expect, it } from 'vitest';
import { auth, guest, useHarness } from './harness';

const h = useHarness({ allowLocalImport: false });

describe('with local import switched off', () => {
  it('refuses the import and does not offer it', async () => {
    const token = await guest(h);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/game/import',
      headers: { ...auth(token), 'idempotency-key': 'abcdefgh12' },
      payload: { save: '{}', savedAtRealMs: 0 },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: 'IMPORT_DISABLED' });
    const me = await h.app.inject({ method: 'GET', url: '/api/auth/me', headers: auth(token) });
    expect(me.json()).toMatchObject({ importAvailable: false });
  });
});
