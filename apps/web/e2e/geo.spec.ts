/**
 * Part 15 in the browser against the real API: a new player picks a start province, the Arsalar
 * map of Turkey zooms into provinces and districts, a closed province is opened with in-game
 * money, and the Mağaza shows the province and region packs. Screenshots go to reports/part-15.
 */
import { expect, test } from '@playwright/test';
import { PROVINCE_UNLOCK, formatTL } from '@tycoon/economy';
import { newGame, type GameState } from '@tycoon/game-core';
import {
  cityState,
  managedState,
  milestonesSeen,
  openWithSave,
  savedState,
  withCash,
} from './fixtures';

const OUT = '../../reports/part-15';

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A company with plenty of cash and enough reputation to open a small province. */
function richCompany(name: string): GameState {
  return milestonesSeen(withCash(newGame({ seed: 150, companyName: name }), 5_000_000_000_00n));
}

test.use({ reducedMotion: 'reduce' });

test('a new player starts in the province they pick', async ({ page }, info) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Şirketini kur' })).toBeVisible();
  await page.getByRole('button', { name: 'Trabzon' }).click();
  await expect(page.getByTestId('start-province')).toContainText('Orta il');
  await page.getByLabel('Şirket adı').fill(`Karadeniz Yapı ${info.project.name}`);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/baslangic-ili-${size(info.project.name)}.png` });
  await page.getByRole('button', { name: 'Başla' }).click();
  await page.getByTestId('cash').waitFor();
  const state = await savedState(page);
  expect(state.provinces).toEqual({ start: 'trabzon', unlocked: ['trabzon'] });
  expect(Object.keys(state.districts).every((id) => id.startsWith('trabzon-'))).toBe(true);
  await page
    .getByRole('navigation', { name: 'Ana menü' })
    .getByRole('link', { name: 'Arsalar' })
    .click();
  await expect(page.getByRole('group', { name: 'Trabzon haritası: ilçe seç' })).toBeVisible();
});

test('the map of Turkey: districts, a closed province opened in game, store packs', async ({
  page,
}, info) => {
  const shot = (name: string) =>
    page.screenshot({ path: `${OUT}/${name}-${size(info.project.name)}.png` });
  await openWithSave(page, richCompany(`Harita Yapı ${info.project.name}`), undefined, '#/arsalar');
  const istanbul = page.getByRole('group', { name: 'İstanbul haritası: ilçe seç' });
  await expect(istanbul).toBeVisible();
  await expect(istanbul.getByRole('button', { name: 'Kadıköy' })).toBeVisible();
  await page.waitForTimeout(150);
  await shot('arsalar-istanbul');
  // Central İstanbul's markers overlap on a phone; the click goes to the Kadıköy marker itself.
  await istanbul.getByRole('button', { name: 'Kadıköy' }).dispatchEvent('click');
  await expect(page.getByText(/^Kadıköy · \d+ arsa$/)).toBeVisible();
  await page.waitForTimeout(150);
  await shot('arsalar-kadikoy');

  // All of Turkey, then a closed province.
  await page.getByTestId('map-country').click();
  const turkey = page.getByRole('group', { name: 'Türkiye haritası: il seç' });
  await turkey.getByRole('button', { name: 'Bayburt' }).click();
  const card = page.getByTestId('province-card');
  await expect(card).toContainText('Küçük il');
  await expect(card.getByTestId('unlock-province')).toContainText(
    formatTL(PROVINCE_UNLOCK.small.floor),
  );
  await page.waitForTimeout(150);
  await shot('turkiye-kapali-il');
  await card.getByTestId('unlock-province').click();
  await expect(card.getByRole('button', { name: 'İlçelere git' })).toBeVisible();
  const opened = await savedState(page);
  expect(opened.provinces.unlocked).toEqual(['istanbul', 'bayburt']);
  expect(opened.inbox.at(-1)).toMatchObject({ kind: 'province_opened', refId: 'bayburt' });
  await card.getByRole('button', { name: 'İlçelere git' }).click();
  await expect(page.getByRole('group', { name: 'Bayburt haritası: ilçe seç' })).toBeVisible();
  await page.waitForTimeout(150);
  await shot('arsalar-bayburt');

  // A large province needs reputation for the in-game route; the store link selects it.
  await page.getByLabel('İl', { exact: true }).selectOption('ankara');
  await expect(page.getByTestId('province-card')).toContainText('itibar gerekir');
  await page.getByTestId('buy-province').click();
  await expect(page).toHaveURL(/#\/magaza\/il\/ankara$/);
  const pack = page.getByTestId('pack-province_large');
  await expect(pack).toHaveClass(/highlight/);
  await expect(pack.getByRole('combobox')).toHaveValue('ankara');
  await expect(page.getByTestId('pack-region_karadeniz')).toContainText('kapalı ili birden açar');
  await pack.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await shot('magaza-iller');

  // The housing market, one province at a time.
  await page
    .getByRole('navigation', { name: 'Ana menü' })
    .getByRole('link', { name: 'Piyasa' })
    .click();
  await page
    .getByRole('navigation', { name: 'Piyasa' })
    .getByRole('link', { name: 'Konut' })
    .click();
  await page.getByRole('combobox', { name: 'İl', exact: true }).selectOption('bayburt');
  await expect(page.getByText('Bayburt Merkez').first()).toBeVisible();
  await page.waitForTimeout(150);
  await shot('piyasa-konut-il');
});

test('Şehrim and Yönetim pick districts of every open province', async ({ page }, info) => {
  test.setTimeout(90_000);
  const shot = (name: string) =>
    page.screenshot({ path: `${OUT}/${name}-${size(info.project.name)}.png` });
  await openWithSave(page, milestonesSeen(cityState(40, 4)), undefined, '#/sehrim');
  await expect(page.getByTestId('city-view')).toHaveAttribute('data-status', 'ready');
  // The shortcut of the district the company builds in carries its plot count.
  await expect(page.getByRole('radio', { name: /Kadıköy/ })).toContainText('40');
  const picker = page.getByRole('combobox', { name: 'İlçe' });
  await expect(picker.locator('optgroup')).toHaveAttribute('label', 'İstanbul');
  await page.waitForTimeout(300);
  await shot('sehrim-ilce-secici');

  await openWithSave(page, managedState(), undefined, '#/sirketim/yonetim');
  const policies = page.locator('article', { has: page.getByTestId('policy-form') });
  await policies.scrollIntoViewIfNeeded();
  await expect(policies.getByRole('combobox', { name: 'İlçe' })).toBeVisible();
  await page.waitForTimeout(150);
  await shot('yonetim-politika-ilce');
});
