import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import {
  fittedUnitPrice,
  negotiatedProceeds,
  projectCost,
  projectGrossM2,
  projectPreview,
  saleProceeds,
  type ProjectPreviewInput,
} from '../src/preview';
import {
  BASE_CONSTRUCTION_COST_PER_M2,
  QUALITY_LEVELS,
  SUBCONTRACTOR_PROFILES,
  TARGET_BUYERS,
} from '../src/economy.config';
import { targetBuyerFit } from '../src/buyers';
import { buildingCost, constructionCost, constructionDurationDays } from '../src/construction';
import { timeToSellDays, type DistrictDemand } from '../src/demand';
import { completionSale, presale } from '../src/sales';
import { soilFoundationAdjustment } from '../src/survey';
import { corporateTax, residentialVatRateBp, titleDeedFee, vatFromGross } from '../src/tax';
import { tl } from '../src/money';

const demand: DistrictDemand = {
  '1+1': { pricePerM2: tl(60_000), monthlyDemand: 20 },
  '2+1': { pricePerM2: tl(55_000), monthlyDemand: 15 },
  '3+1': { pricePerM2: tl(50_000), monthlyDemand: 8 },
  luxury: { pricePerM2: tl(90_000), monthlyDemand: 2 },
};
const none = { '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 };

const input: ProjectPreviewInput = {
  mix: { '1+1': 0, '2+1': 2, '3+1': 0, luxury: 0 },
  baseCostPerM2: BASE_CONSTRUCTION_COST_PER_M2,
  quality: 'standard',
  subcontractor: SUBCONTRACTOR_PROFILES.standard,
  amenities: [],
  plannedSoil: 'firm',
  landownerShareBp: 0,
  demand,
  unitsOnSale: none,
  targetBuyer: 'family',
  saleMode: 'completion',
  landCost: tl(1_000_000),
  reputationBp: 5_000,
};

describe('projectGrossM2', () => {
  it('grosses up net area', () => {
    expect(projectGrossM2({ '1+1': 1, '2+1': 0, '3+1': 0, luxury: 0 })).toBe(75);
    expect(projectGrossM2({ '1+1': 0, '2+1': 0, '3+1': 0, luxury: 0 })).toBe(0);
    expect(() => projectGrossM2({ ...none, '1+1': 1.5 })).toThrow(RangeError);
  });
});

describe('projectCost', () => {
  it('adds amenities and the planned soil adjustment', () => {
    const costInput = {
      grossM2: projectGrossM2(input.mix),
      baseCostPerM2: input.baseCostPerM2,
      quality: input.quality,
      subcontractor: input.subcontractor,
      amenities: ['pool'] as const,
    };
    const building = buildingCost(costInput);
    expect(projectCost({ ...input, amenities: ['pool'], plannedSoil: 'fill' })).toEqual({
      building,
      total: constructionCost(costInput) + soilFoundationAdjustment(building, 'fill'),
    });
  });
});

describe('saleProceeds', () => {
  it('splits a completion sale into taxes, fees and net', () => {
    const terms = completionSale(tl(5_000_000));
    const vat = vatFromGross(terms.price, residentialVatRateBp(95));
    const deed = titleDeedFee(terms.price).seller;
    expect(saleProceeds(tl(5_000_000), 95, null)).toEqual({
      price: terms.price,
      vat,
      titleDeedFee: deed,
      commission: terms.commission,
      netAtSigning: terms.price - vat - deed - terms.commission,
      atDelivery: 0n,
      net: terms.price - vat - deed - terms.commission,
    });
  });
  it('a presale gets a down payment now and the balance at delivery', () => {
    const terms = presale(tl(5_000_000), 200);
    const proceeds = saleProceeds(tl(5_000_000), 95, 200);
    expect(proceeds.price).toBe(terms.price);
    expect(proceeds.atDelivery).toBe(terms.cashAtDelivery);
    expect(proceeds.net).toBe(proceeds.netAtSigning + proceeds.atDelivery);
  });
});

describe('projectPreview', () => {
  it('matches the formulas it composes for a small completion project', () => {
    const preview = projectPreview(input);
    const fit = targetBuyerFit('family', '2+1', 'standard', []);
    const first = saleProceeds(
      fittedUnitPrice(demand, '2+1', 'standard', fit.priceBp, 0),
      95,
      null,
    );
    const second = saleProceeds(
      fittedUnitPrice(demand, '2+1', 'standard', fit.priceBp, 1),
      95,
      null,
    );
    const cost = projectCost(input).total;
    const duration = constructionDurationDays({
      grossM2: 238,
      quality: 'standard',
      subcontractor: SUBCONTRACTOR_PROFILES.standard,
    });
    const net = first.net + second.net;
    const profit = net - cost - tl(1_000_000);
    expect(preview).toMatchObject({
      grossM2: 238,
      cost,
      durationDays: duration,
      units: 2,
      landownerUnits: 0,
      saleUnits: 2,
      revenue: first.price + second.price,
      netRevenue: net,
      vat: first.vat + second.vat,
      titleDeedFees: first.titleDeedFee + second.titleDeedFee,
      commission: first.commission + second.commission,
      sellOutDays:
        duration + timeToSellDays({ monthlyDemand: 18, unitsOnSale: 1, askingPremiumBp: 0 }),
      profit,
      corporateTax: corporateTax(profit, 0n).tax,
      profitAfterTax: profit - corporateTax(profit, 0n).tax,
      walkOffRiskBp: expect.any(Number) as number,
      defectChanceBp: 800,
    });
    expect(first.price).toBeGreaterThan(second.price);
    expect(preview.byType[1]).toMatchObject({
      type: '2+1',
      built: 2,
      landowner: 0,
      forSale: 2,
      averagePrice: (first.price + second.price) / 2n,
    });
    expect(preview.byType[0]?.averagePrice).toBe(0n);
    expect(preview.monthlyRent).toBeGreaterThan(0n);
  });
  it('sells presale units from day one, cheaper than at completion', () => {
    const completion = projectPreview(input);
    const pre = projectPreview({ ...input, saleMode: 'presale' });
    expect(pre.revenue).toBeLessThan(completion.revenue);
    expect(pre.sellOutDays).toBeLessThan(pre.durationDays + 1);
    expect(projectPreview({ ...input, saleMode: 'hold' }).revenue).toBe(completion.revenue);
  });
  it('hands land owner units over and does not sell them', () => {
    const preview = projectPreview({ ...input, landownerShareBp: 5_000, landCost: 0n });
    expect(preview).toMatchObject({ units: 2, landownerUnits: 1, saleUnits: 1 });
    const all = projectPreview({ ...input, landownerShareBp: 10_000, landCost: 0n });
    expect(all).toMatchObject({ saleUnits: 0, revenue: 0n, sellOutDays: 0, monthlyRent: 0n });
    expect(all.profit).toBe(-all.cost);
    expect(all.corporateTax).toBe(0n);
  });
  it('existing listings lower prices', () => {
    const crowded = projectPreview({ ...input, unitsOnSale: { ...none, '2+1': 10 } });
    expect(crowded.revenue).toBeLessThan(projectPreview(input).revenue);
    expect(() => projectPreview({ ...input, unitsOnSale: { ...none, '2+1': 0.5 } })).toThrow(
      RangeError,
    );
    expect(() => projectPreview({ ...input, landCost: -1n })).toThrow(RangeError);
  });
  it('keeps its accounting identities for any input', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          '1+1': fc.integer({ min: 0, max: 12 }),
          '2+1': fc.integer({ min: 0, max: 12 }),
          '3+1': fc.integer({ min: 0, max: 12 }),
          luxury: fc.integer({ min: 0, max: 6 }),
        }),
        fc.constantFrom(...QUALITY_LEVELS),
        fc.constantFrom(...TARGET_BUYERS),
        fc.constantFrom('presale' as const, 'completion' as const, 'hold' as const),
        fc.integer({ min: 0, max: 10_000 }),
        async (mix, quality, targetBuyer, saleMode, landownerShareBp) => {
          const preview = projectPreview({
            ...input,
            mix,
            quality,
            targetBuyer,
            saleMode,
            landownerShareBp,
          });
          expect(preview.units).toBe(preview.landownerUnits + preview.saleUnits);
          expect(preview.netRevenue).toBe(
            preview.revenue - preview.vat - preview.titleDeedFees - preview.commission,
          );
          expect(preview.profit).toBe(preview.netRevenue - preview.cost - input.landCost);
          expect(preview.profitAfterTax).toBe(preview.profit - preview.corporateTax);
          expect(preview.corporateTax).toBeGreaterThanOrEqual(0n);
        },
      ),
    );
  });
});

describe('projectPreview and reputation', () => {
  it('sells faster with a better reputation, at the same prices', () => {
    const mid = projectPreview({ ...input, mix: { ...input.mix, '2+1': 12 } });
    const high = projectPreview({
      ...input,
      mix: { ...input.mix, '2+1': 12 },
      reputationBp: 10_000,
    });
    const low = projectPreview({ ...input, mix: { ...input.mix, '2+1': 12 }, reputationBp: 0 });
    expect(high.sellOutDays).toBeLessThan(mid.sellOutDays);
    expect(low.sellOutDays).toBeGreaterThan(mid.sellOutDays);
    expect(high.profit).toBe(mid.profit);
  });
});

describe('negotiatedProceeds', () => {
  it('matches a completion sale for a finished unit and keeps the price for a presale', () => {
    expect(negotiatedProceeds(tl(3_000_000), 95, false)).toEqual(
      saleProceeds(tl(3_000_000), 95, null),
    );
    const pre = negotiatedProceeds(tl(3_000_000), 95, true);
    expect(pre.price).toBe(tl(3_000_000));
    expect(pre.atDelivery).toBe(tl(1_500_000));
    expect(pre.net).toBe(saleProceeds(tl(3_000_000), 95, null).net);
  });
});
