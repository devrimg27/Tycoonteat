/**
 * Part 22 in the browser against the real API: Projeler → İş masası. A client's order comes in as
 * game time passes, the company accepts it, and a job a setback delayed is rushed back to its due
 * date; own cement and steel plants make building cheaper. Screenshots go to reports/part-22.
 */
import { expect, test } from '@playwright/test';
import { constructionCostIndexBp } from '@tycoon/economy';
import {
  PROVINCES,
  advance,
  allowedDistricts,
  buildFacility,
  buyPlot,
  grantProvince,
  hasProvince,
  newGame,
  ownCostIndexBp,
  type Contract,
  type GameState,
} from '@tycoon/game-core';
import { clock, milestonesSeen, openWithSave, savedState, withCash } from './fixtures';

const OUT = '../../reports/part-22';
const DAY = 60_000;

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A rich national company where no crisis or rival interrupts the test. */
function company(name: string, seed: number): GameState {
  let s = withCash(newGame({ seed, companyName: name }), 100_000_000_000_000n);
  for (const p of PROVINCES) if (!hasProvince(s, p.id)) s = grantProvince(s, p.size, p.id);
  return milestonesSeen({
    ...s,
    inbox: [],
    reputationBp: 8_000,
    investmentTier: 5,
    hazards: { ...s.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
    rivalry: { ...s.rivalry, nextPoachAtMs: Number.MAX_SAFE_INTEGER },
  });
}

test.use({ reducedMotion: 'reduce' });

test('İş masası: orders come in, one is accepted and a delayed job is rushed', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const base = company('Masa Yapı', 51);
  // A villa that meets a setback in two days: it will finish 12 days late.
  const job: Contract = {
    id: 'c99001',
    tenderId: 'order-0',
    kind: 'villa',
    districtId: 'istanbul-kadikoy',
    m2: 450,
    shareBp: 10_000,
    bid: 1_200_000_000n,
    cost: 1_000_000_000n,
    startedAtMs: base.nowMs,
    finishAtMs: base.nowMs + 120 * DAY,
    dueAtMs: base.nowMs + 120 * DAY,
    client: 'Selin Aksoy',
    setback: { atMs: base.nowMs + 2 * DAY, days: 12 },
    status: 'running',
  };
  await openWithSave(
    page,
    { ...base, contracts: { c99001: job } },
    undefined,
    '#/projeler/is-masasi',
  );
  await expect(page.getByTestId('no-orders')).toBeVisible();
  // Game time runs until two clients have come.
  let s = await savedState(page);
  for (let i = 0; i < 2; i++) {
    await clock({ addMs: s.desk.nextOrderAtMs - s.nowMs + 1_000 });
    await page.reload();
    await expect(page.getByTestId(`order-${i + 1}`)).toBeVisible();
    s = await savedState(page);
  }
  const card = page.getByTestId('order-2');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/is-masasi-teklifler-${size(info.project.name)}.png` });
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/is-masasi-kart-${size(info.project.name)}.png` });
  await page.getByTestId('order-1').getByTestId('order-decline').click();
  await expect(page.getByTestId('order-1')).toHaveCount(0);
  await card.getByTestId('order-accept').click();
  await expect(card).toHaveCount(0);
  const jobs = page.getByTestId('contracts');
  await expect(jobs).toContainText('Süren özel işler (2/3)');
  await expect(jobs.getByTestId('contract-delay')).toContainText('12 gün gecikmede');
  await jobs.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/is-masasi-suren-${size(info.project.name)}.png` });
  await jobs.getByTestId('contract-rush').click();
  await expect(jobs.getByTestId('contract-delay')).toHaveCount(0);
  const after = await savedState(page);
  expect(after.contracts['c99001']!.finishAtMs).toBe(job.dueAtMs);
  expect(Object.values(after.contracts).some((c) => c.tenderId === 'order-2')).toBe(true);
  await page.goto('/#/sirketim/yatirimlar');
  const plant = page.getByTestId('facility-cement_plant');
  await expect(plant.getByTestId('supply-cement_plant')).toContainText('Fazlası piyasaya satılır');
  await plant.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/tesis-ipucu-${size(info.project.name)}.png` });
  await page.goto('/#/projeler/is-masasi');
  await page.getByRole('link', { name: 'Projelerim' }).click();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/projeler-sekme-${size(info.project.name)}.png` });
});

test('Yatırımlar: own cement and steel make building cheaper', async ({ page }, info) => {
  test.setTimeout(120_000);
  let s = company('Dikey Holding', 52);
  const plot = Object.values(s.plots).find((p) => p.owner === 'market')!;
  s = buyPlot(s, plot.id);
  // Protests are left out: this test is about what open plants do.
  for (const kind of ['cement_plant', 'steel_mill'] as const) {
    s = buildFacility(s, kind, allowedDistricts(s, kind)[0]!);
  }
  s = {
    ...s,
    facilities: Object.fromEntries(
      Object.values(s.facilities).map((f) => [f.id, { ...f, protest: null }]),
    ),
  };
  s = milestonesSeen({ ...advance(s, 76 * DAY), inbox: [] });
  await openWithSave(page, s, undefined, '#/sirketim/yatirimlar');
  const steel = page.getByTestId('facility-steel_mill');
  await expect(steel.getByTestId('supply-steel_mill')).toHaveText('Demir sana şu an %15 ucuz.');
  for (const kind of ['cement_plant', 'steel_mill']) {
    await page.getByTestId(`facility-${kind}`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/tesis-${kind}-${size(info.project.name)}.png` });
  }
  const saved = await savedState(page);
  expect(ownCostIndexBp(saved)).toBeLessThan(constructionCostIndexBp(saved.market));
  await page.goto('/#/projeler/is-masasi');
  await expect(page.getByTestId('own-material')).toContainText('inşaat maliyetini');
  await page.goto(`/#/projeler/tasarla/${plot.id}`);
  const note = page.getByTestId('own-material');
  await expect(note).toContainText('inşaat maliyetini');
  await note.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/tasarim-malzeme-${size(info.project.name)}.png` });
});
