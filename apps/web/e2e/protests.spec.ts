/**
 * Part 16 in the browser against the real API: location rules, a village protest and the ban.
 * A company picks a rural district for a quarry, answers a protest at its site, and a company
 * caught cheating sees its ban in Yatırımlar and İhaleler. Screenshots go to reports/part-16.
 */
import { expect, test } from '@playwright/test';
import {
  advance,
  buildFacility,
  newGame,
  noSanctions,
  type Facility,
  type GameState,
} from '@tycoon/game-core';
import { milestonesSeen, openWithSave, savedState, withCash } from './fixtures';

const OUT = '../../reports/part-16';
const DAY = 60_000;

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A rich company with every tier open. */
function holding(): GameState {
  const s = withCash(newGame({ seed: 16, companyName: 'Enerji Holding' }), 50_000_000_000_00n);
  return milestonesSeen({ ...s, investmentTier: 5, reputationBp: 7_000 });
}

/** The holding's quarry in Şile meets villagers who stop the work. */
function protested(): GameState {
  const base = holding();
  for (let rngState = 1; ; rngState++) {
    const built = buildFacility({ ...base, rngState }, 'quarry', 'istanbul-sile');
    const f = Object.values(built.facilities).at(-1) as Facility;
    if (f.protest !== null) return milestonesSeen(advance(built, f.protest.atMs - built.nowMs));
  }
}

/** A company caught cheating: fined, its quarry sealed, banned for 30 days. */
function banned(): GameState {
  const s = holding();
  return {
    ...s,
    sanctions: {
      ...noSanctions(),
      offences: 1,
      banUntilMs: s.nowMs + 30 * DAY,
      lastFine: 4_400_000_000n,
    },
  };
}

test.use({ reducedMotion: 'reduce' });

test('Yatırımlar: a quarry goes where the rule allows', async ({ page }, info) => {
  await openWithSave(page, holding(), undefined, '#/sirketim/yatirimlar');
  const card = page.getByTestId('facility-quarry');
  await card.scrollIntoViewIfNeeded();
  await expect(card).toContainText('km² başına 200 kişiden seyrek ilçelerde.');
  await card.getByTestId('site-quarry').selectOption('istanbul-sile');
  await expect(card.getByTestId('risk-quarry')).toHaveText('Protesto riski: %32 (köylüler)');
  await expect(page.getByTestId('facility-thermal_plant')).toContainText(
    'Açık illerinde uygun ilçe yok',
  );
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/yatirimlar-yer-${size(info.project.name)}.png` });
  await card.getByRole('button', { name: 'Yatırım yap' }).click();
  await expect(page.getByTestId('your-facilities')).toContainText('Taş ocağı · Şile');
  const state = await savedState(page);
  expect(Object.values(state.facilities)[0]!.districtId).toBe('istanbul-sile');
});

test('Yatırımlar: villagers protest and the company goes to court', async ({ page }, info) => {
  await openWithSave(page, protested(), undefined, '#/sirketim/yatirimlar');
  const card = page.getByTestId('protests');
  await expect(card).toContainText('köylüler Taş ocağı şantiyesini protesto ediyor');
  await expect(page.getByTestId('your-facilities')).toContainText('protesto nedeniyle durdu');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/yatirimlar-protesto-${size(info.project.name)}.png` });
  await card.getByTestId('answer-legal').click();
  await expect(card).toContainText('dava sürüyor, karar 30 gün sonra');
  const state = await savedState(page);
  expect(Object.values(state.facilities)[0]!.protest!.stage).toBe('court');
  expect(state.ledger.total.protests).toBeLessThan(0n);
});

test('A banned company: Yatırımlar and İhaleler', async ({ page }, info) => {
  await openWithSave(page, banned(), undefined, '#/sirketim/yatirimlar');
  const ban = page.getByTestId('ban');
  await expect(ban).toContainText('30 gün kaldı');
  await expect(page.getByTestId('facility-quarry').getByRole('button')).toBeDisabled();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/yatirimlar-yasak-${size(info.project.name)}.png` });
  await ban.getByTestId('ban-compensate').click();
  await expect(ban).toContainText('Bu yasakta kullanıldı');
  await expect(ban).toContainText('20 gün kaldı');
  const state = await savedState(page);
  expect(state.sanctions.compensationUsed).toBe(true);

  await page.goto('/#/piyasa/ihale');
  await expect(page.getByTestId('tenders-ban')).toContainText('kamu ihalesine giremezsin');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/piyasa-ihale-yasak-${size(info.project.name)}.png` });
});
