/**
 * Save/load as JSON with a schema version and a migration hook. Bigints are encoded as
 * {"$bigint": "<digits>"} so no money ever passes through a float.
 */
import { BP_ONE, createRng } from '@tycoon/economy';
import { GameError } from './errors';
import { idNumber } from './ids';
import { SCHEMA_VERSION } from './newGame';
import { createSeller } from './sellers';
import type { GameState } from './types';

/** A migration upgrades a raw save of version N to version N + 1. */
export type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Version 1 → 2 (Part 4): plots gain a title status, a landowner share and an NPC seller.
 * Version 1 asking prices were computed for a clean title, so plots migrate as clean. Each market
 * plot's seller is rolled from a generator seeded by the game seed and the plot's id number, so the
 * same save always migrates to the same sellers.
 */
export function migrateV1ToV2(raw: Record<string, unknown>): Record<string, unknown> {
  const seed = raw['seed'] as number;
  const plots = raw['plots'] as Record<string, Record<string, unknown>>;
  const upgraded: Record<string, Record<string, unknown>> = {};
  for (const [id, plot] of Object.entries(plots)) {
    const seller =
      plot['owner'] === 'market'
        ? createSeller(createRng((seed ^ idNumber(id)) | 0), plot['askingPrice'] as bigint)
        : null;
    upgraded[id] = { ...plot, titleStatus: 'clean', landShareBp: 0, seller };
  }
  return { ...raw, plots: upgraded };
}

/**
 * Version 2 → 3 (Part 5): projects gain a target buyer, a sale mode, a planned finish and site
 * events; units gain a buyer fit and a defect slot; sales gain disclosure and complaint fields.
 * Version 2 projects had no events, fit or defects, so they migrate as neutral: family buyers,
 * held units, planned finish = actual finish, neutral fit, no defects and no complaints.
 */
export function migrateV2ToV3(raw: Record<string, unknown>): Record<string, unknown> {
  const projects: Record<string, Record<string, unknown>> = {};
  for (const [id, project] of Object.entries(
    raw['projects'] as Record<string, Record<string, unknown>>,
  )) {
    projects[id] = {
      ...project,
      targetBuyer: 'family',
      saleMode: 'hold',
      plannedFinishAtMs: project['finishAtMs'],
      siteEvents: [],
    };
  }
  const units: Record<string, Record<string, unknown>> = {};
  for (const [id, unit] of Object.entries(
    raw['units'] as Record<string, Record<string, unknown>>,
  )) {
    const sale = unit['sale'] as Record<string, unknown> | null;
    units[id] = {
      ...unit,
      fitPriceBp: BP_ONE,
      fitDemandBp: BP_ONE,
      defect: null,
      sale: sale === null ? null : { ...sale, disclosed: false, complaint: null },
    };
  }
  return { ...raw, projects, units };
}

/** Registered migrations keyed by the version they upgrade from. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: migrateV1ToV2,
  2: migrateV2ToV3,
};

const BIGINT_TAG = '$bigint';

/** JSON replacer that encodes bigints. */
export function encodeBigints(_key: string, value: unknown): unknown {
  return typeof value === 'bigint' ? { [BIGINT_TAG]: value.toString() } : value;
}

/** JSON reviver that decodes bigints. */
export function decodeBigints(_key: string, value: unknown): unknown {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const tagged = record[BIGINT_TAG];
    if (typeof tagged === 'string' && Object.keys(record).length === 1) {
      return BigInt(tagged);
    }
  }
  return value;
}

/** Serialises a game state to a JSON string. */
export function saveGame(state: GameState): string {
  return JSON.stringify(state, encodeBigints);
}

/** Runs migrations until the save reaches `targetVersion`. */
export function migrate(
  raw: Record<string, unknown>,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  targetVersion: number = SCHEMA_VERSION,
): Record<string, unknown> {
  let current = raw;
  let version = current['schemaVersion'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    throw new GameError('INVALID_INPUT', 'Save has no valid schemaVersion');
  }
  if (version > targetVersion) {
    throw new GameError(
      'INVALID_INPUT',
      `Save version ${version} is newer than supported ${targetVersion}`,
    );
  }
  while (version < targetVersion) {
    const step = migrations[version];
    if (step === undefined) {
      throw new GameError('INVALID_INPUT', `No migration from schema version ${version}`);
    }
    current = { ...step(current), schemaVersion: version + 1 };
    version += 1;
  }
  return current;
}

/** Parses a saved game, migrating it to the current schema. */
export function loadGame(
  json: string,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
): GameState {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json, decodeBigints);
  } catch {
    throw new GameError('INVALID_INPUT', 'Save is not valid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new GameError('INVALID_INPUT', 'Save is not a JSON object');
  }
  const migrated = migrate(parsed as Record<string, unknown>, migrations);
  assertStateShape(migrated);
  return migrated;
}

const NUMBER_FIELDS = [
  'seed',
  'rngState',
  'msPerGameDay',
  'nowMs',
  'nextId',
  'reputationBp',
] as const;
const RECORD_FIELDS = ['company', 'districts', 'plots', 'projects', 'buildings', 'units'] as const;

/** Checks the top-level shape of a migrated save so a corrupt file fails loudly on load. */
export function assertStateShape(
  raw: Record<string, unknown>,
): asserts raw is Record<string, unknown> & GameState {
  for (const field of NUMBER_FIELDS) {
    if (typeof raw[field] !== 'number' || !Number.isSafeInteger(raw[field])) {
      throw new GameError('INVALID_INPUT', `Save field ${field} must be an integer`);
    }
  }
  for (const field of RECORD_FIELDS) {
    const value = raw[field];
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new GameError('INVALID_INPUT', `Save field ${field} must be an object`);
    }
  }
  if (typeof raw['cash'] !== 'bigint') {
    throw new GameError('INVALID_INPUT', 'Save field cash must be a bigint');
  }
  if (!Array.isArray(raw['inbox'])) {
    throw new GameError('INVALID_INPUT', 'Save field inbox must be an array');
  }
}
