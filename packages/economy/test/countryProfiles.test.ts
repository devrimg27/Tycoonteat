import { describe, expect, it } from 'vitest';
import {
  ABROAD_CLIENTS,
  ABROAD_COUNTRIES,
  ABROAD_PEOPLE,
  ABROAD_SITES,
  BP_ONE,
  COUNTRY_PROFILES,
  HOME_COUNTRY,
  INVESTMENT_KINDS,
  LOCAL_RIVALS,
  ORDER_KINDS,
  REGIONAL_KINDS,
  RIVALS,
  SUBCONTRACTOR_PROFILES,
  abroadClientName,
  abroadPersonName,
  constructionCost,
  costLevelBp,
  countryBuildDays,
  countryEffectBp,
  countryIncomeBp,
  countryLoanRateBp,
  countryOfPlace,
  countryProfile,
  createRng,
  crisisWeights,
  daskPremium,
  districtProfile,
  homeLevelBp,
  investmentBuildDays,
  investmentCost,
  investmentMonthlyIncome,
  investmentPaybackDays,
  isStateWork,
  loanRateBp,
  pickQuakeProvince,
  projectPreview,
  rentYieldBp,
  rivalById,
  rivalCountry,
  rivalPlotInterest,
  rivalsOf,
  rollCrisisKind,
  rollOrder,
  saleProceeds,
  seismicRisk,
  siteRefusal,
  siteRule,
  tierLicenceFee,
  titleDeedFee,
  type ProjectPreviewInput,
} from '../src';

const FACTS = {
  population: 400_000,
  areaKm2: 100,
  provincePopulation: 3_000_000,
  rail: true,
} as const;

describe('country profiles', () => {
  it('leaves Türkiye neutral', () => {
    expect(countryProfile(HOME_COUNTRY)).toBeNull();
    expect(homeLevelBp(HOME_COUNTRY)).toBe(BP_ONE);
    expect(costLevelBp(HOME_COUNTRY)).toBe(BP_ONE);
    expect(countryEffectBp(HOME_COUNTRY, 'rent')).toBe(BP_ONE);
    expect(countryLoanRateBp(HOME_COUNTRY)).toBe(0);
    expect(countryBuildDays(HOME_COUNTRY, 77)).toBe(77);
    for (const kind of INVESTMENT_KINDS) expect(countryIncomeBp(HOME_COUNTRY, kind)).toBe(BP_ONE);
  });

  it('gives every country a gain as its strength and a loss as its weakness', () => {
    const lowerIsBetter = [
      'land',
      'loan_rate',
      'build_days',
      'buyer_fee',
      'seller_fee',
      'quakes',
      'material_crises',
    ];
    for (const country of ABROAD_COUNTRIES) {
      const { strength, weakness, homeBp, costBp } = COUNTRY_PROFILES[country];
      expect(strength.effect).not.toBe(weakness.effect);
      const gain = ({ effect, bp }: typeof strength): number =>
        (bp - (effect === 'loan_rate' ? 0 : BP_ONE)) * (lowerIsBetter.includes(effect) ? -1 : 1);
      expect(gain(strength), country).toBeGreaterThan(0);
      expect(gain(weakness), country).toBeLessThan(0);
      expect(homeBp, country).toBeGreaterThanOrEqual(costBp);
    }
  });

  it('makes the USA, Britain and Japan dear and India and Brazil cheap', () => {
    for (const c of ['us', 'gb', 'jp'] as const) expect(homeLevelBp(c)).toBeGreaterThan(20_000);
    for (const c of ['in', 'br'] as const) expect(homeLevelBp(c)).toBeLessThan(BP_ONE);
  });

  it('reads effects from strength and weakness', () => {
    expect(countryEffectBp('gb', 'rent')).toBe(12_000);
    expect(countryEffectBp('gb', 'buyer_fee')).toBe(25_000);
    expect(countryEffectBp('gb', 'demand')).toBe(BP_ONE);
    expect(countryLoanRateBp('jp')).toBe(-1_000);
    expect(countryLoanRateBp('br')).toBe(800);
    expect(countryBuildDays('de', 100)).toBe(125);
    expect(countryBuildDays('cn', 1)).toBe(1);
    expect(countryIncomeBp('de', 'steel_mill')).toBe(26_250);
    expect(countryIncomeBp('de', 'mall')).toBe(21_000);
    expect(countryIncomeBp('de', 'military_base')).toBe(21_000);
  });

  it('knows the country of a place from its id', () => {
    expect(countryOfPlace('us-texas-houston')).toBe('us');
    expect(countryOfPlace('istanbul-kadikoy')).toBe('tr');
    expect(countryOfPlace('usak')).toBe('tr');
    expect(countryOfPlace('us')).toBe('tr');
  });
});

