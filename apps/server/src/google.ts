/** Google sign-in: checks a Google ID token's signature, issuer, audience and expiry. */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export interface GoogleIdentity {
  sub: string;
  email: string | null;
}

export type GoogleVerifier = (idToken: string) => Promise<GoogleIdentity>;

export const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];

/** A verifier against a key set: Google's published keys in production. */
export function googleVerifier(
  keys: JWTVerifyGetKey,
  clientId: string,
  now: () => number = Date.now,
): GoogleVerifier {
  return async (idToken) => {
    const { payload } = await jwtVerify(idToken, keys, {
      issuer: GOOGLE_ISSUERS,
      audience: clientId,
      currentDate: new Date(now()),
    });
    if (typeof payload.sub !== 'string' || payload.sub === '') {
      throw new Error('ID token has no subject');
    }
    const email =
      typeof payload['email'] === 'string' && payload['email_verified'] === true
        ? payload['email'].toLowerCase()
        : null;
    return { sub: payload.sub, email };
  };
}

export function remoteGoogleKeys(jwksUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(jwksUrl));
}
