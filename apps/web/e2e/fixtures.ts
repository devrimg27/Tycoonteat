/** Game states for end-to-end tests, built with the real game-core reducers. */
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
  loadGame,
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
  s = { ...s, cash: s.cash * 45n };
  const esenyurt = plotsIn(s, 'esenyurt')[0]!;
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
  const kadikoy = plotsIn(s, 'kadikoy')[0]!;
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
  const atasehir = plotsIn(s, 'atasehir')[0]!;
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

/** Writes a save into the app's IndexedDB from a blank page on the same origin, then opens the app. */
export async function openWithSave(
  page: Page,
  state: GameState,
  savedAtRealMs?: number,
  hash = '',
): Promise<void> {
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
 * Moves the stored save `ms` real milliseconds into the past, as if the game had been closed for
 * that long, then reopens the app at `hash`. The app advances the state by the elapsed time.
 */
export async function rewindSave(page: Page, ms: number, hash: string): Promise<void> {
  await page.goto('/__blank');
  await page.evaluate(async (back) => {
    const open = indexedDB.open('tycoon', 1);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('saves', 'readwrite');
      const store = tx.objectStore('saves');
      const get = store.get('current');
      get.onsuccess = () => {
        const record = get.result as { json: string; savedAtRealMs: number };
        store.put({ json: record.json, savedAtRealMs: record.savedAtRealMs - back }, 'current');
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  }, ms);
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
export function cityState(count: number, daysApart = 1, districtId = 'kadikoy'): GameState {
  let s = newGame({ seed: 7, companyName: 'Şehir Holding' });
  s = { ...s, cash: 10n ** 15n };
  const template = Object.values(s.plots).find((p) => p.districtId === districtId)!;
  const emptyLots = Math.max(1, Math.floor(count / 20));
  const tiers: SubcontractorTier[] = ['premium', 'standard', 'cheap'];
  const qualities = ['economy', 'standard', 'premium', 'luxury'] as const;
  for (let i = 0; i < count; i++) {
    const id = `p${1000 + i}`;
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
    const plot = s.plots[`p${1000 + i}`]!;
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
  s = { ...s, cash: s.cash + 40_000_000_000n };
  for (const plot of plotsIn(s, 'esenyurt').slice(0, 2)) s = buyPlot(s, plot.id);
  for (const plot of plotsIn(s, 'besiktas').slice(0, 2)) s = buyPlot(s, plot.id);
  s = setPolicy(s, 'esenyurt', {
    ...defaultPolicy(),
    subcontractors: ['standard', 'premium'],
    speedUp: true,
  });
  s = withManager(s, 'site_chief', 'risk_taker', 2, 'esenyurt', 'Selin Aydın');
  s = withManager(s, 'general_manager', 'salesperson', 3, 'esenyurt', 'Murat Koç');
  s = runManagers(s);
  s = advance(s, 40 * DAY);
  s = searchCandidates(s);
  return milestonesSeen(collectIncome(s));
}

/** The game state the app has saved. */
export async function savedState(page: Page): Promise<GameState> {
  const json = await page.evaluate(async () => {
    const open = indexedDB.open('tycoon', 1);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const record = await new Promise<{ json: string }>((resolve, reject) => {
      const get = db.transaction('saves').objectStore('saves').get('current');
      get.onsuccess = () => resolve(get.result as { json: string });
      get.onerror = () => reject(get.error);
    });
    db.close();
    return record.json;
  });
  return loadGame(json);
}
