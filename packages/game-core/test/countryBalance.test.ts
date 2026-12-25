import { describe, expect, it } from 'vitest';
import {
  COUNTRY_UNLOCK,
  INVESTMENT_KINDS,
  TARGET_BUYERS,
  buildableAreaM2,
  investmentTier,
  maxPatternUnits,
  patternMix,
  type InvestmentKind,
} from '@tycoon/economy';
import {
  GameError,
  allowedDistricts,
  buildFacility,
  buyPlot,
  closeSalesOffice,
  collectIncome,
  countryQuote,
  facilityQuote,
  hasUnitsToSell,
  marketDistrict,
  netWorth,
  newGame,
  nextTierCheck,
  openSalesOffice,
  openTier,
  passTime,
  rentUnit,
  startProject,
  unitValueWith,
  type GameState,
} from '../src/index';
import { DAY } from './helpers';

const REAL_DAY = 1_440; // game days in a real day
const VISIT = 60; // the player looks in once an hour, day and night

/** `fn`, or null when the game refuses it. */
function attempt(fn: () => GameState): GameState | null {
  try {
    return fn();
  } catch (e) {
    if (e instanceof GameError) return null;
    throw e;
  }
}

/** Opens tiers and keeps buying the facility that pays back fastest. */
function invest(state: GameState): GameState {
  let s = state;
  for (;;) {
    const check = nextTierCheck(s);
    if (check?.runsPrevious && check.reputationOk && s.cash > check.fee * 2n) {
      s = openTier(s, check.tier);
      continue;
    }
    let best: { kind: InvestmentKind; payback: number; districtId: string } | null = null;
    for (const kind of INVESTMENT_KINDS) {
      const districtId = allowedDistricts(s, kind)[0];
      if (investmentTier(kind) > s.investmentTier || districtId === undefined) continue;
      const quote = facilityQuote(s, kind);
      const payback = Number(quote.cost) / Number(quote.monthlyIncome);
      if (best === null || payback < best.payback) best = { kind, payback, districtId };
    }
    const pick = best;
    const next = pick && attempt(() => buildFacility(s, pick.kind, pick.districtId));
    if (!next) return s;
    s = next;
  }
}

/** The best project the company can pay for on a market plot, with its sales office open. */
function bestProject(s: GameState): GameState | null {
  let best: { ratio: number; state: GameState } | null = null;
  for (const plot of Object.values(s.plots)) {
    if (plot.owner !== 'market' || plot.auction !== null || plot.askingPrice > s.cash) continue;
    const market = marketDistrict(s, plot.districtId);
    for (const buyer of TARGET_BUYERS) {
      for (const share of [1, 0.6, 0.3]) {
        const units = Math.floor(maxPatternUnits(buyer, buildableAreaM2(plot.spec)) * share);
        if (units < 1) continue;
        const started = attempt(() => {
          const next = startProject(buyPlot(s, plot.id), {
            plotId: plot.id,
            mix: patternMix(buyer, units),
            quality: 'standard',
            subcontractor: 'standard',
            amenities: [],
            targetBuyer: buyer,
            saleMode: 'completion',
          });
          const project = Object.values(next.projects).find((p) => p.plotId === plot.id)!;
          return openSalesOffice(next, project.id);
        });
        if (started === null) continue;
        const project = Object.values(started.projects).find((p) => p.plotId === plot.id)!;
        const revenue = project.unitIds.reduce(
          (sum, id, listed) => sum + unitValueWith(market, started.units[id]!, listed),
          0n,
        );
        const ratio = Number(revenue) / Number(s.cash - started.cash);
        if (ratio < 1.17 || (best !== null && ratio <= best.ratio)) continue;
        best = { ratio, state: started };
      }
    }
  }
  return best?.state ?? null;
}

/** Up to six sites at a time; flats nobody buys within 90 days are let. */
function housing(state: GameState): GameState {
  let s = state;
  for (const p of Object.values(s.projects)) {
    if (p.status !== 'completed' || s.nowMs - p.finishAtMs < 90 * DAY) continue;
    for (const id of p.unitIds) {
      if (s.units[id]!.status === 'unsold') s = attempt(() => rentUnit(s, id)) ?? s;
    }
    if (s.projects[p.id]!.salesOffice && !hasUnitsToSell(s, p)) s = closeSalesOffice(s, p.id);
  }
  let running = Object.values(s.projects).filter((p) => p.status === 'under_construction').length;
  for (; running < 6; running++) {
    const next = bestProject(s);
    if (next === null) break;
    s = next;
  }
  return s;
}

/**
 * A strong company from İzmir, tended every hour around the clock. It puts every lira to work until
 * `investUntil` (real days), then only saves for a country. Returns the real day on which it can
 * first pay for one (cash), and the first on which even selling everything would do (worth).
 */
function daysToCountry(investUntil: number, untilDay: number): { cash: number; worth: number } {
  let s = newGame({ seed: 5, companyName: 'Hızlı Yapı', provinceId: 'izmir' });
  let worth = Infinity;
  for (let day = 0; day <= untilDay * REAL_DAY; day += VISIT) {
    const { price } = countryQuote(s);
    if (worth === Infinity && netWorth(s).total >= price) worth = day / REAL_DAY;
    if (s.cash >= price) return { cash: day / REAL_DAY, worth };
    if (day < investUntil * REAL_DAY) {
      s = invest(s);
      if (Object.keys(s.facilities).length < 12) s = housing(s);
    }
    s = collectIncome(passTime(s, VISIT * DAY));
  }
  return { cash: Infinity, worth };
}

describe('country price', () => {
  it('takes a strong company at least ten real days', () => {
    // Growing all the time: the price keeps ahead of everything the company owns.
    const growing = daysToCountry(10, 10);
    expect(growing.worth).toBe(Infinity);
    // Growing for two days, then saving: the first country comes after ten days, not never.
    const saving = daysToCountry(2, 16);
    expect(saving.cash).toBeGreaterThanOrEqual(10);
    expect(saving.cash).toBeLessThanOrEqual(16);
  }, 120_000);

  it('keeps a price for a company that stands still', () => {
    expect(countryQuote(newGame({ seed: 5, companyName: 'Yeni' })).price).toBe(
      COUNTRY_UNLOCK.floor,
    );
  });
});
