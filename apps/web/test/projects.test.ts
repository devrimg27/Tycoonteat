import { describe, expect, it } from 'vitest';
import { buildableAreaM2 } from '@tycoon/economy';
import {
  advance,
  buyPlot,
  hasOpenDefect,
  mixGrossM2,
  newGame,
  projectCost,
  sellUnit,
  startProject,
  type GameState,
  type Plot,
  type Project,
} from '@tycoon/game-core';
import { bulkRentable, bulkSellable } from '../src/components/ProjectDetail';
import { fitText } from '../src/components/ProjectDesigner';
import { messageText } from '../src/game/messages';
import {
  EMPTY_MIX,
  areaUsedBp,
  canAddUnit,
  currentPhase,
  dayNumber,
  defaultDesign,
  extraCosts,
  mixUnits,
  phaseSteps,
  projectHash,
  projectView,
  revealedEvents,
  workProgress,
} from '../src/game/projects';

function bigPlot(s: GameState): Plot {
  return Object.values(s.plots).reduce((best, p) =>
    p.spec.areaM2 * p.spec.emsalBp > best.spec.areaM2 * best.spec.emsalBp ? p : best,
  );
}

/** A started project for a seed, with a cheap subcontractor so events and defects happen. */
function started(seed: number): { s: GameState; project: Project } {
  let s = { ...newGame({ seed, companyName: 'Test' }), cash: 10n ** 14n };
  const plot = bigPlot(s);
  s = buyPlot(s, plot.id);
  s = startProject(s, {
    ...defaultDesign(s, s.plots[plot.id]!),
    subcontractor: 'cheap',
    quality: 'economy',
    mix: { ...EMPTY_MIX, '1+1': 6, '2+1': 6 },
  });
  return { s, project: Object.values(s.projects)[0]! };
}

function findStarted(predicate: (r: { s: GameState; project: Project }) => boolean) {
  for (let seed = 1; seed < 300; seed++) {
    const r = started(seed);
    if (predicate(r)) return r;
  }
  throw new Error('no seed');
}

describe('design helpers', () => {
  it('start from a 2+1 design that fits the plot and the cash', () => {
    const s = { ...newGame({ seed: 3, companyName: 'Test' }), cash: 10n ** 15n };
    const plot = bigPlot(s);
    const design = defaultDesign(s, plot);
    expect(canAddUnit(plot, design.mix, '2+1')).toBe(false);
    const poor = { ...s, cash: projectCost(s, { ...design, mix: { ...EMPTY_MIX, '2+1': 3 } }) };
    expect(defaultDesign(poor, plot).mix['2+1']).toBe(3);
    expect(defaultDesign({ ...s, cash: 0n }, plot).mix['2+1']).toBe(1);
    expect(design).toMatchObject({
      plotId: plot.id,
      saleMode: 'completion',
      targetBuyer: 'family',
    });
    expect(design.mix['2+1']).toBeGreaterThan(0);
    expect(mixGrossM2(design.mix)).toBeLessThanOrEqual(buildableAreaM2(plot.spec));
    expect(mixUnits(design.mix)).toBe(design.mix['2+1']);
    expect(areaUsedBp(plot, EMPTY_MIX)).toBe(0);
    expect(areaUsedBp(plot, { ...EMPTY_MIX, luxury: 10_000 })).toBe(10_000);
    expect(canAddUnit(plot, EMPTY_MIX, '1+1')).toBe(true);
    expect(canAddUnit(plot, { ...EMPTY_MIX, luxury: 10_000 }, '1+1')).toBe(false);
    const tiny = { ...plot, spec: { ...plot.spec, areaM2: 0 } };
    expect(areaUsedBp(tiny, EMPTY_MIX)).toBe(10_000);
    expect(defaultDesign(s, tiny).mix['2+1']).toBe(1);
  });
  it('formats buyer fit around neutral', () => {
    expect(fitText(10_400)).toBe('+%4');
    expect(fitText(10_000)).toBe('+%0');
    expect(fitText(9_650)).toBe('−%3,5');
  });
  it('routes the Projeler sub-views', () => {
    expect(projectView('#/projeler')).toEqual({ kind: 'list' });
    expect(projectView('#/projeler/')).toEqual({ kind: 'list' });
    expect(projectView('#/projeler/is-masasi')).toEqual({ kind: 'desk' });
    expect(projectView(projectHash.design('p4'))).toEqual({ kind: 'design', plotId: 'p4' });
    expect(projectView('#/projeler/tasarla')).toEqual({ kind: 'detail', projectId: 'tasarla' });
    expect(projectView(projectHash.detail('pr7'))).toEqual({ kind: 'detail', projectId: 'pr7' });
    expect(projectHash.list).toBe('#/projeler');
  });
});

