import { describe, expect, it } from 'vitest';
import {
  ABROAD_COUNTRIES,
  ABROAD_PEOPLE,
  ABROAD_SEISMIC,
  ABROAD_SITES,
  BP_ONE,
  CRISES,
  INVESTMENT_KINDS,
  LOANS,
  LOCAL_RIVALS,
  REGIONAL_KINDS,
  buildableAreaM2,
  constructionCostIndexBp,
  costLevelBp,
  createRng,
  homeLevelBp,
  isStateWork,
  maxPatternUnits,
  patternMix,
  siteRule,
  surveyCost,
  tierLicenceFee,
  titleDeedFee,
  type AbroadCountry,
} from '@tycoon/economy';
import {
  ABROAD_PROVINCES,
  GameError,
  advance,
  allowedDistricts,
  armStartCash,
  auctionTotal,
  bankOffer,
  baseCostPerM2,
  buyPlot,
  commissionSurvey,
  countryProvinces,
  daskQuote,
  facilityQuote,
  findDistrict,
  insureBuilding,
  loadGame,
  marketCostIndexBp,
  newBranch,
  newGame,
  nextTierCheck,
  ownCostIndexBp,
  personName,
  previewProject,
  provinceDistricts,
  saveGame,
  searchCandidates,
  startProject,
  strikeCrisis,
  surveyPrice,
  tenderRival,
  withEntries,
  type GameState,
} from '../src/index';

import { DAY, calm, richGame } from './helpers';

/** A branch with money; `seed` picks its plots. */
function branch(country: AbroadCountry, seed = 3, cash = 10n ** 15n): GameState {
  const s = newBranch(country, { seed, companyName: 'Test İnşaat' });
  return withEntries(s, [{ flow: 'transfer', amount: cash }]);
}

/**
 * What the capital's plots bring: per plot the most profitable size of a family building; the
 * average margin (bp of the money put in) and the average money put in.
 */
function economics(country: AbroadCountry | 'tr'): { marginBp: number; money: bigint } {
  const s = country === 'tr' ? newGame({ seed: 5, companyName: 'T' }) : branch(country, 5, 1n);
  let profit = 0n;
  let money = 0n;
  let count = 0n;
  for (const plot of Object.values(s.plots)) {
    const most = maxPatternUnits('family', buildableAreaM2(plot.spec));
    const previews = [0.1, 0.2, 0.3, 0.45, 0.6, 0.8, 1].map((share) =>
      previewProject(s, {
        plotId: plot.id,
        mix: patternMix('family', Math.max(1, Math.floor(most * share))),
        quality: 'standard',
        subcontractor: 'standard',
        amenities: [],
        targetBuyer: 'family',
        saleMode: 'completion',
      }),
    );
    const best = previews.reduce((x, y) => (y.profit > x.profit ? y : x));
    profit += best.profit;
    money += best.cost + plot.askingPrice;
    count += 1n;
  }
  return { marginBp: Number((profit * 10_000n) / money), money: money / count };
}

describe('the provinces named in the country profiles', () => {
  it('all exist', () => {
    const ids = new Set(ABROAD_PROVINCES.map((p) => p.id));
    for (const country of ABROAD_COUNTRIES) {
      const { base, ...lists } = ABROAD_SEISMIC[country];
      expect(['none', 'low', 'medium', 'high']).toContain(base);
      const slugs = [
        ...Object.values(lists).flat(),
        ...Object.values(ABROAD_SITES[country]).flat(),
      ];
      for (const slug of slugs)
        expect(ids.has(`${country}-${slug}`), `${country} ${slug}`).toBe(true);
      const seismic = Object.values(lists).flat();
      expect(new Set(seismic).size, country).toBe(seismic.length);
    }
  });

  it('each have a town for their plants, in every country', () => {
    for (const country of ABROAD_COUNTRIES) {
      const all = countryProvinces(country).flatMap((p) => provinceDistricts(p.id));
      const world = {
        ...branch(country),
        districts: Object.fromEntries(all.map((d) => [d.id, d])),
      } as unknown as GameState;
      for (const kind of INVESTMENT_KINDS) {
        const found = allowedDistricts(world, kind);
        if (isStateWork(kind)) expect(found).toEqual([]);
        else expect(found.length, `${country} ${kind}`).toBeGreaterThan(0);
        const regional = (REGIONAL_KINDS as readonly string[]).includes(kind);
        if (!regional) continue;
        const allowed = siteRule(kind, country)!.provinces!;
        for (const id of found) expect(allowed).toContain(findDistrict(id)!.provinceId);
      }
    }
  });
});

