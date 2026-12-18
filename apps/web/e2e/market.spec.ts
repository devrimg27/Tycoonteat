/**
 * Part 10 end to end: the shared market.
 * 1. Buy dollars on Piyasa: the server fills at its price, cash drops by exactly the fill, the
 *    position appears and the live price moves up.
 * 2. A large euro order by one player shows up as news in another player's ticker over the live
 *    WebSocket feed, without a reload.
 */
import { expect, test } from '@playwright/test';
import { newGame } from '@tycoon/game-core';
import { milestonesSeen, openWithSave, savedState } from './fixtures';

/** "₺1.234.567,89" or "₺1.234.567" → kuruş. */
function kurus(text: string): bigint {
  const match = /₺([0-9.]+)(?:,([0-9]{2}))?/.exec(text);
  if (match === null) throw new Error(`no amount in "${text}"`);
  return BigInt(match[1]!.replaceAll('.', '')) * 100n + BigInt(match[2] ?? '0');
}

test('buy dollars: cash drops by the fill and the price moves', async ({ page }) => {
  const company = { ...newGame({ seed: 5, companyName: 'Döviz Yapı' }), cash: 100_000_000_000n };
  await openWithSave(page, milestonesSeen(company), undefined, '#/piyasa');
  await expect(page.getByTestId('feed-status')).toHaveText('Canlı');
  const before = await savedState(page);
  // The rate in ten-thousandths of a lira ("₺42,5262" → 425262).
  const quote = async () =>
    BigInt((await page.getByTestId('price-usd_try').textContent())!.replace(/[^0-9]/g, ''));
  const priceBefore = await quote();

  const ticket = page.getByTestId('order-ticket');
  await ticket.getByRole('textbox').fill('800');
  await expect(page.getByTestId('order-total')).toHaveText(
    /^₺3[0-9]\.[0-9]{3}\.[0-9]{3}(,[0-9]{2})?$/,
  );
  await ticket.getByTestId('trade-submit').click();
  const filled = ticket.getByRole('status');
  await expect(filled).toHaveText(/^800 bin \$ alındı: ₺/);
  const total = kurus((await filled.textContent())!);

  const after = await savedState(page);
  expect(before.cash - after.cash).toBe(total);
  expect(after.holdings.usd_try).toEqual({ quantity: 800n, cost: total });
  await expect(page.getByTestId('quote-usd_try')).toContainText('Elindeki: 800 bin $');
  await expect(page.getByTestId('portfolio')).toContainText('Dolar');
  // 800 lots move the rate ~20 bp, more than one tick of noise and reversion can take back.
  await expect.poll(quote).toBeGreaterThan(priceBefore);

  // Selling more than held is blocked before it reaches the server.
  await ticket.getByRole('radio', { name: 'Sat' }).click();
  await ticket.getByRole('textbox').fill('801');
  await expect(ticket.getByText('Elinde bu kadar yok.')).toBeVisible();
  await expect(ticket.getByTestId('trade-submit')).toBeDisabled();
  await ticket.getByRole('textbox').fill('800');
  await ticket.getByTestId('trade-submit').click();
  await expect(filled).toHaveText(/^800 bin \$ satıldı: ₺/);
  expect((await savedState(page)).holdings.usd_try.quantity).toBe(0n);
});

test("a whale's euro order is news in another player's ticker", async ({ page, browser }, info) => {
  const watcher = await browser.newContext({
    baseURL: info.project.use.baseURL!,
    viewport: info.project.use.viewport!,
  });
  const other = await watcher.newPage();
  await openWithSave(
    other,
    newGame({ seed: 6, companyName: 'İzleyen İnşaat' }),
    undefined,
    '#/sehrim',
  );

  const rich = milestonesSeen({
    ...newGame({ seed: 7, companyName: 'Balina Holding' }),
    cash: 100_000_000_000_000n,
  });
  await openWithSave(page, rich, undefined, '#/piyasa');
  await expect(page.getByTestId('feed-status')).toHaveText('Canlı');
  await page.getByTestId('quote-eur_try').click();
  const ticket = page.getByTestId('order-ticket');
  await ticket.getByRole('textbox').fill('300000');
  await ticket.getByTestId('trade-submit').click();
  await expect(ticket.getByRole('status')).toHaveText(/^300\.000 bin € alındı: ₺/);

  // ~$330 million of euros move the rate about 1%: news for everyone, pushed over the socket.
  const sentence = /Bir oyuncu [0-9,]+ milyon dolarlık euro aldı, kur %[0-9,]+ yükseldi\./;
  await expect(page.getByTestId('market-news')).toContainText(sentence);
  await expect(other.getByTestId('ticker')).toContainText(sentence);
  await watcher.close();

  // Sell back so the shared market is left near where the other tests expect it.
  await ticket.getByRole('radio', { name: 'Sat' }).click();
  await ticket.getByRole('textbox').fill('300000');
  await ticket.getByTestId('trade-submit').click();
  await expect(ticket.getByRole('status')).toHaveText(/^300\.000 bin € satıldı: ₺/);
});
