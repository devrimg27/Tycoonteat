import { describe, expect, it } from 'vitest';
import {
  ABROAD_COUNTRIES,
  COUNTRIES,
  COUNTRY_UNLOCK,
  LOANS,
  REGIONS,
  TRANSFER,
  provinceProductId,
  regionProductId,
  tl,
  toHome,
} from '@tycoon/economy';
import {
  ABROAD_DISTRICTS,
  ABROAD_PROVINCES,
  DISTRICTS,
  GameError,
  PROVINCES,
  WORLD_RECORDS,
  advance,
  allowedDistricts,
  bankOffer,
  branchBooks,
  buyPlot,
  cashFlowStatement,
  countryProvinces,
  countryQuote,
  currentEvent,
  earningPower,
  findDistrict,
  findProvince,
  foundHolding,
  grantCountry,
  grantProduct,
  holdingQuote,
  isSideGame,
  loadGame,
  milestoneGold,
  netWorth,
  newBranch,
  newChallengeGame,
  newGame,
  openCountry,
  openedCountries,
  passTime,
  provinceDistricts,
  provinceQuote,
  recordBranch,
  regionOf,
  saveGame,
  sendMoney,
  sendable,
  setMarket,
  startResearch,
  takeLoan,
  totalWorth,
  unlockProvince,
  unseenMilestone,
  withEntries,
  type GameErrorCode,
  type GameState,
} from '../src/index';
import { DAY, plotIn, richGame } from './helpers';

function code(fn: () => unknown): GameErrorCode | 'none' {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(GameError);
    return (e as GameError).code;
  }
  return 'none';
}

const branch = (country: (typeof ABROAD_COUNTRIES)[number] = 'de', cash = 0n): GameState => {
  const s = newBranch(country, { seed: 3, companyName: 'Test İnşaat' });
  return cash === 0n ? s : withEntries(s, [{ flow: 'transfer', amount: cash }]);
};
const trusted = (s: GameState): GameState => ({ ...s, reputationBp: COUNTRY_UNLOCK.reputationBp });

describe('world geography', () => {
  it('has every province of the twelve countries with unique ids and usable markets', () => {
    expect(ABROAD_PROVINCES).toHaveLength(579);
    expect(ABROAD_DISTRICTS).toHaveLength(2_849);
    const ids = [...PROVINCES, ...ABROAD_PROVINCES].map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const districts = [...DISTRICTS, ...ABROAD_DISTRICTS].map((d) => d.id);
    expect(new Set(districts).size).toBe(districts.length);
    for (const d of ABROAD_DISTRICTS) {
      expect(d.population).toBeGreaterThan(0);
      expect(d.landBasePricePerM2).toBeGreaterThan(0n);
      expect(d.unitPricePerM2).toBeGreaterThan(0n);
      expect(d.plots).toBeGreaterThan(0);
    }
  });

  it('lists the provinces of a country, each with one to five towns', () => {
    expect(countryProvinces('tr')).toEqual(PROVINCES);
    for (const country of ABROAD_COUNTRIES) {
      const provinces = countryProvinces(country);
      expect(provinces).toHaveLength(WORLD_RECORDS[country]!.length);
      for (const p of provinces) {
        expect(p).toMatchObject({ country, region: null, villages: 0 });
        const towns = provinceDistricts(p.id);
        expect(towns.length).toBeGreaterThanOrEqual(1);
        expect(towns.length).toBeLessThanOrEqual(5);
        // (Not their sum: Berlin and London are listed with their boroughs beside them.)
        for (const t of towns) expect(t.population).toBeLessThanOrEqual(p.population);
      }
      expect(provinces.some((p) => p.size === 'large')).toBe(true);
      expect(provinces.some((p) => p.size === 'small')).toBe(true);
      expect(findProvince(COUNTRIES[country].capital)?.country).toBe(country);
    }
  });

  it('finds provinces and districts abroad, outside the regions of Türkiye', () => {
    expect(findProvince('de-berlin')).toMatchObject({ name: 'Berlin', country: 'de', rail: true });
    const district = provinceDistricts('de-berlin')[0]!;
    expect(findDistrict(district.id)).toBe(district);
    expect(regionOf(district.id)).toBeNull();
  });
});

