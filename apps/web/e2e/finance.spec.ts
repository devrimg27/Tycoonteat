/**
 * Part 11 in the browser against the real API: financial statements, the stock market with
 * control at 51 %, a public tender won with a sealed bid, rival holdings on the plots screen,
 * the rich list from the server and the weekly challenge. Screenshots go to reports/part-11.
 */
import { expect, test, type Page } from '@playwright/test';
import { STOCKS, TENDERS, formatTL } from '@tycoon/economy';
import {
  PROVINCES,
  advance,
  balanceSheet,
  grantProvince,
  hasProvince,
  newGame,
  type GameState,
} from '@tycoon/game-core';
import { parseTenderBoard, type TenderView } from '../src/game/api';
import {
  clock,
  midGameState,
  milestonesSeen,
  openWithSave,
  savedState,
  showDistrict,
  withCash,
} from './fixtures';

const OUT = '../../reports/part-11';
const DAY = 60_000;

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

function richCompany(name: string, seed: number): GameState {
  return milestonesSeen(withCash(newGame({ seed, companyName: name }), 100_000_000_000_000n));
}

/** Tenders open anywhere in Turkey: this company has every province open, so it can bid on any. */
function nationalCompany(name: string, seed: number): GameState {
  let state = richCompany(name, seed);
  for (const p of PROVINCES) {
    if (!hasProvince(state, p.id)) state = grantProvince(state, p.size, p.id);
  }
  return { ...state, inbox: [] };
}

async function token(page: Page): Promise<string> {
  return (await page.evaluate(() => localStorage.getItem('tycoon.token'))) ?? '';
}

test.use({ reducedMotion: 'reduce' });

test('Finans shows the statements of a mid-game company', async ({ page }, info) => {
  await openWithSave(page, midGameState(), undefined, '#/sirketim/finans');
  await page.getByTestId('income-statement').waitFor();
  await expect(page.getByTestId('cash-flow')).toContainText('İşletme faaliyetleri');
  await expect(page.getByTestId('project-profits').getByRole('row')).toHaveCount(3);
  // The balance sheet's equity is the company's net worth; closing cash is the cash.
  await page.getByRole('radio', { name: 'Tümü' }).click();
  await expect(async () => {
    const state = await savedState(page);
    await expect(page.getByTestId('balance-equity')).toHaveText(
      formatTL(balanceSheet(state).equity),
      { timeout: 200 },
    );
    await expect(page.getByTestId('cash-closing')).toHaveText(formatTL(state.cash), {
      timeout: 200,
    });
  }).toPass();
  await page.getByRole('radio', { name: 'Bu ay' }).click();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-finans-${size(info.project.name)}.png` });
  await page.getByTestId('project-profits').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-finans-projeler-${size(info.project.name)}.png` });
});

test('Borsa: buying past 51 % takes control and sets the dividend payout', async ({
  page,
}, info) => {
  test.setTimeout(150_000);
  // Each project takes control of its own company (the market is shared by the whole run).
  const symbol = info.project.name === 'desktop' ? 'KYCAM' : 'YSLTK';
  await openWithSave(page, richCompany('Borsa Yapı A.Ş.', 31), undefined, '#/piyasa/borsa');
  const ticket = page.getByTestId('stock-ticket');
  // 3 million shares (5 % of the company) per order; prices settle back to fair value between
  // orders, as a few quiet market ticks would.
  const lot = STOCKS[symbol].shares / 20n;
  let control = false;
  for (let i = 0; i < 14 && !control; i++) {
    await clock({ settleStocks: true });
    await page.reload();
    await page.getByTestId(`stock-${symbol}`).click();
    await ticket.getByRole('textbox').fill(lot.toString());
    await ticket.getByTestId('stock-submit').click();
    const status = ticket.getByRole('status');
    await expect(status).toContainText('hisse alındı');
    control = ((await status.textContent()) ?? '').includes('kontrolü sende');
  }
  expect(control).toBe(true);
  const state = await savedState(page);
  expect(state.shares[symbol].quantity * 10_000n).toBeGreaterThanOrEqual(
    STOCKS[symbol].shares * 5_100n,
  );
  await expect(page.getByTestId('stock-controller')).toContainText('Kontrol sende');
  await expect(page.getByTestId('stock-holders')).toContainText('Sen');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/piyasa-borsa-kontrol-${size(info.project.name)}.png` });
  const payout = page.getByTestId('payout-card');
  await payout.getByRole('slider').fill('100');
  await payout.getByRole('button', { name: 'Kaydet' }).click();
  await expect(payout.getByRole('status')).toHaveText('Temettü oranı güncellendi.');
  await page.reload();
  await page.getByTestId(`stock-${symbol}`).click();
  await expect(page.getByTestId('stock-company')).toContainText('%100');
  await page.getByTestId('payout-card').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/piyasa-borsa-temettu-${size(info.project.name)}.png` });
});