describe('prices abroad', () => {
  it('follow the country, and every country still pays a careful builder', () => {
    for (const country of ['tr', ...ABROAD_COUNTRIES] as const) {
      const { marginBp } = economics(country);
      expect(marginBp, country).toBeGreaterThan(700);
      expect(marginBp, country).toBeLessThan(3_500);
    }
    const least = (c: AbroadCountry) => economics(c).money;
    expect(least('us')).toBeGreaterThan(2n * least('in'));
    expect(least('gb')).toBeGreaterThan(3n * least('br'));
  });

  it('set building costs, surveys, licences and big investments', () => {
    const home = richGame();
    const us = { ...branch('us'), market: home.market };
    const index = constructionCostIndexBp(us.market);
    expect(marketCostIndexBp(home)).toBe(index);
    expect(marketCostIndexBp(us)).toBe(Math.round((index * costLevelBp('us')) / BP_ONE));
    expect(ownCostIndexBp(us)).toBe(marketCostIndexBp(us));
    expect(Number(baseCostPerM2(us)) / Number(baseCostPerM2(home))).toBeCloseTo(2.6, 2);
    const plot = Object.values(us.plots)[0]!;
    const price = surveyPrice(us, plot, 'detailed');
    expect(Number(price)).toBeCloseTo(2.6 * Number(surveyCost('detailed', plot.spec.areaM2)), -2);
    expect(commissionSurvey(us, plot.id, 'detailed').cash).toBe(us.cash - price);
    expect(nextTierCheck(us)!.fee).toBe(tierLicenceFee(2, 'us'));
    const there = facilityQuote(us, 'technopark');
    const here = facilityQuote(home, 'technopark');
    expect(Number(there.cost) / Number(here.cost)).toBeCloseTo(2.6, 2);
    expect(Number(there.monthlyIncome) / Number(here.monthlyIncome)).toBeCloseTo(3.25, 2);
    expect(facilityQuote(branch('de'), 'park').buildDays).toBe(25);
  });

  it('charge the country’s fees and interest', () => {
    const gb = branch('gb');
    const plot = Object.values(gb.plots)[0]!;
    expect(gb.cash - buyPlot(gb, plot.id).cash).toBe(
      plot.askingPrice + titleDeedFee(plot.askingPrice, 'gb').buyer,
    );
    expect(auctionTotal(1_000n, 'gb')).toBe(1_050n);
    expect(auctionTotal(1_000n)).toBe(1_020n);
    const jp = bankOffer(branch('jp'));
    expect(jp.rateBp).toBe(
      LOANS.baseRateBp + (LOANS.maxScore - jp.score) * LOANS.spreadBpPerPoint - 1_000,
    );
  });

  it('sell luxury homes dearer in Italy', () => {
    const ratio = (id: string) => {
      const s = branch(id.slice(0, 2) as AbroadCountry);
      const { demand } = Object.values(s.districts)[0]!;
      return Number(demand.luxury.pricePerM2) / Number(demand['2+1'].pricePerM2);
    };
    expect(ratio('it') / ratio('fr')).toBeCloseTo(1.15, 2);
  });

  it('build slower in Germany, as the preview says', () => {
    const s = branch('de');
    const plot = Object.values(s.plots)[0]!;
    const input = {
      plotId: plot.id,
      mix: patternMix('family', 3),
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'completion',
    } as const;
    const days = previewProject(s, { ...input, amenities: [] }).durationDays;
    const started = startProject(buyPlot(s, plot.id), { ...input, amenities: [] });
    expect(Object.values(started.projects)[0]!.durationDays).toBe(days);
    const british = branch('gb');
    const there = previewProject(british, {
      ...input,
      amenities: [],
      plotId: Object.values(british.plots)[0]!.id,
    }).durationDays;
    expect(days).toBe(Math.round(there * 1.25));
  });
});

describe('people and rivals abroad', () => {
  it('have local names', () => {
    const s = branch('fr');
    const { first, last } = ABROAD_PEOPLE.fr;
    const local = (name: string) => {
      const [given, family] = name.split(' ');
      expect(first).toContain(given);
      expect(last).toContain(family);
    };
    for (const plot of Object.values(s.plots)) local(plot.seller!.name);
    for (const c of searchCandidates(s).candidates) local(c.name);
    expect(personName(createRng(1), 'tr')).toMatch(/^\S+ \S+$/);
  });

  it('compete for plots with companies of the country only', () => {
    const s = branch('es');
    const ids = LOCAL_RIVALS.es.map((r) => r.id);
    expect(Object.keys(s.rivalry.arms)).toEqual(ids);
    expect(armStartCash(ids[0]!)).toBe(
      (armStartCash('npc-lodos') * BigInt(homeLevelBp('es'))) / 10_000n,
    );
    expect(tenderRival(s)).toBeNull();
    // Years of play: plots are won, sold and listed anew, always among the local companies.
    const later = advance(s, 900 * DAY);
    const seen = new Set<string>();
    for (const plot of Object.values(later.plots)) {
      if (plot.rival !== null) seen.add(plot.rival.rivalId);
      if (plot.auction?.rivalId) seen.add(plot.auction.rivalId);
    }
    expect(seen.size).toBeGreaterThan(0);
    for (const id of seen) expect(ids).toContain(id);
    expect(Object.keys(later.rivalry.arms).sort()).toEqual([...ids].sort());
    expect(later.desk.made).toBeGreaterThan(0);
  });
});