describe('formulas abroad', () => {
  it('prices districts at the country’s level and keeps land worth something', () => {
    const home = districtProfile(FACTS);
    expect(districtProfile({ ...FACTS, country: 'tr' })).toEqual(home);
    for (const country of ABROAD_COUNTRIES) {
      const there = districtProfile({ ...FACTS, country });
      const ratio = Number((there.unitPricePerM2 * 10_000n) / home.unitPricePerM2);
      expect(Math.abs(ratio - homeLevelBp(country))).toBeLessThan(20);
      const poorest = districtProfile({
        population: 1_000,
        areaKm2: 100,
        provincePopulation: 1_000,
        rail: false,
        country,
      });
      expect(poorest.landBasePricePerM2, country).toBeGreaterThan(0n);
    }
    const demand = (country: 'in' | 'es' | 'tr') =>
      Object.values(districtProfile({ ...FACTS, country }).monthlyDemand).reduce((a, b) => a + b);
    expect(demand('in')).toBe(Math.round(demand('tr') * 1.4));
    expect(demand('es')).toBe(Math.round(demand('tr') * 0.8));
  });

  it('charges fees, rates and rents of the country', () => {
    expect(titleDeedFee(1_000_000n)).toEqual({ buyer: 20_000n, seller: 20_000n });
    expect(titleDeedFee(1_000_000n, 'gb')).toEqual({ buyer: 50_000n, seller: 20_000n });
    expect(titleDeedFee(1_000_000n, 'us')).toEqual({ buyer: 20_000n, seller: 40_000n });
    expect(loanRateBp(800, 'jp')).toBe(loanRateBp(800) - 1_000);
    expect(loanRateBp(800, 'br')).toBe(loanRateBp(800) + 800);
    expect(rentYieldBp('2+1', 'gb')).toBe(Math.round(rentYieldBp('2+1') * 1.2));
    const here = saleProceeds(100_000_000n, 95, null);
    const there = saleProceeds(100_000_000n, 95, null, 'us');
    expect(there.titleDeedFee).toBe(4_000_000n);
    expect(here.net - there.net).toBe(2_000_000n);
  });

  it('scales amenities with the level given', () => {
    const input = {
      grossM2: 1_000,
      baseCostPerM2: 0n,
      quality: 'standard',
      subcontractor: SUBCONTRACTOR_PROFILES.standard,
      amenities: ['pool'],
    } as const;
    expect(constructionCost({ ...input, amenityLevelBp: 20_000 })).toBe(
      2n * constructionCost(input),
    );
  });

  it('previews a project with the country’s build time, rent and fees', () => {
    const profile = districtProfile(FACTS);
    const of = (monthlyDemand: number) => ({ pricePerM2: profile.unitPricePerM2, monthlyDemand });
    const input: ProjectPreviewInput = {
      mix: { '1+1': 4, '2+1': 8, '3+1': 0, luxury: 0 },
      baseCostPerM2: 2_200_000n,
      quality: 'standard',
      subcontractor: SUBCONTRACTOR_PROFILES.standard,
      amenities: ['gym'],
      plannedSoil: 'firm',
      landownerShareBp: 0,
      demand: { '1+1': of(20), '2+1': of(20), '3+1': of(20), luxury: of(5) },
      unitsOnSale: { '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 },
      targetBuyer: 'family',
      saleMode: 'completion',
      landCost: 0n,
      reputationBp: 5_000,
    };
    const home = projectPreview(input);
    expect(projectPreview({ ...input, country: 'tr' })).toEqual(home);
    const british = projectPreview({ ...input, country: 'gb' });
    expect(Number((british.monthlyRent * 1_000n) / home.monthlyRent)).toBeCloseTo(1_200, -1);
    expect(british.cost).toBeGreaterThan(home.cost);
    expect(projectPreview({ ...input, country: 'de' }).durationDays).toBe(
      Math.round(home.durationDays * 1.25),
    );
    expect(projectPreview({ ...input, country: 'us' }).titleDeedFees).toBeGreaterThan(
      (19n * home.titleDeedFees) / 10n,
    );
  });

  it('pays big investments back as fast as at home, faster where the country is strong', () => {
    for (const country of ABROAD_COUNTRIES) {
      for (const kind of INVESTMENT_KINDS) {
        const cost = investmentCost(kind, 0, costLevelBp(country));
        const home = investmentPaybackDays(
          investmentCost(kind, 0, BP_ONE),
          investmentMonthlyIncome(kind, 0),
        );
        const days = investmentPaybackDays(cost, investmentMonthlyIncome(kind, 0, country));
        const extra = countryIncomeBp(country, kind) / costLevelBp(country);
        expect(Math.abs(days - home / extra), `${country} ${kind}`).toBeLessThanOrEqual(1.5);
      }
    }
    expect(investmentBuildDays('cement_plant', 'de')).toBe(75);
    expect(tierLicenceFee(2, 'in')).toBe((tierLicenceFee(2) * 55n) / 100n);
    expect(tierLicenceFee(1, 'us')).toBe(0n);
  });
});

describe('earthquakes abroad', () => {
  it('knows where they strike', () => {
    expect(seismicRisk('us-california')).toBe('high');
    expect(seismicRisk('us-utah')).toBe('medium');
    expect(seismicRisk('us-texas')).toBe('low');
    expect(seismicRisk('us-florida')).toBe('none');
    expect(seismicRisk('jp-tokyo')).toBe('high');
    expect(seismicRisk('gb-greater-london')).toBe('none');
    expect(daskPremium(1_000_000n, 'none')).toBe(0n);
  });

  it('brings no earthquake where none strike, and more of them to Japan', () => {
    expect(crisisWeights('tr', ['istanbul'])).toEqual({ earthquake: 4, materials: 3, rates: 3 });
    expect(crisisWeights('jp', ['jp-tokyo']).earthquake).toBe(10);
    expect(crisisWeights('ru', ['ru-moscow'])).toEqual({ earthquake: 0, materials: 6, rates: 3 });
    const calm = crisisWeights('gb', ['gb-greater-london']);
    for (let seed = 0; seed < 200; seed++) {
      expect(rollCrisisKind(createRng(seed), calm)).not.toBe('earthquake');
    }
    for (const country of ABROAD_COUNTRIES) {
      const weights = Object.values(crisisWeights(country, [`${country}-x`, 'istanbul']));
      expect(weights.every(Number.isSafeInteger), country).toBe(true);
    }
    expect(pickQuakeProvince(createRng(1), ['us-florida', 'us-california'])).toBe('us-california');
    expect(() => pickQuakeProvince(createRng(1), ['us-florida'])).toThrow(RangeError);
  });
});

describe('sites abroad', () => {
  const town = { population: 200_000, areaKm2: 100, provinceSize: 'large' } as const;

  it('keeps defence work in Türkiye and plants in their regions', () => {
    for (const country of ABROAD_COUNTRIES) {
      for (const kind of INVESTMENT_KINDS) {
        expect(siteRule(kind, country) === null).toBe(isStateWork(kind));
      }
      for (const kind of REGIONAL_KINDS) {
        expect(ABROAD_SITES[country][kind].length, `${country} ${kind}`).toBeGreaterThan(1);
      }
    }
    expect(siteRule('mall', 'us')).toBe(siteRule('mall'));
    expect(siteRefusal('defence_plant', { ...town, provinceId: 'us-texas' })).toBe('country');
    expect(siteRefusal('solar_farm', { ...town, provinceId: 'us-arizona' })).toBeNull();
    expect(siteRefusal('solar_farm', { ...town, provinceId: 'us-maine' })).toBe('province');
    expect(siteRefusal('quarry', { ...town, provinceId: 'us-maine' })).toBeNull();
    expect(siteRefusal('quarry', { ...town, areaKm2: 20, provinceId: 'us-maine' })).toBe('density');
  });
});

describe('rivals and people abroad', () => {
  it('has four local rivals per country, all different', () => {
    const all = [...RIVALS, ...ABROAD_COUNTRIES.flatMap((c) => rivalsOf(c))];
    expect(new Set(all.map((r) => r.id)).size).toBe(all.length);
    expect(new Set(all.map((r) => r.name)).size).toBe(all.length);
    for (const country of ABROAD_COUNTRIES) {
      expect(LOCAL_RIVALS[country]).toHaveLength(4);
      for (const r of LOCAL_RIVALS[country]) {
        expect(rivalCountry(r.id)).toBe(country);
        expect(rivalById(r.id)).toBe(r);
      }
    }
    expect(rivalsOf('tr')).toBe(RIVALS);
    expect(rivalCountry('npc-lodos')).toBe('tr');
    expect(() => rivalById('npc-us-9')).toThrow(RangeError);
  });

  it('draws plot interest from the country’s rivals', () => {
    const seen = new Set<string>();
    const rng = createRng(3);
    for (let i = 0; i < 400; i++) seen.add(rivalPlotInterest(rng, 'fr')?.rivalId ?? '');
    seen.delete('');
    expect([...seen].sort()).toEqual(LOCAL_RIVALS.fr.map((r) => r.id));
  });

  it('names people and clients in the local way', () => {
    const { first, last } = ABROAD_PEOPLE.jp;
    const [family, given] = abroadPersonName(createRng(5), 'jp').split(' ');
    expect(last).toContain(family);
    expect(first).toContain(given);
    expect(ABROAD_PEOPLE.de.first).toContain(abroadPersonName(createRng(5), 'de').split(' ')[0]);
    for (const country of ABROAD_COUNTRIES) {
      expect(ABROAD_PEOPLE[country].first).toHaveLength(12);
      expect(ABROAD_PEOPLE[country].last).toHaveLength(12);
      for (const kind of ORDER_KINDS) {
        const name = abroadClientName(createRng(8), country, kind);
        expect(name).not.toContain('{}');
        const house = ABROAD_CLIENTS[country].houses.some((h) => name.includes(h));
        expect(house).toBe(kind !== 'villa');
      }
    }
    const order = rollOrder(createRng(2), 10_000, 3, 10_000, 'it');
    const same = rollOrder(createRng(2), 10_000, 3, 10_000);
    expect({ ...order, client: '' }).toEqual({ ...same, client: '' });
    expect(order.client).not.toBe(same.client);
  });
});
