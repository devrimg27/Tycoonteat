/**
 * Part 5 end to end: design a project on an owned plot, check the live preview against
 * packages/economy (through game-core's previewProject), start it, let game time pass while the
 * game is closed, and check the finished building, the closed presales and the final cash.
 */
import { expect, test } from '@playwright/test';
import { formatTL } from '@tycoon/economy';
import {
  advance,
  anchorRealClock,
  buyPlot,
  newGame,
  previewProject,
  setMarket,
  startProject,
  type StartProjectInput,
} from '@tycoon/game-core';
import { defaultDesign } from '../src/game/projects';
import { closeMilestones, milestonesSeen, openWithSave, rewindSave, savedState } from './fixtures';

const DAYS = 600;

test('design → preview → build → presales close → cash matches the simulation', async ({
  page,
}) => {
  test.setTimeout(60_000);
  let state = newGame({ seed: 11, companyName: 'Test Yapı' });
  state = milestonesSeen({ ...state, cash: state.cash * 20n });
  const plot = Object.values(state.plots)
    .filter((p) => p.districtId === 'istanbul-kadikoy')
    .sort((a, b) => b.spec.areaM2 - a.spec.areaM2)[0]!;
  state = buyPlot(state, plot.id);
  // The save is tied to the real clock as the server ties it, so a weekend event running today
  // (cheaper construction at a building fair) is in the expectations too.
  const savedAt = Date.now();
  state = anchorRealClock(state, savedAt);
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
  // Construction costs follow the shared rebar and cement prices: the expectations use the
  // server's market, read again until it matches the screen (the server ticks every 10 s).
  const onMarket = async () => setMarket(state, (await savedState(page)).market);

  await openWithSave(page, state, savedAt, `#/projeler/tasarla/${plot.id}`);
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
  const text = (id: string) => preview.getByTestId(id).textContent();
  let expected = previewProject(state, input);
  await expect(async () => {
    expected = previewProject(await onMarket(), input);
    expect(await text('preview-cost')).toContain(formatTL(expected.cost));
    expect(await text('preview-duration')).toContain(`${expected.durationDays} gün`);
    expect(await text('preview-net')).toContain(formatTL(expected.netRevenue));
    expect(await text('preview-profit')).toContain(formatTL(expected.profit));
    expect(await text('preview-after-tax')).toContain(formatTL(expected.profitAfterTax));
  }).toPass();

  const before = await onMarket();
  await page.getByRole('button', { name: 'İnşaata başla' }).click();
  await expect(page).toHaveURL(/#\/projeler\/pr\d+$/);
  const after = await onMarket();
  // The project was priced on the market of one of the two reads around its start.
  const started = (await savedState(page)).projects;
  const cost = Object.values(started)[0]!.cost;
  const priced = [before, after].find(
    (s) => Object.values(startProject(s, input).projects)[0]!.cost === cost,
  )!;
  expect(priced).toBeDefined();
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
  const simulated = advance(startProject(priced, input), DAYS * state.msPerGameDay);
  await expect(page.getByTestId('cash')).toContainText(formatTL(simulated.cash));
  expect(simulated.cash - state.cash).toBeGreaterThan(0n);
});
