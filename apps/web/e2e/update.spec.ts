/**
 * Part 29: the phone app's updates, end to end. The page is the app as it is built for a phone
 * (vite.app.config.ts), on the phone's own origin, against the real API; the updates are built,
 * packed and signed by the program the owner's computer runs (scripts/update.ts). Only Android's
 * side of the plugins is played by the test, by the plugin's own rules: a bundle with another
 * checksum is refused, a started bundle replaces the page, and one that shows no screen is undone.
 * Screenshots go to reports/part-29.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { PROTOCOL, PROTOCOL_HEADER } from '@tycoon/game-core';
import { keygen, publish } from '../scripts/update';
import { unzip } from '../test/unzip';
import { clock, startNew } from './fixtures';

const OUT = '../../reports/part-29';
const PHONE = 'https://localhost';
/** The game server's public address; the test passes its calls on to the API of the e2e run. */
const SERVER = 'https://oyun.test';
const API = 'http://localhost:3100';
/** How long the test's phone waits for a first screen (20 s in capacitor.config.ts). */
const READY_MS = 4_000;

test.use({ reducedMotion: 'reduce' });

const owner = keygen();
let dir: string;
/** The app inside the store's package. */
let store: string;

test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'phone-'));
  store = join(dir, 'store');
  execFileSync('npx', ['vite', 'build', '-c', 'vite.app.config.ts', '--outDir', store], {
    env: {
      ...process.env,
      VITE_API_URL: `${SERVER}/api`,
      VITE_UPDATE_KEY: owner.publicKey,
      BUILT_IN: '100',
    },
    stdio: 'pipe',
  });
});
test.afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
  await page.waitForTimeout(400);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${OUT}/${name}-${size}.png` });
}

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

interface Bundle {
  version: string;
  files: (name: string) => Buffer;
}

/** The owner's side: releases a version of the app whose page says `mark`. */
function release(out: string, mark: string, version: number, options: Release = {}): void {
  const web = mkdtempSync(join(dir, 'web-'));
  cpSync(store, web, { recursive: true });
  const index = readFileSync(join(web, 'index.html'), 'utf8');
  const page = options.broken === true ? index.replace(/<script.*?<\/script>/gs, '') : index;
  writeFileSync(
    join(web, 'index.html'),
    page.replace('<head>', `<head><meta name="v" id="${mark}">`),
  );
  publish(web, out, owner.privateKey, options.minBuild ?? 1, version * 1_000);
}

interface Release {
  broken?: boolean;
  minBuild?: number;
}

/** A phone with the store's app. */
async function phone(page: Page) {
  const out = mkdtempSync(join(dir, 'app-'));
  const builtIn: Bundle = { version: 'builtin', files: (n) => readFileSync(join(store, n)) };
  const bundles = new Map<string, Bundle>([['builtin', builtIn]]);
  const seen: string[] = [];
  const state = {
    current: 'builtin',
    undone: 0,
    /** The update files cannot be reached. */
    offline: false,
    /** The protocol the app's calls carry on to the server, instead of its own. */
    protocol: null as number | null,
  };
  let watchdog: NodeJS.Timeout | null = null;
  let go: (() => void) | null = null;

  const natives: Record<string, (options: Record<string, string>) => unknown> = {
    'CapacitorUpdater.current': () => ({
      bundle: { id: state.current, version: bundles.get(state.current)!.version },
      native: '1.0',
    }),
    'CapacitorUpdater.list': () => ({
      bundles: [...bundles].filter(([id]) => id !== 'builtin').map(([id]) => ({ id })),
    }),
    'CapacitorUpdater.download': async ({ url = '', version = '', checksum }) => {
      const zip = readFileSync(join(out, url.slice(`${SERVER}/app/`.length)));
      await page.evaluate(() => (window as unknown as PhoneWindow).progress(42));
      if (hold.on) await new Promise<void>((resolve) => (go = resolve));
      if (createHash('sha256').update(zip).digest('hex') !== checksum) throw new Error('checksum');
      const files = unzip(zip);
      bundles.set(`b${version}`, { version, files: (n) => files.get(n)! });
      return { id: `b${version}` };
    },
    'CapacitorUpdater.set': ({ id = '' }) => {
      state.current = id;
      watchdog = setTimeout(() => {
        // The plugin's rule: no first screen in time, back to what worked, and the page again.
        bundles.delete(id);
        state.current = 'builtin';
        state.undone++;
        void page.reload();
      }, READY_MS);
    },
    'CapacitorUpdater.notifyAppReady': () => {
      if (watchdog !== null) clearTimeout(watchdog);
      watchdog = null;
      return {};
    },
    'App.getInfo': () => ({ build: '1', version: '1.0' }),
    'LocalNotifications.checkPermissions': () => ({ display: 'denied' }),
    'LocalNotifications.getPending': () => ({ notifications: [] }),
    'NativePurchases.getPurchases': () => ({ purchases: [] }),
  };
  const hold = { on: false, release: () => go?.() };
  await page.exposeFunction('native', async (name: string, options: Record<string, string>) => {
    seen.push(name);
    return (await natives[name]?.(options ?? {})) ?? {};
  });
  await page.addInitScript(() => {
    const w = window as unknown as PhoneWindow;
    const methods = {
      CapacitorUpdater: ['current', 'list', 'download', 'set', 'notifyAppReady'],
      App: ['getInfo', 'minimizeApp'],
      SplashScreen: ['hide'],
      LocalNotifications: ['checkPermissions', 'getPending', 'cancel', 'schedule'],
      NativePurchases: ['getPurchases', 'getProducts'],
      AdMob: ['initialize'],
    };
    w.progress = () => undefined;
    w.androidBridge = {};
    w.Capacitor = {
      PluginHeaders: Object.entries(methods).map(([name, own]) => ({
        name,
        methods: [
          ...own.map((m) => ({ name: m, rtype: 'promise' })),
          { name: 'addListener', rtype: 'callback' },
          { name: 'removeListener', rtype: 'callback' },
        ],
      })),
      nativePromise: async (plugin: string, method: string, options: unknown) => {
        const result = await w.native(`${plugin}.${method}`, options);
        if (method === 'set') {
          window.location.replace('/');
          await new Promise(() => undefined);
        }
        return result;
      },
      nativeCallback: (
        plugin: string,
        method: string,
        options: { eventName?: string },
        callback: (event: { percent: number }) => void,
      ) => {
        if (plugin === 'CapacitorUpdater' && options.eventName === 'download') {
          w.progress = (percent) => callback({ percent });
        }
        return `${plugin}.${method}`;
      },
    };
  });
  await page.route(`${PHONE}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    const name = path === '/' ? 'index.html' : path.slice(1);
    try {
      const body = bundles.get(state.current)!.files(name);
      return route.fulfill({ body, contentType: TYPES[extname(name)] ?? 'font/woff2' });
    } catch {
      return route.fulfill({ status: 404 });
    }
  });
  await page.route(`${SERVER}/app/**`, (route) => {
    if (state.offline) return route.abort();
    const headers = { 'access-control-allow-origin': '*' };
    try {
      const body = readFileSync(join(out, new URL(route.request().url()).pathname.slice(5)));
      return route.fulfill({ body, headers });
    } catch {
      return route.fulfill({ status: 404, headers });
    }
  });
  // Live prices are not part of these tests: the line stays open and silent.
  await page.routeWebSocket(`${SERVER.replace('http', 'ws')}/**`, () => undefined);
  await page.route(`${SERVER}/api/**`, async (route) => {
    const headers = route.request().headers();
    if (state.protocol !== null) headers[PROTOCOL_HEADER] = String(state.protocol);
    const url = route.request().url().replace(SERVER, API);
    // The page may be gone by the time the answer is here.
    await route
      .fetch({ url, headers })
      .then((response) => route.fulfill({ response }))
      .catch(() => undefined);
  });
  /** What the page on screen was released as, or null for the store's own. */
  const version = () => page.evaluate(() => document.querySelector('meta[name=v]')?.id ?? null);
  return { out, state, seen, hold, version };
}

