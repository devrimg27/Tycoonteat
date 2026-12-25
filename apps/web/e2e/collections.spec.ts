/**
 * Part 23 in the browser against the real API: Görevler → Koleksiyon and Başarımlar. Contracts
 * delivered on the server earn landmark cards, luxury goods are bought until a set is full, its
 * reward is claimed, and a title won with an achievement shows on the rich list. Screenshots go to
 * reports/part-23.
 */
import { expect, test } from '@playwright/test';
import { ACHIEVEMENTS, luxuriesOf, luxuryPrice, type LuxuryId } from '@tycoon/economy';
import { newGame, type Contract, type GameState } from '@tycoon/game-core';
import {
  clock,
  milestonesSeen,
  openWithSave,
  savedState,
  serverRichList,
  withCash,
} from './fixtures';

const OUT = '../../reports/part-23';
const DAY = 60_000;

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

const DISTRICTS = [
  ...Array.from({ length: 15 }, () => 'istanbul-kadikoy'),
  ...Array.from({ length: 4 }, () => 'izmir-konak'),
  'ankara-cankaya',
];

/** A rich company whose twenty contracts are done in two days; no crisis interrupts the test. */
function company(name: string): GameState {
  const s = withCash(newGame({ seed: 61, companyName: name }), 100_000_000_000_000n);
  const contracts = Object.fromEntries(
    DISTRICTS.map((districtId, i): [string, Contract] => [
      `c990${10 + i}`,
      {
        id: `c990${10 + i}`,
        tenderId: `t${i}`,
        kind: 'school',
        districtId,
        m2: 1_000,
        shareBp: 10_000,
        bid: 1_200_000_000n,
        cost: 1_000_000_000n,
        startedAtMs: s.nowMs,
        finishAtMs: s.nowMs + 2 * DAY,
        dueAtMs: s.nowMs + 2 * DAY,
        client: null,
        setback: null,
        status: 'running',
      },
    ]),
  );
  return milestonesSeen({
    ...s,
    contracts,
    inbox: [],
    hazards: { ...s.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
    rivalry: { ...s.rivalry, nextPoachAtMs: Number.MAX_SAFE_INTEGER },
  });
}

test.use({ reducedMotion: 'reduce' });

test('Koleksiyon: finished work earns cards, a luxury set is bought and claimed', async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const shot = async (name: string) => {
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/${name}-${size(info.project.name)}.png` });
  };
  await openWithSave(page, company('Albüm Yapı'), undefined, '#/gorevler/koleksiyon');
  await expect(page.getByTestId('collection-bonus')).toBeVisible();
  await expect(page.getByTestId('claim-set-marmara')).toBeDisabled();
  await clock({ addMs: 3 * DAY });
  await page.reload();
  await expect(page.getByTestId('claim-set-marmara')).toBeEnabled();
  await expect(page.getByTestId('set-ege')).toContainText('2/5');
  await shot('koleksiyon');
  await page.getByTestId('claim-set-marmara').click();
  await expect(page.getByTestId('set-marmara')).toContainText('Alındı');
  await page.getByTestId('set-marmara').scrollIntoViewIfNeeded();
  await shot('koleksiyon-simge');
  await page.getByTestId('set-guneydogu-anadolu').scrollIntoViewIfNeeded();
  await shot('koleksiyon-bolgeler');

  const before = await savedState(page);
  for (const id of luxuriesOf('cars')) {
    await page.getByTestId(`buy-${id}`).click();
    await expect(page.getByTestId(`buy-${id}`)).toHaveText('Emin misin?');
    await page.getByTestId(`buy-${id}`).click();
    await expect(page.getByTestId(`luxury-${id}`)).toContainText('Senin');
  }
  await page.getByTestId('claim-set-cars').click();
  await expect(page.getByTestId('collection-total')).toContainText('%2');
  const after = await savedState(page);
  const price = luxuriesOf('cars').reduce((sum: bigint, id: LuxuryId) => sum + luxuryPrice(id), 0n);
  expect(after.ledger.total.luxury).toBe(-price);
  expect(before.ledger.total.luxury).toBeUndefined();
  expect(after.collections.sets).toEqual(['marmara', 'cars']);
  expect(after.cosmetics.owned).toEqual(['frame_atlas', 'frame_collector']);
  await page.getByTestId('set-cars').scrollIntoViewIfNeeded();
  await shot('koleksiyon-luks');
  await page.getByTestId('set-mansions').scrollIntoViewIfNeeded();
  await shot('koleksiyon-luks-alt');
});

test('Başarımlar: tiers are claimed and the title won is worn on the rich list', async ({
  page,
}, info) => {
  test.setTimeout(90_000);
  const shot = async (name: string) => {
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${OUT}/${name}-${size(info.project.name)}.png` });
  };
  await openWithSave(page, company('Dakik Yapı'), undefined, '#/gorevler/basarimlar');
  await clock({ addMs: 3 * DAY });
  await page.reload();
  // Twenty contracts on time: bronze (3) and silver (15).
  expect(ACHIEVEMENTS.punctual.targets[1]).toBe(15);
  const card = page.getByTestId('ach-punctual');
  await expect(card).toContainText('20');
  await shot('basarimlar');
  const claim = page.getByTestId('claim-ach-punctual');
  await claim.click();
  await expect(card).toContainText('Gümüş kademe');
  await claim.click();
  await expect(card).toContainText('Altın kademe');
  await expect(claim).toBeDisabled();
  await page.getByTestId('title-punctual').click();
  await expect(page.locator('.brand-sub')).toContainText('Sözünün Eri');
  await card.scrollIntoViewIfNeeded();
  await shot('basarimlar-unvan');
  await page.getByTestId('ach-holding').scrollIntoViewIfNeeded();
  await shot('basarimlar-alt');
  const list = await serverRichList(page);
  const me = list.you ?? list.entries.find((e) => e.you)!;
  expect(me.title).toBe('title_punctual');
  await page.goto('/#/zenginler');
  await expect(page.getByTestId('rich-player').getByTestId('rich-title')).toHaveText('Sözünün Eri');
  await page.getByTestId('rich-player').scrollIntoViewIfNeeded();
  await shot('zenginler-unvan');
  await page.goto('/#/gorevler');
  await page.getByTestId('looks').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('look-frame_atlas')).toContainText('Koleksiyon ödülü');
  await page.getByTestId('look-title_chairman').scrollIntoViewIfNeeded();
  await shot('gorunum');
});
