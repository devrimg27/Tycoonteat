/**
 * Part 28 in the browser: the owner's panel (its own program on this computer) beside a player's
 * game, both against the real API. The owner looks a player up, helps them, renames and closes the
 * account; announces, gives everybody a gift and puts the game under maintenance; the player sees
 * each of it. Screenshots go to reports/part-28.
 */
import { expect, test, type Browser, type Page, type TestInfo } from '@playwright/test';
import { newGame } from '@tycoon/game-core';
import { clock, milestonesSeen, openWithSave } from './fixtures';

const OUT = '../../reports/part-28';
const PANEL = 'http://127.0.0.1:3102/';
const PASSWORD = 'e2e-panel-password';

test.use({ reducedMotion: 'reduce' });

async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
  await page.waitForTimeout(250);
  // Nothing may stick out sideways.
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${OUT}/${name}-${size}.png` });
}

async function openPanel(browser: Browser, info: TestInfo): Promise<Page> {
  const viewport = info.project.use.viewport ?? null;
  const context = await browser.newContext({ viewport, reducedMotion: 'reduce', locale: 'tr-TR' });
  const page = await context.newPage();
  await page.goto(PANEL);
  await page.getByLabel(/Adın/).fill('Patron');
  await page.getByLabel(/Şifre/).fill(PASSWORD);
  return page;
}

const signIn = async (panel: Page) => {
  await panel.getByRole('button', { name: 'Giriş yap' }).click();
  await panel.getByRole('heading', { name: 'Genel durum' }).waitFor();
};

/** Presses a form's button and says yes. */
async function send(panel: Page, form: string, button: string, before?: () => Promise<void>) {
  const f = panel.getByRole('form', { name: form });
  await f.getByRole('button', { name: button, exact: true }).click();
  await before?.();
  await f.getByRole('button', { name: 'Evet, yap' }).click();
}

const field = (panel: Page, form: string, label: string | RegExp) =>
  panel.getByRole('form', { name: form }).getByLabel(label);

async function newPlayer(page: Page, info: TestInfo, name: string): Promise<string> {
  const companyName = `${name} ${info.project.name === 'desktop' ? 'A' : 'B'}`;
  await openWithSave(page, milestonesSeen(newGame({ seed: 28, companyName })));
  return companyName;
}

async function find(panel: Page, companyName: string): Promise<void> {
  await panel.getByRole('button', { name: 'Oyuncular' }).click();
  await panel.getByLabel('Şirket adı ya da e-posta').fill(companyName.toLowerCase());
  await panel.getByRole('button', { name: 'Ara', exact: true }).click();
  await panel.getByRole('button', { name: companyName }).click();
  await panel.getByRole('heading', { name: companyName }).waitFor();
}

test.describe('Yönetim paneli', () => {
  test.afterEach(async () => {
    await clock({ offsetMs: 0 });
  });

  test('looks after one player', async ({ page, browser }, info) => {
    const companyName = await newPlayer(page, info, 'Ege Yapı');
    const panel = await openPanel(browser, info);
    await shot(panel, info, 'panel-giris');
    await signIn(panel);
    await shot(panel, info, 'panel-genel');
    await panel.getByRole('button', { name: 'Oyuncular' }).click();
    await panel.getByLabel('Şirket adı ya da e-posta').fill('EGE YAPI');
    await panel.getByRole('button', { name: 'Ara', exact: true }).click();
    await panel.getByRole('button', { name: companyName }).waitFor();
    await shot(panel, info, 'panel-oyuncular');
    await find(panel, companyName);
    await shot(panel, info, 'panel-oyuncu');

    await field(panel, 'Destek ver', 'Altın').fill('50');
    await field(panel, 'Destek ver', /Oyun parası/).fill('250000');
    await field(panel, 'Destek ver', 'Sebep').fill('Satın aldığı altın gelmemişti');
    await send(panel, 'Destek ver', 'Ver', async () => {
      await panel
        .getByRole('form', { name: 'Destek ver' })
        .evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot(panel, info, 'panel-destek-onay');
    });
    const card = page.getByTestId('gift-card');
    await expect(card).toContainText('50 altın');
    await expect(card).toContainText('₺250.000');
    await shot(page, info, 'oyun-destek');
    await card.getByRole('button').click();
    await expect(card).toHaveCount(0);

    await field(panel, 'Şirket adını değiştir', 'Yeni ad').fill('Kordon Yapı');
    await field(panel, 'Şirket adını değiştir', 'Sebep').fill('Uygunsuz ad');
    await send(panel, 'Şirket adını değiştir', 'Değiştir');
    await expect(page.locator('.topbar')).toContainText('Kordon Yapı', { timeout: 15_000 });

    await field(panel, 'Hesabı kapat', 'Süre').selectOption('3');
    await field(panel, 'Hesabı kapat', /Sebep/).fill('Hile programı kullanmak');
    await send(panel, 'Hesabı kapat', 'Kapat');
    const closed = page.getByRole('alertdialog');
    await expect(closed).toContainText('Hile programı kullanmak', { timeout: 15_000 });
    await shot(page, info, 'oyun-hesap-kapali');
    await expect(panel.getByText(/^Hesap kapalı/)).toBeVisible();
    await panel
      .getByRole('heading', { name: 'Satın aldıkları' })
      .evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot(panel, info, 'panel-oyuncu-kayit');
    await field(panel, 'Hesabı aç', 'Sebep').fill('Yanlışlıkla kapatıldı');
    await send(panel, 'Hesabı aç', 'Aç');
    await expect(closed).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId('cash')).toBeVisible();
    await panel.context().close();
  });

  test('speaks to everybody', async ({ page, browser }, info) => {
    await newPlayer(page, info, 'Ankara Yapı');
    const panel = await openPanel(browser, info);
    await signIn(panel);
    await panel.getByRole('button', { name: 'Duyuru, bakım, hediye' }).click();
    await shot(panel, info, 'panel-duyuru');

    await field(panel, 'Duyuru yap', 'Metin').fill("22.00'de 15 dakikalık bakım var");
    await send(panel, 'Duyuru yap', 'Duyur');
    await expect(page.getByTestId('ticker')).toContainText('15 dakikalık bakım');
    await shot(page, info, 'oyun-duyuru');

    await field(panel, 'Herkese hediye', /Hediyenin adı/).fill('29 Ekim hediyesi');
    await field(panel, 'Herkese hediye', 'Altın').fill('29');
    await field(panel, 'Herkese hediye', /Oyun parası/).fill('1');
    await send(panel, 'Herkese hediye', 'Hediyeyi başlat', async () => {
      await panel
        .getByRole('form', { name: 'Herkese hediye' })
        .getByRole('button', { name: 'Evet, yap' })
        .evaluate((el) => el.scrollIntoView({ block: 'end' }));
      await shot(panel, info, 'panel-hediye-onay');
    });
    const card = page.getByTestId('gift-card');
    await expect(card).toContainText('29 altın', { timeout: 15_000 });
    await shot(page, info, 'oyun-hediye');
    await card.getByRole('button').click();
    await expect(card).toHaveCount(0);
    await panel
      .getByRole('heading', { name: 'Hediyeler' })
      .evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot(panel, info, 'panel-hediyeler');
    // Other tests' players get no gift and no announcement.
    for (let left = 2; left > 0; left--) {
      const stop = panel.getByRole('form', { name: 'Bitir' });
      await expect(stop).toHaveCount(left);
      await stop.first().getByRole('button', { name: 'Bitir' }).click();
      await stop.first().getByRole('button', { name: 'Evet, yap' }).click();
    }
    await expect(panel.getByRole('form', { name: 'Bitir' })).toHaveCount(0);
    await expect(page.locator('.ticker-announcement')).toHaveCount(0);

    await send(panel, 'Bakım modu', 'Bakıma al');
    const maintenance = page.getByRole('alertdialog', { name: 'Bakımdayız' });
    await expect(maintenance).toBeVisible({ timeout: 15_000 });
    await shot(page, info, 'oyun-bakim');
    await panel.getByRole('button', { name: 'Genel durum' }).click();
    await expect(panel.getByText(/bakımda; kimse oynayamıyor/)).toBeVisible();
    await shot(panel, info, 'panel-genel-bakim');
    await panel.getByRole('button', { name: 'Duyuru, bakım, hediye' }).click();
    await send(panel, 'Oyun bakımda', 'Oyunu aç');
    await expect(maintenance).toHaveCount(0, { timeout: 15_000 });

    await panel.getByRole('button', { name: 'Satışlar' }).click();
    await panel.getByRole('heading', { name: 'Satışlar' }).waitFor();
    await shot(panel, info, 'panel-satislar');
    await panel.getByRole('button', { name: 'İşlem kaydı' }).click();
    await panel
      .getByText(/Herkese hediye verdi/)
      .first()
      .waitFor();
    await shot(panel, info, 'panel-kayit');
    await panel.context().close();
  });
});