describe('opening a country', () => {
  it('is priced by profit over a floor that doubles with every country', () => {
    const s = richGame();
    expect(earningPower(s)).toBe(0n);
    expect(countryQuote(s)).toEqual({
      price: COUNTRY_UNLOCK.floor,
      minReputationBp: COUNTRY_UNLOCK.reputationBp,
      reputationOk: false,
      cashOk: true,
    });
    const two = grantCountry(grantCountry(s, 'us'), 'de');
    expect(countryQuote(two).price).toBe(COUNTRY_UNLOCK.floor * 4n);
  });

  it('counts branches in the price, and does not get cheaper by opening provinces', () => {
    const day = 360 * DAY;
    const s = { ...passTime(richGame(), day), reputationBp: 10_000 };
    const earned = withEntries(s, [{ flow: 'rent', amount: tl(720_000_000) }]);
    const before = earningPower(earned);
    expect(before).toBeGreaterThan(0n);
    expect(countryQuote(earned).price).toBeGreaterThan(COUNTRY_UNLOCK.floor);
    expect(earningPower(unlockProvince(earned, 'bayburt'))).toBe(before);
    const opened = grantCountry(earned, 'us');
    const known = opened.abroad.us!;
    const rich = { ...opened, abroad: { us: { ...known, dailyProfit: before } } };
    const price = Number(countryQuote(rich).price);
    expect(price / (2 * Number(countryQuote(earned).price))).toBeCloseTo(1, 3);
  });

  it('takes the price, records the branch and tells the player', () => {
    const s = trusted(richGame());
    const { price } = countryQuote(s);
    const next = openCountry(s, 'jp');
    expect(next.cash).toBe(s.cash - price);
    expect(next.abroad).toEqual({ jp: { openedAtMs: s.nowMs, worth: 0n, dailyProfit: 0n } });
    expect(next.inbox.at(-1)).toMatchObject({
      kind: 'country_opened',
      amount: price,
      detail: 'jp',
    });
    expect(cashFlowStatement(next, 'all').investing.lines).toEqual([
      { flow: 'country_open', amount: -price },
    ]);
    expect(loadGame(saveGame(next))).toEqual(next);
  });

  it('needs reputation and cash, a closed country and the main game', () => {
    const s = trusted(richGame());
    expect(code(() => openCountry(richGame(), 'us'))).toBe('TIER_REQUIREMENTS');
    expect(code(() => openCountry({ ...s, cash: 0n }, 'us'))).toBe('INSUFFICIENT_CASH');
    expect(code(() => openCountry(s, 'tr'))).toBe('NOT_FOUND');
    expect(code(() => openCountry(s, 5))).toBe('NOT_FOUND');
    expect(code(() => openCountry(openCountry(s, 'us'), 'us'))).toBe('ALREADY_OWNED');
    expect(code(() => openCountry(branch(), 'us'))).toBe('INVALID_INPUT');
    expect(code(() => grantCountry(newChallengeGame('2026-W51', 'A'), 'us'))).toBe('INVALID_INPUT');
  });

  it('opens a bought country without price or reputation', () => {
    const s = newGame({ seed: 1, companyName: 'A' });
    const next = grantProduct(s, 'country', 'br');
    expect(next.cash).toBe(s.cash);
    expect(next.inbox.at(-1)).toMatchObject({ kind: 'country_opened', amount: null });
    expect(code(() => grantProduct(next, 'country', 'br'))).toBe('ALREADY_OWNED');
    expect(code(() => grantProduct(next, 'country'))).toBe('NOT_FOUND');
  });

  it('lists countries in the order they were opened', () => {
    const later = passTime(grantCountry(richGame(), 'us'), DAY);
    expect(openedCountries(grantCountry(grantCountry(later, 'fr'), 'de'))).toEqual([
      'us',
      'de',
      'fr',
    ]);
  });
});

describe('a branch abroad', () => {
  it('starts in the capital with an empty cash box and starter plots', () => {
    for (const country of ABROAD_COUNTRIES) {
      const s = branch(country);
      const { capital } = COUNTRIES[country];
      expect(s).toMatchObject({ country, cash: 0n, abroad: {}, challenge: null });
      expect(s.provinces).toEqual({ start: capital, unlocked: [capital] });
      expect(Object.keys(s.districts)).toEqual(provinceDistricts(capital).map((d) => d.id));
      expect(netWorth(s).total).toBe(0n);
      expect(unseenMilestone(s)).toBeNull();
      expect(loadGame(saveGame(s))).toEqual(s);
    }
    expect(code(() => newGame({ seed: 1, companyName: 'A', provinceId: 'de-berlin' }))).toBe(
      'INVALID_INPUT',
    );
  });

  it('builds, grows and opens provinces of its own country only', () => {
    const s = { ...branch('de', tl(5_000_000_000)), reputationBp: 10_000 };
    const district = provinceDistricts('de-berlin')[0]!.id;
    expect(buyPlot(s, plotIn(s, district).id).cash).toBeLessThan(s.cash);
    const next = unlockProvince(s, 'de-bavaria');
    expect(next.provinces.unlocked).toEqual(['de-berlin', 'de-bavaria']);
    expect(code(() => unlockProvince(s, 'fr-paris'))).toBe('NOT_FOUND');
    expect(code(() => provinceQuote(richGame(), 'de-bavaria'))).toBe('NOT_FOUND');
    const { size } = findProvince('de-bavaria')!;
    const bought = grantProduct(s, provinceProductId(size), 'de-bavaria');
    expect(bought.provinces.unlocked).toContain('de-bavaria');
    expect(code(() => grantProduct(s, regionProductId(REGIONS[0])))).toBe('INVALID_INPUT');
  });

  it('is a side game: no tasks, season, event, holding or sites tied to Turkish provinces', () => {
    const s = branch('us', tl(1_000_000_000));
    expect(isSideGame(s)).toBe(true);
    expect(isSideGame(richGame())).toBe(false);
    expect(s.tasks.day).toBe(-1);
    expect(currentEvent(s)).toBeNull();
    expect(holdingQuote(s).blockers).toContain('side_game');
    expect(allowedDistricts(s, 'park')).not.toEqual([]);
    expect(allowedDistricts(s, 'steel_mill')).toEqual([]);
    // Ar-Ge is run per country.
    expect(startResearch(s, 'materials').research.active).not.toBeNull();
    expect(milestoneGold(s).premium.gold).toBeGreaterThan(0);
  });

  it('advances in one step as in several', () => {
    const s = branch('it', tl(100_000_000));
    const plot = plotIn(s, provinceDistricts('it-rome')[0]!.id);
    const busy = buyPlot(s, plot.id);
    expect(advance(busy, 400 * DAY)).toEqual(advance(advance(busy, 150 * DAY), 250 * DAY));
  });
});

