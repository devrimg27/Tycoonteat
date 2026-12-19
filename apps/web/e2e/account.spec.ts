import { expect, test } from '@playwright/test';
import { midGameState, openWithSave, savedState } from './fixtures';

/** Part 9: the game lives on the server, so a linked account opens the same game on any device. */
test('link an email, then the same game opens on a new device', async ({ page, browser }, info) => {
  const email = `oyuncu-${info.project.name}-${Date.now()}@ornek.com`;
  await openWithSave(page, midGameState(), undefined, '#/sirketim/hesap');
  await expect(page.getByTestId('account-status')).toContainText('Misafir hesap');
  const link = page.getByTestId('link-form');
  await link.getByLabel('E-posta').fill(email);
  await link.getByLabel('Şifre').fill('gizli-sifre-1');
  await link.getByRole('button', { name: 'Bağla' }).click();
  // The link form gives way to the linked account.
  await expect(link).toHaveCount(0);
  await expect(page.getByTestId('account-status')).toContainText(email);
  const first = await savedState(page);

  // A second browser with nothing stored starts as a new guest, then signs in.
  const other = await browser.newContext({ baseURL: info.project.use.baseURL! });
  const device = await other.newPage();
  await device.goto('/#/sirketim/hesap');
  // A first visit asks for a company and a start province before anything else.
  await device.getByRole('button', { name: 'Başla' }).click();
  await expect(device.getByTestId('cash')).toHaveText('₺10\u00a0Mn');
  const login = device.getByTestId('login-form');
  await login.getByLabel('E-posta').fill(email);
  await login.getByLabel('Şifre').fill('wrong-password');
  await login.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(login.getByRole('status')).toHaveText('E-posta ya da şifre yanlış.');
  await login.getByLabel('Şifre').fill('gizli-sifre-1');
  await login.getByRole('button', { name: 'Giriş yap' }).click();
  await expect(device.getByTestId('account-status')).toContainText(email);
  await expect(device.getByRole('heading', { level: 1 })).toHaveText('Boğaz Yapı A.Ş.');
  const restored = await savedState(device);
  expect(restored.company).toEqual(first.company);
  expect(Object.keys(restored.projects)).toEqual(Object.keys(first.projects));
  expect(Object.values(restored.units).map((u) => [u.id, u.status])).toEqual(
    Object.values(first.units).map((u) => [u.id, u.status]),
  );
  // An action on the new device shows on the first one at its next sync.
  await device.getByRole('button', { name: /Gelen kutusu/ }).click();
  await device.getByRole('button', { name: 'Tümü okundu' }).click();
  await expect(device.getByTestId('unread')).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('unread')).toHaveCount(0);
  await other.close();
});
