/** Game states for end-to-end tests, built with the real game-core reducers. */
import { parseRichList, parseSnapshot, type RichList } from '../src/game/api';
import { expect, type Page } from '@playwright/test';
import {
  buildableAreaM2,
  managerSalary,
  type ManagerRole,
  type ManagerTrait,
} from '@tycoon/economy';
import {
  advance,
  buyPlot,
  checkMilestones,
  collectIncome,
  commissionSurvey,
  defaultPolicy,
  hireManager,
  newGame,
  runManagers,
  searchCandidates,
  setPolicy,
  openSalesOffice,
  rentUnit,
  setAgents,
  takeLoan,
  saveGame,
  sellUnit,
  startProject,
  type GameState,
  type Plot,
  type SubcontractorTier,
} from '@tycoon/game-core';

const DAY = 60_000;

/** Marks every reached milestone as seen, so no card covers the screen under test. */
export function milestonesSeen(state: GameState): GameState {
  const milestones = { ...checkMilestones(state).milestones };
  for (const kind of Object.keys(milestones) as (keyof typeof milestones)[]) {
    const m = milestones[kind];
    if (m !== null) milestones[kind] = { ...m, seen: true };
  }
  return { ...state, milestones };
}

/** Market plots of a district, largest buildable area first. */
function plotsIn(state: GameState, districtId: string): Plot[] {
  return Object.values(state.plots)
    .filter((p) => p.districtId === districtId && p.owner === 'market')
    .sort((a, b) => buildableAreaM2(b.spec) - buildableAreaM2(a.spec));
}

/**
 * A company a few months in: one finished building with rented and sold units (and hidden defects
 * found at handover), a presale site under construction with site events, and an owned plot ready
 * for a new project.
 */
export function midGameState(): GameState {
  let s = newGame({ seed: 2026, companyName: 'Boğaz Yapı A.Ş.' });
  s = withCash(s, s.cash * 45n);
  const esenyurt = plotsIn(s, 'istanbul-esenyurt')[0]!;
  s = commissionSurvey(s, esenyurt.id, 'detailed');
  s = buyPlot(s, esenyurt.id);
  s = startProject(s, {
    plotId: esenyurt.id,
    mix: { '1+1': 6, '2+1': 6, '3+1': 2, luxury: 0 },
    quality: 'economy',
    subcontractor: 'standard',
    amenities: ['security'],
    targetBuyer: 'family',
    saleMode: 'hold',
  });
  s = advance(s, 120 * DAY);
  const first = Object.values(s.projects)[0]!;
  const clean = first.unitIds.filter((id) => s.units[id]!.defect === null);
  clean.slice(0, 5).forEach((id) => (s = rentUnit(s, id)));
  clean.slice(5, 7).forEach((id) => (s = sellUnit(s, id)));
  const kadikoy = plotsIn(s, 'istanbul-kadikoy')[0]!;
  s = buyPlot(s, kadikoy.id);
  s = startProject(s, {
    plotId: kadikoy.id,
    mix: { '1+1': 4, '2+1': 4, '3+1': 0, luxury: 0 },
    quality: 'premium',
    subcontractor: 'cheap',
    amenities: ['security', 'gym'],
    targetBuyer: 'investor',
    saleMode: 'presale',
  });
  const atasehir = plotsIn(s, 'istanbul-atasehir')[0]!;
  s = commissionSurvey(s, atasehir.id, 'cheap');
  s = buyPlot(s, atasehir.id);
  s = advance(s, 45 * DAY);
  s = collectIncome(s);
  // Part 6: a sales office with two agents at the finished building and a bank loan.
  s = setAgents(openSalesOffice(s, first.id), first.id, 2);
  s = takeLoan(s, 2_000_000_000n, 12);
  s = advance(s, 20 * DAY);
  return milestonesSeen(collectIncome(s));
}

