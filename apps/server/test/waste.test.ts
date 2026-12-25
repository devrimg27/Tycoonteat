import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { WASTE, tl } from '@tycoon/economy';
import { newGame, openLedger, openWaste, saveGame, type Intent } from '@tycoon/game-core';
import type { PlayPurchase, PlayStore } from '../src/play';
import { auth, getGame, guest, useHarness } from './harness';

const consumed: string[] = [];
/** A Play store that vouches for every token. */
const play: PlayStore = {
  purchase: async (): Promise<PlayPurchase> => ({
    orderId: 'GPA.1',
    purchaseState: 0,
    consumptionState: 0,
    acknowledgementState: 0,
  }),
  consume: async (_product, token) => void consumed.push(token),
  acknowledge: async () => undefined,
};
const h = useHarness({}, true, { play });

const post = (token: string, url: string, payload: object) =>
  h.app.inject({
    method: 'POST',
    url,
    headers: { ...auth(token), 'idempotency-key': randomUUID() },
    payload,
  });

async function send(token: string, intent: Intent) {
  const { version } = await getGame(h, token);
  return post(token, '/api/game/actions', { version, intent });
}

describe('the waste business on the server', () => {
  it('is opened by a verified purchase, once, and then run with game money', async () => {
    const token = await guest(h);
    const buy = (purchaseToken: string, target?: string) =>
      post(token, '/api/store/purchase', {
        platform: 'android',
        productId: 'waste',
        purchaseToken,
        ...(target === undefined ? {} : { target }),
      });
    expect((await buy('w0', 'istanbul')).json()).toEqual({ error: 'UNKNOWN_FIELD' });
    expect((await buy('w1')).statusCode).toBe(200);
    expect(consumed).toEqual(['w1']);
    const { state } = await getGame(h, token);
    expect(state.waste.openedAtMs).not.toBeNull();
    // The pack opens the business and gives nothing else.
    expect(state.waste.centre).toBeNull();
    expect((await buy('w1')).json()).toMatchObject({ replayed: true });
    expect((await buy('w2')).json()).toEqual({ error: 'ALREADY_OWNED' });
    expect(consumed).not.toContain('w2');
    const refused = await send(token, {
      type: 'buildWasteCentre',
      districtId: 'istanbul-sile',
    });
    expect(refused.json()).toMatchObject({ error: 'INSUFFICIENT_CASH' });
  });

  it('is refused in game without the reputation, and never comes in with a local save', async () => {
    const token = await guest(h);
    expect((await send(token, { type: 'openWaste' })).json()).toMatchObject({
      error: 'TIER_REQUIREMENTS',
    });
    const fresh = await guest(h);
    const rich = newGame({ seed: 4, companyName: 'Atık A.Ş.' });
    const cash = tl(10_000_000_000);
    const save = openWaste({
      ...rich,
      cash,
      ledger: openLedger(cash),
      reputationBp: WASTE.unlock.reputationBp,
    });
    const res = await post(fresh, '/api/game/import', {
      save: saveGame(save),
      savedAtRealMs: h.clock.now,
    });
    expect(res.statusCode).toBe(200);
    expect((await getGame(h, fresh)).state.waste).toEqual({ openedAtMs: null, centre: null });
    expect((await send(fresh, { type: 'openWaste' })).statusCode).toBe(200);
    const built = await send(fresh, { type: 'buildWasteCentre', districtId: 'istanbul-sile' });
    expect(built.statusCode).toBe(200);
    h.clock.now += WASTE.buildDays * 60_000;
    const { state } = await getGame(h, fresh);
    expect(state.waste.centre).toMatchObject({ level: 1, building: null });
  });
});
