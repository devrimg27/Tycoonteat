/**
 * Part 6 end to end.
 * 1. New game → buy a plot → design → build → sell every unit → the profit is positive and equals
 *    what packages/economy predicts for that design at the market of the day the units were
 *    listed (the property cycle moves prices), less the site events that really happened.
 * 2. Sales office: open it, hire an agent, let buyers arrive, negotiate with a walk-in buyer.
 * 3. Bank: take a loan and repay it early.
 */
import { expect, test } from '@playwright/test';
import {
  SUBCONTRACTOR_PROFILES,
  applyBp,
  eventBuildCost,
  formatTL,
  originationFee,
  projectPreview,
  type UnitType,
} from '@tycoon/economy';
import {
  START_CASH,
  STARTER_PLOTS,
  askBuyer,
  bankOffer,
  baseCostPerM2,
  currentEvent,
  marketDistrict,
  newGame,
  startBuyerTalk,
  takeLoan,
  type GameState,
} from '@tycoon/game-core';
import {
  closeMilestones,
  milestonesSeen,
  savedState,
  midGameState,
  openWithSave,
  rewindSave,
  showDistrict,
} from './fixtures';

const SEED = 2;
const DAY = 60_000;
const NONE: Record<UnitType, number> = { '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 };

/** Closes milestone cards until `last` has been shown, returning every title seen on the way. */
test('new game → buy plot → design → build → sell all → profit matches packages/economy', async ({
  page,
}) => {
  test.setTimeout(90_000);
  // A brand-new game with a fixed seed (the server would pick a random one for a new guest), so
  // the plot and its hidden-defect rolls are the same on every run.
  const world = newGame({ seed: SEED, companyName: 'Konteyner İnşaat' });
  await openWithSave(page, world, undefined, '#/arsalar');
  await expect(page.getByTestId('cash')).toHaveText(formatTL(START_CASH));
  const plot = Object.values(world.plots).find(
    (p) =>
      p.districtId === STARTER_PLOTS.istanbulDistrictId &&
      p.spec.areaM2 <= STARTER_PLOTS.plotAreaM2[1],
  )!;
  await showDistrict(page, plot.districtId);
  await page.getByTestId(`plot-${plot.id}`).getByRole('button', { name: 'Pazarlık et' }).click();
  await page.getByRole('button', { name: 'İstenen fiyata al' }).click();
  await expect(page.getByTestId('deal-closed')).toBeVisible();
  await page.getByRole('button', { name: 'Arsalara dön' }).click();
  await page.getByTestId(`plot-${plot.id}`).getByRole('link', { name: 'Proje tasarla' }).click();
  await page.getByRole('radio', { name: 'Elde tut' }).click();

  // The designer's preview equals packages/economy's projectPreview for the same inputs.
  const bought = await savedState(page);
  const owned = bought.plots[plot.id]!;
  const district = bought.districts[owned.districtId]!;
  // Construction costs follow the shared rebar and cement prices, which the server ticks every
  // ten seconds: the project was priced on the market of one of the two reads around its start.
  const previewOf = (mix: Record<UnitType, number>, market: GameState, demand = district.demand) =>
    projectPreview({
      mix,
      // A weekend building fair running on the server's real day cuts the cost per m².
      baseCostPerM2: eventBuildCost(baseCostPerM2(market), currentEvent(market)),
      quality: 'standard',
      subcontractor: SUBCONTRACTOR_PROFILES.standard,
      amenities: [],
      plannedSoil: 'firm',
      landownerShareBp: 0,
      demand,
      unitsOnSale: NONE,
      targetBuyer: 'family',
      saleMode: 'hold',
      landCost: owned.purchasePrice!,
      reputationBp: bought.reputationBp,
    });
  await page.getByRole('button', { name: 'İnşaata başla' }).click();
  await expect(page).toHaveURL(/#\/projeler\/pr\d+$/);
  expect(await closeMilestones(page, 'İlk projen başladı!')).toEqual(['İlk projen başladı!']);
  const started = await savedState(page);
  const project = Object.values(started.projects)[0]!;
  const candidates = [bought, started];
  const costMarket = candidates.find((m) => previewOf(project.mix, m).cost === project.cost);
  expect(costMarket).toBeDefined();
  if (costMarket === undefined) throw new Error('project cost matches neither market');

  // Closed until the building is finished, then every unit is listed from the project page.
  const hash = page.url().slice(page.url().indexOf('#'));
  await rewindSave(page, project.finishAtMs - started.nowMs + 2 * DAY, hash);
  await closeMilestones(page, 'İlk binan tamamlandı!');
  await expect(page.getByText('Tamamlandı').first()).toBeVisible();
  await page.getByRole('button', { name: 'Boştakileri sat' }).click();
  // Sale prices are set at listing, at that day's market (with the company's property cycle).
  const listed = await savedState(page);
  const expected = previewOf(
    project.mix,
    costMarket,
    marketDistrict(listed, owned.districtId).demand,
  );
  // The server clock runs on: a listed unit may already have sold by the time the table is read.
  await expect(page.locator('tbody tr').filter({ hasText: /Satışta|Satıldı/ })).toHaveCount(
    expected.saleUnits,
  );
  await rewindSave(page, 200 * DAY, hash);
  // The profit takes net worth past the starting capital plus ₺1 million.
  if (!(await savedState(page)).milestones.first_million?.seen) {
    await closeMilestones(page, 'İlk milyonunu kazandın!');
  }
  expect((await savedState(page)).milestones.first_million).toBeDefined();
  await expect(page.locator('tbody tr').filter({ hasText: 'Satıldı' })).toHaveCount(
    expected.saleUnits,
  );

  const done = await savedState(page);
  const extras = done.projects[project.id]!.siteEvents.reduce((sum, e) => sum + e.extraCost, 0n);
  const receivable = Object.values(done.units).some((u) => u.sale?.payments.some((p) => !p.paid));
  expect(receivable).toBe(false);
  // The real day's task may be to sell: the season then pays a reward beside the sales.
  const reward = done.ledger.total.season_reward ?? 0n;
  const profit = done.cash - START_CASH - reward;
  expect(profit).toBeGreaterThan(0n);
  expect(profit).toBe(expected.profit - extras);
  await expect(page.getByTestId('cash')).toHaveText(
    formatTL(START_CASH + expected.profit - extras + reward),
  );
});

test('sales office: hire an agent, wait for buyers, sell to a walk-in buyer', async ({ page }) => {
  const s0 = midGameState();
  const project = Object.values(s0.projects)[0]!;
  // A state without the fixture's office, to open it from the UI.
  const base: GameState = milestonesSeen({
    ...s0,
    projects: { ...s0.projects, [project.id]: { ...project, salesOffice: null } },
  });
  await openWithSave(page, base, undefined, `#/projeler/${project.id}`);
  const sales = page.getByTestId('sales-card');
  await sales.getByRole('button', { name: /Satış ofisi aç/ }).click();
  await expect(sales.getByTestId('sales-office')).toBeVisible();
  await sales.getByRole('button', { name: 'Danışman al' }).click();
  await expect(sales.getByTestId('agents').locator('.icon')).toHaveCount(2);

  // Two game weeks later buyers are waiting.
  const opened = await savedState(page);
  await rewindSave(page, 14 * DAY, `#/projeler/${project.id}`);
  const waiting = page.getByTestId('sales-card').getByTestId('buyers-waiting');
  await expect(waiting.locator('.seat.full')).not.toHaveCount(0);
  const before = await savedState(page);
  const unitId = project.unitIds.find(
    (id) => before.units[id]!.status === 'unsold' && before.units[id]!.defect === null,
  )!;
  await page
    .getByTestId(`unit-${unitId}`)
    .getByRole('button', { name: /alıcıyla görüş/ })
    .click();
  const talk = page.getByTestId('buyer-talk');
  await expect(talk).toBeVisible();

  // The same buyer through game-core: ask 110% of the bid, then take the counter bid.
  const withTalk = startBuyerTalk(before, project.id, unitId);
  const bid0 = withTalk.projects[project.id]!.salesOffice!.talk!.negotiator.currentAsk;
  await expect(talk.getByTestId('buyer-bid')).toHaveText(formatTL(bid0));
  const ask = applyBp(bid0, 11_000);
  const answered = askBuyer(withTalk, project.id, ask);
  const after = answered.projects[project.id]!.salesOffice!.talk;
  await talk.getByRole('button', { name: 'Fiyatı söyle' }).click();
  if (after === null) {
    // Accepted at once (close enough to the buyer's limit).
    await expect(page.getByTestId('talk-result')).toContainText('Anlaştınız');
  } else {
    await expect(talk.getByTestId('buyer-bid')).toHaveText(formatTL(after.negotiator.currentAsk));
    await talk.getByRole('button', { name: 'Teklifi kabul et' }).click();
    await expect(page.getByTestId('talk-result')).toContainText(
      formatTL(after.negotiator.currentAsk),
    );
  }
  await expect(page.getByTestId(`unit-${unitId}`)).toContainText('Ofis satışı');
  expect(opened.projects[project.id]!.salesOffice!.agents).toBe(2);
  const sold = await savedState(page);
  expect(sold.units[unitId]!.sale!.channel).toBe('office');
});

test('bank: take a loan at the offered rate and repay it early', async ({ page }) => {
  const s = milestonesSeen({ ...newGame({ seed: 5, companyName: 'Kredi A.Ş.' }) });
  const offer = bankOffer(s);
  await openWithSave(page, s, undefined, '#/sirketim');
  const bank = page.getByTestId('bank');
  await expect(bank.getByTestId('credit-score')).toContainText(String(offer.score));
  await expect(bank.getByTestId('loan-rate')).toHaveText(`%${offer.rateBp / 100}`);
  await bank.getByRole('radio', { name: '6 ay' }).click();
  const amountText = await bank.getByTestId('loan-amount').textContent();
  await bank.getByRole('button', { name: 'Kredi çek' }).click();
  await expect.poll(async () => (await savedState(page)).loans.length).toBe(1);
  const taken = await savedState(page);
  expect(taken.loans).toHaveLength(1);
  const loan = taken.loans[0]!;
  expect(formatTL(loan.principal)).toBe(amountText);
  expect(loan).toMatchObject({ termMonths: 6, rateBp: offer.rateBp });
  expect(taken.cash).toBe(s.cash + loan.principal - originationFee(loan.principal));
  // The same loan through game-core gives the same cash.
  expect(takeLoan(s, loan.principal, 6).cash).toBe(taken.cash);
  await expect(bank.getByTestId(`loan-${loan.id}`)).toBeVisible();
  await bank.getByRole('button', { name: 'Erken öde' }).click();
  await expect(bank.getByText('Açık kredin yok.')).toBeVisible();
  const repaid = await savedState(page);
  expect(repaid.credit.repaidLoans).toBe(1);
});
