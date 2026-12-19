/**
 * Part 7: the isometric city view. Taps on the real canvas open the card of the lot under the
 * pointer (checked against the pure scene model), the camera pans, districts switch.
 */
import { expect, test } from '@playwright/test';
import { lotInfo } from '../src/city/info';
import { currentView, openCity, tapLot } from './city-helpers';
import { cityState } from './fixtures';

test('tapping a finished building, a site and an empty lot opens their cards', async ({ page }) => {
  const state = cityState(40, 4);
  await openCity(page, state);
  const card = page.getByTestId('lot-card');

  const building = await tapLot(page, state, (l) => l.stage === 'finished' && !l.crane);
  const info = lotInfo(state, building);
  await expect(card.getByRole('heading')).toHaveText(info.title);
  await expect(card.getByTestId('lot-stage')).toHaveText('Tamamlandı');
  await expect(card).toContainText(`${info.floors} kat`);
  await expect(card).toContainText(`${info.units[0]!.count} Boşta`);

  const site = await tapLot(page, state, (l) => l.crane && l.stage === 'frame');
  await expect(card.getByRole('heading')).toHaveText(lotInfo(state, site).title);
  await expect(card.getByTestId('lot-stage')).toContainText(
    /^İnşaat sürüyor · (Kaba inşaat|İnce işler)$/,
  );
  await expect(card.getByRole('progressbar', { name: 'İlerleme' })).toBeVisible();

  const empty = await tapLot(page, state, (l) => l.stage === 'empty');
  await expect(card.getByRole('heading')).toHaveText(lotInfo(state, empty).title);
  await expect(card.getByTestId('lot-stage')).toHaveText('Boş arsa');
  await card.getByRole('link', { name: 'Proje tasarla' }).click();
  await expect(page).toHaveURL(new RegExp(`#/projeler/tasarla/${empty.plotId}$`));

  await page.goBack();
  await expect(page.getByTestId('city-view')).toHaveAttribute('data-status', 'ready');
  await tapLot(page, state, (l) => l.plotId === building.plotId);
  await card.getByRole('link', { name: 'Projeye git' }).click();
  await expect(page).toHaveURL(new RegExp(`#/projeler/${building.projectId}$`));
});

test('dragging pans the camera without opening a card; the card closes', async ({ page }) => {
  const state = cityState(40, 4);
  await openCity(page, state);
  const before = await currentView(page);
  const box = (await page.getByTestId('city-view').locator('canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 120, box.y + box.height / 2 - 40, { steps: 8 });
  await page.mouse.up();
  const after = await currentView(page);
  expect(after.x).toBeCloseTo(before.x - 120, 0);
  expect(after.y).toBeCloseTo(before.y - 40, 0);
  await expect(page.getByTestId('lot-card')).toHaveCount(0);

  await page.getByRole('button', { name: 'Yakınlaştır' }).click();
  expect((await currentView(page)).scale).toBeCloseTo(after.scale * 1.4, 5);
  await page.getByRole('button', { name: 'Tümünü göster' }).click();
  expect((await currentView(page)).scale).toBeLessThan(after.scale);

  await tapLot(page, state, (l) => l.stage === 'finished');
  await expect(page.getByTestId('lot-card')).toBeVisible();
  await page.getByRole('button', { name: 'Kartı kapat' }).click();
  await expect(page.getByTestId('lot-card')).toHaveCount(0);
});

test('districts switch; a district without plots says so', async ({ page }) => {
  const state = cityState(12);
  await openCity(page, state);
  const tabs = page.getByRole('radiogroup', { name: 'İlçeler' });
  await expect(tabs.getByRole('radio', { name: /Kadıköy/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByRole('img', { name: 'Kadıköy izometrik görünüm' })).toBeVisible();
  // The accessible list mirrors the canvas.
  await expect(page.getByRole('list', { name: 'Arsaların' }).getByRole('button')).toHaveCount(12);
  // Districts without plots are in the list of every open district.
  await page.getByRole('combobox', { name: 'İlçe' }).selectOption({ label: 'Üsküdar' });
  await expect(tabs.getByRole('radio', { name: /Üsküdar/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(page.getByText('Bu ilçede henüz arsan yok.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Üsküdar izometrik görünüm' })).toBeVisible();
  await page.getByRole('link', { name: 'Arsalara git' }).first().click();
  await expect(page).toHaveURL(/#\/arsalar$/);
});
