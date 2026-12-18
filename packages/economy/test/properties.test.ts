/**
 * Required economy invariants (Part 1), checked with fast-check over random inputs.
 */
import { describe, it } from 'vitest';
import * as fc from 'fast-check';
import {
  AMENITIES,
  QUALITY_LEVELS,
  SOIL_TYPES,
  amenityCost,
  buildingCost,
  completionSale,
  constructionCost,
  corporateTax,
  plotPrice,
  presale,
  soilFoundationAdjustment,
  surveyCost,
  titleDeedFee,
  unitMarketPrice,
  vatFromGross,
  vatOnNet,
  monthlyRent,
  rentForDays,
} from '../src/index';

const money = fc.bigInt({ min: 0n, max: 10n ** 14n });
const subcontractorArb = fc.record({
  costFactorBp: fc.integer({ min: 0, max: 30_000 }),
  speedFactorBp: fc.integer({ min: 1, max: 30_000 }),
  walkOffRiskBpPerMonth: fc.integer({ min: 0, max: 10_000 }),
  defectRiskBp: fc.integer({ min: 0, max: 10_000 }),
});
const costInputArb = fc.record({
  grossM2: fc.integer({ min: 0, max: 500_000 }),
  baseCostPerM2: fc.bigInt({ min: 0n, max: 10_000_000n }),
  quality: fc.constantFrom(...QUALITY_LEVELS),
  subcontractor: subcontractorArb,
  amenities: fc.array(fc.constantFrom(...AMENITIES), { maxLength: 8 }),
});

describe('property: costs are never negative', () => {
  it('construction, building and amenity costs', async () => {
    await fc.assert(
      fc.property(costInputArb, (input) => {
        const total = constructionCost(input);
        const building = buildingCost(input);
        return total >= 0n && building >= 0n && total >= building;
      }),
    );
    await fc.assert(
      fc.property(
        fc.constantFrom(...AMENITIES),
        fc.integer({ min: 0, max: 1_000_000 }),
        (a, m2) => amenityCost(a, m2) >= 0n,
      ),
    );
  });
  it('plot price, survey cost and foundation adjustment on non-firm soils', async () => {
    await fc.assert(
      fc.property(
        fc.record({
          areaM2: fc.integer({ min: 0, max: 1_000_000 }),
          emsalBp: fc.integer({ min: 0, max: 100_000 }),
          floorLimit: fc.integer({ min: 0, max: 100 }),
          metroDistanceM: fc.integer({ min: 0, max: 100_000 }),
          isCorner: fc.boolean(),
        }),
        fc.bigInt({ min: 0n, max: 100_000_000n }),
        (plot, base) => plotPrice(plot, base) >= 0n,
      ),
    );
    await fc.assert(
      fc.property(
        fc.constantFrom('cheap' as const, 'detailed' as const),
        fc.integer({ min: 0, max: 10_000_000 }),
        (k, a) => surveyCost(k, a) >= 0n,
      ),
    );
    await fc.assert(
      fc.property(
        money,
        fc.constantFrom(...SOIL_TYPES),
        (cost, soil) => soilFoundationAdjustment(cost, soil) >= 0n,
      ),
    );
  });
  it('taxes, commissions and rents', async () => {
    await fc.assert(
      fc.property(
        money,
        fc.integer({ min: 0, max: 10_000 }),
        fc.bigInt({ min: -(10n ** 14n), max: 10n ** 14n }),
        (v, rate, profit) => {
          const deed = titleDeedFee(v);
          const tax = corporateTax(profit, v);
          return (
            deed.buyer >= 0n &&
            deed.seller >= 0n &&
            vatOnNet(v, rate) >= 0n &&
            vatFromGross(v, rate) >= 0n &&
            vatFromGross(v, rate) <= v &&
            tax.tax >= 0n &&
            tax.lossCarryForward >= 0n &&
            completionSale(v).commission >= 0n &&
            monthlyRent(v, rate) >= 0n &&
            rentForDays(monthlyRent(v, rate), rate) >= 0n
          );
        },
      ),
    );
  });
});

describe('property: more saturation never raises price', () => {
  it('holds for any demand, size, quality and supply', async () => {
    await fc.assert(
      fc.property(
        money,
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 0, max: 1_000 }),
        fc.integer({ min: 0, max: 30_000 }),
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 1, max: 100_000 }),
        (pricePerM2, monthlyDemand, netM2, quality, onSale, extra) => {
          const demand = { pricePerM2, monthlyDemand };
          return (
            unitMarketPrice({
              demand,
              netM2,
              unitsOnSale: onSale + extra,
              qualityFactorBp: quality,
            }) <= unitMarketPrice({ demand, netM2, unitsOnSale: onSale, qualityFactorBp: quality })
          );
        },
      ),
    );
  });
});

describe('property: presale never pays more than a completion sale', () => {
  it('price, net proceeds and early cash all stay at or below the completion sale', async () => {
    await fc.assert(
      fc.property(money, fc.integer({ min: 0, max: 3_650 }), (price, days) => {
        const pre = presale(price, days);
        const done = completionSale(price);
        return (
          pre.price <= done.price &&
          pre.netProceeds <= done.netProceeds &&
          pre.cashAtSigning <= done.cashAtSigning &&
          pre.cashAtSigning + pre.cashAtDelivery === pre.price
        );
      }),
    );
  });
});
