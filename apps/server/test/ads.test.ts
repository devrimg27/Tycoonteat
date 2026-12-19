import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ADS } from '@tycoon/economy';
import { AdCallbackError, parseAdKeys, remoteAdKeys, verifyAdCallback } from '../src/ads';
import { adRewards } from '../src/db/schema';
import { getGame, guest, useHarness } from './harness';

const google = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const stranger = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const keys = new Map<string, KeyObject>([['3335741209', google.publicKey]]);
const h = useHarness({}, true, { adKeys: async () => keys });

/** A callback query the way AdMob sends it, signed by `key`. */
function callback(
  params: Record<string, string>,
  key: KeyObject = google.privateKey,
  keyId = '3335741209',
): string {
  const content = new URLSearchParams({
    ad_network: '5450213213286189855',
    ad_unit: '1234567890',
    reward_amount: '1',
    reward_item: 'reward',
    timestamp: String(h.clock.now),
    ...params,
  }).toString();
  const signature = sign('sha256', Buffer.from(content), { key, dsaEncoding: 'der' });
  return `${content}&signature=${signature.toString('base64url')}&key_id=${keyId}`;
}

async function accountId(token: string): Promise<string> {
  const res = await h.app.inject({
    method: 'GET',
    url: '/api/auth/me',
    headers: { authorization: `Bearer ${token}` },
  });
  return (res.json() as { accountId: string }).accountId;
}

async function reward(query: string) {
  return h.app.inject({ method: 'GET', url: `/api/ads/reward?${query}` });
}

describe('rewarded ad callbacks', () => {
  it('pays a cash ad once per transaction, up to the daily limit', async () => {
    const token = await guest(h);
    const id = await accountId(token);
    const before = (await getGame(h, token)).state.cash;
    const q = callback({ user_id: id, custom_data: 'cash', transaction_id: 'tx-1' });
    expect((await reward(q)).json()).toEqual({ outcome: 'granted' });
    const after = (await getGame(h, token)).state;
    expect(after.cash).toBeGreaterThan(before);
    expect(after.inbox.at(-1)).toMatchObject({ kind: 'ad_reward', detail: 'cash' });
    // AdMob retries: the same transaction pays once.
    expect((await reward(q)).json()).toEqual({ outcome: 'replayed' });
    expect((await getGame(h, token)).state.cash).toBe(after.cash);
    for (let i = 2; i <= ADS.cashPerDay; i++) {
      const r = await reward(
        callback({ user_id: id, custom_data: 'cash', transaction_id: `tx-${i}` }),
      );
      expect(r.json()).toEqual({ outcome: 'granted' });
    }
    const over = callback({ user_id: id, custom_data: 'cash', transaction_id: 'tx-over' });
    expect((await reward(over)).json()).toEqual({ outcome: 'AD_LIMIT' });
    const rows = await h.database.db.select().from(adRewards);
    expect(rows.find((r) => r.transactionId === 'tx-over')?.outcome).toBe('AD_LIMIT');
  });

  it('gives the free Patron at the eighth Patron ad', async () => {
    const token = await guest(h);
    const id = await accountId(token);
    for (let i = 1; i <= ADS.patronAdsPerWeek; i++) {
      await reward(
        callback({ user_id: id, custom_data: 'patron', transaction_id: `p-${id}-${i}` }),
      );
    }
    const patron = (await getGame(h, token)).state.premium.boosts.patron;
    expect(patron).not.toBeNull();
  });

  it('refuses callbacks Google did not sign, and odd ones', async () => {
    const token = await guest(h);
    const id = await accountId(token);
    const base = { user_id: id, custom_data: 'cash', transaction_id: 'bad-1' };
    expect((await reward(callback(base, stranger.privateKey))).statusCode).toBe(400);
    expect((await reward(callback(base, google.privateKey, '42'))).statusCode).toBe(400);
    const unsigned = new URLSearchParams(base).toString();
    expect((await reward(unsigned)).json()).toEqual({ error: 'BAD_CALLBACK' });
    expect((await h.app.inject({ method: 'GET', url: '/api/ads/reward' })).statusCode).toBe(400);
    // Tampered after signing: the reward kind changed.
    const tampered = callback(base).replace('custom_data=cash', 'custom_data=patron');
    expect((await reward(tampered)).statusCode).toBe(400);
    for (const params of [
      { ...base, user_id: 'nobody' },
      { ...base, custom_data: 'gold' },
      { ...base, transaction_id: '' },
      { ...base, timestamp: 'soon' },
    ]) {
      expect((await reward(callback(params))).statusCode).toBe(400);
    }
    const signatureFirst = `signature=x&${unsigned}`;
    await expect(verifyAdCallback(signatureFirst, async () => keys)).rejects.toThrow(
      AdCallbackError,
    );
    await expect(verifyAdCallback('a=1&signature=x', async () => keys)).rejects.toThrow('unsigned');
  });

  it('answers stale callbacks and unknown accounts without paying', async () => {
    const token = await guest(h);
    const id = await accountId(token);
    const old = callback({
      user_id: id,
      custom_data: 'cash',
      transaction_id: 'old-1',
      timestamp: String(h.clock.now - 25 * 60 * 60_000),
    });
    expect((await reward(old)).json()).toEqual({ outcome: 'stale' });
    const ghost = callback({
      user_id: '00000000-0000-4000-8000-000000000000',
      custom_data: 'cash',
      transaction_id: 'ghost-1',
    });
    expect((await reward(ghost)).json()).toEqual({ outcome: 'unknown_account' });
  });
});

describe('AdMob keys', () => {
  const pem = google.publicKey.export({ type: 'spki', format: 'pem' }).toString();

  it('parses the published list', () => {
    const parsed = parseAdKeys({ keys: [{ keyId: 7, pem, base64: 'x' }, { keyId: 8 }] });
    expect([...parsed.keys()]).toEqual(['7']);
    expect(() => parseAdKeys({})).toThrow('no keys');
    expect(() => parseAdKeys(null)).toThrow('no keys');
  });

  it('caches the list and fetches it again when asked or when old', async () => {
    let fetched = 0;
    let clock = 0;
    const fetcher = (async () => {
      fetched += 1;
      return Response.json({ keys: [{ keyId: 7, pem }] });
    }) as typeof fetch;
    const get = remoteAdKeys('https://keys.example/list.json', fetcher, () => clock);
    expect((await get(false)).has('7')).toBe(true);
    await get(false);
    expect(fetched).toBe(1);
    await get(true);
    expect(fetched).toBe(2);
    clock += 7 * 60 * 60_000;
    await get(false);
    expect(fetched).toBe(3);
    const down = remoteAdKeys('u', (async () => new Response('', { status: 500 })) as typeof fetch);
    await expect(down(false)).rejects.toThrow('500');
  });
});
