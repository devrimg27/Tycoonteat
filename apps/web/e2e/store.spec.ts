/**
 * Part 14 in the browser against the real API: the Mağaza, the gold chip, the gold speed-up on a
 * site and the crown on the rich list. The e2e server has no Google Play, so the products are
 * granted through its test hook (as the server does after a verified purchase); the browser shows
 * the store prices with the buttons off. Screenshots go to reports/part-14.
 */
import { expect, test } from '@playwright/test';
import { buyPlot, newGame, startProject, type GameState } from '@tycoon/game-core';
import { clock, milestonesSeen, openWithSave, savedState, withCash } from './fixtures';

const OUT = '../../reports/part-14';

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A company with one site under construction. */
function siteOwner(name: string): GameState {
  let s = withCash(newGame({ seed: 140, companyName: name }), 9_000_000_000_00n);
  const plot = Object.values(s.plots).find(
    (p) => p.owner === 'market' && p.districtId === 'istanbul-esenyurt',
  )!;
  s = buyPlot(s, plot.id);
  s = startProject(s, {
    plotId: plot.id,
    mix: { '1+1': 2, '2+1': 2, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  return milestonesSeen(s);
}

test.use({ reducedMotion: 'reduce' });

test('Mağaza: boosts, gold, ads and the crown', async ({ page }, info) => {
  const name = `Altın Yapı ${info.project.name}`;
  await openWithSave(page, siteOwner(name), undefined, '#/magaza');
  // Gold and boosts never come in with a local save; they come from (verified) purchases.
  await expect(page.getByTestId('gold')).toHaveText('0');
  await clock({
    grant: { companyName: name, products: ['starter_pack', 'boost_sales_perm', 'gold_450'] },
  });
  await page.reload();
  await expect(page.getByTestId('store-gold')).toContainText('600 Altın');
  await expect(page.getByTestId('gold')).toHaveText('600');
  await expect(page.getByTestId('store-off')).toContainText('yalnızca mobil uygulamada');
  const active = page.getByTestId('active-boosts');
  await expect(active).toContainText('Patron');
  await expect(active).toContainText('Kalıcı');
  await expect(page.getByTestId('boost-sales')).toContainText('Sahipsin');
  await expect(page.getByTestId('buy-boost_patron_15')).toContainText('₺14,99');
  await expect(page.getByTestId('buy-boost_patron_perm')).toContainText('₺999,99');
  await expect(page.getByTestId('buy-starter_pack')).toBeDisabled();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/magaza-${size(info.project.name)}.png` });
  await page.getByTestId('ads').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/magaza-reklam-altin-${size(info.project.name)}.png` });

  // The gold chip opens the store from anywhere; gold pulls a site closer.
  await page.goto('/#/projeler');
  await page.getByTestId('gold-chip').click();
  await expect(page).toHaveURL(/#\/magaza$/);
  const before = await savedState(page);
  const project = Object.values(before.projects)[0]!;
  await page.goto(`/#/projeler/${project.id}`);
  const box = page.getByTestId('gold-speed-up');
  await box.getByRole('button', { name: '7', exact: true }).click();
  await expect(box.getByTestId('gold-speed-up-button')).toHaveText('7 gün öne çek · 7 altın');
  await box.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/altinla-hizlandir-${size(info.project.name)}.png` });
  await box.getByTestId('gold-speed-up-button').click();
  await expect(page.getByTestId('gold')).toHaveText('593');
  const after = await savedState(page);
  expect(after.projects[project.id]!.finishAtMs).toBeLessThan(project.finishAtMs);

  // A boosted company wears the crown on the rich list.
  await page.goto('/#/zenginler');
  const me = page.locator('tr', { hasText: name });
  await expect(me.getByRole('img', { name: 'Güçlendirme kullanıyor' })).toBeVisible();
  await me.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/zenginler-tac-${size(info.project.name)}.png` });
});
