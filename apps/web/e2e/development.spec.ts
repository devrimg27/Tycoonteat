/**
 * Part 17 in the browser against the real API: district development and player-set rents. A
 * company from Ağrı has built luxury flats, a park and two neighbourhood projects in Ağrı Merkez;
 * Arsalar shows the district's level, population and luxury demand, and it pays for a third
 * project. In Projeler it lets its flats at a chosen rent. Screenshots go to reports/part-17.
 */
import { expect, test } from '@playwright/test';
import {
  advance,
  buildFacility,
  buyPlot,
  newGame,
  startImprovement,
  startProject,
  type GameState,
} from '@tycoon/game-core';
import { milestonesSeen, openWithSave, savedState, showDistrict, withCash } from './fixtures';

const OUT = '../../reports/part-17';
const DAY = 60_000;
const MERKEZ = 'agri-merkez';

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A company from Ağrı that has developed Ağrı Merkez for a while. */
function agri(): GameState {
  let s = withCash(
    newGame({ seed: 17, companyName: 'Ağrı Yapı', provinceId: 'agri' }),
    20_000_000_000_00n,
  );
  const plot = Object.values(s.plots)
    .filter((p) => p.districtId === MERKEZ && p.owner === 'market')
    .sort((a, b) => b.spec.areaM2 * b.spec.emsalBp - a.spec.areaM2 * a.spec.emsalBp)[0]!;
  s = buyPlot(s, plot.id);
  s = startProject(s, {
    plotId: plot.id,
    mix: { '1+1': 1, '2+1': 2, '3+1': 1, luxury: 2 },
    quality: 'luxury',
    subcontractor: 'premium',
    amenities: ['security', 'gym'],
    targetBuyer: 'upscale',
    saleMode: 'hold',
  });
  s = buildFacility(s, 'park', MERKEZ);
  s = startImprovement(s, MERKEZ, 'streets');
  s = startImprovement(s, MERKEZ, 'square');
  const project = Object.values(s.projects)[0]!;
  // Past the building's finish, then half a game year for the population to grow.
  s = advance(s, Math.max(project.finishAtMs - s.nowMs, 60 * DAY) + 180 * DAY);
  return milestonesSeen(s);
}

test.use({ reducedMotion: 'reduce' });

test('Arsalar: Ağrı Merkez develops', async ({ page }, info) => {
  await openWithSave(page, agri(), undefined, '#/arsalar');
  await showDistrict(page, MERKEZ);
  const card = page.getByTestId('development');
  await expect(card).toContainText('İlçe gelişimi · Ağrı Merkez');
  await expect(card.getByTestId('dev-level')).toHaveText('Seviye 2/5');
  await expect(card.getByTestId('dev-population')).toContainText('hedef');
  await expect(card.getByTestId('improvement-streets')).toContainText('Tamamlandı');
  await card.getByTestId('improvement-culture').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/arsalar-gelisim-${size(info.project.name)}.png` });
  await card.getByTestId('improve-culture').click();
  await expect(card.getByTestId('improvement-culture')).toContainText('Yapılıyor');
  const state = await savedState(page);
  expect(state.districts[MERKEZ]!.dev.some((d) => d.ref === 'i:culture')).toBe(true);
  expect(state.ledger.total.development).toBeLessThan(0n);
});

test('Projeler: flats let at a chosen rent', async ({ page }, info) => {
  const s = agri();
  const project = Object.values(s.projects)[0]!;
  await openWithSave(page, s, undefined, `#/projeler/${project.id}`);
  const level = page.getByTestId('rent-level');
  await level.selectOption('2000');
  await expect(page.getByTestId('rent-preview')).toContainText('doluluk %');
  await page.getByRole('button', { name: 'Boştakileri kirala' }).click();
  await expect(page.getByTestId('rent-update')).toHaveText('Kiraları güncelle (6)');
  await expect(page.getByTestId(`unit-${project.unitIds[0]!}`)).toContainText('kiracı aranıyor');
  await page.getByTestId('rent-update').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/projeler-kira-${size(info.project.name)}.png` });
  const state = await savedState(page);
  const lease = state.units[project.unitIds[0]!]!.lease!;
  expect(lease.premiumBp).toBe(2_000);
  expect(lease.askedRent).toBeGreaterThan(lease.monthlyRent);
});
