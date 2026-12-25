/**
 * Part 25 in the browser against the real API: every country card tells its price level, strength
 * and weakness; a branch has local owners, rivals and prices, big investments only in the regions
 * known for them, and earthquake insurance under its general name. Screenshots go to
 * reports/part-25.
 */
import { expect, test, type Page } from '@playwright/test';
import { ABROAD_COUNTRIES, ABROAD_PEOPLE, COUNTRY_UNLOCK, LOCAL_RIVALS } from '@tycoon/economy';
import { newGame, type GameState } from '@tycoon/game-core';
import { milestonesSeen, openWithSave, withCash } from './fixtures';

const OUT = '../../reports/part-25';

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A company with the cash and the name to go abroad; no crisis interrupts the test. */
function company(name: string): GameState {
  const s = withCash(newGame({ seed: 25, companyName: name }), COUNTRY_UNLOCK.floor * 8n);
  return milestonesSeen({
    ...s,
    reputationBp: 8_500,
    inbox: [],
    hazards: { ...s.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
    rivalry: { ...s.rivalry, nextPoachAtMs: Number.MAX_SAFE_INTEGER },
  });
}

/** Opens a country from home, sends it money and goes there. */
async function goTo(page: Page, country: string): Promise<void> {
  await page.getByTestId(`pick-${country}`).click();
  await page.getByTestId('open-country').click();
  await page.getByTestId('country-confirm-yes').click();
  await expect(page.getByTestId('go-country')).toBeVisible();
  await page.getByLabel('Alan ülke').selectOption(country);
  await page.getByTestId('transfer-amount').fill('500000000');
  await page.getByTestId('transfer-send').click();
  await expect(page.getByTestId('transfer').getByRole('status')).toBeVisible();
  await page.getByTestId('go-country').click();
  await expect(page.getByTestId('country-banner')).toBeVisible();
}

test.use({ reducedMotion: 'reduce' });

test('every country card tells what makes it differ', async ({ page }, info) => {
  test.setTimeout(90_000);
  await openWithSave(page, company('Fark Yapı'), undefined, '#/dunya');
  await page.getByTestId('pick-tr').click();
  await expect(page.getByTestId('country-character')).toHaveCount(0);
  for (const country of ABROAD_COUNTRIES) {
    await page.getByTestId(`pick-${country}`).click();
    const card = page.getByTestId('country-character');
    await expect(
      page.getByTestId(`country-${country}`).locator('.map-province').first(),
    ).toBeVisible();
    await expect(card.getByTestId('country-strength')).toContainText(/\d/);
    await expect(card.getByTestId('country-weakness')).toContainText(/\d/);
    await expect(card).toContainText(LOCAL_RIVALS[country][0]!.name);
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/ulke-${country}-${size(info.project.name)}.png` });
  }
});

test('a branch has local owners, rivals, prices and rules', async ({ page }, info) => {
  test.setTimeout(120_000);
  const shot = async (name: string) => {
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}/${name}-${size(info.project.name)}.png` });
  };
  await openWithSave(page, company('Japon Yapı'), undefined, '#/dunya');
  await goTo(page, 'jp');
  await page.goto('/#/arsalar');
  await expect(page.locator('.plot-card-head').first()).toBeVisible();
  const text = await page.locator('main').innerText();
  expect(ABROAD_PEOPLE.jp.last.some((name) => text.includes(name))).toBe(true);
  await page.locator('.plot-card-head').first().scrollIntoViewIfNeeded();
  await shot('jp-arsalar');
  await page.goto('/#/sirketim/yatirimlar');
  await expect(page.getByTestId('facility-park')).toBeVisible();
  await shot('jp-yatirimlar');
  const defence = page.getByTestId('facility-defence_plant');
  await expect(defence).toContainText('Savunma işleri yalnızca Türkiye’de yapılır.');
  await defence.scrollIntoViewIfNeeded();
  await shot('jp-savunma');
  await page.getByTestId('facility-solar_farm').scrollIntoViewIfNeeded();
  await shot('jp-gunes');
  await page.goto('/#/sirketim/sigorta');
  const dask = page.getByTestId('dask-card');
  await expect(dask).toContainText('Deprem sigortası');
  await expect(page.locator('main')).not.toContainText('SGK');
  await dask.scrollIntoViewIfNeeded();
  await shot('jp-risk');
  await page.goto('/#/zenginler/rakipler');
  for (const rival of LOCAL_RIVALS.jp) await expect(page.locator('main')).toContainText(rival.name);
  await shot('jp-rakipler');
  await page.goto('/#/sirketim');
  const bank = page.getByTestId('bank');
  await expect(bank.getByTestId('loan-rate')).toBeVisible();
  await bank.scrollIntoViewIfNeeded();
  await shot('jp-banka');
});