test('İhaleler: the lowest sealed bid wins the contract', async ({ page }, info) => {
  test.setTimeout(120_000);
  await openWithSave(page, nationalCompany('İhale İnşaat A.Ş.', 32), undefined, '#/piyasa/ihale');
  // Move to 30 s after the next tender opens, and wait for the market tick to open it.
  const { nowMs } = await clock({});
  const before = await page.request.get('/api/tenders');
  const known = parseTenderBoard(await before.json()).tenders.map((t) => t.id);
  const id = Math.max(Math.floor(nowMs / TENDERS.intervalMs) + 1, ...known.map((k) => k + 1));
  await clock({ addMs: id * TENDERS.intervalMs + 30_000 - nowMs });
  let open: TenderView | undefined;
  await expect
    .poll(
      async () => {
        const res = await page.request.get('/api/tenders', {
          headers: { authorization: `Bearer ${await token(page)}` },
        });
        open = parseTenderBoard(await res.json()).tenders.find((t) => t.id === id);
        return open?.status;
      },
      { timeout: 30_000 },
    )
    .toBe('open');
  const tender = open!;
  await page.reload();
  const card = page.getByTestId('open-tender');
  await expect(card).toContainText(formatTL(tender.estimate));
  // The lowest accepted bid: the floor, in whole lira.
  const floorLira = (tender.floor + 99n) / 100n;
  await card.getByTestId('bid-amount').fill(floorLira.toString());
  await card.getByTestId('bid-submit').click();
  await expect(card.getByTestId('your-bid')).toBeVisible();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/piyasa-ihale-teklif-${size(info.project.name)}.png` });
  // Close the tender: the next tick awards it.
  await clock({ addMs: TENDERS.biddingMs });
  await expect
    .poll(
      async () => {
        const state = await savedState(page);
        return Object.values(state.contracts).length;
      },
      { timeout: 30_000 },
    )
    .toBe(1);
  await page.reload();
  await expect(page.getByTestId('recent-tenders')).toContainText('Sen');
  await expect(page.getByTestId('contracts')).toContainText(TENDERS_KIND_TEXT[tender.kind]);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/piyasa-ihale-sonuc-${size(info.project.name)}.png` });
  await page.getByRole('button', { name: /Gelen kutusu/ }).click();
  await expect(page.getByRole('complementary', { name: 'Gelen kutusu' })).toContainText(
    'İhaleyi kazandın',
  );
});

const TENDERS_KIND_TEXT = {
  social_housing: 'toplu konut',
  school: 'okul',
  hospital: 'hastane',
  urban_renewal: 'kentsel dönüşüm',
  city_hospital: 'şehir hastanesi',
  stadium: 'stadyum',
  airport_terminal: 'havalimanı terminali',
  metro_station: 'metro istasyonu',
} as const;

