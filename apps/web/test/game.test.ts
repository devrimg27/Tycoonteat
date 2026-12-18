import { describe, expect, it } from 'vitest';
import { formatTL } from '@tycoon/economy';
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
import { drawnFloors, unitCountsByProject } from '../src/screens/ProjectsScreen';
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
    targetBuyer: 'family',
    saleMode: 'hold',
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
    expect(texts).toContain('Ataşehir teslimatı itibarını artırdı: +%2,5.');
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
    expect(messageText(s, { ...base, kind: 'reputation', detail: '-120' })).toBe(
      ' teslimatı itibarını düşürdü: −%1,2.',
    );
    expect(messageText(s, { ...base, kind: 'reputation' })).toBe(
      ' teslimatı itibarını artırdı: +%0.',
    );
    expect(messageText(s, { ...base, kind: 'office_closed' })).toBe(
      ' satış ofisi kapandı: satılacak daire kalmadı.',
    );
    expect(messageText(s, { ...base, kind: 'loan_taken', amount: 100_000_000n })).toBe(
      `Banka krediyi hesabına yatırdı: ${formatTL(100_000_000n)}.`,
    );
    expect(messageText(s, { ...base, kind: 'loan_repaid' })).toBe(
      'Kredi kapandı. Bankaya ödenen: ₺0.',
    );
    expect(messageText(s, { ...base, kind: 'loan_late' })).toBe(
      'Kredi vadesinde nakit yetmedi! Banka ₺0 çekti; kredi notun düştü.',
    );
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
    expect(items[0]).toBe(messageText(s, s.inbox.at(-1)!));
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
      targetBuyer: 'family',
      saleMode: 'hold',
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
    expect(screenFromHash('#/projeler/tasarla/p3')).toBe('projects');
    expect(screenFromHash('#/projeler/pr9')).toBe('projects');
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
  });
});

describe('sales view helpers', () => {
  it('quotes every unit type of a project from game-core listing terms', async () => {
    const { typeQuotes } = await import('../src/game/sales');
    const { listingDays, referencePrice, setPricing } = await import('@tycoon/game-core');
    let s = newGame({ seed: 4, companyName: 'Test' });
    s = { ...s, cash: 10n ** 14n };
    const plot = Object.values(s.plots).find((p) => p.districtId === 'kadikoy')!;
    s = startProject(buyPlot(s, plot.id), {
      plotId: plot.id,
      mix: { '1+1': 2, '2+1': 1, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    const project = Object.values(s.projects)[0]!;
    s = setPricing(s, project.id, '1+1', 500);
    const quotes = typeQuotes(s, s.projects[project.id]!);
    expect(quotes.map((q) => [q.type, q.left, q.premiumBp])).toEqual([
      ['1+1', 2, 500],
      ['2+1', 1, 0],
    ]);
    const unit = s.units[project.unitIds[0]!]!;
    const input = {
      nowMs: s.nowMs,
      msPerGameDay: s.msPerGameDay,
      reputationBp: s.reputationBp,
      district: s.districts.kadikoy!,
      project: s.projects[project.id]!,
      unit,
      listed: 0,
      askingPremiumBp: 500,
      disclose: false,
    };
    expect(quotes[0]!.price).toBe(referencePrice(input));
    expect(quotes[0]!.days).toBe(listingDays(input));
    const sold = sellUnit(s, project.unitIds[2]!);
    expect(typeQuotes(sold, sold.projects[project.id]!)[1]).toMatchObject({ left: 0, price: 0n });
    expect(typeQuotes({ ...s, districts: {} }, s.projects[project.id]!)).toEqual([]);
  });

  it('formats rates and speed and sizes loans', async () => {
    const { askForBp, daysFromNow, loanAmountAt, loanQuote, rateText, speedFactorText } =
      await import('../src/game/sales');
    expect(rateText(2_500)).toBe('25');
    expect(rateText(2_450)).toBe('24,5');
    expect(speedFactorText(5_000)).toBe('1,00');
    expect(speedFactorText(10_000)).toBe('1,30');
    expect(askForBp(1_000_000n, 11_000)).toBe(1_100_000n);
    const s = { ...newGame({ seed: 1, companyName: 'A' }), nowMs: DAY * 3 };
    expect(daysFromNow(s, DAY * 5 + 1)).toBe(3);
    expect(daysFromNow(s, 0)).toBe(0);
    expect(loanAmountAt(5_000_000n, 50, 100)).toBe(10_000_000n);
    expect(loanAmountAt(1_010_000_000n, 0, 100)).toBe(10_000_000n);
    expect(loanAmountAt(1_010_000_000n, 100, 100)).toBe(1_010_000_000n);
    expect(loanAmountAt(1_010_000_000n, 50, 100)).toBe(510_000_000n);
    expect(loanQuote(100_000_000n, 1_800, 12)).toEqual({
      principal: 100_000_000n,
      fee: 1_000_000n,
      interest: 18_000_000n,
      dueTotal: 118_000_000n,
    });
  });

  it('milestone card text comes from the state', async () => {
    const { milestoneCardData } = await import('../src/components/MilestoneCard');
    const s = played();
    expect(milestoneCardData(s, 'first_building')).toMatchObject({
      kind: 'first_building',
      title: 'İlk binan tamamlandı!',
      company: 'Test',
    });
    expect(milestoneCardData(s, 'first_million').day).toBe('Gün 0');
  });
});