interface PhoneWindow {
  native: (name: string, options: unknown) => Promise<unknown>;
  progress: (percent: number) => void;
  androidBridge: object;
  Capacitor: object;
}

const open = async (page: Page) => {
  await page.goto(`${PHONE}/`);
  await page.getByTestId('cash').waitFor();
};

async function firstStart(page: Page, before?: () => Promise<void>): Promise<void> {
  await clock({ offsetMs: 0 });
  await page.goto(`${PHONE}/`);
  await page.getByRole('heading', { name: 'Şirketini kur' }).waitFor();
  await before?.();
  await page.getByRole('button', { name: 'Başla' }).click();
  await page.getByTestId('cash').waitFor();
}

test('a new version is downloaded while playing and runs at the next opening', async ({
  page,
}, info) => {
  const p = await phone(page);
  await firstStart(page, async () => {
    // A new player's first screen is not kept under the splash screen.
    await expect.poll(() => p.seen).toContain('SplashScreen.hide');
  });
  expect(await p.version()).toBeNull();

  release(p.out, 'iki', 200);
  await open(page);
  await page.getByTestId('update-notice').waitFor();
  expect(await p.version()).toBeNull();
  await shot(page, info, 'yeni-surum-hazir');

  await open(page);
  await expect.poll(p.version).toBe('iki');
  await page.getByTestId('cash').waitFor();
  await page.waitForTimeout(READY_MS + 500);
  expect(p.state.undone).toBe(0);
  await expect(page.getByTestId('update-notice')).toHaveCount(0);

  // The next one at once, from the notice.
  release(p.out, 'uc', 300);
  await open(page);
  await page.getByTestId('update-notice').getByRole('button', { name: 'Şimdi yenile' }).click();
  await expect.poll(p.version).toBe('uc');
  await page.getByTestId('cash').waitFor();
});

