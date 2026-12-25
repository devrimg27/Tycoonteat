/**
 * Part 21 in the browser against the real API: an open plot auction against a rival (outbid, then
 * won), the Rakipler tab with angry and bankrupt rival companies, a rival's offer to a manager
 * matched on the Şirketim screen, a rival with a grudge answering a tender bid, and a consortium
 * tender gathered by invite code with a second real player, and the state offering a trusted
 * company big work directly, with a delayed contract rushed. Screenshots go to reports/part-21.
 */
import { expect, test, type Page } from '@playwright/test';
import { AUCTIONS, MEGA_TENDERS, RIVALS, TENDERS, managerSalary } from '@tycoon/economy';
import {
  PROVINCES,
  grantProvince,
  hasProvince,
  hireManager,
  newGame,
  type GameState,
  type Plot,
} from '@tycoon/game-core';
import { parseConsortiumBoard, parseTenderBoard } from '../src/game/api';
import {
  clock,
  milestonesSeen,
  openWithSave,
  savedState,
  showDistrict,
  withCash,
} from './fixtures';

const OUT = '../../reports/part-21';
const DAY = 60_000;
const AGGRESSIVE = RIVALS.find((r) => r.personality === 'aggressive')!;
const CAUTIOUS = RIVALS.find((r) => r.personality === 'cautious')!;

function size(name: string): string {
  return name === 'desktop' ? '1280x720' : '844x390';
}

async function token(page: Page): Promise<string> {
  return (await page.evaluate(() => localStorage.getItem('tycoon.token'))) ?? '';
}

/** A rich company where no rival moves or poaching interrupt the test unless it sets them up. */
function quietCompany(name: string, seed: number): GameState {
  const s = withCash(newGame({ seed, companyName: name }), 100_000_000_000_000n);
  const plots = Object.fromEntries(
    Object.entries(s.plots).map(([id, p]) => [id, { ...p, rival: null }]),
  );
  return milestonesSeen({
    ...s,
    plots,
    hazards: { ...s.hazards, nextCrisisAtMs: Number.MAX_SAFE_INTEGER },
    rivalry: { ...s.rivalry, nextPoachAtMs: Number.MAX_SAFE_INTEGER },
  });
}

function firstPlot(s: GameState): Plot {
  return Object.values(s.plots).find(
    (p) => p.owner === 'market' && s.districts[p.districtId]?.provinceId === s.provinces.start,
  )!;
}

function withGrudge(s: GameState, rivalId: string, grudgeBp: number): GameState {
  const arm = s.rivalry.arms[rivalId]!;
  return {
    ...s,
    rivalry: {
      ...s.rivalry,
      arms: { ...s.rivalry.arms, [rivalId]: { ...arm, grudgeBp, grudgeAtMs: s.nowMs } },
    },
  };
}

/** Every province open: tenders come from all over Turkey. */
function national(state: GameState): GameState {
  let s = state;
  for (const p of PROVINCES) if (!hasProvince(s, p.id)) s = grantProvince(s, p.size, p.id);
  return { ...s, inbox: [] };
}

test.use({ reducedMotion: 'reduce' });

