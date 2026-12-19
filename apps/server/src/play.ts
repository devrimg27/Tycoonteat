/**
 * Google Play purchase checks through the Google Play Developer API, signed in as a service
 * account (OAuth 2.0 JWT bearer grant, RS256). Nothing is granted on a client's word: every
 * purchase token is looked up at Google before the game gets the product.
 */
import { createSign } from 'node:crypto';

/** What Google says about one in-app product purchase. */
export interface PlayPurchase {
  orderId: string;
  /** 0 purchased, 1 cancelled, 2 pending. */
  purchaseState: number;
  /** 0 not yet consumed, 1 consumed. */
  consumptionState: number;
  /** 0 not yet acknowledged, 1 acknowledged. */
  acknowledgementState: number;
}

export interface PlayStore {
  /** Looks a purchase token up; throws PlayError when Google does not know it. */
  purchase(productId: string, token: string): Promise<PlayPurchase>;
  /** Tells Google a repeatable product was delivered, so it can be bought again. */
  consume(productId: string, token: string): Promise<void>;
  /** Tells Google a one-time product was delivered (else Google refunds it after three days). */
  acknowledge(productId: string, token: string): Promise<void>;
}

export class PlayError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface ServiceAccount {
  clientEmail: string;
  /** PEM private key of the service account. */
  privateKey: string;
}

export const PLAY_SCOPE = 'https://www.googleapis.com/auth/androidpublisher';
export const TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const PLAY_API = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications';
/** An access token is renewed this long before it runs out. */
const RENEW_EARLY_MS = 60_000;

function base64url(data: string | Buffer): string {
  return Buffer.from(data).toString('base64url');
}

/** The signed assertion a service account trades for an access token. */
export function serviceAccountAssertion(account: ServiceAccount, nowMs: number): string {
  const iat = Math.floor(nowMs / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: account.clientEmail,
      scope: PLAY_SCOPE,
      aud: TOKEN_URL,
      iat,
      exp: iat + 3600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  return `${header}.${claims}.${base64url(signer.sign(account.privateKey))}`;
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown): number {
  return typeof value === 'number' ? value : -1;
}

/** The Play store of one app, through the Developer API; `fetch` is injectable for tests. */
export function googlePlay(
  packageName: string,
  account: ServiceAccount,
  fetcher: typeof fetch = fetch,
  now: () => number = Date.now,
): PlayStore {
  let cached: { token: string; expiresAtMs: number } | null = null;

  async function accessToken(): Promise<string> {
    const nowMs = now();
    if (cached !== null && cached.expiresAtMs - RENEW_EARLY_MS > nowMs) return cached.token;
    const response = await fetcher(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: serviceAccountAssertion(account, nowMs),
      }).toString(),
    });
    if (!response.ok) throw new PlayError(response.status, 'service account sign-in refused');
    const body = (await response.json()) as Record<string, unknown>;
    const token = body['access_token'];
    if (typeof token !== 'string') throw new PlayError(502, 'no access token');
    cached = { token, expiresAtMs: nowMs + num(body['expires_in']) * 1000 };
    return token;
  }

  function url(productId: string, token: string, action = ''): string {
    const parts = [packageName, 'purchases', 'products', productId, 'tokens', token];
    return `${PLAY_API}/${parts.map(encodeURIComponent).join('/')}${action}`;
  }

  async function call(target: string, method: 'GET' | 'POST'): Promise<Response> {
    const response = await fetcher(target, {
      method,
      headers: { authorization: `Bearer ${await accessToken()}` },
    });
    if (!response.ok) throw new PlayError(response.status, `Play API ${method} failed`);
    return response;
  }

  return {
    async purchase(productId, token) {
      const body = (await (await call(url(productId, token), 'GET')).json()) as Record<
        string,
        unknown
      >;
      return {
        orderId: text(body['orderId'], ''),
        purchaseState: num(body['purchaseState']),
        consumptionState: num(body['consumptionState']),
        acknowledgementState: num(body['acknowledgementState']),
      };
    },
    async consume(productId, token) {
      await call(url(productId, token, ':consume'), 'POST');
    },
    async acknowledge(productId, token) {
      await call(url(productId, token, ':acknowledge'), 'POST');
    },
  };
}
