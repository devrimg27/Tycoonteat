/**
 * Part 8 end to end.
 * 1. Hire a general manager from the recruiter's list: they start a project on the idle plot of
 *    their district at once, the inbox gets one digest, the policy editor stores a new policy.
 * 2. Bulk actions: start one template on every idle plot, then speed up every site.
 * 3. Speed up one site from its project page.
 */
import { expect, test } from '@playwright/test';
import { managerSalary } from '@tycoon/economy';
import type { GameState } from '@tycoon/game-core';
import { managedState, midGameState, openWithSave, savedState } from './fixtures';

/** The mid-game company with one known candidate on the recruiter's list. */
function withCandidate(state: GameState): GameState {
  const candidate = {
    id: `c${state.nextId}`,
    name: 'Ece Polat',
    role: 'general_manager' as const,
    trait: 'risk_taker' as const,
    level: 2,
    monthlySalary: managerSalary('general_manager', 2, 'risk_taker'),
  };
  return { ...state, nextId: state.nextId + 1, candidates: [candidate] };
}

test('a hired general manager starts a project; policy and digest', async ({ page }) => {
  const state = withCandidate(midGameState());
  const idle = Object.values(state.plots).find(
    (p) => p.owner === 'player' && p.projectId === null,
  )!;
  expect(idle.districtId).toBe('istanbul-atasehir');
  await openWithSave(page, state, undefined, '#/sirketim/yonetim');
  await expect(page.getByText('Henüz yöneticin yok.', { exact: false })).toBeVisible();
  const candidate = page.getByTestId(/^candidate-/);
  await expect(candidate).toContainText('Ece Polat');
  await expect(candidate).toContainText('Genel müdür');
  await candidate.getByRole('combobox').selectOption({ label: 'Ataşehir' });
  await candidate.getByRole('button', { name: 'İşe al' }).click();

  const manager = page.getByTestId(/^manager-/);
  await expect(manager).toContainText('Ece Polat');
  await expect(manager.getByRole('combobox')).toHaveValue('istanbul-atasehir');
  // The manager went straight to work on the idle Ataşehir plot.
  const saved = await savedState(page);
  const started = Object.values(saved.projects).filter((p) => p.managerId !== null);
  expect(started).toHaveLength(1);
  expect(started[0]!.plotId).toBe(idle.id);
  await expect(page.getByText('Proje başlattı (Ataşehir)')).toBeVisible();

  // One digest in the inbox.
  await page.getByRole('button', { name: /Gelen kutusu/ }).click();
  const inbox = page.getByRole('complementary', { name: 'Gelen kutusu' });
  await expect(
    inbox.getByRole('listitem').filter({ hasText: /Yöneticilerinin bugünkü kararları/ }),
  ).toHaveCount(1);
  await expect(inbox).toContainText('Yöneticilerinin bugünkü kararları: 1 proje başlatıldı');
  await page.getByRole('button', { name: 'Kapat' }).click();

  // A stricter policy for Ataşehir: no cheap subcontractor, presale only.
  await page.getByRole('radio', { name: 'Ataşehir' }).click();
  const form = page.getByTestId('policy-form');
  await form
    .getByRole('group', { name: 'İzin verilen taşeron' })
    .getByRole('button', { name: 'Ucuz' })
    .click();
  const modes = form.getByRole('group', { name: 'İzin verilen satış şekli' });
  await modes.getByRole('button', { name: 'Bitince satış' }).click();
  await modes.getByRole('button', { name: 'Elde tut' }).click();
  await form.getByRole('button', { name: 'Kaydet' }).click();
  await expect
    .poll(async () => (await savedState(page)).policies['istanbul-atasehir'])
    .toMatchObject({ subcontractors: ['standard', 'premium'], saleModes: ['presale'] });
  await page.reload();
  await page.getByRole('radio', { name: 'Ataşehir' }).click();
  await expect(
    page
      .getByTestId('policy-form')
      .getByRole('group', { name: 'İzin verilen taşeron' })
      .getByRole('button', { name: 'Ucuz' }),
  ).toHaveAttribute('aria-pressed', 'false');

  // Firing pays severance and empties the staff list.
  await page
    .getByTestId(/^manager-/)
    .getByRole('button', { name: 'İşten çıkar' })
    .click();
  await expect(page.getByTestId(/^manager-/)).toHaveCount(0);
  expect(Object.keys((await savedState(page)).managers)).toEqual([]);
});

test('bulk build on every idle plot, then speed up every site', async ({ page }) => {
  const state = managedState();
  const idle = Object.values(state.plots).filter(
    (p) => p.owner === 'player' && p.projectId === null,
  );
  expect(idle.length).toBe(3);
  await openWithSave(page, state, undefined, '#/projeler');
  const bulk = page.getByTestId('bulk-card');
  await bulk.getByRole('button', { name: 'Hepsini seç' }).click();
  await expect(bulk.getByTestId('bulk-total')).toContainText('3 proje');
  await bulk.getByRole('combobox').nth(3).selectOption({ label: 'Ön satış' });
  await bulk.getByRole('button', { name: 'Seçili 3 arsada başla' }).click();
  await expect(bulk.getByText('Boş arsan yok.')).toBeVisible();
  let saved = await savedState(page);
  const built = idle.map((p) => saved.plots[p.id]!.projectId);
  expect(built.every((id) => id !== null)).toBe(true);
  for (const id of built) expect(saved.projects[id!]!.saleMode).toBe('presale');

  const sites = Object.values(saved.projects).filter((p) => p.status === 'under_construction');
  await expect(bulk).toContainText(`${sites.length} şantiyenin kalan süresi`);
  const before = saved.cash;
  await bulk.getByRole('button', { name: 'Tümünü hızlandır' }).click();
  // Every site gets one more overtime order (the site chief may have ordered one already).
  await expect
    .poll(async () => {
      const now = await savedState(page);
      return sites.filter((site) => now.projects[site.id]!.speedUps === site.speedUps + 1).length;
    })
    .toBe(sites.length);
  saved = await savedState(page);
  expect(saved.cash).toBeLessThan(before);
  for (const site of sites) {
    expect(saved.projects[site.id]!.finishAtMs).toBeLessThan(site.finishAtMs);
  }
});

test('speed up one site from its page', async ({ page }) => {
  const state = midGameState();
  const site = Object.values(state.projects).find((p) => p.status === 'under_construction')!;
  await openWithSave(page, state, undefined, `#/projeler/${site.id}`);
  const button = page.getByRole('button', { name: /^Hızlandır · / });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByText('1 kez hızlandırıldı')).toBeVisible();
  await expect(page.getByText(/Kalan hak: 1/)).toBeVisible();
  const saved = await savedState(page);
  expect(saved.projects[site.id]!.speedUps).toBe(1);
  expect(saved.projects[site.id]!.finishAtMs).toBeLessThan(site.finishAtMs);
});
