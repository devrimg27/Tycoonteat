/**
 * Part 20 in the browser against the real API: the Risk ve sigorta tab with the property cycle,
 * DASK bought on a finished building and şantiye all-risk on a site, then time passes on the
 * server until the first crisis strikes without warning. A local save brings in no insurance and
 * cannot put crises off (the server rolls them afresh). Screenshots go to reports/part-20.
 */
import { expect, test } from '@playwright/test';
import {
  advance,
  anchorRealClock,
  buyPlot,
  newGame,
  startProject,
  type GameState,
  type StartProjectInput,
} from '@tycoon/game-core';
import { milestonesSeen, openWithSave, rewindSave, savedState, withCash } from './fixtures';

const OUT = '../../reports/part-20';

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

function design(plotId: string, units: number): StartProjectInput {
  return {
    plotId,
    mix: { '1+1': units, '2+1': 0, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'standard',
    amenities: [],
    targetBuyer: 'family',
    saleMode: 'hold',
  };
}

/** A company with one finished building in İstanbul and a second site under construction. */
function company(realMs: number, companyName: string): GameState {
  let s = withCash(newGame({ seed: 20, companyName }), 5_000_000_000_00n);
  s = { ...s, hazards: { ...s.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER } };
  const plots = Object.values(s.plots).filter((p) => p.owner === 'market' && p.spec.areaM2 > 800);
  s = startProject(buyPlot(s, plots[0]!.id), design(plots[0]!.id, 6));
  const first = Object.values(s.projects)[0]!;
  s = advance(s, first.finishAtMs - s.nowMs);
  s = startProject(buyPlot(s, plots[1]!.id), design(plots[1]!.id, 4));
  return milestonesSeen(anchorRealClock(s, realMs));
}

test.use({ reducedMotion: 'reduce' });

test('Risk ve sigorta: DASK and all-risk bought, then a crisis strikes unannounced', async ({
  page,
}, info) => {
  const now = Date.now();
  const name = info.project.name === 'desktop' ? 'Sağlam Yapı' : 'Sağlam İnşaat';
  await openWithSave(page, company(now, name), now, '#/sirketim/sigorta');
  await expect(page.getByTestId('cycle-card')).toBeVisible();
  await expect(page.getByTestId('crisis-none')).toBeVisible();
  let state = await savedState(page);
  // The server rolled the crises afresh: the first one is 90-200 game days away.
  const days = (state.hazards.nextCrisisAtMs - state.nowMs) / state.msPerGameDay;
  expect(days).toBeGreaterThan(0);
  expect(days).toBeLessThanOrEqual(200);
  expect(state.insurance.dask).toEqual({});
  await page.screenshot({ path: `${OUT}/sirketim-sigorta-${size(info.project.name)}.png` });

  const building = Object.values(state.buildings)[0]!;
  await page.getByTestId(`dask-buy-${building.id}`).click();
  await expect(page.getByTestId(`dask-left-${building.id}`)).toContainText('360 gün');
  const site = Object.values(state.projects).find((p) => p.status === 'under_construction')!;
  await page.getByTestId(`site-buy-${site.id}`).click();
  await expect(page.getByTestId(`site-${site.id}`)).toContainText('Sigortalı');
  state = await savedState(page);
  expect(state.insurance.dask[building.id]).toBeDefined();
  expect(state.insurance.site[site.id]).toBeDefined();
  expect(state.ledger.total.insurance).toBeLessThan(0n);
  await page.getByTestId('dask-card').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-sigortali-${size(info.project.name)}.png` });

  // The project page offers all-risk too; this site is insured already.
  await page.goto(`/#/projeler/${site.id}`);
  await expect(page.getByTestId('site-insured')).toBeVisible();
  await page.getByTestId('site-insured').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/proje-santiye-sigortasi-${size(info.project.name)}.png` });

  // Time passes on the server until the first crisis has struck.
  const waitMs = state.hazards.nextCrisisAtMs - state.nowMs + state.msPerGameDay;
  await rewindSave(page, waitMs, '#/sirketim/sigorta');
  await expect(page.getByTestId('cycle-card')).toBeVisible();
  state = await savedState(page);
  const struck = state.inbox.filter((m) => m.kind === 'crisis' || m.kind === 'quake');
  expect(struck.length).toBeGreaterThan(0);
  if (struck[0]!.kind === 'quake') {
    await expect(page.getByTestId('quake-row').first()).toBeVisible();
  } else {
    await expect(page.getByTestId('crisis-none')).toHaveCount(0);
  }
  await page.getByTestId('crisis-card').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-kriz-${size(info.project.name)}.png` });
});

test('Project designer: the SGK premium inside the cost', async ({ page }, info) => {
  const now = Date.now();
  const name = info.project.name === 'desktop' ? 'Güvenli Yapı' : 'Güvenli İnşaat';
  const base = company(now, name);
  const plot = Object.values(base.plots).find((p) => p.owner === 'market' && p.spec.areaM2 > 800)!;
  const state = buyPlot(base, plot.id);
  await openWithSave(page, state, now, `#/projeler/tasarla/${plot.id}`);
  const sgk = page.getByTestId('preview-sgk');
  await expect(sgk).toContainText('SGK');
  await sgk.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/proje-tasarim-sgk-${size(info.project.name)}.png` });
});