test('a version that shows nothing is undone, and the game goes on', async ({ page }) => {
  const p = await phone(page);
  await firstStart(page);
  release(p.out, 'bozuk', 200, { broken: true });
  await open(page);
  await page.getByTestId('update-notice').waitFor();
  for (const undone of [1, 2]) {
    await page.goto(`${PHONE}/`);
    await expect.poll(() => p.state.undone, { timeout: 15_000 }).toBe(undone);
    if (undone === 1) {
      // Back on the old version, which may take it once more.
      await page.getByTestId('cash').waitFor();
      await page.getByTestId('update-notice').waitFor();
    }
  }
  await page.getByTestId('cash').waitFor();
  expect(await p.version()).toBeNull();
  // Not a third time; but a repaired one is taken.
  await open(page);
  await page.waitForTimeout(1_000);
  await expect(page.getByTestId('update-notice')).toHaveCount(0);
  release(p.out, 'onarildi', 300);
  await open(page);
  await page.getByTestId('update-notice').waitFor();
  await open(page);
  await expect.poll(p.version).toBe('onarildi');
});

test('an app the server no longer takes updates itself before the game', async ({ page }, info) => {
  const p = await phone(page);
  await firstStart(page);
  p.state.protocol = PROTOCOL - 1;
  p.state.offline = true;
  await page.getByRole('alertdialog').waitFor({ timeout: 15_000 });
  await page.getByRole('heading', { name: 'Güncelleme yüklenemedi' }).waitFor();
  await shot(page, info, 'guncelleme-yuklenemedi');

  release(p.out, 'iki', 200);
  p.state.offline = false;
  p.hold.on = true;
  await page.getByRole('button', { name: 'Tekrar dene' }).click();
  await page.getByText('%42').waitFor();
  await shot(page, info, 'yeni-surum-yukleniyor');
  // The new version speaks the server's language.
  p.state.protocol = null;
  p.hold.release();
  await expect.poll(p.version).toBe('iki');
  await page.getByTestId('cash').waitFor();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('only the store has it, or the server is behind', async ({ page }, info) => {
  const p = await phone(page);
  release(p.out, 'iki', 200, { minBuild: 2 });
  await firstStart(page);
  p.state.protocol = PROTOCOL - 1;
  await page.getByRole('heading', { name: 'Güncelleme gerekli' }).waitFor({ timeout: 15_000 });
  await expect(page.getByRole('link', { name: /aç/ })).toHaveAttribute('href', /play\.google\.com/);
  await shot(page, info, 'guncelleme-gerekli');
  p.state.protocol = PROTOCOL + 1;
  await page.goto(`${PHONE}/`);
  await page.getByRole('heading', { name: 'Sunucu güncelleniyor' }).waitFor();
  await shot(page, info, 'sunucu-guncelleniyor');
  p.state.protocol = null;
  await page.getByTestId('cash').waitFor({ timeout: 15_000 });
});

test('a browser loads the newest page by itself', async ({ page }, info) => {
  await clock({ offsetMs: 0 });
  await startNew(page);
  let loads = 0;
  page.on('load', () => loads++);
  let old = true;
  await page.route('**/api/**', async (route) => {
    const headers = { ...route.request().headers() };
    if (old) headers[PROTOCOL_HEADER] = String(PROTOCOL - 1);
    return route.fulfill({ response: await route.fetch({ headers }) });
  });
  await expect.poll(() => loads, { timeout: 15_000 }).toBe(1);
  await page.getByRole('heading', { name: 'Yeni sürüm var' }).waitFor();
  await page.waitForTimeout(1_000);
  expect(loads).toBe(1);
  await shot(page, info, 'tarayici-yeni-surum');
  old = false;
  await page.getByRole('button', { name: 'Şimdi yenile' }).click();
  await page.getByTestId('cash').waitFor();
});
