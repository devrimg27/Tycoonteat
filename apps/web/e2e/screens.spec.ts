/** Screenshots of every screen at 1280x720 and 844x390 for the visual check (reports/part-3). */
import { test } from '@playwright/test';
import { midGameState, openWithSave } from './fixtures';

const SCREENS = [
  ['sehrim', '#/sehrim'],
  ['arsalar', '#/arsalar'],
  ['projeler', '#/projeler'],
  ['piyasa', '#/piyasa'],
  ['sirketim', '#/sirketim'],
  ['zenginler', '#/zenginler'],
] as const;

const OUT = '../../reports/part-3';

test.describe('screenshots', () => {
  test.use({ reducedMotion: 'reduce' });

  test('every screen', async ({ page }, info) => {
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    await openWithSave(page, midGameState());
    for (const [name, hash] of SCREENS) {
      await page.goto(`/${hash}`);
      await page.getByTestId('cash').waitFor();
      await page.waitForTimeout(150);
      await page.screenshot({ path: `${OUT}/${name}-${size}.png` });
    }
    await page.goto('/#/sehrim');
    await page.getByRole('button', { name: /Gelen kutusu/ }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/inbox-${size}.png` });
  });
});
