import { createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { GOLD } from '@tycoon/economy';
import { purchases } from '../src/db/schema';
import {
  PlayError,
  googlePlay,
  serviceAccountAssertion,
  type PlayPurchase,
  type PlayStore,
} from '../src/play';
import { oneTime, tokenHash } from '../src/purchases';
import { findProduct } from '@tycoon/economy';
import { act, auth, getGame, guest, snapshot, useHarness } from './harness';

/** A Play store that knows the tokens the test registers. */
class FakePlay implements PlayStore {
  tokens = new Map<string, PlayPurchase & { productId: string }>();
  consumed: string[] = [];
  acknowledged: string[] = [];
  failFinish = false;

  add(token: string, productId: string, extra: Partial<PlayPurchase> = {}): void {
    this.tokens.set(token, {
      productId,
      orderId: `GPA.${this.tokens.size}`,
      purchaseState: 0,
      consumptionState: 0,
      acknowledgementState: 0,
      ...extra,
    });
  }

  async purchase(productId: string, token: string): Promise<PlayPurchase> {
    const found = this.tokens.get(token);
    if (found === undefined || found.productId !== productId) throw new PlayError(400, 'unknown');
    if (token === 'outage') throw new PlayError(503, 'down');
    return found;
  }

  async consume(_productId: string, token: string): Promise<void> {
    if (this.failFinish) throw new Error('Play is down');
    this.consumed.push(token);
  }

  async acknowledge(_productId: string, token: string): Promise<void> {
    if (this.failFinish) throw new Error('Play is down');
    this.acknowledged.push(token);
  }
}

const play = new FakePlay();
const h = useHarness({}, true, { play });

async function buy(token: string, productId: string, platform = 'android', target?: unknown) {
  return h.app.inject({
    method: 'POST',
    url: '/api/store/purchase',
    headers: auth(await sessionToken()),
    payload: {
      platform,
      productId,
      purchaseToken: token,
      ...(target === undefined ? {} : { target }),
    },
  });
}

async function buy2(token: string, purchaseToken: string, productId: string) {
  return h.app.inject({
    method: 'POST',
    url: '/api/store/purchase',
    headers: auth(token),
    payload: { platform: 'android', productId, purchaseToken },
  });
}

let session: string | null = null;
async function sessionToken(): Promise<string> {
  session ??= await guest(h);
  return session;
}

describe('store purchases', () => {
  it('says the store is on', async () => {
    const res = await h.app.inject({ method: 'GET', url: '/api/config' });
    expect(res.json()).toMatchObject({ store: true });
  });

  it('grants a verified purchase once and consumes it', async () => {
    const before = (await getGame(h, await sessionToken())).state.premium.gold;
    play.add('tok-gold-1', 'gold_80');
    const first = await buy('tok-gold-1', 'gold_80');
    expect(first.statusCode).toBe(200);
    const granted = snapshot(first.body);
    expect(first.json()).toMatchObject({ granted: 'gold_80' });
    expect(granted.state.premium.gold).toBe(before + 80);
    expect(granted.state.inbox.at(-1)).toMatchObject({ kind: 'purchase', detail: 'gold_80' });
    expect(play.consumed).toEqual(['tok-gold-1']);
    // Sent again (a retry): answered as a replay, granted no second time.
    const again = await buy('tok-gold-1', 'gold_80');
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ replayed: true });
    expect(snapshot(again.body).state.premium.gold).toBe(before + 80);
    expect(play.consumed).toEqual(['tok-gold-1']);
    // Only a hash of the token is kept.
    const rows = await h.database.db.select().from(purchases);
    expect(rows.some((r) => r.tokenHash === tokenHash('android', 'tok-gold-1'))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain('tok-gold-1');
  });

  it('refuses tokens the store does not vouch for', async () => {
    expect((await buy('nobody-knows', 'gold_80')).json()).toEqual({ error: 'PURCHASE_INVALID' });
    play.add('tok-wrong', 'gold_450');
    expect((await buy('tok-wrong', 'gold_80')).statusCode).toBe(402);
    play.add('tok-pending', 'gold_80', { purchaseState: 2 });
    expect((await buy('tok-pending', 'gold_80')).json()).toEqual({ error: 'PURCHASE_PENDING' });
    play.add('tok-cancelled', 'gold_80', { purchaseState: 1 });
    expect((await buy('tok-cancelled', 'gold_80')).json()).toEqual({ error: 'PURCHASE_INVALID' });
    play.add('tok-used', 'gold_80', { consumptionState: 1 });
    expect((await buy('tok-used', 'gold_80')).json()).toEqual({ error: 'PURCHASE_USED' });
    play.add('tok-acked', 'starter_pack', { acknowledgementState: 1 });
    expect((await buy('tok-acked', 'starter_pack')).json()).toEqual({ error: 'PURCHASE_USED' });
    play.add('outage', 'gold_80');
    expect((await buy('outage', 'gold_80')).statusCode).toBe(500);
  });

  it('refuses bad requests, unknown products and App Store receipts', async () => {
    expect((await buy('x', 'free_money')).json()).toEqual({ error: 'UNKNOWN_PRODUCT' });
    expect((await buy('x', 'gold_80', 'ios')).json()).toEqual({ error: 'PLATFORM_UNSUPPORTED' });
    expect((await buy('x', 'gold_80', 'web')).statusCode).toBe(400);
    const extra = await h.app.inject({
      method: 'POST',
      url: '/api/store/purchase',
      headers: auth(await sessionToken()),
      payload: { platform: 'android', productId: 'gold_80', purchaseToken: 'x', gold: 1 },
    });
    expect(extra.json()).toEqual({ error: 'UNKNOWN_FIELD' });
    const anonymous = await h.app.inject({
      method: 'POST',
      url: '/api/store/purchase',
      payload: { platform: 'android', productId: 'gold_80', purchaseToken: 'x' },
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it('never grants one token to two accounts', async () => {
    play.add('tok-shared', 'gold_80');
    expect((await buy('tok-shared', 'gold_80')).statusCode).toBe(200);
    const other = await guest(h);
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/store/purchase',
      headers: auth(other),
      payload: { platform: 'android', productId: 'gold_80', purchaseToken: 'tok-shared' },
    });
    expect(res.json()).toEqual({ error: 'PURCHASE_TAKEN' });
    expect((await getGame(h, other)).state.premium.gold).toBe(0);
  });

  it('acknowledges one-time products and leaves refused ones undelivered', async () => {
    play.add('tok-starter-1', 'starter_pack');
    const first = await buy('tok-starter-1', 'starter_pack');
    expect(snapshot(first.body).state.premium.starterBought).toBe(true);
    expect(play.acknowledged).toContain('tok-starter-1');
    // A second starter pack (another token) changes nothing: refused, not acknowledged, so
    // Google refunds it, and the token is not kept, so it can be checked again.
    play.add('tok-starter-2', 'starter_pack');
    expect((await buy('tok-starter-2', 'starter_pack')).json()).toEqual({ error: 'ALREADY_OWNED' });
    expect(play.acknowledged).not.toContain('tok-starter-2');
    const rows = await h.database.db.select().from(purchases);
    expect(rows.some((r) => r.tokenHash === tokenHash('android', 'tok-starter-2'))).toBe(false);
    const patron = (await getGame(h, await sessionToken())).state.premium.boosts.patron;
    expect(patron).not.toBeNull();
    expect(patron!.untilMs).not.toBeNull();
    expect(oneTime(findProduct('boost_sales_perm')!)).toBe(true);
    expect(oneTime(findProduct('boost_sales_15')!)).toBe(false);
  });

  it('opens a bought province by size, and a whole region', async () => {
    // The target must be a province of the size bought; nothing reaches the store otherwise.
    for (const target of [undefined, 'atlantis', 'ankara']) {
      expect((await buy('tok-prov-x', 'province_small', 'android', target)).json()).toEqual({
        error: 'BAD_TARGET',
      });
    }
    expect((await buy('tok-prov-x', 'gold_80', 'android', 'bayburt')).json()).toEqual({
      error: 'UNKNOWN_FIELD',
    });
    play.add('tok-prov-1', 'province_small');
    const first = await buy('tok-prov-1', 'province_small', 'android', 'bayburt');
    expect(first.json()).toMatchObject({ granted: 'province_small' });
    const opened = snapshot(first.body).state;
    expect(opened.provinces.unlocked).toContain('bayburt');
    expect(Object.keys(opened.districts).some((id) => id.startsWith('bayburt-'))).toBe(true);
    // A province is consumed: the same size can be bought again for another province.
    expect(play.consumed).toContain('tok-prov-1');
    play.add('tok-prov-2', 'province_small');
    expect((await buy('tok-prov-2', 'province_small', 'android', 'bayburt')).json()).toEqual({
      error: 'ALREADY_OWNED',
    });
    expect(play.consumed).not.toContain('tok-prov-2');
    play.add('tok-region', 'region_karadeniz');
    const region = await buy('tok-region', 'region_karadeniz');
    expect(snapshot(region.body).state.provinces.unlocked).toContain('trabzon');
    expect(oneTime(findProduct('region_karadeniz')!)).toBe(false);
  });

  it('keeps a grant when the store cannot be told, and tells it on the replay', async () => {
    play.add('tok-retry', 'gold_450');
    play.failFinish = true;
    const first = await buy('tok-retry', 'gold_450');
    expect(first.statusCode).toBe(200);
    expect(play.consumed).not.toContain('tok-retry');
    play.failFinish = false;
    const again = await buy('tok-retry', 'gold_450');
    expect(again.json()).toMatchObject({ replayed: true });
    expect(play.consumed).toContain('tok-retry');
    const [row] = (await h.database.db.select().from(purchases)).filter(
      (r) => r.tokenHash === tokenHash('android', 'tok-retry'),
    );
    expect(row?.finished).toBe(true);
    expect(snapshot(again.body).state.premium.gold).toBeGreaterThanOrEqual(GOLD.packs[1]!.gold);
  });

  it('crowns a boosted company on the rich list while its boost runs', async () => {
    const token = await guest(h);
    play.add('tok-crown', 'boost_patron_15');
    const res = await h.app.inject({
      method: 'POST',
      url: '/api/store/purchase',
      headers: auth(token),
      payload: { platform: 'android', productId: 'boost_patron_15', purchaseToken: 'tok-crown' },
    });
    expect(res.statusCode).toBe(200);
    const list = async () => {
      const r = await h.app.inject({ method: 'GET', url: '/api/richlist', headers: auth(token) });
      const body = r.json() as {
        entries: { you: boolean; boosted: boolean }[];
        you: { boosted: boolean } | null;
      };
      return body.you ?? body.entries.find((e) => e.you)!;
    };
    expect((await list()).boosted).toBe(true);
    // 15 game days = 15 real minutes later the crown is gone.
    h.clock.now += 16 * 60_000;
    expect((await list()).boosted).toBe(false);
  });

  it('sells the Sezon Kartı once a season and consumes it, so the next season can sell it again', async () => {
    const token = await guest(h);
    const buyPass = (purchaseToken: string) =>
      h.app.inject({
        method: 'POST',
        url: '/api/store/purchase',
        headers: auth(token),
        payload: { platform: 'android', productId: 'season_pass', purchaseToken },
      });
    play.add('tok-pass-1', 'season_pass');
    const first = await buyPass('tok-pass-1');
    expect(first.statusCode).toBe(200);
    const state = snapshot(first.body).state;
    expect(state.season.pass).toBe(true);
    expect(state.inbox.at(-1)).toMatchObject({ kind: 'season_pass' });
    expect(play.consumed).toContain('tok-pass-1');
    play.add('tok-pass-2', 'season_pass');
    expect((await buyPass('tok-pass-2')).json()).toEqual({ error: 'ALREADY_OWNED' });
    expect(play.consumed).not.toContain('tok-pass-2');
  });

  it('shows the frame and title a company wears on the rich list', async () => {
    const token = await guest(h);
    play.add('tok-look-gold', 'gold_450');
    const bought = snapshot((await buy2(token, 'tok-look-gold', 'gold_450')).body);
    let version = bought.version;
    for (const intent of [
      { type: 'buyCosmetic', id: 'frame_silver' },
      { type: 'wearCosmetic', kind: 'frame', id: 'frame_silver' },
      { type: 'buyCosmetic', id: 'title_builder' },
      { type: 'wearCosmetic', kind: 'title', id: 'title_builder' },
    ] as const) {
      const res = await act(h, token, version, intent);
      expect(res.status).toBe(200);
      version = res.body.version;
    }
    const r = await h.app.inject({ method: 'GET', url: '/api/richlist', headers: auth(token) });
    const body = r.json() as {
      entries: { you: boolean; frame: string | null; title: string | null }[];
      you: { frame: string | null; title: string | null } | null;
    };
    const mine = body.you ?? body.entries.find((e) => e.you)!;
    expect(mine).toMatchObject({ frame: 'frame_silver', title: 'title_builder' });
    expect(
      body.entries
        .filter((e) => !e.you)
        .every((e) => e.frame === null || e.frame.startsWith('frame_')),
    ).toBe(true);
  });
});

describe('Google Play Developer API', () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const account = {
    clientEmail: 'store@project.iam.gserviceaccount.com',
    privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };

  it('signs the service account assertion with RS256', () => {
    const jwt = serviceAccountAssertion(account, 1_700_000_000_000);
    const [header, claims, signature] = jwt.split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(header, 'base64url').toString())).toEqual({
      alg: 'RS256',
      typ: 'JWT',
    });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({
      iss: account.clientEmail,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1_700_000_000,
      exp: 1_700_003_600,
    });
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${header}.${claims}`);
    expect(verifier.verify(publicKey, Buffer.from(signature, 'base64url'))).toBe(true);
  });

  it('looks purchases up, consumes and acknowledges with a cached access token', async () => {
    const calls: { url: string; method: string; auth: string | null }[] = [];
    let clock = 1_000_000;
    let tokenCalls = 0;
    const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, method: init?.method ?? 'GET', auth: headers.get('authorization') });
      if (url === 'https://oauth2.googleapis.com/token') {
        tokenCalls += 1;
        expect(String(init?.body)).toContain(
          'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer',
        );
        return Response.json({ access_token: `at${tokenCalls}`, expires_in: 3600 });
      }
      if (url.endsWith('/tokens/missing')) return new Response('{}', { status: 410 });
      if (init?.method === 'POST') return new Response('');
      return Response.json({
        orderId: 'GPA.1',
        purchaseState: 0,
        consumptionState: 0,
        acknowledgementState: 0,
      });
    }) as typeof fetch;
    const store = googlePlay('com.enzenginler.app', account, fetcher, () => clock);
    expect(await store.purchase('gold_80', 'a/b')).toEqual({
      orderId: 'GPA.1',
      purchaseState: 0,
      consumptionState: 0,
      acknowledgementState: 0,
    });
    await store.consume('gold_80', 'a/b');
    await store.acknowledge('starter_pack', 'tok');
    expect(tokenCalls).toBe(1);
    const base = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
    expect(calls.slice(1).map((c) => [c.method, c.url, c.auth])).toEqual([
      ['GET', `${base}/com.enzenginler.app/purchases/products/gold_80/tokens/a%2Fb`, 'Bearer at1'],
      [
        'POST',
        `${base}/com.enzenginler.app/purchases/products/gold_80/tokens/a%2Fb:consume`,
        'Bearer at1',
      ],
      [
        'POST',
        `${base}/com.enzenginler.app/purchases/products/starter_pack/tokens/tok:acknowledge`,
        'Bearer at1',
      ],
    ]);
    // Renewed shortly before it runs out.
    clock += 3_560_000;
    await store.consume('gold_80', 'x');
    expect(tokenCalls).toBe(2);
    await expect(store.purchase('gold_80', 'missing')).rejects.toMatchObject({ status: 410 });
  });

  it('reports a refused sign-in and odd answers', async () => {
    const refused = googlePlay(
      'p',
      account,
      (async () => new Response('', { status: 401 })) as typeof fetch,
    );
    await expect(refused.purchase('gold_80', 't')).rejects.toMatchObject({ status: 401 });
    const empty = googlePlay('p', account, (async () => Response.json({})) as typeof fetch);
    await expect(empty.purchase('gold_80', 't')).rejects.toMatchObject({ status: 502 });
    let n = 0;
    const odd = googlePlay('p', account, (async () =>
      ++n === 1 ? Response.json({ access_token: 'a' }) : Response.json({})) as typeof fetch);
    expect(await odd.purchase('gold_80', 't')).toEqual({
      orderId: '',
      purchaseState: -1,
      consumptionState: -1,
      acknowledgementState: -1,
    });
  });
});
