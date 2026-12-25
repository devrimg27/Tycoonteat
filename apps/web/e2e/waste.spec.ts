/**
 * Part 26 in the browser against the real API: Şirketim → Atık işi. The business is opened with
 * game money, a centre is built in a quiet district, contracts bring in municipal waste, the yard
 * fills while time passes on the server and is sold, and a neglected centre in a crowded district
 * is complained about and fined. The store pack opens the same business. Screenshots go to
 * reports/part-26.
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { anchorRealClock, newGame, type GameState } from '@tycoon/game-core';
import { clock, milestonesSeen, openWithSave, savedState, withCash } from './fixtures';

const OUT = '../../reports/part-26';
const TAB = '#/sirketim/atik';

function company(realMs: number, companyName: string): GameState {
  const s = withCash(newGame({ seed: 26, companyName }), 2_000_000_000_00n);
  return milestonesSeen(anchorRealClock({ ...s, reputationBp: 7_500 }, realMs));
}

/** Time passes on the server; the page is loaded afresh. */
async function pass(page: Page, ms: number): Promise<void> {
  await clock({ addMs: ms });
  await page.reload();
  await page.getByTestId('cash').waitFor();
}

async function shot(page: Page, info: TestInfo, name: string, testId?: string): Promise<void> {
  const size = info.project.name === 'desktop' ? '1280x720' : '844x390';
  if (testId !== undefined) {
    await page.getByTestId(testId).evaluate((el) => el.scrollIntoView({ block: 'start' }));
  }
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${name}-${size}.png` });
}

test.use({ reducedMotion: 'reduce' });

test.describe('Atık işi', () => {
  test('opened with game money, built, filled and sold', async ({ page }, info) => {
    const now = Date.now();
    const name = `Temiz Yapı ${info.project.name === 'desktop' ? 'A' : 'B'}`;
    await openWithSave(page, company(now, name), now, TAB);
    await expect(page.getByTestId('waste-open')).toBeVisible();
    await shot(page, info, 'atik-acilis');
    await page.getByTestId('waste-open-cash').click();
    await expect(page.getByTestId('waste-build')).toBeVisible();
    await expect(page.getByTestId('waste-crowd')).toContainText('Seyrek');
    await shot(page, info, 'atik-merkez-kur');
    await page.getByTestId('waste-start').click();
    await expect(page.getByTestId('waste-underway')).toContainText('30 gün kaldı');
    await shot(page, info, 'atik-yapim');

    await pass(page, 31 * 60_000);
    await expect(page.getByTestId('waste-level')).toContainText('Seviye 1 / 5');
    await page.getByTestId('waste-town').selectOption('istanbul-sile');
    await page.getByTestId('waste-sign').click();
    await expect(page.getByTestId('waste-contract-istanbul-sile')).toBeVisible();
    await page.getByTestId('waste-town').selectOption('istanbul-kadikoy');
    await page.getByTestId('waste-term').selectOption('1440');
    await page.getByTestId('waste-sign').click();
    await expect(page.getByTestId('waste-contract-istanbul-kadikoy')).toBeVisible();
    await page.getByTestId('waste-improve-yard').click();
    await page.getByTestId('waste-target-paper').selectOption('14000');
    await expect(page.getByTestId('waste-target-paper')).toHaveValue('14000');

    await pass(page, 35 * 60_000);
    await expect(page.getByTestId('waste-sell-metal')).toContainText('Sat');
    await shot(page, info, 'atik-merkez');
    await shot(page, info, 'atik-sozlesmeler', 'waste-towns');
    await shot(page, info, 'atik-depo', 'waste-yard');
    await page.getByTestId('waste-sell-metal').click();
    await expect(page.getByTestId('waste-sell-metal')).toHaveText('Boş');
    const state = await savedState(page);
    expect(state.waste.centre!.stock.metal).toBeLessThan(10_000);
    expect(state.ledger.total.waste_income).toBeGreaterThan(0n);

    await page.goto('/#/sirketim/finans');
    await expect(page.getByTestId('income-statement')).toContainText('Atık işi gelirleri');
    await shot(page, info, 'finans-atik', 'income-statement');
  });

  test('a neglected centre among homes is complained about and fined', async ({ page }, info) => {
    const now = Date.now();
    const name = `Kokulu Yapı ${info.project.name === 'desktop' ? 'A' : 'B'}`;
    await openWithSave(page, company(now, name), now, TAB);
    await page.getByTestId('waste-open-cash').click();
    await page.getByTestId('waste-place').selectOption('istanbul-kadikoy');
    await page.getByTestId('waste-start').click();
    await expect(page.getByTestId('waste-underway')).toBeVisible();
    await pass(page, 31 * 60_000);
    await page.getByTestId('waste-sign').click();
    await page.getByTestId('waste-upkeep').click();
    await expect(page.getByTestId('waste-upkeep')).not.toBeChecked();
    // Half the condition is gone after 200 days; the inspectors come at most 150 days later.
    await pass(page, 180 * 60_000);
    await expect(page.getByTestId('waste-finding')).toContainText('koku şikâyeti');
    await shot(page, info, 'atik-sikayet');
    await pass(page, 175 * 60_000);
    const kinds = (await savedState(page)).inbox.map((m) => m.kind);
    expect(kinds).toContain('waste_complaint');
    expect(kinds).toContain('waste_fine');
    await page.locator('.inbox-button').click();
    await shot(page, info, 'mesajlar-atik');
  });

  test('the store pack opens the same business', async ({ page }, info) => {
    const now = Date.now();
    const name = `Mağaza Yapı ${info.project.name === 'desktop' ? 'A' : 'B'}`;
    await openWithSave(page, company(now, name), now, '#/magaza');
    await expect(page.getByTestId('waste-pack')).toContainText('₺14,99');
    await shot(page, info, 'magaza-atik', 'gold-packs');
    await clock({ grant: { companyName: name, products: ['waste'] } });
    await page.reload();
    await expect(page.getByTestId('buy-waste')).toBeDisabled();
    await expect(page.getByTestId('waste-pack')).toContainText('açık');
    await page.goto(`/${TAB}`);
    await expect(page.getByTestId('waste-build')).toBeVisible();
  });
});
