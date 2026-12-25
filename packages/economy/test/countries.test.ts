import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  ABROAD_COUNTRIES,
  COUNTRIES,
  COUNTRY_UNLOCK,
  MARKET,
  TRANSFER,
  abroadProvinceSize,
  assumedAreaKm2,
  countryUnlockPrice,
  coveringUnits,
  currencyOf,
  currencyUnits,
  findProduct,
  formatMoneyFullOf,
  formatMoneyOf,
  fromHome,
  fromUnits,
  isAbroadCountry,
  isCountryId,
  liveRate,
  positionLimit,
  quoteOrder,
  referenceRate,
  tl,
  toHome,
  transferQuote,
  type FxRates,
} from '../src/index';

const LEVEL: FxRates = {
  usd_try: MARKET.assets.usd_try.equilibrium,
  eur_try: MARKET.assets.eur_try.equilibrium,
};
const WEAK_LIRA: FxRates = {
  usd_try: (LEVEL.usd_try * 11n) / 10n,
  eur_try: (LEVEL.eur_try * 11n) / 10n,
};

/** The rate after one order from the level price in a market with no other player. */
function moved(asset: 'usd_try' | 'eur_try', quantity: bigint): bigint {
  const { equilibrium, baseDepth } = MARKET.assets[asset];
  const quote = quoteOrder(asset, equilibrium, baseDepth, quantity);
  if (!quote.ok) throw new Error('the order should fill');
  return quote.newPrice;
}

