// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { keygen, publish, zipOf, type SignedManifest } from '../scripts/update';
import {
  MAX_TRIES,
  createUpdater,
  readManifest,
  updateBase,
  type UpdatePlugin,
} from '../src/native/updater';
import native from '../native.json';
import pkg from '../package.json';
import { memoryStorage } from './memoryServer';
import { unzip } from './unzip';

const dir = mkdtempSync(join(tmpdir(), 'update-'));
afterAll(() => rmSync(dir, { recursive: true }));

const owner = keygen();
const BASE = 'https://oyun.example/app/';
let round = 0;

/** A built app with this text on its page, and an empty place to publish it. */
function app(text: string) {
  const root = join(dir, String(round++));
  const web = join(root, 'web');
  mkdirSync(join(web, 'assets'), { recursive: true });
  writeFileSync(join(web, 'index.html'), text);
  writeFileSync(join(web, 'assets', 'çatı.js'), 'x'.repeat(5_000));
  return { web, out: join(root, 'out') };
}

const read = (out: string) =>
  JSON.parse(readFileSync(join(out, 'update.json'), 'utf8')) as SignedManifest;

describe('publishing an update', () => {
  it('packs every file, the same bytes every time', () => {
    const { web } = app('merhaba');
    const zip = zipOf(web);
    const files = [...unzip(zip)].map(([name, data]) => [name, data.toString()]);
    expect(files).toEqual([
      ['assets/çatı.js', 'x'.repeat(5_000)],
      ['index.html', 'merhaba'],
    ]);
    expect(zipOf(web).equals(zip)).toBe(true);
    expect(zip.length).toBeLessThan(1_000);
  });

  it('describes and signs the bundle', async () => {
    const { web, out } = app('bir');
    const { manifest, fresh } = publish(web, out, owner.privateKey, 1, 5_000_000);
    expect(fresh).toBe(true);
    expect(manifest).toMatchObject({ version: 5_000, minBuild: 1, file: 'en-zenginler-5000.zip' });
    const zip = readFileSync(join(out, manifest.file));
    expect(createHash('sha256').update(zip).digest('hex')).toBe(manifest.sha256);
    expect(await readManifest(read(out), owner.publicKey)).toEqual(manifest);
  });

  it('leaves an unchanged app alone, and keeps the bundle before a new one', () => {
    const { web, out } = app('bir');
    publish(web, out, owner.privateKey, 1, 5_000_000);
    expect(publish(web, out, owner.privateKey, 1, 9_000_000)).toMatchObject({
      fresh: false,
      manifest: { version: 5_000 },
    });
    writeFileSync(join(web, 'index.html'), 'iki');
    // The computer's clock went back: the version still rises.
    expect(publish(web, out, owner.privateKey, 1, 1_000).manifest.version).toBe(5_001);
    writeFileSync(join(web, 'index.html'), 'üç');
    publish(web, out, owner.privateKey, 1, 6_000_000);
    expect(readdirSync(out).sort()).toEqual([
      'en-zenginler-5001.zip',
      'en-zenginler-6000.zip',
      'update.json',
    ]);
  });

  it('signs again after the key changed or the description broke', () => {
    const { web, out } = app('bir');
    publish(web, out, owner.privateKey, 1, 5_000_000);
    expect(publish(web, out, keygen().privateKey, 1, 6_000_000).fresh).toBe(true);
    writeFileSync(join(out, 'update.json'), 'bozuk');
    expect(publish(web, out, owner.privateKey, 1, 7_000_000).fresh).toBe(true);
    expect(() => publish(join(dir, 'yok'), out, owner.privateKey, 1, 1)).toThrow('no app');
  });

  it('runs as the program the server pack uses', () => {
    const { web, out } = app('bir');
    const run = (args: string[], env: Record<string, string> = {}) =>
      execFileSync(process.execPath, ['--no-warnings', 'scripts/update.ts', ...args], {
        env: { ...process.env, ...env },
        encoding: 'utf8',
        stdio: 'pipe',
      });
    const [privateKey = '', publicKey = ''] = run(['keygen']).trim().split(' ');
    expect(publicKey.length).toBeGreaterThan(100);
    expect(run(['publish', web, out], { UPDATE_PRIVATE_KEY: privateKey })).toContain('Published');
    expect(run(['publish', web, out], { UPDATE_PRIVATE_KEY: privateKey })).toContain('Unchanged');
    expect(run(['publish', join(dir, 'yok'), out])).toContain('No fixed address');
    expect(run(['publish', web, out], { UPDATE_PRIVATE_KEY: '' })).toContain('No update key');
    expect(() => run([])).toThrow();
  });
});

