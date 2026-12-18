import { describe, expect, it } from 'vitest';
import {
  advance,
  buyPlot,
  collectIncome,
  commissionSurvey,
  newGame,
  rentUnit,
  saveGame,
  sellUnit,
  startProject,
  type GameState,
  type InboxMessage,
} from '@tycoon/game-core';
import { messageText } from '../src/game/messages';
import { listingsByDistrict, tickerItems } from '../src/game/ticker';
import { indexedDbStorage, type SaveStorage, type StoredSave } from '../src/game/storage';
import { restoreOrCreate, randomSeed } from '../src/game/GameContext';
import { districtSummaries } from '../src/screens/CityScreen';
import { drawnFloors, progressBp, unitCountsByProject } from '../src/screens/ProjectsScreen';
import { screenFromHash, SCREEN_META } from '../src/screens/routes';

const DAY = 60_000;

/** A small played game: survey, one finished project with sold and rented units, rent collected. */
function played(): GameState {
  let s = newGame({ seed: 4, companyName: 'Test' });
  s = { ...s, cash: 10n ** 14n };
  const plot = Object.values(s.plots).find((p) => p.districtId === 'atasehir')!;
  s = commissionSurvey(s, plot.id, 'detailed');
  s = buyPlot(s, plot.id);
  s = startProject(s, {
    plotId: plot.id,
    mix: { '1+1': 2, '2+1': 2, '3+1': 0, luxury: 0 },
    quality: 'standard',
    subcontractor: 'premium',
    amenities: [],
  });
  const project = Object.values(s.projects)[0]!;
  s = sellUnit(s, project.unitIds[0]!);
  s = advance(s, project.finishAtMs - s.nowMs);
  s = rentUnit(s, project.unitIds[1]!);
  s = sellUnit(s, project.unitIds[2]!);
  s = advance(s, 60 * DAY);
  return collectIncome(s);
}

describe('messageText', () => {
  it('renders every message kind in Turkish', () => {
    const s = played();
    const texts = s.inbox.map((m) => messageText(s, m));
    expect(texts[0]).toContain('hoş geldin');
    expect(
      texts.some((t) =>
        /Arsa #\d+ zemin etüdü tamamlandı: (Kaya|Sağlam|Yumuşak kil|Dolgu)\./.test(t),
      ),
    ).toBe(true);
    expect(texts).toContain('Ataşehir projen tamamlandı. 4 daire teslime hazır.');
    expect(texts.some((t) => /^1\+1 dairen satıldı \(Ataşehir\): ₺/.test(t))).toBe(true);
    expect(texts.some((t) => /^Arsa #\d+ \(Ataşehir\) artık senin\. Ödenen: ₺/.test(t))).toBe(true);
    expect(texts.at(-1)).toMatch(/^Kira tahsil edildi: ₺/);
  });
  it('degrades gracefully for references that no longer exist', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const base: InboxMessage = {
      id: 'm1',
      atMs: 0,
      kind: 'unit_sold',
      refId: 'u404',
      amount: null,
      read: false,
    };
    expect(messageText(s, base)).toBe(' dairen satıldı (): ₺0.');
    expect(messageText(s, { ...base, kind: 'construction_done', refId: null })).toBe(
      ' projen tamamlandı. 0 daire teslime hazır.',
    );
    expect(messageText(s, { ...base, kind: 'survey_done', refId: 'p1' })).toBe(
      'Arsa #1 zemin etüdü tamamlandı: .',
    );
    expect(messageText(s, { ...base, kind: 'rent_collected' })).toBe('Kira tahsil edildi: ₺0.');
    expect(messageText(s, { ...base, kind: 'plot_bought', refId: 'p404' })).toBe(
      'Arsa #404 () artık senin. Ödenen: ₺0.',
    );
  });
});

describe('ticker', () => {
  it('lists latest news, the reference rate and every district from real state', () => {
    const s = played();
    const items = tickerItems(s);
    expect(items).toHaveLength(3 + 1 + 5);
    expect(items[0]).toMatch(/^Kira tahsil edildi/);
    expect(items[3]).toBe('USD/TRY ₺42,50 (referans kur)');
    expect(items[4]).toBe('Kadıköy: 2+1 ₺110.000/m² · aylık talep 30 daire · satışta 0 ilan');
  });
  it('counts listings per district', () => {
    let s = newGame({ seed: 4, companyName: 'Test' });
    s = { ...s, cash: 10n ** 14n };
    const plot = Object.values(s.plots).find((p) => p.districtId === 'kadikoy')!;
    s = startProject(buyPlot(s, plot.id), {
      plotId: plot.id,
      mix: { '1+1': 2, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
    });
    const [a] = Object.values(s.projects)[0]!.unitIds;
    expect(listingsByDistrict(sellUnit(s, a!))).toEqual({ kadikoy: 1 });
  });
});

describe('IndexedDB storage', () => {
  it('saves, loads and clears the current save', async () => {
    const storage = indexedDbStorage();
    await storage.clear();
    expect(await storage.load()).toBeNull();
    await storage.save({ json: '{"a":1}', savedAtRealMs: 5 });
    expect(await storage.load()).toEqual({ json: '{"a":1}', savedAtRealMs: 5 });
    await storage.clear();
    expect(await storage.load()).toBeNull();
  });
});

function memoryStorage(initial: StoredSave | null): SaveStorage {
  let value = initial;
  return {
    load: async () => value,
    save: async (s) => {
      value = s;
    },
    clear: async () => {
      value = null;
    },
  };
}

describe('restoreOrCreate', () => {
  it('starts a new game when there is no save', async () => {
    const s = await restoreOrCreate(memoryStorage(null), 1_000, 99);
    expect(s.seed).toBe(99);
    expect(s.company.name).toBe('Konteyner İnşaat');
    expect(s.nowMs).toBe(0);
  });
  it('advances a save by the real time since it was written (never backwards)', async () => {
    const saved = newGame({ seed: 1, companyName: 'A' });
    const json = saveGame(saved);
    expect(
      (await restoreOrCreate(memoryStorage({ json, savedAtRealMs: 1_000 }), 1_000 + 3 * DAY, 0))
        .nowMs,
    ).toBe(3 * DAY);
    expect(
      (await restoreOrCreate(memoryStorage({ json, savedAtRealMs: 5_000 }), 1_000, 0)).nowMs,
    ).toBe(0);
  });
  it('randomSeed returns a 32-bit integer', () => {
    const seed = randomSeed();
    expect(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32).toBe(true);
  });
});

describe('screen helpers', () => {
  it('maps hashes to screens', () => {
    expect(screenFromHash('#/arsalar')).toBe('plots');
    expect(screenFromHash('')).toBe('city');
    expect(screenFromHash('#/nope')).toBe('city');
    expect(SCREEN_META.rich.label).toBe('Zenginler');
  });
  it('summarises districts and projects', () => {
    const s = played();
    const atasehir = districtSummaries(s).find((d) => d.id === 'atasehir')!;
    expect(atasehir).toMatchObject({ plots: 1, activeSites: 0, buildings: 1, units: 4 });
    const project = Object.values(s.projects)[0]!;
    expect(unitCountsByProject(s).get(project.id)).toEqual({
      unsold: 1,
      listed: 0,
      sold: 2,
      rented: 1,
      landowner: 0,
    });
    expect(drawnFloors(s, project)).toBe(2);
    expect(progressBp(s, project)).toBe(10_000);
    const half = { ...project, status: 'under_construction' as const };
    const mid = { ...s, nowMs: (project.startedAtMs + project.finishAtMs) / 2 };
    expect(progressBp(mid, half)).toBe(5_000);
  });
});
