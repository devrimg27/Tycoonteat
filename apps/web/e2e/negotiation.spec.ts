/** Plot negotiation end to end: offers, counter offers, buying, refusal and floor-for-land. */
import { expect, test, type Page } from '@playwright/test';
import { applyBp, formatTL, titleDeedFee } from '@tycoon/economy';
import { makeOffer, newGame, type GameState, type Plot } from '@tycoon/game-core';
import { milestonesSeen, openWithSave, showDistrict } from './fixtures';

/** A fresh company with enough cash for any plot. */
function freshGame(): GameState {
  const s = newGame({ seed: 2026, companyName: 'Pazarlık A.Ş.' });
  return milestonesSeen({ ...s, cash: s.cash * 30n });
}

function plotWith(state: GameState, trait: 'stubborn' | 'hasty' | 'suspicious'): Plot {
  return Object.values(state.plots).find(
    (p) => p.owner === 'market' && p.seller?.negotiator.trait === trait,
  )!;
}

/** Offer at the slider's share of the current ask, rounded down to ₺1.000 (as the UI does). */
function sliderOffer(ask: bigint, bp: number): bigint {
  const raw = applyBp(ask, bp);
  return raw - (raw % 100_000n);
}

async function openDeal(page: Page, state: GameState, plot: Plot): Promise<void> {
  await openWithSave(page, state, undefined, '#/arsalar');
  await showDistrict(page, plot.districtId);
  await page.getByTestId(`plot-${plot.id}`).getByRole('button', { name: 'Pazarlık et' }).click();
  await expect(page.getByTestId('owner-line')).toBeVisible();
}

test('buy a plot after two counter offers', async ({ page }) => {
  const s0 = freshGame();
  const plot = plotWith(s0, 'stubborn');
  // The same offers through game-core give the expected counters and final price.
  const ask0 = plot.seller!.negotiator.currentAsk;
  const s1 = makeOffer(s0, plot.id, sliderOffer(ask0, 9_000));
  const ask1 = s1.plots[plot.id]!.seller!.negotiator.currentAsk;
  const s2 = makeOffer(s1, plot.id, sliderOffer(ask1, 9_000));
  const ask2 = s2.plots[plot.id]!.seller!.negotiator.currentAsk;
  expect(s1.plots[plot.id]!.seller!.lastOutcome?.kind).toBe('counter');
  expect(s2.plots[plot.id]!.seller!.lastOutcome?.kind).toBe('counter');

  await openDeal(page, s0, plot);
  await expect(page.getByTestId('deal-ask')).toHaveText(formatTL(ask0));
  await page.getByRole('slider', { name: 'Teklif tutarı' }).fill('9000');
  await page.getByRole('button', { name: 'Teklif ver' }).click();
  await expect(page.getByTestId('deal-ask')).toHaveText(formatTL(ask1));
  await expect(page.getByTestId('owner-line')).toContainText(formatTL(ask1));
  await page.getByRole('button', { name: 'Teklif ver' }).click();
  await expect(page.getByTestId('deal-ask')).toHaveText(formatTL(ask2));
  await expect(page.getByTestId('owner-line')).toContainText(formatTL(ask2));
  await page.getByRole('button', { name: 'İstenen fiyata al' }).click();

  await expect(page.getByTestId('deal-closed')).toContainText('Arsa senin!');
  await expect(page.getByTestId('deal-price')).toHaveText(`Anlaşılan fiyat: ${formatTL(ask2)}`);
  const total = ask2 + titleDeedFee(ask2).buyer;
  await expect(page.getByTestId('cash')).toHaveText(formatTL(s0.cash - total));
  await page.getByRole('button', { name: 'Arsalara dön' }).click();
  await expect(page.getByTestId(`plot-${plot.id}`)).toContainText('Senin');
  await page.getByRole('button', { name: /Gelen kutusu/ }).click();
  await expect(
    page.getByRole('complementary', { name: 'Gelen kutusu' }).locator('li').first(),
  ).toContainText('artık senin');
});

test('lowball offers use up patience and the owner refuses to talk for 3 days', async ({
  page,
}) => {
  const s0 = freshGame();
  const plot = plotWith(s0, 'suspicious');
  await openDeal(page, s0, plot);
  await page.getByRole('slider', { name: 'Teklif tutarı' }).fill('5000');
  const offer = page.getByRole('button', { name: 'Teklif ver' });
  const deal = page.locator('.deal');
  while (await offer.isEnabled()) {
    await offer.click();
    // Wait for the owner's answer before reading the button again.
    await expect(deal).toHaveAttribute('aria-busy', 'false');
  }
  await expect(page.getByTestId('owner-line')).not.toHaveText('');
  await expect(page.getByRole('button', { name: 'İstenen fiyata al' })).toBeDisabled();
  await page.getByRole('button', { name: '← Arsalara dön' }).click();
  await expect(
    page.getByTestId(`plot-${plot.id}`).getByRole('button', { name: /Görüşmüyor \(3 gün\)/ }),
  ).toBeDisabled();
});

test('floor-for-land: the owner names a share and the plot changes hands without cash', async ({
  page,
}) => {
  const s0 = freshGame();
  const plot = plotWith(s0, 'hasty');
  await openDeal(page, s0, plot);
  await page.getByRole('button', { name: 'Kat karşılığı sor' }).click();
  await expect(page.getByTestId('owner-line')).toContainText('%');
  await page.getByRole('button', { name: /Kat karşılığı anlaş/ }).click();
  await expect(page.getByTestId('deal-price')).toContainText('Kat karşılığı anlaşma');
  await expect(page.getByTestId('cash')).toHaveText(formatTL(s0.cash));
});

test('short of cash: the deal says so next to the buttons and does not send the offer', async ({
  page,
}) => {
  const rich = freshGame();
  const plot = plotWith(rich, 'stubborn');
  const ask = plot.seller!.negotiator.currentAsk;
  // Cash for 80 % of the ask: the ask is out of reach, a lower offer is not.
  const cash = applyBp(ask, 8_000) + titleDeedFee(applyBp(ask, 8_000)).buyer;
  await openDeal(page, { ...rich, cash }, plot);
  await expect(page.getByRole('button', { name: 'İstenen fiyata al' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Teklif ver' })).toBeDisabled();
  const short = page.getByTestId('deal-short');
  await expect(short).toContainText('Nakit yetmiyor');
  await expect(short).toContainText(formatTL(cash));
  await page.getByRole('slider', { name: 'Teklif tutarı' }).fill('7500');
  await expect(page.getByRole('button', { name: 'Teklif ver' })).toBeEnabled();
  // The ask is still out of reach, so the note stays for it.
  await expect(short).toContainText(formatTL(ask + titleDeedFee(ask).buyer));
});