describe('countries', () => {
  it('knows the twelve countries, their currencies and capitals', () => {
    expect(ABROAD_COUNTRIES).toHaveLength(12);
    for (const c of ABROAD_COUNTRIES) {
      expect(isAbroadCountry(c)).toBe(true);
      expect(isCountryId(c)).toBe(true);
      expect(COUNTRIES[c].capital.startsWith(`${c}-`)).toBe(true);
    }
    expect(isCountryId('tr')).toBe(true);
    for (const bad of ['tr', 'xx', '', null, 7]) expect(isAbroadCountry(bad)).toBe(false);
    expect(isCountryId('xx')).toBe(false);
    expect(currencyOf('de').symbol).toBe('€');
    expect(currencyOf('us').symbol).toBe('$');
  });

  it('is sold for 29,99 TL', () => {
    expect(findProduct('country')).toEqual({ id: 'country', type: 'country', priceKurus: 2_999n });
  });

  it('quotes rates in kuruş per million units', () => {
    // ₺42,50 per dollar, ₺49,50 per euro, ₺0,28 per yen.
    expect(referenceRate('us')).toBe(4_250n * 1_000_000n);
    expect(referenceRate('it')).toBe(4_950n * 1_000_000n);
    expect(referenceRate('jp')).toBe(27_625_000n);
    expect(liveRate('us', LEVEL)).toBe(referenceRate('us'));
    expect(liveRate('jp', WEAK_LIRA)).toBe((referenceRate('jp') * 11n) / 10n);
  });

  it('values money abroad at the live rate', () => {
    expect(toHome('tr', 5n, WEAK_LIRA)).toBe(5n);
    expect(fromHome('tr', 5n, WEAK_LIRA)).toBe(5n);
    expect(toHome('us', tl(1_000), LEVEL)).toBe(tl(1_000));
    expect(toHome('us', tl(1_000), WEAK_LIRA)).toBe(tl(1_100));
    expect(fromHome('es', tl(1_100), WEAK_LIRA)).toBe(tl(1_000));
  });

  it('shows money in its own currency', () => {
    expect(currencyUnits('us', 4_250n)).toBe(1n);
    expect(formatMoneyOf('tr', tl(1_840_000))).toBe('₺1,84\u00a0Mn');
    expect(formatMoneyOf('us', tl(42_500))).toBe('$1.000');
    expect(formatMoneyOf('de', -tl(49_500_000))).toBe('-€1\u00a0Mn');
    expect(formatMoneyOf('jp', tl(27_625))).toBe('¥100.000');
  });

  it('sends money at the live rate less the fee', () => {
    const quote = transferQuote('tr', 'us', tl(1_100_000), WEAK_LIRA);
    expect(quote).toEqual({ sent: tl(1_100_000), fee: tl(33_000), received: tl(970_000) });
    const back = transferQuote('us', 'de', tl(100_000), LEVEL);
    expect(back.received).toBe(tl(97_000));
    expect(() => transferQuote('us', 'us', tl(100_000), LEVEL)).toThrow(RangeError);
    expect(() => transferQuote('tr', 'us', TRANSFER.min - 1n, LEVEL)).toThrow(RangeError);
  });

  it('never returns more than was sent, whatever a single player does to the rate between', async () => {
    for (const asset of ['usd_try', 'eur_try'] as const) {
      const country = asset === 'usd_try' ? 'us' : 'de';
      const limit = positionLimit(asset);
      // Sell a full position to push the rate down, send the money out, buy the position back to
      // push the rate up, bring the money home. A thin market (no other player) is the worst case.
      const low = moved(asset, -limit);
      const high = moved(asset, limit);
      await fc.assert(
        fc.property(fc.bigInt({ min: tl(100_000), max: tl(1_000_000_000_000) }), (amount) => {
          const out = transferQuote('tr', country, amount, { ...LEVEL, [asset]: low });
          const home = transferQuote(country, 'tr', out.received, { ...LEVEL, [asset]: high });
          expect(home.received).toBeLessThan(amount);
        }),
      );
    }
  });

  it('prices the next country by ten real days of profit, at least a doubling floor', () => {
    expect(countryUnlockPrice(0n, 0)).toBe(COUNTRY_UNLOCK.floor);
    expect(countryUnlockPrice(-5n, 1)).toBe(COUNTRY_UNLOCK.floor * 2n);
    expect(countryUnlockPrice(0n, 3)).toBe(COUNTRY_UNLOCK.floor * 8n);
    expect(countryUnlockPrice(tl(1_000_000), 0)).toBe(tl(14_400_000_000));
    // Rounded up to whole ₺1 million.
    expect(countryUnlockPrice(tl(1_000_000) + 1n, 0)).toBe(tl(14_401_000_000));
    expect(() => countryUnlockPrice(0n, -1)).toThrow(RangeError);
  });

  it('assumes a surface from a town population', () => {
    expect(assumedAreaKm2(3_000_000)).toBe(300);
    expect(assumedAreaKm2(50_000)).toBe(63);
    expect(assumedAreaKm2(10)).toBe(1);
  });

  it('sizes provinces by their rank in the country', () => {
    const sizes = Array.from({ length: 20 }, (_, i) => abroadProvinceSize(i, 20));
    expect(sizes.filter((s) => s === 'large')).toHaveLength(3);
    expect(sizes.filter((s) => s === 'medium')).toHaveLength(7);
    expect(sizes.filter((s) => s === 'small')).toHaveLength(10);
    expect(abroadProvinceSize(0, 1)).toBe('large');
  });
});

describe('whole units of a currency', () => {
  it('writes amounts in full', () => {
    expect(formatMoneyFullOf('tr', 184_000_000n)).toBe('₺1.840.000');
    expect(formatMoneyFullOf('us', fromUnits('us', 1_840_000n))).toBe('$1.840.000');
  });

  it('turns typed units into books and back', () => {
    expect(fromUnits('tr', 5n)).toBe(500n);
    expect(coveringUnits('tr', 401n)).toBe(5n);
    for (const country of ABROAD_COUNTRIES) {
      for (const units of [1n, 7n, 12_345n, 9_876_543_210n]) {
        const books = fromUnits(country, units);
        expect(currencyUnits(country, books)).toBe(units);
        // What covers an amount is never less than it.
        expect(fromUnits(country, coveringUnits(country, books + 1n))).toBeGreaterThan(books);
      }
    }
  });
});
