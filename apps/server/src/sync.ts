/**
 * Game answers as changes. For each session and game slot, Redis keeps the parts of the state last
 * sent (leaf hashes, list ids, object keys) under a random base id. A request that names that id in
 * the `x-sync-base` header gets only the parts that changed since; any other request gets the whole
 * state. Every answer names the new base id, so the device can ask for changes next time.
 */
import { randomBytes } from 'node:crypto';
import {
  makePatch,
  partsBase,
  saveGame,
  stateParts,
  type GameState,
  type PartsBase,
} from '@tycoon/game-core';
import type { Redis } from 'ioredis';
import { tokenHash } from './sessions';

export const SYNC_HEADER = 'x-sync-base';

/** How long a device's base is kept: a device away longer gets the whole state again. */
export const SYNC_TTL_MS = 6 * 3_600_000;

interface Stored {
  id: string;
  base: PartsBase;
}

function syncKey(token: string, slot: string): string {
  return `sync:${tokenHash(token)}:${slot}`;
}

/** The base id a request names, when it is well formed. */
export function askedBase(header: string | string[] | undefined): string | null {
  return typeof header === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(header) ? header : null;
}

/**
 * The JSON answer for `state`: changes since `asked` when that is the stored base, else the whole
 * state. `head` holds the answer's other fields.
 */
export async function syncedJson(
  redis: Redis,
  token: string,
  slot: string,
  asked: string | null,
  state: GameState,
  head: Record<string, unknown>,
): Promise<string> {
  const key = syncKey(token, slot);
  const raw = asked === null ? null : await redis.get(key);
  const stored = raw === null ? null : (JSON.parse(raw) as Stored);
  const parts = stateParts(state);
  const id = randomBytes(12).toString('base64url');
  const next: Stored = { id, base: partsBase(parts) };
  await redis.set(key, JSON.stringify(next), 'PX', SYNC_TTL_MS);
  const opening = JSON.stringify(head).slice(0, -1);
  if (stored !== null && stored.id === asked) {
    const patch = makePatch(stored.base, parts);
    return `${opening},"sync":${JSON.stringify({ id, from: asked })},"patch":${JSON.stringify(patch)}}`;
  }
  return `${opening},"sync":${JSON.stringify({ id })},"state":${saveGame(state)}}`;
}