test('Arsalar shows rival holdings after plots and the plots they bought', async ({
  page,
}, info) => {
  // Two game months in: rivals have bought some market plots and want others.
  const state = milestonesSeen(advance(newGame({ seed: 33, companyName: 'Arsa Yapı' }), 60 * DAY));
  const bought = Object.values(state.plots).filter((p) => p.owner === 'rival');
  expect(bought.length).toBeGreaterThan(0);
  const wanted = Object.values(state.plots).filter((p) => p.owner === 'market' && p.rival !== null);
  expect(wanted.length).toBeGreaterThan(0);
  // A district with both, when there is one: the list shows one district at a time.
  const both = bought.find((b) => wanted.some((w) => w.districtId === b.districtId));
  await openWithSave(page, state, undefined, '#/arsalar');
  await showDistrict(page, (both ?? bought[0]!).districtId);
  await expect(page.getByTestId('rival-owned').first()).toBeVisible();
  if (both === undefined) await showDistrict(page, wanted[0]!.districtId);
  await expect(page.getByTestId('rival-interest').first()).toBeVisible();
  await page.getByTestId('rival-interest').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/arsalar-rakipler-${size(info.project.name)}.png` });
  await page.getByRole('button', { name: /Gelen kutusu/ }).click();
  await expect(page.getByRole('complementary', { name: 'Gelen kutusu' })).toContainText(
    'senden önce aldı',
  );
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/inbox-rakip-${size(info.project.name)}.png` });
});

test('Zenginler lists players and holdings in TL and USD', async ({ page }, info) => {
  await openWithSave(page, midGameState(), undefined, '#/zenginler');
  const me = page.getByTestId('rich-player');
  await expect(me).toContainText('Boğaz Yapı A.Ş.');
  await expect(me).toContainText('₺');
  await expect(me).toContainText('$');
  await expect(page.getByRole('row', { name: /Lodos Holding/ })).toContainText('Holding');
  await expect(page.getByTestId('my-rank')).toHaveText(
    new RegExp(`^${(await page.getByTestId('rank').textContent())!.slice(1)}\\. sıra`),
  );
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/zenginler-${size(info.project.name)}.png` });
});

test('the weekly challenge is a separate game with its own board', async ({ page }, info) => {
  await openWithSave(page, midGameState(), undefined, '#/zenginler/yarisma');
  const card = page.getByTestId('challenge-card');
  await expect(card).toContainText('₺50 Mn');
  await expect(card).toContainText('Kadıköy');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/zenginler-yarisma-${size(info.project.name)}.png` });
  await card.getByTestId('challenge-join').click();
  const banner = page.getByTestId('challenge-banner');
  await expect(banner).toContainText('Haftalık yarışma');
  await expect(banner).toContainText('Kalan süre');
  await expect(page.getByTestId('cash')).toHaveText('₺50\u00a0Mn');
  await page.locator('[data-testid="city-view"][data-status="ready"]').waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/yarisma-sehrim-${size(info.project.name)}.png` });
  // Only Kadıköy plots; buying one spends challenge cash only.
  await page.goto('/#/arsalar');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/yarisma-arsalar-${size(info.project.name)}.png` });
  await page.goto('/#/piyasa/borsa');
  await expect(page.getByTestId('market-closed')).toBeVisible();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/yarisma-piyasa-kapali-${size(info.project.name)}.png` });
  await page.goto('/#/zenginler/yarisma');
  await expect(page.getByTestId('challenge-board')).toContainText('Boğaz Yapı A.Ş.');
  await expect(page.getByTestId('challenge-card')).toContainText('Şu an yarışmadasın');
  await page.waitForTimeout(150);
  await page.screenshot({
    path: `${OUT}/zenginler-yarisma-katildi-${size(info.project.name)}.png`,
  });
  await banner.getByRole('button', { name: 'Ana oyuna dön' }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.getByTestId('cash')).not.toHaveText('₺50\u00a0Mn');
});
