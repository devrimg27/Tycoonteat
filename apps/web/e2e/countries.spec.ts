/**
 * Part 24 in the browser against the real API: the Dünya screen opens a country with in-game
 * money, sends its empty cash box money at the live rate, and the branch is played in its own
 * currency on its own map. Screenshots go to reports/part-24.
 */
import { expect, test, type Page } from '@playwright/test';
import { ABROAD_COUNTRIES, COUNTRY_UNLOCK, tl } from '@tycoon/economy';
import { newGame, type GameState } from '@tycoon/game-core';
import { milestonesSeen, openWithSave, savedState, serverRichList, withCash } from './fixtures';

const OUT = '../../reports/part-24';

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A company with the cash and the name to go abroad; no crisis interrupts the test. */
function company(name: string): GameState {
  const s = withCash(newGame({ seed: 24, companyName: name }), COUNTRY_UNLOCK.floor * 6n);
  return milestonesSeen({
    ...s,
    reputationBp: 8_500,
    inbox: [],
    hazards: { ...s.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
    rivalry: { ...s.rivalry, nextPoachAtMs: Number.MAX_SAFE_INTEGER },
  });
}

async function open(page: Page, country: string): Promise<void> {
  await page.getByTestId(`pick-${country}`).click();
  await page.getByTestId('open-country').click();
  await page.getByTestId('country-confirm-yes').click();
  await expect(page.getByTestId('go-country')).toBeVisible();
}

test.use({ reducedMotion: 'reduce' });

test('Dünya: a country is opened, funded and played in its own money', async ({ page }, info) => {
  test.setTimeout(120_000);
  const shot = async (name: string) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${name}-${size(info.project.name)}.png` });
  };
  await openWithSave(page, company('Dünya Yapı'), undefined, '#/arsalar');
  await expect(page.getByTestId('open-world')).toBeVisible();
  await shot('arsalar-dunya-dugmesi');
  await page.getByTestId('open-world').click();
  await expect(page.getByTestId('country-us')).toBeVisible();
  await expect(page.locator('.country-map .map-province').first()).toBeVisible();
  await shot('dunya');
  await page.getByTestId('open-country').scrollIntoViewIfNeeded();
  await shot('dunya-ac');
  await page.getByTestId('open-country').click();
  await page.getByTestId('country-confirm-yes').scrollIntoViewIfNeeded();
  await shot('dunya-onay');
  await page.getByTestId('country-confirm-yes').click();
  await expect(page.getByTestId('go-country')).toBeVisible();
  await open(page, 'gb');

  // Money crosses at the rate of the moment, less the bank's share.
  const before = await savedState(page);
  await page.getByLabel('Alan ülke').selectOption('us');
  await page.getByTestId('transfer-amount').fill('400000000');
  await expect(page.getByTestId('transfer-received')).toContainText('$');
  await page.getByTestId('transfer-send').scrollIntoViewIfNeeded();
  await shot('para-gonder');
  await page.getByTestId('transfer-send').click();
  await expect(page.getByTestId('transfer')).toContainText('ABD kasasına $');
  const after = await savedState(page);
  expect(before.cash - after.cash).toBe(tl(400_000_000));
  expect(Number(after.abroad.us!.worth) / Number(tl(388_000_000))).toBeCloseTo(1, 2);
  const list = await serverRichList(page);
  const me = list.you ?? list.entries.find((e) => e.you)!;
  expect(me.netWorth).toBeGreaterThan(after.cash + tl(380_000_000));

  await page.getByTestId('pick-us').click();
  await page.getByTestId('go-country').click();
  await expect(page.getByTestId('country-banner')).toContainText('ABD');
  await expect(page.getByTestId('cash')).toContainText('$');
  await shot('dunya-abd');

  await page.goto('/#/arsalar');
  await page.getByRole('group', { name: /haritası: ilçe seç/ }).waitFor();
  await shot('abd-ilce');
  await page.getByTestId('map-country').click();
  await page.locator('[data-province="us-texas"]').click();
  await expect(page.getByTestId('province-card').first()).toContainText('Teksas');
  await shot('abd-harita');
  // A second state opens with the branch's own dollars.
  await page.getByLabel('İl', { exact: true }).selectOption('us-wyoming');
  await page.getByTestId('province-card').first().scrollIntoViewIfNeeded();
  await shot('abd-kapali-eyalet');

  for (const [name, hash] of [
    ['abd-sehrim', '#/sehrim'],
    ['abd-projeler', '#/projeler'],
    ['abd-piyasa', '#/piyasa'],
    ['abd-sirket', '#/sirketim'],
    ['abd-finans', '#/sirketim/finans'],
    ['abd-yatirim', '#/sirketim/yatirimlar'],
    ['abd-gorevler', '#/gorevler'],
    ['abd-magaza', '#/magaza'],
  ] as const) {
    await page.goto(`/${hash}`);
    await page.waitForTimeout(name === 'abd-sehrim' ? 2_500 : 200);
    await shot(name);
  }
  await page.goto('/#/dunya');
  await page.getByTestId('pick-jp').click();
  await page.getByTestId('buy-country').click();
  await expect(page.getByLabel('Açılacak ülke')).toHaveValue('jp');
  await page.getByTestId('pack-country').scrollIntoViewIfNeeded();
  await shot('magaza-ulke');

  await page.getByRole('button', { name: 'Türkiye’ye dön' }).click();
  await expect(page.getByTestId('country-banner')).toHaveCount(0);
  await expect(page.getByTestId('cash')).toContainText('₺');
  await page.goto('/#/sirketim');
  await expect(page.getByText('Yurt dışı şubeler')).toBeVisible();
  await shot('sirketim-subeler');
});

test('Dünya: every country shows its map', async ({ page }, info) => {
  test.setTimeout(90_000);
  await openWithSave(page, company('Harita Yapı'), undefined, '#/dunya');
  for (const country of ABROAD_COUNTRIES) {
    await page.getByTestId(`pick-${country}`).click();
    const card = page.getByTestId(`country-${country}`);
    await expect(card.locator('.map-province').first()).toBeVisible();
    await expect(card.locator('.map-province.start')).toHaveCount(1);
    await page.waitForTimeout(150);
    await card.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/ulke-${country}-${size(info.project.name)}.png` });
  }
});
