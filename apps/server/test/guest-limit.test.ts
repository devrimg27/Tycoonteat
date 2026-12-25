import { expect, it } from 'vitest';
import { useHarness } from './harness';

const h = useHarness({ guestsPerHour: 2, trustProxy: true });

const open = async (ip: string) =>
  h.app.inject({
    method: 'POST',
    url: '/api/auth/guest',
    headers: { 'x-forwarded-for': ip },
    payload: { companyName: 'Test' },
  });

it('limits the new accounts of one address, not of others', async () => {
  expect((await open('5.5.5.5')).statusCode).toBe(200);
  expect((await open('5.5.5.5')).statusCode).toBe(200);
  const third = await open('5.5.5.5');
  expect(third.statusCode).toBe(429);
  expect(third.json()).toEqual({ error: 'TOO_MANY_ACCOUNTS' });
  expect((await open('6.6.6.6')).statusCode).toBe(200);
});