/** A company with `count` units spread over large projects, with rentals, listings and active sites. */
export function largeState(count: number): GameState {
  let s = newGame({ seed: 7, companyName: 'Büyük Holding' });
  s = { ...s, cash: 10n ** 15n };
  const template = Object.values(s.plots)[0]!;
  const perProject = 500;
  const tiers: SubcontractorTier[] = ['premium', 'standard', 'cheap'];
  const districts = Object.keys(s.districts);
  for (let i = 0; i * perProject < count; i++) {
    const id = `big${i}`;
    const plot: Plot = {
      ...template,
      id,
      districtId: districts[i % districts.length]!,
      spec: {
        areaM2: 20_000,
        emsalBp: 25_000,
        floorLimit: 20,
        metroDistanceM: 300,
        isCorner: false,
      },
    };
    s = { ...s, plots: { ...s.plots, [id]: plot } };
    s = buyPlot(s, id);
    s = startProject(s, {
      plotId: id,
      mix: { '1+1': Math.min(perProject, count - i * perProject), '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: tiers[i % tiers.length]!,
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
  }
  const projects = Object.values(s.projects);
  s = advance(s, Math.min(...projects.map((p) => p.finishAtMs)) - s.nowMs);
  for (const p of projects) {
    const ids = p.unitIds;
    if (s.projects[p.id]!.status === 'completed') {
      ids.slice(0, 300).forEach((id) => (s = rentUnit(s, id)));
    }
    ids.slice(300, 400).forEach((id) => (s = sellUnit(s, id)));
  }
  return milestonesSeen(s);
}

/** The test server's clock control (apps/server/scripts/e2e.ts). */
const CLOCK_URL = 'http://127.0.0.1:3101/clock';

/** Test control of the API: its clock, and stock prices back at fair value. */
export async function clock(body: {
  addMs?: number;
  offsetMs?: number;
  settleStocks?: boolean;
  /** Grants store products to the companies with this name (test hook of the e2e server). */
  grant?: { companyName: string; products: string[] };
  /** Sets the on-time public work record of the companies with this name (test hook). */
  stateRecord?: { companyName: string; onTime: number };
  /** Reaches the first daily and weekly task of the companies with this name (test hook). */
  workOnTasks?: string;
}): Promise<{ offsetMs: number; nowMs: number }> {
  const res = await fetch(CLOCK_URL, { method: 'POST', body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`clock control failed: ${res.status}`);
  return (await res.json()) as { offsetMs: number; nowMs: number };
}

/**
 * Opens the app with `state` as this device's local save from before the server existed: the app
 * signs in as a new guest and imports it once, advanced by the time since `savedAtRealMs`. The
 * server clock is reset to real time first, unless `keepClock` is set.
 */
export async function openWithSave(
  page: Page,
  state: GameState,
  savedAtRealMs?: number,
  hash = '',
  keepClock = false,
): Promise<void> {
  if (!keepClock) await clock({ offsetMs: 0 });
  await page.route('**/__blank', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>blank</title>' }),
  );
  await page.goto('/__blank');
  await page.evaluate(
    async ({ json, savedAt }) => {
      const open = indexedDB.open('tycoon', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('saves');
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('saves', 'readwrite');
        tx.objectStore('saves').put({ json, savedAtRealMs: savedAt ?? Date.now() }, 'current');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    },
    { json: saveGame(state), savedAt: savedAtRealMs },
  );
  await page.goto(`/${hash}`);
  await page.getByTestId('cash').waitFor();
}

/**
 * A first visit: the start screen asks for a company name and a start province; `provinceId`
 * (default İstanbul) is chosen and the game starts.
 */
export async function startNew(page: Page, provinceId?: string): Promise<void> {
  await page.goto('/');
  await page.getByRole('heading', { name: 'Şirketini kur' }).waitFor();
  if (provinceId !== undefined) {
    await page.getByLabel('Başlangıç ili').selectOption(provinceId);
  }
  await page.getByRole('button', { name: 'Başla' }).click();
  await page.getByTestId('cash').waitFor();
}

/**
 * On Arsalar, shows the plots of one district (the list pages a whole province), so the card of a
 * plot in that district is on screen.
 */
export async function showDistrict(page: Page, districtId: string): Promise<void> {
  await page.getByRole('combobox', { name: 'İlçe' }).selectOption(districtId);
}

/**
 * Lets `ms` real milliseconds pass on the server, as if the game had been closed for that long,
 * then reopens the app at `hash`. The server advances the game by the elapsed time.
 */
export async function rewindSave(page: Page, ms: number, hash: string): Promise<void> {
  await clock({ addMs: ms });
  await page.goto(`/${hash}`);
  await page.getByTestId('cash').waitFor();
}

/** Close milestone cards until `last` has been seen and no other card follows it. */
export async function closeMilestones(page: Page, last: string): Promise<string[]> {
  const seen: string[] = [];
  const card = page.getByTestId('milestone-card');
  // Close cards until the expected one has been seen and no other card follows it.
  for (;;) {
    const shown = await card
      .waitFor({ state: 'visible', timeout: seen.includes(last) ? 1_500 : 10_000 })
      .then(() => true)
      .catch(() => false);
    if (!shown) break;
    const title = (await card.getByRole('heading').textContent()) ?? '';
    await card.getByRole('button', { name: 'Devam et' }).click();
    await expect(card.filter({ hasText: title })).toHaveCount(0);
    seen.push(title);
  }
  expect(seen).toContain(last);
  return seen;
}

/**
 * A company with `count` plots in one district: most with projects started `daysApart` game days apart
 * (so the oldest are finished and the newest are in every construction phase), the last few
 * still empty. Plots are copies of a real plot with varied size and zoning, built with the real
 * reducers.
 */
export function cityState(
  count: number,
  daysApart = 1,
  districtId = 'istanbul-kadikoy',
): GameState {
  let s = newGame({ seed: 7, companyName: 'Şehir Holding' });
  s = { ...s, cash: 10n ** 15n };
  const template = Object.values(s.plots).find((p) => p.districtId === districtId)!;
  const emptyLots = Math.max(1, Math.floor(count / 20));
  const tiers: SubcontractorTier[] = ['premium', 'standard', 'cheap'];
  const qualities = ['economy', 'standard', 'premium', 'luxury'] as const;
  // Ids come from the game's own counter, so plots listed later (after a rival buy) never clash.
  const ids = Array.from({ length: count }, (_, i) => `p${s.nextId + i}`);
  s = { ...s, nextId: s.nextId + count };
  for (let i = 0; i < count; i++) {
    const id = ids[i]!;
    const plot: Plot = {
      ...template,
      id,
      spec: {
        ...template.spec,
        areaM2: 400 + ((i * 137) % 900),
        emsalBp: 15_000 + ((i * 53) % 15) * 1_000,
        floorLimit: 3 + ((i * 7) % 12),
      },
    };
    s = { ...s, plots: { ...s.plots, [id]: plot } };
    s = buyPlot(s, id);
  }
  for (let i = 0; i < count - emptyLots; i++) {
    const plot = s.plots[ids[i]!]!;
    const units = Math.max(1, Math.floor(buildableAreaM2(plot.spec) / 130));
    s = startProject(s, {
      plotId: plot.id,
      mix: { '1+1': 0, '2+1': units, '3+1': 0, luxury: 0 },
      quality: qualities[i % qualities.length]!,
      subcontractor: tiers[i % tiers.length]!,
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    s = advance(s, daysApart * s.msPerGameDay);
  }
  return milestonesSeen(collectIncome(s));
}

/** Hires a manager with exactly these attributes, through the recruiter's candidate list. */
export function withManager(
  state: GameState,
  role: ManagerRole,
  trait: ManagerTrait,
  level: number,
  districtId: string | null,
  name: string,
): GameState {
  const id = `c${state.nextId}`;
  const candidate = {
    id,
    name,
    role,
    trait,
    level,
    monthlySalary: managerSalary(role, level, trait),
  };
  return hireManager(
    { ...state, nextId: state.nextId + 1, candidates: [candidate] },
    id,
    districtId,
  );
}

/**
 * Part 8: the mid-game company with a general manager and a site chief in Esenyurt who have
 * started projects and paid overtime, idle plots in Ataşehir and Beşiktaş for a bulk build, and a
 * fresh candidate list.
 */
export function managedState(): GameState {
  let s = midGameState();
  s = withCash(s, s.cash + 80_000_000_000n);
  for (const plot of plotsIn(s, 'istanbul-esenyurt').slice(0, 2)) s = buyPlot(s, plot.id);
  for (const plot of plotsIn(s, 'istanbul-besiktas').slice(0, 2)) s = buyPlot(s, plot.id);
  s = setPolicy(s, 'istanbul-esenyurt', {
    ...defaultPolicy(),
    subcontractors: ['standard', 'premium'],
    speedUp: true,
  });
  s = withManager(s, 'site_chief', 'risk_taker', 2, 'istanbul-esenyurt', 'Selin Aydın');
  s = withManager(s, 'general_manager', 'salesperson', 3, 'istanbul-esenyurt', 'Murat Koç');
  s = runManagers(s);
  s = advance(s, 40 * DAY);
  s = searchCandidates(s);
  return milestonesSeen(collectIncome(s));
}

/** The server's rich list as this page's account sees it. */
export async function serverRichList(page: Page): Promise<RichList> {
  const token = await page.evaluate(() => localStorage.getItem('tycoon.token'));
  const res = await page.request.get('/api/richlist', {
    headers: { authorization: `Bearer ${token ?? ''}` },
  });
  if (!res.ok()) throw new Error(`GET /api/richlist failed: ${res.status()}`);
  return parseRichList(await res.json());
}

/** Sets the cash of a test company, keeping its books consistent (opening cash moves too). */
export function withCash(state: GameState, cash: bigint): GameState {
  return {
    ...state,
    cash,
    ledger: { ...state.ledger, openingCash: state.ledger.openingCash + cash - state.cash },
  };
}

/** The game as the server has it now, for this page's account. */
export async function savedState(page: Page): Promise<GameState> {
  const token = await page.evaluate(() => localStorage.getItem('tycoon.token'));
  const res = await page.request.get('/api/game', {
    headers: { authorization: `Bearer ${token ?? ''}` },
  });
  if (!res.ok()) throw new Error(`GET /api/game failed: ${res.status()}`);
  return parseSnapshot(await res.text()).state;
}
