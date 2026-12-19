/**
 * Part 18 in the browser against the real API: daily and weekly tasks, the weekend event, the
 * season track, looks bought for gold and worn on the rich list, and the Sezon Kartı in the store.
 * The company's tasks are today's (the server ties the game clock to the real clock), with some
 * progress made. Screenshots go to reports/part-18.
 */
import { expect, test } from '@playwright/test';
import {
  addSeasonXp,
  anchorRealClock,
  countStat,
  newGame,
  type GameState,
} from '@tycoon/game-core';
import { claimableTasks } from '../src/game/seasons';
import {
  clock,
  milestonesSeen,
  openWithSave,
  savedState,
  serverRichList,
  withCash,
} from './fixtures';

const OUT = '../../reports/part-18';

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A company whose first daily and weekly tasks are reached, 12 tiers up. */
function busy(realMs: number): GameState {
  let s = anchorRealClock(
    withCash(newGame({ seed: 18, companyName: 'Sezon Yapı' }), 5_000_000_000_00n),
    realMs,
  );
  const [daily] = s.tasks.daily;
  const [weekly, second] = s.tasks.weekly;
  s = countStat(s, daily!.stat, daily!.target);
  s = countStat(s, weekly!.stat, weekly!.target);
  // Half way through the second weekly task.
  s = countStat(s, second!.stat, Math.floor(second!.target / 2));
  s = addSeasonXp(s, 12 * 150 + 60);
  return milestonesSeen(s);
}

test.use({ reducedMotion: 'reduce' });

test('Görevler: claim tasks, see the event and the season track', async ({ page }, info) => {
  const now = Date.now();
  const start = busy(now);
  const ready = claimableTasks(start);
  await openWithSave(page, start, now, '#/gorevler');
  await expect(page.getByRole('heading', { name: 'Görevler ve Sezon' })).toBeVisible();
  await expect(page.getByTestId('tasks-ready')).toHaveText(String(ready));
  await expect(page.getByTestId('event-card')).toBeVisible();
  await expect(page.getByTestId('season-tier')).toHaveText('Seviye 12 / 30');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/gorevler-${size(info.project.name)}.png` });
  await page.getByTestId('claim-daily-0').click();
  await expect(page.getByTestId('task-daily-0')).toContainText('Alındı');
  await expect(page.getByTestId('tasks-ready')).toHaveText(String(ready - 1));
  const state = await savedState(page);
  expect(state.tasks.daily[0]!.claimed).toBe(true);
  expect(state.season.xp).toBe(12 * 150 + 60 + state.tasks.daily[0]!.xp);
  expect(state.ledger.total.season_reward).toBeGreaterThan(0n);
  await page.getByTestId('season-track').scrollIntoViewIfNeeded();
  await page.getByTestId('tier-13').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/gorevler-sezon-${size(info.project.name)}.png` });
});

test('Görünüm: a frame and a title bought for gold show on the rich list', async ({
  page,
}, info) => {
  const now = Date.now();
  await openWithSave(page, busy(now), now, '#/gorevler');
  // Paid gold never comes in through a local save: the test server grants a gold pack.
  await clock({ grant: { companyName: 'Sezon Yapı', products: ['gold_450'] } });
  await page.reload();
  await page.getByTestId('buy-look-frame_silver').click();
  await page.getByTestId('wear-frame_silver').click();
  await expect(page.getByTestId('brand-avatar')).toHaveClass(/frame-frame_silver/);
  await page.getByTestId('buy-look-title_builder').click();
  await page.getByTestId('wear-title_builder').click();
  await expect(page.locator('.brand-sub')).toContainText('Usta Müteahhit');
  await page.getByTestId('looks').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/gorevler-gorunum-${size(info.project.name)}.png` });
  const list = await serverRichList(page);
  const me = list.you ?? list.entries.find((e) => e.you)!;
  expect(me).toMatchObject({ frame: 'frame_silver', title: 'title_builder' });
  await page.goto('/#/zenginler');
  const row = page.getByTestId('rich-player');
  await expect(row.getByTestId('rich-title')).toHaveText('Usta Müteahhit');
  await expect(row.getByTestId('rich-frame')).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/zenginler-cerceve-${size(info.project.name)}.png` });
});

test('Mağaza: the Sezon Kartı is on sale', async ({ page }, info) => {
  const now = Date.now();
  await openWithSave(page, busy(now), now, '#/magaza');
  const pass = page.getByTestId('season-pass');
  await expect(pass).toContainText('Sezon Kartı');
  await expect(page.getByTestId('buy-season_pass')).toContainText('59,99');
  await pass.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/magaza-sezon-karti-${size(info.project.name)}.png` });
});
