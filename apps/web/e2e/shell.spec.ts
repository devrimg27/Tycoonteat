import { expect, test } from '@playwright/test';
import { RIVALS, formatTL, formatUSD } from '@tycoon/economy';
import {
  accruedRent,
  advance,
  anchorRealClock,
  collectIncome,
  netWorthUsdCents,
  noTasks,
  zeroStats,
  type GameState,
} from '@tycoon/game-core';
import { midGameState, openWithSave, savedState, serverRichList, startNew } from './fixtures';

test('a first visit starts a new game with ₺10 Mn on day 1 at the bottom of the rich list', async ({
  page,
}) => {
  await startNew(page);
  await expect(page.getByTestId('cash')).toHaveText('₺10\u00a0Mn');
  await expect(page.getByTestId('day')).toHaveText('1');
  // Below every rival holding (the smallest is worth $390.000); other test players may be richer.
  await expect(async () => {
    const list = await serverRichList(page);
    const me = list.entries.find((e) => e.you) ?? list.you;
    expect(me).not.toBeNull();
    expect(me!.rank).toBeGreaterThan(RIVALS.length);
    await expect(page.getByTestId('rank')).toHaveText(`#${me!.rank}`, { timeout: 100 });
  }).toPass();
  // ₺10 Mn in dollars at the live USD/TRY rate of the shared market (~$235.000).
  await expect(async () => {
    const shown = await page.getByTestId('net-worth').textContent();
    expect(shown).toBe(formatUSD(netWorthUsdCents(await savedState(page))));
  }).toPass();
  await expect(page.getByTestId('net-worth')).toHaveText(/^\$23[0-9]\.[0-9]{3},[0-9]{2}$/);
  await expect(page.getByTestId('unread')).toHaveText('1');
  await expect(page.getByRole('heading', { name: 'Şehrim' })).toBeVisible();
});

test('left nav opens every screen', async ({ page }) => {
  await startNew(page);
  const nav = page.getByRole('navigation', { name: 'Ana menü' });
  for (const [label, heading] of [
    ['Arsalar', 'Arsalar'],
    ['Projeler', 'Projeler'],
    ['Piyasa', 'Piyasa'],
    ['Şirketim', 'Konteyner İnşaat'],
    ['Zenginler', "Türkiye'nin En Zenginleri"],
    ['Şehrim', 'Şehrim'],
  ] as const) {
    await nav.getByRole('link', { name: label }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
});

test('the inbox is a docked panel: the screen stays usable while it is open', async ({ page }) => {
  await startNew(page);
  await page.getByRole('button', { name: /Gelen kutusu/ }).click();
  const panel = page.getByRole('complementary', { name: 'Gelen kutusu' });
  await expect(panel).toContainText('Konteyner ofisine hoş geldin');
  // Navigation still works with the panel open.
  await page.getByRole('link', { name: 'Piyasa' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Piyasa' })).toBeVisible();
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: /hoş geldin/ }).click();
  await expect(page.getByTestId('unread')).toHaveCount(0);
  await panel.getByRole('button', { name: 'Kapat' }).click();
  await expect(panel).toHaveCount(0);
});

test('the game is kept on the server across reloads', async ({ page }) => {
  await startNew(page);
  await page.getByRole('button', { name: /Gelen kutusu/ }).click();
  await page.getByRole('button', { name: 'Tümü okundu' }).click();
  await expect(page.getByTestId('unread')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('cash')).toHaveText('₺10\u00a0Mn');
  await expect(page.getByTestId('unread')).toHaveCount(0);
});

test('on open the save is advanced by the real time that passed', async ({ page }) => {
  const state = midGameState();
  const project = Object.values(state.projects).find((p) => p.status === 'under_construction')!;
  const away = project.finishAtMs - state.nowMs + 5 * state.msPerGameDay;
  await openWithSave(page, state, Date.now() - away);
  const expectedDay = Math.floor((state.nowMs + away) / state.msPerGameDay) + 1;
  await expect(page.getByTestId('day')).toHaveText(
    new RegExp(`^(${expectedDay}|${expectedDay + 1})$`),
  );
  await page.getByRole('button', { name: /Gelen kutusu/ }).click();
  await expect(page.getByRole('complementary', { name: 'Gelen kutusu' })).toContainText(
    'Kadıköy projen tamamlandı',
  );
});

test('rent and payroll are settled automatically when the game reopens', async ({ page }) => {
  const s0 = midGameState();
  // Thirty game days pass inside the save without settling the accounts.
  const state: GameState = advance(s0, 30 * s0.msPerGameDay);
  const pending = Object.values(state.units).reduce((sum, u) => sum + accruedRent(state, u), 0n);
  expect(pending).toBeGreaterThan(0n);
  // As the server imports it: the record behind the tasks starts afresh, so no old task is paid.
  const savedAt = Date.now();
  const settled = collectIncome(
    anchorRealClock({ ...state, stats: zeroStats(), tasks: noTasks() }, savedAt),
  );
  await openWithSave(page, state, savedAt, '#/sirketim');
  await expect(page.getByTestId('pending-rent')).toHaveText('₺0');
  await expect(page.getByTestId('cash')).toHaveText(formatTL(settled.cash));
  await expect(page.getByText('Kira ve maaşlar her gün otomatik işlenir.')).toBeVisible();
});