describe('company worth', () => {
  it('counts branches in lira at the live rate', () => {
    const level = grantCountry(richGame(), 'us');
    const weak = { ...level.market, usd_try: (level.market.usd_try * 12n) / 10n };
    const main = setMarket(level, weak);
    const abroad = branch('us', tl(1_000_000));
    const books = branchBooks(abroad);
    expect(books).toEqual({ worth: tl(1_000_000), dailyProfit: 0n });
    const next = recordBranch(main, 'us', books);
    expect(next.abroad.us!.worth).toBe(tl(1_200_000));
    expect(next.abroad.us!.worth).toBe(toHome('us', netWorth(abroad).total, weak));
    expect(totalWorth(next)).toBe(netWorth(next).total + tl(1_200_000));
    expect(recordBranch(next, 'us', books)).toBe(next);
    expect(code(() => recordBranch(main, 'de', books))).toBe('NOT_FOUND');
  });

  it('keeps branches through a holding reset', () => {
    const s = recordBranch(grantCountry(richGame(), 'us'), 'us', {
      worth: tl(1_000_000),
      dailyProfit: 0n,
    });
    expect(foundHolding(s).abroad).toEqual(s.abroad);
  });
});

describe('transfers', () => {
  it('moves money for the fee and books it as financing on both sides', () => {
    const main = richGame();
    const { from, to, quote } = sendMoney(main, branch('us'), tl(1_000_000), main.market);
    expect(quote).toEqual({ sent: tl(1_000_000), fee: tl(30_000), received: tl(970_000) });
    expect(from.cash).toBe(main.cash - tl(1_000_000));
    expect(to.cash).toBe(tl(970_000));
    expect(cashFlowStatement(from, 'all').financing.total).toBe(-tl(1_000_000));
    expect(cashFlowStatement(to, 'all').financing.total).toBe(tl(970_000));
    expect(from.inbox.at(-1)).toMatchObject({ kind: 'money_sent', detail: 'us' });
    expect(to.inbox.at(-1)).toMatchObject({ kind: 'money_received', detail: 'tr' });
  });

  it('refuses the same country, a challenge game, small change and missing cash', () => {
    const main = richGame();
    const send = (from: GameState, to: GameState, amount: bigint) =>
      code(() => sendMoney(from, to, amount, main.market));
    expect(send(main, richGame(2), tl(1_000_000))).toBe('INVALID_INPUT');
    expect(send(main, newChallengeGame('2026-W51', 'A'), tl(1_000_000))).toBe('INVALID_INPUT');
    expect(send(newChallengeGame('2026-W51', 'A'), branch(), tl(1_000_000))).toBe('INVALID_INPUT');
    expect(send(main, branch(), TRANSFER.min - 1n)).toBe('INVALID_INPUT');
    expect(send(branch(), main, TRANSFER.min)).toBe('INSUFFICIENT_CASH');
  });

  it('keeps the worth that backs loans in the country', () => {
    const main = newGame({ seed: 1, companyName: 'A' });
    expect(sendable(main)).toBe(main.cash);
    expect(sendable({ ...main, cash: -5n })).toBe(0n);
    const { available } = bankOffer(main);
    const half = takeLoan(main, available / 2n, LOANS.termMonths[0]);
    const most = sendable(half);
    expect(most).toBeGreaterThan(0n);
    expect(most).toBeLessThan(half.cash);
    // Exactly at the limit: the bank still covers the loans, and one kuruş more breaks it.
    const left = (amount: bigint) => bankOffer({ ...half, cash: half.cash - amount });
    expect(left(most).limit).toBeGreaterThanOrEqual(left(most).debt);
    expect(left(most + 1n).limit).toBeLessThan(left(most + 1n).debt);
    expect(code(() => sendMoney(half, branch(), most + 1n, half.market))).toBe('BACKS_LOANS');
    expect(code(() => sendMoney(half, branch(), most, half.market))).toBe('none');
    // Borrowed to the hilt: nothing may leave.
    expect(sendable(takeLoan(main, available, LOANS.termMonths[0]))).toBe(0n);
  });
});
