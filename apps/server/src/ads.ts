/**
 * Rewarded ads, opt-in only. The reward is never paid on the device's word: AdMob calls the
 * server-side verification (SSV) URL once the ad has been watched, signed with one of Google's
 * ECDSA keys, and only that signed callback pays. Callbacks are retried, so each transaction pays
 * once.
 *
 * The app sets the account id as the SSV user id and the reward kind ('cash' or 'patron') as the
 * custom data of each rewarded ad.
 */
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { GameError, grantAd } from '@tycoon/game-core';
import type { Db } from './db/client';
import { adRewards } from './db/schema';
import { MAIN, advanced, findGame, lockGame, readShared, store } from './games';

/** A callback for an ad watched longer ago than this is refused. */
export const AD_CALLBACK_MAX_AGE_MS = 24 * 60 * 60_000;
/** The published keys are fetched again after this long (or when a callback names a new key). */
const KEYS_TTL_MS = 6 * 60 * 60_000;

export type AdKind = 'cash' | 'patron';

/** Google's verifier keys by key id. */
export type AdKeys = (refresh: boolean) => Promise<Map<string, KeyObject>>;

/** Parses the published key list: {"keys": [{"keyId": 1, "pem": "-----BEGIN PUBLIC KEY..."}]}. */
export function parseAdKeys(body: unknown): Map<string, KeyObject> {
  const keys = new Map<string, KeyObject>();
  const list = (body as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(list)) throw new Error('no keys in the AdMob key list');
  for (const item of list as { keyId?: unknown; pem?: unknown }[]) {
    if (typeof item.pem !== 'string' || item.keyId === undefined) continue;
    keys.set(String(item.keyId), createPublicKey(item.pem));
  }
  return keys;
}

/** Google's published keys, cached; `fetch` is injectable for tests. */
export function remoteAdKeys(
  url: string,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): AdKeys {
  let cached: { keys: Map<string, KeyObject>; atMs: number } | null = null;
  return async (refresh) => {
    if (cached !== null && !refresh && now() - cached.atMs < KEYS_TTL_MS) return cached.keys;
    const response = await fetcher(url);
    if (!response.ok) throw new Error(`AdMob key list answered ${response.status}`);
    cached = { keys: parseAdKeys(await response.json()), atMs: now() };
    return cached.keys;
  };
}

export interface AdCallback {
  accountId: string;
  kind: AdKind;
  transactionId: string;
  /** When the ad was watched (real ms). */
  watchedAtMs: number;
}

export class AdCallbackError extends Error {}

/**
 * Checks a callback's signature and reads it. `rawQuery` is the query string exactly as received:
 * the signature covers everything before `&signature=`, and `signature` and `key_id` come last.
 */
export async function verifyAdCallback(rawQuery: string, keys: AdKeys): Promise<AdCallback> {
  const at = rawQuery.indexOf('&signature=');
  if (at <= 0) throw new AdCallbackError('unsigned callback');
  const content = rawQuery.slice(0, at);
  const params = new URLSearchParams(rawQuery);
  const signature = params.get('signature');
  const keyId = params.get('key_id');
  if (signature === null || keyId === null) throw new AdCallbackError('unsigned callback');
  let key = (await keys(false)).get(keyId);
  if (key === undefined) key = (await keys(true)).get(keyId);
  if (key === undefined) throw new AdCallbackError(`unknown key ${keyId}`);
  const signed = verify(
    'sha256',
    Buffer.from(content),
    { key, dsaEncoding: 'der' },
    Buffer.from(signature, 'base64url'),
  );
  if (!signed) throw new AdCallbackError('bad signature');
  const accountId = params.get('user_id') ?? '';
  const kind = params.get('custom_data');
  const transactionId = params.get('transaction_id') ?? '';
  const watchedAtMs = Number(params.get('timestamp'));
  if (!/^[0-9a-f-]{36}$/.test(accountId)) throw new AdCallbackError('no account');
  if (kind !== 'cash' && kind !== 'patron') throw new AdCallbackError('no reward kind');
  if (transactionId === '' || transactionId.length > 200) {
    throw new AdCallbackError('no transaction');
  }
  if (!Number.isSafeInteger(watchedAtMs)) throw new AdCallbackError('no timestamp');
  return { accountId, kind, transactionId, watchedAtMs };
}

/** What a callback did: paid, already handled, or refused by the game (AD_LIMIT ...). */
export type AdOutcome = 'granted' | 'replayed' | 'stale' | 'unknown_account' | GameError['code'];

/** Pays one verified rewarded ad to the account's main game, once per transaction. */
export async function redeemAd(db: Db, callback: AdCallback, nowMs: number): Promise<AdOutcome> {
  const watchedAtMs = Math.min(callback.watchedAtMs, nowMs);
  if (nowMs - watchedAtMs > AD_CALLBACK_MAX_AGE_MS) return 'stale';
  if ((await findGame(db, callback.accountId, MAIN)) === undefined) return 'unknown_account';
  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .insert(adRewards)
      .values({
        transactionId: callback.transactionId,
        accountId: callback.accountId,
        kind: callback.kind,
        outcome: 'granted',
      })
      .onConflictDoNothing()
      .returning();
    if (claimed === undefined) return 'replayed';
    const row = await lockGame(tx, callback.accountId, MAIN);
    const state = advanced(row, nowMs, await readShared(tx));
    try {
      const next = grantAd(state, callback.kind, watchedAtMs);
      // Not a player action: the version stays, so the player's next action is not refused.
      await store(tx, callback.accountId, next, row.version, nowMs);
      return 'granted';
    } catch (e) {
      if (!(e instanceof GameError)) throw e;
      await tx
        .update(adRewards)
        .set({ outcome: e.code })
        .where(eq(adRewards.transactionId, callback.transactionId));
      return e.code;
    }
  });
}
