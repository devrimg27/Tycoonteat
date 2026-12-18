/** Server settings, read once from the environment. */

export interface Config {
  port: number;
  host: string;
  databaseUrl: string;
  redisUrl: string;
  /** Google OAuth client id; Google sign-in is off without it. */
  googleClientId: string | null;
  /** Where Google publishes the keys that sign ID tokens. */
  googleJwksUrl: string;
  /** Whether a device may import its pre-server local save once. */
  allowLocalImport: boolean;
  sessionTtlDays: number;
  /** Behind a reverse proxy: take the client address from X-Forwarded-For. */
  trustProxy: boolean;
  /** Idempotency records older than this are deleted. */
  idempotencyTtlHours: number;
  /** Real ms after which a sync writes the advanced state back (a checkpoint). */
  checkpointMs: number;
  /**
   * Browser origins other than the API's own that may call it: the mobile app's web view
   * (capacitor://localhost on iOS, https://localhost on Android) by default.
   */
  corsOrigins: string[];
}

/** Web view origins of the Capacitor app (iOS, Android). */
export const APP_ORIGINS = ['capacitor://localhost', 'https://localhost'];

function list(env: NodeJS.ProcessEnv, name: string, fallback: string[]): string[] {
  const raw = env[name];
  if (raw === undefined) return fallback;
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

function int(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer, got ${raw}`);
  }
  return value;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (value === undefined || value === '') throw new Error(`${name} is required`);
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    port: int(env, 'PORT', 3000),
    host: env['HOST'] ?? '0.0.0.0',
    databaseUrl: required(env, 'DATABASE_URL'),
    redisUrl: required(env, 'REDIS_URL'),
    googleClientId: env['GOOGLE_CLIENT_ID'] || null,
    googleJwksUrl: env['GOOGLE_JWKS_URL'] || 'https://www.googleapis.com/oauth2/v3/certs',
    allowLocalImport: env['ALLOW_LOCAL_IMPORT'] !== 'false',
    sessionTtlDays: int(env, 'SESSION_TTL_DAYS', 180),
    trustProxy: env['TRUST_PROXY'] === 'true',
    idempotencyTtlHours: int(env, 'IDEMPOTENCY_TTL_HOURS', 48),
    checkpointMs: int(env, 'CHECKPOINT_MS', 60_000),
    corsOrigins: list(env, 'CORS_ORIGINS', APP_ORIGINS),
  };
}
