/** Screenshots of every screen at 1280x720 and 844x390 for the visual check (reports/part-4). */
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

const OUT = '../../reports/part-4';

test.describe('screenshots', () => {
  test.use({ reducedMotion: 'reduce' });

  test('every screen', async ({ page }, info) => {
    const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
    const state = midGameState();
    await openWithSave(page, state);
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
    await page.getByRole('button', { name: 'Kapat' }).click();

    // Arsalar filtered by a district on the map, then a negotiation with a counter offer.
    await page.goto('/#/arsalar');
    await page
      .getByRole('group', { name: 'İstanbul haritası: ilçe seç' })
      .getByRole('button', { name: 'Beşiktaş' })
      .click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/arsalar-besiktas-${size}.png` });
    const besiktas = Object.values(state.plots).filter(
      (p) => p.districtId === 'besiktas' && p.owner === 'market',
    );
    const market = besiktas.find((p) => p.seller?.negotiator.trait === 'stubborn') ?? besiktas[0]!;
    await page
      .getByTestId(`plot-${market.id}`)
      .getByRole('button', { name: 'Pazarlık et' })
      .click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/pazarlik-${size}.png` });
    await page.getByRole('slider', { name: 'Teklif tutarı' }).fill('9000');
    await page.getByRole('button', { name: 'Teklif ver' }).click();
    await page.getByRole('button', { name: 'Kat karşılığı sor' }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/pazarlik-karsi-teklif-${size}.png` });
    await page.getByRole('button', { name: 'İstenen fiyata al' }).click();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/pazarlik-anlasma-${size}.png` });
  });
});
