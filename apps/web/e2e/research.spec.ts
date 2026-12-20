/**
 * Part 19 in the browser against the real API: an Ar-Ge research started and sped up with gold,
 * then a holding founded, whose star shows on the rich list. A local save brings in no research
 * and no stars, so both are done through the screen. Screenshots go to reports/part-19.
 */
import { expect, test } from '@playwright/test';
import { anchorRealClock, newGame, type GameState } from '@tycoon/game-core';
import {
  clock,
  milestonesSeen,
  openWithSave,
  savedState,
  serverRichList,
  withCash,
} from './fixtures';

const OUT = '../../reports/part-19';

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

function rich(realMs: number, companyName = 'Ar-Ge Yapı'): GameState {
  return milestonesSeen(
    anchorRealClock(withCash(newGame({ seed: 19, companyName }), 5_000_000_000_00n), realMs),
  );
}

test.use({ reducedMotion: 'reduce' });

test('Ar-Ge: start a research, speed it up with gold', async ({ page }, info) => {
  const now = Date.now();
  await openWithSave(page, rich(now), now, '#/sirketim/arge');
  await expect(page.getByTestId('research-tree')).toBeVisible();
  await page.getByTestId('research-start-materials').click();
  await expect(page.getByTestId('research-running')).toContainText('Malzeme bilimi');
  let state = await savedState(page);
  expect(state.research.active?.id).toBe('materials');
  expect(state.ledger.total.research).toBeLessThan(0n);
  await page.getByTestId('research-tree').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-arge-${size(info.project.name)}.png` });
  // Gold never comes in through a local save: the test server grants a gold pack.
  await clock({ grant: { companyName: 'Ar-Ge Yapı', products: ['gold_450'] } });
  await page.reload();
  await page.getByTestId('research-speed-up').click();
  await expect(page.getByTestId('research-level-materials')).toContainText('1');
  await expect(page.getByTestId('research-running')).toHaveCount(0);
  state = await savedState(page);
  expect(state.research.levels.materials).toBe(1);
  await page.getByTestId('research-tree').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-arge-bitti-${size(info.project.name)}.png` });
});

test('Holding: found it after asking once; the star shows on the rich list', async ({
  page,
}, info) => {
  const now = Date.now();
  await openWithSave(
    page,
    rich(now, info.project.name === 'desktop' ? 'Yıldız Yapı' : 'Yıldız İnşaat'),
    now,
    '#/sirketim/arge',
  );
  const card = page.getByTestId('holding-card');
  await expect(card).toBeVisible();
  await card.getByTestId('holding-found').click();
  await expect(card.getByTestId('holding-confirm')).toBeVisible();
  await card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-holding-onay-${size(info.project.name)}.png` });
  await card.getByTestId('holding-confirm-yes').click();
  await expect(page.getByTestId('holding-stars')).toContainText('1/10');
  const state = await savedState(page);
  expect(state.holding.stars).toBe(1);
  expect(Object.keys(state.projects)).toHaveLength(0);
  await card.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-holding-${size(info.project.name)}.png` });
  const list = await serverRichList(page);
  const me = list.you ?? list.entries.find((e) => e.you)!;
  expect(me.stars).toBe(1);
  await page.goto('/#/zenginler');
  const row = page.getByTestId('rich-player');
  await expect(row.getByTestId('rich-stars')).toHaveText('★1');
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/zenginler-yildiz-${size(info.project.name)}.png` });
});
