/**
 * Part 13 in the browser against the real API: Şirketim → Yatırımlar. A company that runs a park
 * buys the tier 2 licence and starts a private school; the server keeps both. Screenshots go to
 * reports/part-13.
 */
import { expect, test } from '@playwright/test';
import { formatTL, tierLicenceFee } from '@tycoon/economy';
import { advance, buildFacility, newGame, type GameState } from '@tycoon/game-core';
import { milestonesSeen, openWithSave, savedState, withCash } from './fixtures';

const OUT = '../../reports/part-13';
const DAY = 60_000;

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

/** A rich company whose first park has opened. */
function parkOwner(): GameState {
  let s = withCash(newGame({ seed: 77, companyName: 'Yatırım Holding' }), 50_000_000_000_00n);
  s = buildFacility({ ...s, reputationBp: 6_000 }, 'park', 'istanbul-kadikoy');
  s = advance(s, 21 * DAY);
  return milestonesSeen(s);
}

test.use({ reducedMotion: 'reduce' });

test('Yatırımlar: opens tier 2 and starts a private school', async ({ page }, info) => {
  await openWithSave(page, parkOwner(), undefined, '#/sirketim/yatirimlar');
  const next = page.getByTestId('next-tier');
  await expect(next).toContainText('Kademe 2 lisansı');
  await expect(page.getByTestId('your-facilities')).toContainText(/Şehir parkı · Kadıköy · aylık/);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/yatirimlar-${size(info.project.name)}.png` });

  await next.getByRole('button', { name: /Lisansı al/ }).click();
  await expect(page.getByTestId('tier-2')).toContainText('Açık');
  await expect(next).toContainText('Kademe 3 lisansı');
  await page.getByTestId('facility-private_school').getByRole('button').click();
  await expect(page.getByTestId('your-facilities')).toContainText(
    /Özel okul · .+ · açılışa 35 gün/,
  );

  const state = await savedState(page);
  expect(state.investmentTier).toBe(2);
  expect(state.ledger.total.licences).toBe(-tierLicenceFee(2));
  expect(Object.values(state.facilities).map((f) => f.kind)).toContain('private_school');
  await expect(page.getByTestId('facility-private_school')).toContainText('1 adet');
  await expect(next.getByRole('button')).toContainText(formatTL(tierLicenceFee(3)));

  await page.getByTestId('tier-2').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/yatirimlar-kademeler-${size(info.project.name)}.png` });
  await page.getByTestId('tier-5').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/yatirimlar-savunma-${size(info.project.name)}.png` });
});