describe('the signed description', () => {
  it('is refused when anything about it is not right', async () => {
    const { web, out } = app('bir');
    const { manifest } = publish(web, out, owner.privateKey, 1, 5_000_000);
    const good = read(out);
    const refused = async (raw: unknown, key = owner.publicKey) =>
      expect(await readManifest(raw, key)).toBeNull();
    await refused({ ...good, payload: good.payload.replace('5000', '9000') });
    await refused({ ...good, signature: Buffer.alloc(64).toString('base64') });
    await refused(good, keygen().publicKey);
    await refused(good, 'not a key');
    for (const raw of [null, {}, 'x', { payload: 1, signature: 2 }]) await refused(raw);
    // Signed, but with a file name that leaves the folder.
    const odd = { ...manifest, file: '../../x.zip' };
    writeFileSync(join(out, 'x'), '');
    const { createPrivateKey, sign } = await import('node:crypto');
    const payload = JSON.stringify(odd);
    const key = createPrivateKey({
      key: Buffer.from(owner.privateKey, 'base64'),
      format: 'der',
      type: 'pkcs8',
    });
    const signature = sign('sha256', Buffer.from(payload), { key, dsaEncoding: 'ieee-p1363' });
    await refused({ payload, signature: signature.toString('base64') });
  });
});

/** A phone: its bundles, what runs, and a store app of version 100, build 3. */
function phone() {
  const { web, out } = app('bir');
  const storage = memoryStorage();
  const device = {
    running: null as string | null,
    bundles: new Map<string, { version: string; sha256: string }>(),
    build: 3,
    confirmed: 0,
    downloads: 0,
    restarts: [] as string[],
    /** What a restart into a bundle does: 'works', 'broken' (undone), 'refused'. */
    start: 'works' as 'works' | 'broken' | 'refused',
    online: true,
  };
  let progress: (percent: number) => void = () => undefined;
  const plugin: UpdatePlugin = {
    current: async () => device.running,
    ids: async () => [...device.bundles.keys()],
    async download(url, version, sha256) {
      progress(40);
      const zip = readFileSync(join(out, url.slice(BASE.length)));
      if (createHash('sha256').update(zip).digest('hex') !== sha256) throw new Error('checksum');
      const id = `b${++device.downloads}`;
      device.bundles.set(id, { version, sha256 });
      return id;
    },
    async start(id) {
      if (device.start === 'refused') throw new Error('refused');
      device.restarts.push(id);
      if (device.start === 'works') device.running = device.bundles.get(id)!.version;
      else device.bundles.delete(id);
    },
    async confirm() {
      device.confirmed++;
    },
    onProgress: (listener) => {
      progress = listener;
    },
    build: async () => device.build,
  };
  const fetchFn = (async (url: string) => {
    if (!device.online) throw new TypeError('offline');
    try {
      return new Response(readFileSync(join(out, url.slice(BASE.length))));
    } catch {
      return new Response('', { status: 404 });
    }
  }) as typeof fetch;
  /** The app as its page starts: the same phone and storage, a new page. */
  const open = () =>
    createUpdater({
      plugin,
      baseUrl: BASE,
      publicKey: owner.publicKey,
      builtIn: 100,
      storage,
      fetchFn,
      sleep: async () => undefined,
    });
  const release = (text: string, version: number, minBuild = 1) => {
    writeFileSync(join(web, 'index.html'), text);
    return publish(web, out, owner.privateKey, minBuild, version * 1_000).manifest;
  };
  return { device, storage, open, release, out };
}

