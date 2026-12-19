/**
 * Part 12: coming back to the game. The app goes to the background (page hidden), time passes on
 * the server, and on coming back the game is fetched and the "sen yokken" card is on screen in
 * under 2 seconds. In the browser the same bridge events come from page visibility.
 */
import { expect, test, type Page } from '@playwright/test';
import { clock, midGameState, openWithSave } from './fixtures';

const DAY_MS = 60_000;

async function setVisible(page: Page, visible: boolean): Promise<void> {
  await page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => (v ? 'visible' : 'hidden'),
    });
    document.dispatchEvent(new Event('visibilitychange'));
  }, visible);
}

test('the "sen yokken" summary is on screen within 2 seconds of coming back', async ({ page }) => {
  await openWithSave(page, midGameState());
  await expect(page.getByTestId('cash')).toBeVisible();
  const day = Number(await page.getByTestId('day').textContent());

  await setVisible(page, false);
  await clock({ addMs: 30 * DAY_MS });
  const started = Date.now();
  await setVisible(page, true);
  const card = page.getByTestId('away-card');
  await expect(card).toBeVisible({ timeout: 2_000 });
  expect(Date.now() - started).toBeLessThan(2_000);

  await expect(page.getByTestId('away-days')).toHaveText('30 oyun günü geçti');
  await expect(page.getByTestId('day')).toHaveText(String(day + 30));
  await expect(page.getByTestId('away-cash')).toHaveText(/₺/);
  await expect(page.getByTestId('away-worth')).toHaveText(/₺/);
  await page.getByRole('button', { name: 'Devam et' }).click();
  await expect(card).toHaveCount(0);
});

test('a short look away with nothing new shows no card', async ({ page }) => {
  await openWithSave(page, midGameState());
  await expect(page.getByTestId('cash')).toBeVisible();
  await setVisible(page, false);
  await setVisible(page, true);
  await page.waitForTimeout(800);
  await expect(page.getByTestId('away-card')).toHaveCount(0);
});