describe('construction progress', () => {
  it('runs through the phases and stops during revealed delays', () => {
    const { s, project } = findStarted((r) =>
      r.project.siteEvents.some((e) => e.delayDays > 0 && e.atMs > r.project.startedAtMs),
    );
    expect(workProgress(s, project)).toBe(0);
    expect(currentPhase(s, project)).toBe('foundation');
    expect(phaseSteps(s, project).map((p) => p.status)).toEqual(['active', 'todo', 'todo', 'todo']);
    const event = project.siteEvents.find((e) => e.delayDays > 0 && e.atMs > project.startedAtMs)!;
    const at = advance(s, event.atMs - s.nowMs);
    const during = advance(at, s.msPerGameDay);
    const p1 = at.projects[project.id]!;
    expect(revealedEvents(p1).length).toBeGreaterThan(0);
    expect(workProgress(during, during.projects[project.id]!)).toBe(workProgress(at, p1));
    expect(extraCosts(p1)).toBe(revealedEvents(p1).reduce((sum, e) => sum + e.extraCost, 0n));
    const done = advance(s, project.finishAtMs - s.nowMs);
    const finished = done.projects[project.id]!;
    expect(workProgress(done, finished)).toBe(10_000);
    expect(currentPhase(done, finished)).toBeNull();
    expect(phaseSteps(done, finished).every((p) => p.status === 'done')).toBe(true);
    expect(dayNumber(done, 0)).toBe(1);
  });
});

describe('unit actions and messages', () => {
  it('bulk actions skip units with an open defect, and every new message has Turkish text', () => {
    const r = findStarted(
      (x) =>
        x.project.siteEvents.some((e) => e.extraCost > 0n) &&
        x.project.unitIds.some((id) => x.s.units[id]!.defect !== null),
    );
    expect(bulkRentable(r.s, r.project)).toEqual([]);
    let s = advance(r.s, r.project.finishAtMs - r.s.nowMs);
    const project = s.projects[r.project.id]!;
    const open = project.unitIds.filter((id) => hasOpenDefect(s.units[id]!));
    expect(open.length).toBeGreaterThan(0);
    const sellable = bulkSellable(s, project);
    expect(sellable.some((id) => open.includes(id))).toBe(false);
    expect(bulkRentable(s, project)).toEqual(sellable);
    // Sell one defective unit without disclosure and wait for the complaint.
    s = sellUnit(s, open[0]!);
    s = advance(s, 200 * s.msPerGameDay);
    const texts = s.inbox.map((m) => messageText(s, m));
    expect(texts.some((t) => t.includes('projesinde inşaat başladı'))).toBe(true);
    expect(texts.some((t) => t.includes('şantiyesi:') && t.includes('Ek maliyet'))).toBe(true);
    expect(texts.some((t) => /teslim denetimi: \d+ dairede gizli kusur bulundu/.test(t))).toBe(
      true,
    );
    expect(texts.some((t) => t.includes('tazminat aldı. İtibarın düştü.'))).toBe(true);
  });
  it('renders site events without cost or delay and messages about unknown entities', () => {
    const s = newGame({ seed: 1, companyName: 'Test' });
    const base = { id: 'm1', atMs: 0, read: false, refId: 'x', amount: null };
    expect(messageText(s, { ...base, kind: 'site_event', detail: 'rain' })).toBe(
      ' şantiyesi: Şiddetli yağmur işi durdurdu.',
    );
    expect(messageText(s, { ...base, kind: 'defects_found' })).toContain('0 dairede');
    expect(messageText(s, { ...base, kind: 'complaint' })).toContain('dairenin alıcısı');
    expect(messageText(s, { ...base, kind: 'construction_started' })).toContain('0 daire');
  });
});

describe('units table pages', () => {
  it('splits rows into pages of UNITS_PER_PAGE', async () => {
    const { pageCount, UNITS_PER_PAGE } = await import('../src/components/ProjectDetail');
    expect(pageCount(0)).toBe(1);
    expect(pageCount(UNITS_PER_PAGE)).toBe(1);
    expect(pageCount(UNITS_PER_PAGE + 1)).toBe(2);
  });
});
