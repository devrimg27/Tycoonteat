/**
 * Builds the placeholder app icons, splash screens and the notification icon of the Android and
 * iOS projects from the vector art below (rendered by Chromium). Real art replaces the output
 * files; the names and sizes are the platforms' own (see docs/RELEASE.md).
 *
 * Run from apps/web after `npx cap add android` / `npx cap add ios`: node scripts/build-icons.ts
 */
import { chromium, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'android/app/src/main/res');
const IOS = join(ROOT, 'ios/App/App/Assets.xcassets');

const BG = '#1a120c';
const GOLD = '#ffc83a';
const GOLD_2 = '#f29d0c';

/** The mark: a gold coin with the lira sign, a tower and a crane over it, in a 100x100 box. */
function mark(): string {
  return `
    <defs>
      <linearGradient id="coin" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffe07a"/><stop offset="1" stop-color="${GOLD_2}"/>
      </linearGradient>
      <linearGradient id="tower" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stop-color="#fff1d6"/><stop offset="1" stop-color="#d9b98f"/>
      </linearGradient>
    </defs>
    <g stroke="${GOLD}" stroke-width="2.4" fill="none" stroke-linecap="round">
      <path d="M26 74 V18 H72"/><path d="M26 24 L40 18"/><path d="M64 18 V30"/>
    </g>
    <rect x="61" y="30" width="6" height="5" fill="${GOLD}"/>
    <rect x="34" y="32" width="24" height="44" rx="2" fill="url(#tower)"/>
    <g fill="#8a6a45">
      ${[38, 46, 54, 62, 70]
        .map(
          (y) =>
            `<rect x="38" y="${y - 2}" width="6" height="4"/><rect x="48" y="${y - 2}" width="6" height="4"/>`,
        )
        .join('')}
    </g>
    <circle cx="66" cy="66" r="20" fill="url(#coin)" stroke="#a86a00" stroke-width="2"/>
    <circle cx="66" cy="66" r="15" fill="none" stroke="#fff3b8" stroke-width="1.5" opacity=".8"/>
    <text x="66" y="74" text-anchor="middle" font-family="Rubik" font-weight="700" font-size="22"
      fill="#5b3a00">₺</text>`;
}

function iconSvg(size: number, { round = false, background = true, inset = 0 } = {}): string {
  const s = 100 - inset * 2;
  const back = background
    ? round
      ? `<circle cx="50" cy="50" r="50" fill="url(#bg)"/>`
      : `<rect width="100" height="100" rx="22" fill="url(#bg)"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100">
    <defs><radialGradient id="bg" cx=".5" cy=".2" r=".9">
      <stop offset="0" stop-color="#4a3220"/><stop offset="1" stop-color="${BG}"/></radialGradient></defs>
    ${back}
    <g transform="translate(${inset} ${inset}) scale(${s / 100})">${mark()}</g>
  </svg>`;
}

/** White silhouette for the status bar (Android draws it in one colour). */
function noticeSvg(size: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">
    <g fill="#fff"><rect x="7" y="7" width="7" height="14" rx="1"/>
    <path d="M4 21 V3 H18 V5 H6 V21Z"/><rect x="15" y="5" width="2" height="4"/>
    <circle cx="17.5" cy="17" r="4.5"/></g></svg>`;
}

function splashSvg(w: number, h: number): string {
  const unit = Math.min(w, h);
  const logo = unit * 0.34;
  const font = unit * 0.075;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <defs><radialGradient id="sbg" cx=".5" cy=".35" r=".8">
      <stop offset="0" stop-color="#4a3220"/><stop offset="1" stop-color="${BG}"/></radialGradient></defs>
    <rect width="${w}" height="${h}" fill="url(#sbg)"/>
    <g transform="translate(${(w - logo) / 2} ${h / 2 - logo * 0.75}) scale(${logo / 100})">${mark()}</g>
    <text x="${w / 2}" y="${h / 2 + logo * 0.55}" text-anchor="middle" font-family="Rubik"
      font-weight="700" font-size="${font}" letter-spacing="${font * 0.08}" fill="${GOLD}">EN ZENGİNLER</text>
  </svg>`;
}

const fontCss = ['latin', 'latin-ext']
  .map((part) => {
    const file = join(ROOT, `node_modules/@fontsource/rubik/files/rubik-${part}-700-normal.woff2`);
    const data = readFileSync(file).toString('base64');
    return `@font-face{font-family:Rubik;font-weight:700;src:url(data:font/woff2;base64,${data})}`;
  })
  .join('');

async function render(page: Page, svg: string, w: number, h: number, out: string): Promise<void> {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(
    `<style>${fontCss}html,body{margin:0;background:transparent}svg{display:block}</style>${svg}`,
  );
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await page.screenshot({ omitBackground: true, type: 'png' }));
}

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 } as const;
const SPLASH_LAND = {
  mdpi: [480, 320],
  hdpi: [800, 480],
  xhdpi: [1280, 720],
  xxhdpi: [1600, 960],
  xxxhdpi: [1920, 1280],
} as const;

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
let files = 0;
const draw = async (svg: string, w: number, h: number, out: string) => {
  await render(page, svg, w, h, out);
  files++;
};

if (existsSync(RES)) {
  for (const [name, d] of Object.entries(DENSITIES)) {
    const icon = Math.round(48 * d);
    const fore = Math.round(108 * d);
    await draw(iconSvg(icon), icon, icon, join(RES, `mipmap-${name}/ic_launcher.png`));
    await draw(
      iconSvg(icon, { round: true }),
      icon,
      icon,
      join(RES, `mipmap-${name}/ic_launcher_round.png`),
    );
    // Adaptive icon: the mark inside the middle 66 of 108 dp, the launcher masks the rest.
    await draw(
      iconSvg(fore, { background: false, inset: 22 }),
      fore,
      fore,
      join(RES, `mipmap-${name}/ic_launcher_foreground.png`),
    );
    const notice = Math.round(24 * d);
    await draw(noticeSvg(notice), notice, notice, join(RES, `drawable-${name}/ic_stat_notify.png`));
    const [lw, lh] = SPLASH_LAND[name as keyof typeof SPLASH_LAND];
    await draw(splashSvg(lw, lh), lw, lh, join(RES, `drawable-land-${name}/splash.png`));
    await draw(splashSvg(lh, lw), lh, lw, join(RES, `drawable-port-${name}/splash.png`));
  }
  await draw(splashSvg(480, 320), 480, 320, join(RES, 'drawable/splash.png'));
  writeFileSync(
    join(RES, 'values/ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG.toUpperCase()}</color>\n</resources>\n`,
  );
}

if (existsSync(IOS)) {
  await draw(
    iconSvg(1024, { background: true }).replace('rx="22"', 'rx="0"'),
    1024,
    1024,
    join(IOS, 'AppIcon.appiconset/AppIcon-512@2x.png'),
  );
  for (const name of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
    await draw(splashSvg(2732, 2732), 2732, 2732, join(IOS, `Splash.imageset/${name}`));
  }
}

await browser.close();
console.log(`${files} images written`);