test('Arsalar: a rival opens an auction, outbids once, and the company wins it', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const base = quietCompany('Arttırma Yapı', 41);
  const plot = firstPlot(base);
  const opening = plot.askingPrice;
  // The rival goes up to 30 % over the opening price.
  const state: GameState = {
    ...base,
    plots: {
      ...base.plots,
      [plot.id]: {
        ...plot,
        auction: {
          kind: 'rival',
          opening,
          rivalId: AGGRESSIVE.id,
          rivalMax: (opening * 13n) / 10n,
          rivalBid: opening,
          playerBid: null,
          endsAtMs: base.nowMs + AUCTIONS.days * DAY,
        },
      },
    },
  };
  await openWithSave(page, state, undefined, '#/arsalar');
  await showDistrict(page, plot.districtId);
  const card = page.getByTestId(`plot-${plot.id}`);
  const box = card.getByTestId('auction');
  await expect(box.getByTestId('auction-leader')).toContainText(AGGRESSIVE.name);
  await box.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/arsalar-acik-artirma-${size(info.project.name)}.png` });
  // The minimum bid: the rival answers at once and still leads.
  const first = (await box.getByTestId('auction-leading').textContent())!;
  await box.getByTestId('auction-submit').click();
  await expect(box.getByTestId('auction-leading')).not.toHaveText(first);
  await expect(box.getByTestId('auction-leader')).toContainText(AGGRESSIVE.name);
  // Past its limit: the company leads.
  const over = ((opening * 15n) / 10n + 99n) / 100n;
  await box.getByTestId('auction-amount').fill(over.toString());
  await box.getByTestId('auction-submit').click();
  await expect(box.getByTestId('auction-leader')).toContainText('Sen öndesin');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/arsalar-onde-${size(info.project.name)}.png` });
  // The auction ends: the plot is the company's.
  await clock({ addMs: AUCTIONS.days * DAY + 2 * DAY });
  await expect
    .poll(async () => (await savedState(page)).plots[plot.id]!.owner, { timeout: 30_000 })
    .toBe('player');
  const after = await savedState(page);
  expect(after.rivalry.arms[AGGRESSIVE.id]!.grudgeBp).toBeGreaterThan(0);
  await page.reload();
  await page.getByRole('button', { name: /Gelen kutusu/ }).click();
  await expect(page.getByRole('complementary', { name: 'Gelen kutusu' })).toContainText(
    'Açık artırmayı kazandın',
  );
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/inbox-artirma-${size(info.project.name)}.png` });
});

test('Rakipler: rival companies with their money, grudge and bankruptcies', async ({
  page,
}, info) => {
  let s = withGrudge(quietCompany('Husumet Yapı', 42), AGGRESSIVE.id, 6_500);
  const arm = s.rivalry.arms[CAUTIOUS.id]!;
  s = {
    ...s,
    rivalry: {
      ...s.rivalry,
      arms: {
        ...s.rivalry.arms,
        [CAUTIOUS.id]: {
          ...arm,
          status: 'bankrupt',
          cash: 0n,
          debt: 0n,
          refoundAtMs: s.nowMs + 120 * DAY,
          bankruptcies: 1,
        },
      },
    },
  };
  await openWithSave(page, s, undefined, '#/zenginler/rakipler');
  const list = page.getByTestId('rivals');
  await expect(list.getByTestId(`rival-${AGGRESSIVE.id}`)).toContainText(
    'Seni ihalelerde hedef alıyor',
  );
  await expect(list.getByTestId(`rival-${CAUTIOUS.id}`)).toContainText('İflas etti');
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/zenginler-rakipler-${size(info.project.name)}.png` });
});