describe('earthquakes abroad', () => {
  it('never strike London, and need no insurance there', () => {
    const base = branch('gb');
    const plot = Object.values(base.plots)[0]!;
    const started = startProject(buyPlot(base, plot.id), {
      plotId: plot.id,
      mix: patternMix('family', 3),
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    const done = advance(calm(started), 300 * DAY);
    const id = Object.keys(done.buildings)[0]!;
    const quote = daskQuote(done, id);
    expect(quote).toMatchObject({ risk: 'none', premium: 0n, canBuy: false });
    expect(quote.value).toBeGreaterThan(0n);
    expect(() => insureBuilding(done, id)).toThrow(GameError);
    let s = done;
    for (let i = 0; i < 40; i++) s = strikeCrisis(s);
    expect(s.hazards.quakes).toEqual([]);
  });

  it('strike Japan more often than Türkiye', () => {
    const quakes = (s: GameState) => {
      let n = 0;
      let at = s;
      for (let i = 0; i < 150; i++) {
        const before = at.inbox.filter((m) => m.kind === 'quake').length;
        at = strikeCrisis(at);
        n += at.inbox.filter((m) => m.kind === 'quake').length - before;
      }
      return n;
    };
    const { earthquake, materials, rates } = CRISES.weights;
    expect(quakes(branch('jp')) / 150).toBeGreaterThan(
      earthquake / (earthquake + materials + rates) + 0.1,
    );
  });
});

describe('a branch saved before countries differed', () => {
  /** The branch as schema 19 kept it: home prices, Turkish owners and rivals. */
  function old(country: AbroadCountry): Record<string, unknown> {
    const s = branch(country);
    const home = newGame({ seed: 3, companyName: 'T' });
    const [bought, taken, bidding] = Object.keys(s.plots) as [string, string, string];
    const owned = buyPlot(s, bought);
    const plots = Object.fromEntries(
      Object.entries(owned.plots).map(([id, p]) => [
        id,
        p.owner === 'player' ? p : { ...p, askingPrice: 5n },
      ]),
    );
    plots[taken] = { ...plots[taken]!, owner: 'rival', seller: null };
    plots[bidding] = {
      ...plots[bidding]!,
      auction: {
        kind: 'rival',
        opening: 5n,
        rivalId: 'npc-lodos',
        rivalMax: 9n,
        rivalBid: 5n,
        playerBid: null,
        endsAtMs: DAY,
      },
    };
    const districts = Object.fromEntries(
      Object.entries(s.districts).map(([id, d]) => [id, { ...d, landBasePricePerM2: 1n }]),
    );
    const save = { ...owned, plots, districts, rivalry: home.rivalry, schemaVersion: 19 };
    return JSON.parse(saveGame(save as GameState)) as Record<string, unknown>;
  }

  it('gets its country’s prices, owners and rivals, and keeps what the company has', () => {
    const fresh = branch('cn');
    const loaded = loadGame(JSON.stringify(old('cn')));
    expect(loaded.districts).toEqual(fresh.districts);
    expect(loaded.rivalry).toEqual(fresh.rivalry);
    expect(loaded.desk).toEqual(fresh.desk);
    for (const plot of Object.values(loaded.plots)) {
      const twin = fresh.plots[plot.id]!;
      if (plot.owner === 'player') {
        expect(plot.purchasePrice).toBeGreaterThan(0n);
        continue;
      }
      expect(plot).toMatchObject({ owner: 'market', auction: null, rival: twin.rival });
      expect(plot.askingPrice).toBe(twin.askingPrice);
      expect(ABROAD_PEOPLE.cn.last).toContain(plot.seller!.name.split(' ')[0]);
    }
    expect(Object.values(loaded.plots).filter((p) => p.owner === 'player')).toHaveLength(1);
    expect(() => advance(loaded, 400 * DAY)).not.toThrow();
  });

  it('leaves Türkiye alone and refuses a broken branch', () => {
    const home = richGame();
    const saved = JSON.parse(saveGame(home)) as object;
    expect(loadGame(JSON.stringify({ ...saved, schemaVersion: 19 }))).toEqual(home);
    expect(() => loadGame(JSON.stringify({ ...old('cn'), plots: [] }))).toThrow(GameError);
  });
});
