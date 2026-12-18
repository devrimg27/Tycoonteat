/**
 * Part 5 end to end: design a project on an owned plot, check the live preview against
 * packages/economy (through game-core's previewProject), start it, let game time pass while the
 * game is closed, and check the finished building, the closed presales and the final cash.
 */
import { expect, test } from '@playwright/test';
import { formatTL } from '@tycoon/economy';
import {
  advance,
  buyPlot,
  newGame,
  previewProject,
  startProject,
  type StartProjectInput,
} from '@tycoon/game-core';
import { defaultDesign } from '../src/game/projects';
import { closeMilestones, milestonesSeen, openWithSave, rewindSave } from './fixtures';

const DAYS = 600;

test('design → preview → build → presales close → cash matches the simulation', async ({
  page,
}) => {
  test.setTimeout(60_000);
  let state = newGame({ seed: 11, companyName: 'Test Yapı' });
  state = milestonesSeen({ ...state, cash: state.cash * 20n });
  const plot = Object.values(state.plots)
    .filter((p) => p.districtId === 'kadikoy')
    .sort((a, b) => b.spec.areaM2 - a.spec.areaM2)[0]!;
  state = buyPlot(state, plot.id);
  const design = defaultDesign(state, state.plots[plot.id]!);
  // In the UI: three 2+1 flats fewer, three 1+1 flats more.
  const input: StartProjectInput = {
    ...design,
    mix: { ...design.mix, '2+1': design.mix['2+1'] - 3, '1+1': 3 },
    targetBuyer: 'investor',
    quality: 'premium',
    subcontractor: 'premium',
    amenities: ['security'],
    saleMode: 'presale',
  };
  const expected = previewProject(state, input);

  await openWithSave(page, state, Date.now(), `#/projeler/tasarla/${plot.id}`);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '2+1 çıkar' }).click();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '1+1 ekle' }).click();
  await page.getByRole('radio', { name: 'Yatırımcı' }).click();
  await page
    .getByRole('radiogroup', { name: 'Kalite' })
    .getByRole('radio', { name: 'Premium' })
    .click();
  await page
    .getByRole('radiogroup', { name: 'Taşeron' })
    .getByRole('radio', { name: 'Premium' })
    .click();
  await page.getByRole('button', { name: 'Güvenlik' }).click();
  await page.getByRole('radio', { name: 'Ön satış' }).click();

  const preview = page.getByTestId('preview');
  await expect(preview.getByTestId('preview-cost')).toContainText(formatTL(expected.cost));
  await expect(preview.getByTestId('preview-duration')).toContainText(
    `${expected.durationDays} gün`,
  );
  await expect(preview.getByTestId('preview-net')).toContainText(formatTL(expected.netRevenue));
  await expect(preview.getByTestId('preview-profit')).toContainText(formatTL(expected.profit));
  await expect(preview.getByTestId('preview-after-tax')).toContainText(
    formatTL(expected.profitAfterTax),
  );

  await page.getByRole('button', { name: 'İnşaata başla' }).click();
  await expect(page).toHaveURL(/#\/projeler\/pr\d+$/);
  await closeMilestones(page, 'İlk projen başladı!');
  await expect(page.getByTestId('phase-foundation')).toHaveClass(/active/);
  const units = page.locator('tbody tr');
  await expect(units).toHaveCount(expected.units);
  await expect(units.filter({ hasText: 'Satışta' })).toHaveCount(expected.saleUnits);

  // The game is closed for DAYS game days; reopening advances the state analytically.
  await rewindSave(page, DAYS * state.msPerGameDay, page.url().slice(page.url().indexOf('#')));
  await closeMilestones(page, 'İlk binan tamamlandı!');
  await expect(page.getByText('Tamamlandı').first()).toBeVisible();
  for (const phase of ['foundation', 'structure', 'finishing', 'landscaping']) {
    await expect(page.getByTestId(`phase-${phase}`)).toHaveClass(/done/);
  }
  await expect(units.filter({ hasText: 'Satıldı' })).toHaveCount(expected.saleUnits);

  // The same project simulated in node ends with the same cash: everything has settled.
  const simulated = advance(startProject(state, input), DAYS * state.msPerGameDay);
  await expect(page.getByTestId('cash')).toContainText(formatTL(simulated.cash));
  expect(simulated.cash - state.cash).toBeGreaterThan(0n);
});
