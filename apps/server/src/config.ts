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
  /** Android package whose Google Play purchases are checked; the store is off without it. */
  playPackageName: string | null;
  /** The Google Play service account (from PLAY_SERVICE_ACCOUNT_JSON); null: store off. */
  playServiceAccount: { clientEmail: string; privateKey: string } | null;
  /** Where Google publishes the keys that sign AdMob reward callbacks. */
  adKeysUrl: string;
  /** New guest accounts one address may open in an hour (a mobile network shares addresses). */
  guestsPerHour: number;
}

/** Settings of the admin panel, a program of its own (admin/main.ts). */
export interface AdminConfig {
  port: number;
  host: string;
  databaseUrl: string;
  redisUrl: string;
  password: string;
  /** The built panel page (apps/web, build:admin). */
  webDir: string;
  /** Where the backups are, to show the last one; null: not shown. */
  backupDir: string | null;
}

export const MIN_ADMIN_PASSWORD_LENGTH = 12;

/** Google's published keys for AdMob reward callbacks. */
export const ADMOB_KEYS_URL = 'https://www.gstatic.com/admob/reward/verifier-keys.json';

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

/** The client_email and private_key of a service account key file (JSON). */
function serviceAccount(env: NodeJS.ProcessEnv): Config['playServiceAccount'] {
  const raw = env['PLAY_SERVICE_ACCOUNT_JSON'];
  if (raw === undefined || raw === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('PLAY_SERVICE_ACCOUNT_JSON must be a service account key file (JSON)');
  }
  const { client_email: clientEmail, private_key: privateKey } = parsed as Record<string, unknown>;
  if (typeof clientEmail !== 'string' || typeof privateKey !== 'string') {
    throw new Error('PLAY_SERVICE_ACCOUNT_JSON has no client_email or private_key');
  }
  return { clientEmail, privateKey };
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
    playPackageName: env['PLAY_PACKAGE_NAME'] || null,
    playServiceAccount: serviceAccount(env),
    adKeysUrl: env['ADMOB_KEYS_URL'] || ADMOB_KEYS_URL,
    guestsPerHour: int(env, 'GUESTS_PER_HOUR', 60),
  };
}

export function loadAdminConfig(env: NodeJS.ProcessEnv = process.env): AdminConfig {
  const password = required(env, 'ADMIN_PASSWORD');
  if (password.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(`ADMIN_PASSWORD must have at least ${MIN_ADMIN_PASSWORD_LENGTH} characters`);
  }
  return {
    port: int(env, 'ADMIN_PORT', 3001),
    // This computer only, unless a container's own network needs otherwise.
    host: env['ADMIN_HOST'] || '127.0.0.1',
    databaseUrl: required(env, 'DATABASE_URL'),
    redisUrl: required(env, 'REDIS_URL'),
    password,
    webDir: required(env, 'ADMIN_WEB_DIR'),
    backupDir: env['BACKUP_DIR'] || null,
  };
}