test('Şirketim: a rival offers a manager a raise and the company matches it', async ({
  page,
}, info) => {
  const base = quietCompany('Kadro Yapı', 43);
  const id = 'c9001';
  let s = hireManager(
    {
      ...base,
      candidates: [
        {
          id,
          name: 'Deniz Kaya',
          role: 'general_manager',
          trait: 'saver',
          level: 3,
          monthlySalary: managerSalary('general_manager', 3, 'saver'),
        },
      ],
    },
    id,
    null,
  );
  const manager = Object.values(s.managers)[0]!;
  const salary = (manager.monthlySalary * 13n) / 10n;
  s = {
    ...s,
    rivalry: {
      ...s.rivalry,
      poach: {
        managerId: manager.id,
        rivalId: AGGRESSIVE.id,
        salary,
        raiseBp: 3_000,
        atMs: s.nowMs,
        expiresAtMs: s.nowMs + 7 * DAY,
      },
    },
  };
  await openWithSave(page, milestonesSeen(s), undefined, '#/sirketim/yonetim');
  const card = page.getByTestId('poach-card');
  await expect(card).toContainText('Deniz Kaya');
  await expect(card).toContainText(AGGRESSIVE.name);
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/sirketim-transfer-${size(info.project.name)}.png` });
  await card.getByTestId('poach-match').click();
  await expect(card).toHaveCount(0);
  const after = await savedState(page);
  expect(after.managers[manager.id]!.monthlySalary).toBe(salary);
});

test('İhaleler: a rival with a grudge answers the bid; a consortium bids together', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(180_000);
  // The partner: another real player, with every province open like the leader.
  const partnerContext = await browser.newContext({ baseURL: 'http://localhost:4173' });
  const partnerPage = await partnerContext.newPage();
  await openWithSave(partnerPage, national(quietCompany('Ortak İnşaat', 45)), undefined, '');
  const partnerToken = await token(partnerPage);
  // 30 s after the next consortium tender opens (a public tender opens with it). An earlier run
  // may have moved the clock on and opened later ones, so the next interval with none yet.
  const known = parseConsortiumBoard(
    await (
      await partnerPage.request.get('/api/consortium', {
        headers: { authorization: `Bearer ${partnerToken}` },
      })
    ).json(),
  ).tenders.map((t) => t.id - MEGA_TENDERS.idBase);
  const { nowMs } = await clock({});
  const next = Math.max(Math.floor(nowMs / MEGA_TENDERS.intervalMs), ...known) + 1;
  const at = await clock({ addMs: next * MEGA_TENDERS.intervalMs + 30_000 - nowMs });
  // The leader's company comes in at that time, so its rival's grudge has not faded.
  const s = withGrudge(quietCompany('Konsorsiyum Lideri A.Ş.', 44), AGGRESSIVE.id, 8_000);
  await openWithSave(page, national(s), at.nowMs, '#/piyasa/ihale', true);
  const auth = { authorization: `Bearer ${await token(page)}` };
  await expect
    .poll(
      async () => {
        const res = await page.request.get('/api/consortium', { headers: auth });
        return parseConsortiumBoard(await res.json()).tenders.some(
          (t) => t.id === MEGA_TENDERS.idBase + next && t.status === 'open',
        );
      },
      { timeout: 30_000 },
    )
    .toBe(true);
  const pubId = Math.floor((next * MEGA_TENDERS.intervalMs + 30_000) / TENDERS.intervalMs);
  await expect
    .poll(
      async () => {
        const res = await page.request.get('/api/tenders', { headers: auth });
        return parseTenderBoard(await res.json()).tenders.find((t) => t.id === pubId)?.status;
      },
      { timeout: 30_000 },
    )
    .toBe('open');
  await page.reload();
  // A public bid at the ceiling: the angry rival answers with a sharp one.
  // Earlier runs may have left other tenders open: this interval's one, by its id.
  const open = page.locator(`[data-testid="open-tender"][data-tender-id="${pubId}"]`);
  const pub = parseTenderBoard(
    await (await page.request.get('/api/tenders', { headers: auth })).json(),
  ).tenders.find((t) => t.id === pubId)!;
  await open.getByTestId('bid-amount').fill((pub.ceiling / 100n).toString());
  await open.getByTestId('bid-submit').click();
  await expect(open.getByTestId('your-bid')).toBeVisible();
  await page.reload();
  await expect(open.getByTestId('tender-targeted')).toContainText(AGGRESSIVE.name);
  await open.getByTestId('tender-targeted').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/ihale-hedef-${size(info.project.name)}.png` });
  // The consortium: the leader opens it here, a second player joins with 40 % by its code.
  const mega = page.getByTestId('mega-tender');
  await mega.getByTestId('consortium-create').click();
  const code = (await mega.getByTestId('consortium-code-shown').textContent())!;
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  const joined = await partnerPage.request.post('/api/consortium/join', {
    headers: { authorization: `Bearer ${partnerToken}` },
    data: { code, shareBp: 4_000 },
  });
  expect(joined.ok()).toBe(true);
  await page.reload();
  const formed = page.getByTestId('mega-tender');
  await expect(formed.getByTestId('consortium')).toContainText('Ortak İnşaat');
  await expect(formed.getByTestId('consortium')).toContainText('%60');
  await formed.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/ihale-konsorsiyum-${size(info.project.name)}.png` });
  await formed.getByTestId('consortium-submit').click();
  await expect(formed.getByTestId('consortium-bid')).toBeVisible();
  await page.waitForTimeout(150);
  await page.screenshot({
    path: `${OUT}/ihale-konsorsiyum-teklif-${size(info.project.name)}.png`,
  });
  await partnerContext.close();
});

test('İhaleler: the state trusts the company and offers big work directly', async ({
  page,
}, info) => {
  test.setTimeout(120_000);
  const name = 'Güvenilir İnşaat';
  const base = { ...quietCompany(name, 46), reputationBp: 10_000 };
  // Public work a quake set back 12 days: due in 200 days, finishing in 212.
  const contract = {
    id: 'c99001',
    tenderId: '5',
    kind: 'school' as const,
    districtId: firstPlot(base).districtId,
    m2: 6_000,
    shareBp: 10_000,
    bid: 150_000_000_000n,
    cost: 130_000_000_000n,
    startedAtMs: base.nowMs,
    finishAtMs: base.nowMs + 212 * DAY,
    dueAtMs: base.nowMs + 200 * DAY,
    client: null,
    setback: null,
    status: 'running' as const,
  };
  await openWithSave(
    page,
    { ...base, contracts: { c99001: contract } },
    undefined,
    '#/piyasa/ihale',
  );
  // Four public contracts delivered on time; then game time runs to the state's next look.
  await clock({ stateRecord: { companyName: name, onTime: 4 } });
  const before = await savedState(page);
  expect(before.stateWork.onTime).toBe(4);
  await clock({ addMs: before.stateWork.nextOfferAtMs - before.nowMs + 1_000 });
  await page.reload();
  const card = page.getByTestId('state-work');
  await expect(card.getByTestId('trust-level')).toContainText('en büyük işlerini');
  const offer = card.getByTestId('state-offer');
  await expect(offer).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/ihale-devlet-teklifi-${size(info.project.name)}.png` });
  await offer.getByTestId('state-accept').click();
  await expect(card.getByTestId('state-offer')).toHaveCount(0);
  const contracts = page.getByTestId('contracts');
  await expect(contracts).toContainText('Devlet işi');
  const delay = contracts.getByTestId('contract-delay');
  await expect(delay).toContainText('12 gün gecikmede');
  await contracts.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${OUT}/ihale-devlet-isi-${size(info.project.name)}.png` });
  await delay.getByTestId('contract-rush').click();
  await expect(contracts.getByTestId('contract-delay')).toHaveCount(0);
  const after = await savedState(page);
  expect(after.contracts['c99001']!.finishAtMs).toBe(after.contracts['c99001']!.dueAtMs);
});
