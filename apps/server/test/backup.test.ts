/** The daily backup script: it writes a compressed dump that restores into an empty database. */
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { ADMIN_URL, DATABASE_URL } from './env';
import { guest, useHarness } from './harness';

const h = useHarness();
const SCRIPT = new URL('../scripts/backup.sh', import.meta.url).pathname;
const RESTORE_DB = 'tycoon_restore_test';

async function count(url: string, table: string): Promise<number> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const { rows } = await client.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`);
  await client.end();
  return Number(rows[0]!.n);
}

describe('backup.sh', () => {
  it('dumps the database, restores it, and drops backups older than the kept days', async () => {
    await guest(h);
    await guest(h);
    const dir = mkdtempSync(join(tmpdir(), 'tycoon-backup-'));
    const old = join(dir, 'tycoon-2020-01-01T000000Z.sql.gz');
    writeFileSync(old, '');
    utimesSync(old, new Date('2020-01-01'), new Date('2020-01-01'));
    const out = execFileSync('sh', [SCRIPT], {
      env: { ...process.env, DATABASE_URL, BACKUP_DIR: dir, BACKUP_KEEP_DAYS: '14' },
      encoding: 'utf8',
    });
    expect(out).toContain('backup written');
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^tycoon-\d{4}-\d{2}-\d{2}T\d{6}Z\.sql\.gz$/);
    const file = join(dir, files[0]!);
    expect(statSync(file).size).toBeGreaterThan(1_000);

    const admin = new pg.Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${RESTORE_DB} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${RESTORE_DB}`);
    await admin.end();
    const restoreUrl = DATABASE_URL.replace(/\/[^/]+$/, `/${RESTORE_DB}`);
    execFileSync('sh', ['-c', `gunzip -c "$FILE" | psql -q -v ON_ERROR_STOP=1 "$URL"`], {
      env: { ...process.env, FILE: file, URL: restoreUrl },
      stdio: 'pipe',
    });
    for (const table of ['accounts', 'games', 'sessions']) {
      expect(await count(restoreUrl, table)).toBe(await count(DATABASE_URL, table));
    }
  });

  it('copies each backup to a second folder and drops old copies there', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tycoon-backup-'));
    const copies = join(dir, 'second');
    mkdirSync(copies);
    const old = join(copies, 'tycoon-2020-01-01T000000Z.sql.gz');
    writeFileSync(old, '');
    utimesSync(old, new Date('2020-01-01'), new Date('2020-01-01'));
    const mine = join(copies, 'photo.jpg');
    writeFileSync(mine, 'x');
    utimesSync(mine, new Date('2020-01-01'), new Date('2020-01-01'));
    execFileSync('sh', [SCRIPT], {
      env: { ...process.env, DATABASE_URL, BACKUP_DIR: dir, BACKUP_COPY_DIR: copies },
      stdio: 'pipe',
    });
    const backup = readdirSync(dir).find((name) => name.endsWith('.sql.gz'))!;
    expect(readdirSync(copies).sort()).toEqual(['photo.jpg', backup]);
    expect(readFileSync(join(copies, backup)).equals(readFileSync(join(dir, backup)))).toBe(true);
  });

  it('fails without a database address', () => {
    expect(() =>
      execFileSync('sh', [SCRIPT], { env: { PATH: process.env['PATH'] }, stdio: 'pipe' }),
    ).toThrow();
  });
});