describe('the updater', () => {
  let p: ReturnType<typeof phone>;
  beforeEach(() => {
    p = phone();
  });

  it('downloads a new version, starts it at the next opening and keeps it', async () => {
    p.release('iki', 200);
    const first = p.open();
    const seen: string[] = [];
    const off = first.subscribe(() => seen.push(JSON.stringify(first.state())));
    await first.launch();
    expect(await first.check()).toEqual({ kind: 'ready' });
    expect(seen).toEqual([
      '{"kind":"downloading","percent":0}',
      '{"kind":"downloading","percent":40}',
      '{"kind":"ready"}',
    ]);
    off();
    expect(p.device.running).toBeNull();

    await p.open().launch();
    expect(p.device.running).toBe('200');
    const next = p.open();
    await next.launch();
    next.confirm();
    expect(p.device.confirmed).toBe(1);
    expect(p.device.restarts).toEqual(['b1']);
    expect(await next.check()).toEqual({ kind: 'idle' });
    expect(p.device.downloads).toBe(1);
  });

  it('does not download again what waits, but takes a newer one', async () => {
    p.release('iki', 200);
    await p.open().check();
    expect(await p.open().check()).toEqual({ kind: 'ready' });
    expect(p.device.downloads).toBe(1);
    p.release('üç', 300);
    await p.open().check();
    await p.open().launch();
    expect(p.device.running).toBe('300');
  });

  it('starts at once when asked', async () => {
    p.release('iki', 200);
    const u = p.open();
    await u.check();
    await u.apply();
    expect(p.device.running).toBe('200');
  });

  it('leaves a version alone that did not start, until asked or a newer one comes', async () => {
    p.release('iki', 200);
    p.device.start = 'broken';
    for (let i = 0; i < 4; i++) {
      const u = p.open();
      await u.launch();
      u.confirm();
      await u.check();
    }
    expect(p.device.restarts).toHaveLength(MAX_TRIES);
    expect(p.device.running).toBeNull();
    const u = p.open();
    expect(await u.check()).toEqual({ kind: 'failed' });
    expect(await u.retry()).toEqual({ kind: 'ready' });
    p.device.start = 'works';
    p.release('üç', 300);
    await p.open().check();
    await p.open().launch();
    expect(p.device.running).toBe('300');
  });

  it('notices on the next start that the phone went back to the old version', async () => {
    p.release('iki', 200);
    await p.open().check();
    // The page was replaced, the new one never came up, and the plugin started the old one.
    p.storage.setItem('update.trying', '200');
    p.device.start = 'refused';
    await p.open().launch();
    expect(await p.open().check()).toEqual({ kind: 'failed' });
  });

  it('says so when the start is refused, and the old version goes on', async () => {
    p.release('iki', 200);
    p.device.start = 'refused';
    const u = p.open();
    await u.check();
    await u.apply();
    expect(u.state()).toEqual({ kind: 'failed' });
    expect(p.device.running).toBeNull();
  });

  it('asks for the store when the native part is too old', async () => {
    p.release('iki', 200, 4);
    expect(await p.open().check()).toEqual({ kind: 'store' });
    expect(p.device.downloads).toBe(0);
  });

  it('never goes back to an older version, signed or not', async () => {
    p.release('eski', 90);
    expect(await p.open().check()).toEqual({ kind: 'idle' });
    // Nor from what waits on the phone, once the store brought a newer app.
    p.device.bundles.set('old', { version: '90', sha256: '' });
    p.storage.setItem('update.ready', JSON.stringify({ id: 'old', version: 90 }));
    await p.open().launch();
    expect(p.device.restarts).toEqual([]);
    expect(p.storage.getItem('update.ready')).toBeNull();
  });

  it('takes nothing that was changed on the way', async () => {
    const { file } = p.release('iki', 200);
    const good = readFileSync(join(p.out, file));
    const changed = Buffer.from(good);
    changed[40] = changed[40]! ^ 1;
    writeFileSync(join(p.out, file), changed);
    expect(await p.open().check()).toEqual({ kind: 'failed' });
    expect(p.device.bundles.size).toBe(0);
    writeFileSync(join(p.out, file), good);
    const signed = read(p.out);
    writeFileSync(
      join(p.out, 'update.json'),
      JSON.stringify({ ...signed, payload: signed.payload.replace('200,', '201,') }),
    );
    expect(await p.open().check()).toEqual({ kind: 'failed' });
  });

  it('lets the player in when there is no update, no connection or a broken note', async () => {
    const u = p.open();
    expect(await u.check()).toEqual({ kind: 'idle' });
    p.device.online = false;
    expect(await u.check()).toEqual({ kind: 'failed' });
    p.storage.setItem('update.ready', '{');
    p.storage.setItem('update.trying', '{');
    await u.launch();
    await u.apply();
    expect(p.device.restarts).toEqual([]);
  });

  it('looks once at a time', async () => {
    p.release('iki', 200);
    const u = p.open();
    await Promise.all([u.check(), u.check()]);
    expect(p.device.downloads).toBe(1);
  });
});

describe('where and for whom', () => {
  it('takes updates from the game server’s address', () => {
    expect(updateBase('https://oyun.example/api')).toBe(BASE);
  });

  it('names the oldest store app for exactly these native parts', () => {
    // An update cannot bring native code. When this fails, raise versionCode in
    // android/app/build.gradle and minBuild in native.json to it, and list the new parts there.
    const parts = Object.fromEntries(
      Object.entries(pkg.dependencies).filter(([name]) => /^@(capacitor|capgo)/.test(name)),
    );
    expect(native.parts).toEqual(parts);
    const gradle = readFileSync('android/app/build.gradle', 'utf8');
    const versionCode = Number(/versionCode (\d+)/.exec(gradle)?.[1]);
    expect(native.minBuild).toBeLessThanOrEqual(versionCode);
  });
});
