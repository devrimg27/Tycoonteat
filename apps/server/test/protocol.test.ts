import { describe, expect, it } from 'vitest';
import { PROTOCOL, PROTOCOL_HEADER } from '@tycoon/game-core';
import { auth, guest, useHarness } from './harness';

const h = useHarness();

describe('the protocol an app names', () => {
  it('must be this server’s; the older side is told to update', async () => {
    const token = await guest(h);
    const ask = (sent?: string) =>
      h.app.inject({
        url: '/api/game',
        headers: { ...auth(token), ...(sent === undefined ? {} : { [PROTOCOL_HEADER]: sent }) },
      });
    expect((await ask()).statusCode).toBe(200);
    expect((await ask(String(PROTOCOL))).statusCode).toBe(200);
    for (const old of [String(PROTOCOL - 1), 'x']) {
      const res = await ask(old);
      expect([res.statusCode, res.json()]).toEqual([426, { error: 'UPDATE_REQUIRED' }]);
    }
    const ahead = await ask(String(PROTOCOL + 1));
    expect([ahead.statusCode, ahead.json()]).toEqual([503, { error: 'SERVER_OLD' }]);
  });

  it('may be sent by the phone app, and the refusal can be read there', async () => {
    const origin = 'https://localhost';
    const preflight = await h.app.inject({
      method: 'OPTIONS',
      url: '/api/game',
      headers: { origin, 'access-control-request-method': 'GET' },
    });
    expect(preflight.headers['access-control-allow-headers']).toContain(PROTOCOL_HEADER);
    const refused = await h.app.inject({
      url: '/api/config',
      headers: { origin, [PROTOCOL_HEADER]: '1' },
    });
    expect(refused.statusCode).toBe(426);
    expect(refused.headers['access-control-allow-origin']).toBe(origin);
  });
});
