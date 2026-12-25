/**
 * Live project preview: cost, duration, revenue, time to sell and profit of a planned project,
 * using the same formulas the simulation applies when the project is started and sold.
 */
import {
  BP_ONE,
  GROSS_TO_NET_BP,
  QUALITY_PRICE_FACTOR_BP,
  type SALE_MODES,
  HOME_COUNTRY,
} from './economy.config';
import { fittedPriceFactorBp, targetBuyerFit, type BuyerFit, type TargetBuyer } from './buyers';
import {
  buildingCost,
  constructionCost,
  constructionDurationDays,
  walkOffRiskBp,
  type Amenity,
  type Quality,
  type Subcontractor,
} from './construction';
import { defectChanceBp } from './defects';
import {
  UNIT_TYPES,
  timeToSellDays,
  unitMarketPrice,
  unitNetM2,
  type DistrictDemand,
  type UnitType,
} from './demand';
import { countryBuildDays, costLevelBp, type CountryId } from './countryProfiles';
import type { Kurus } from './money';
import { landownerUnits } from './negotiation';
import { listingMonthlyDemand } from './office';
import {
  agreedSale,
  completionSale,
  monthlyRent,
  presale,
  rentYieldBp,
  type SaleCash,
} from './sales';
import { soilFoundationAdjustment, type SoilType } from './survey';
import { corporateTax, residentialVatRateBp, titleDeedFee, vatFromGross } from './tax';
import { assertInt, assertNonNegativeMoney } from './validate';

export type UnitMix = Record<UnitType, number>;

/**
 * How the units are sold: before completion (presale), when the building is finished
 * (completion), or kept for the player to sell or rent later (hold).
 */
export type SaleMode = (typeof SALE_MODES)[number];

/** Gross m² needed for a unit mix (net m² grossed up for walls, stairs and common areas). */
export function projectGrossM2(mix: UnitMix): number {
  let net = 0;
  for (const type of UNIT_TYPES) {
    assertInt(mix[type], `mix.${type}`);
    net += mix[type] * unitNetM2(type);
  }
  return Math.ceil((net * GROSS_TO_NET_BP) / BP_ONE);
}

export interface ProjectCostInput {
  mix: UnitMix;
  baseCostPerM2: Kurus;
  quality: Quality;
  subcontractor: Subcontractor;
  amenities: readonly Amenity[];
  /** Soil the plan assumes (the survey result, or firm without a survey). */
  plannedSoil: SoilType;
  /** Country the project stands in; Türkiye when left out. */
  country?: CountryId;
}

/** Cost of a project: building + amenities + the foundation adjustment for the planned soil. */
export function projectCost(input: ProjectCostInput): { building: Kurus; total: Kurus } {
  const costInput = {
    grossM2: projectGrossM2(input.mix),
    baseCostPerM2: input.baseCostPerM2,
    quality: input.quality,
    subcontractor: input.subcontractor,
    amenities: input.amenities,
    amenityLevelBp: costLevelBp(input.country ?? HOME_COUNTRY),
  };
  const building = buildingCost(costInput);
  return {
    building,
    total: constructionCost(costInput) + soilFoundationAdjustment(building, input.plannedSoil),
  };
}

/** Value of one unit with a buyer fit, given the units of its type already listed. */
export function fittedUnitPrice(
  demand: DistrictDemand,
  type: UnitType,
  quality: Quality,
  fitPriceBp: number,
  unitsOnSale: number,
): Kurus {
  return unitMarketPrice({
    demand: demand[type],
    netM2: unitNetM2(type),
    unitsOnSale,
    qualityFactorBp: fittedPriceFactorBp(QUALITY_PRICE_FACTOR_BP[quality], fitPriceBp),
  });
}

/** Proceeds of selling one unit: price, the taxes and fees paid by the seller, and the net. */
export interface SaleProceeds {
  price: Kurus;
  vat: Kurus;
  titleDeedFee: Kurus;
  commission: Kurus;
  /** Cash received at signing, after VAT, deed fee and commission. */
  netAtSigning: Kurus;
  /** Cash received at delivery (presale balance). */
  atDelivery: Kurus;
  /** price − VAT − deed fee − commission. */
  net: Kurus;
}

/**
 * Proceeds of a sale at `askPrice`: a presale `daysUntilCompletion` days before delivery, or a
 * completion sale when that is null.
 */
export function saleProceeds(
  askPrice: Kurus,
  netM2: number,
  daysUntilCompletion: number | null,
  country: CountryId = HOME_COUNTRY,
): SaleProceeds {
  const terms =
    daysUntilCompletion === null
      ? completionSale(askPrice)
      : presale(askPrice, daysUntilCompletion);
  return proceedsOf(terms, netM2, country);
}

/** Proceeds of a sale at a price agreed with a buyer (see agreedSale). */
export function negotiatedProceeds(
  price: Kurus,
  netM2: number,
  presold: boolean,
  country: CountryId = HOME_COUNTRY,
): SaleProceeds {
  return proceedsOf(agreedSale(price, presold), netM2, country);
}

function proceedsOf(terms: SaleCash, netM2: number, country: CountryId): SaleProceeds {
  const vat = vatFromGross(terms.price, residentialVatRateBp(netM2));
  const deed = titleDeedFee(terms.price, country).seller;
  const netAtSigning = terms.cashAtSigning - vat - deed - terms.commission;
  return {
    price: terms.price,
    vat,
    titleDeedFee: deed,
    commission: terms.commission,
    netAtSigning,
    atDelivery: terms.cashAtDelivery,
    net: netAtSigning + terms.cashAtDelivery,
  };
}

export interface ProjectPreviewInput extends ProjectCostInput {
  /** Share of units that goes to the land owner under a floor-for-land deal (0 if bought). */
  landownerShareBp: number;
  demand: DistrictDemand;
  /** Units of each type already listed in the district. */
  unitsOnSale: Record<UnitType, number>;
  targetBuyer: TargetBuyer;
  saleMode: SaleMode;
  /** What the land cost the company (0 for a floor-for-land deal). */
  landCost: Kurus;
  /** Company reputation now; it sets how fast units sell. */
  reputationBp: number;
}

export interface UnitTypePreview {
  type: UnitType;
  /** Units built. */
  built: number;
  /** Units handed to the land owner. */
  landowner: number;
  /** Units the company sells. */
  forSale: number;
  fit: BuyerFit;
  /** Average sale price of the company's units (0 when none). */
  averagePrice: Kurus;
}

export interface ProjectPreview {
  grossM2: number;
  buildingCost: Kurus;
  cost: Kurus;
  durationDays: number;
  units: number;
  landownerUnits: number;
  saleUnits: number;
  /** Sum of sale prices. */
  revenue: Kurus;
  vat: Kurus;
  titleDeedFees: Kurus;
  commission: Kurus;
  /** Revenue after VAT, deed fees and commission. */
  netRevenue: Kurus;
  /** Game days from the start until the last unit is sold (0 with nothing to sell). */
  sellOutDays: number;
  /** netRevenue − cost − land cost. */
  profit: Kurus;
  corporateTax: Kurus;
  profitAfterTax: Kurus;
  /** Monthly rent if every company unit were rented out once finished. */
  monthlyRent: Kurus;
  walkOffRiskBp: number;
  /** Chance that a single unit has a hidden defect. */
  defectChanceBp: number;
  byType: UnitTypePreview[];
}

/**
 * Preview of a project. Units are listed type by type in UNIT_TYPES order, each new listing adding
 * to the saturation of the next one, exactly as the simulation lists them. A presale is priced
 * at the planned duration; completion and hold are priced at today's market (hold: as if sold).
 */
export function projectPreview(input: ProjectPreviewInput): ProjectPreview {
  assertNonNegativeMoney(input.landCost, 'landCost');
  const country = input.country ?? HOME_COUNTRY;
  const grossM2 = projectGrossM2(input.mix);
  const cost = projectCost(input);
  const durationDays = countryBuildDays(
    country,
    constructionDurationDays({
      grossM2,
      quality: input.quality,
      subcontractor: input.subcontractor,
    }),
  );
  const presaleDays = input.saleMode === 'presale' ? durationDays : null;
  const offsetDays = input.saleMode === 'presale' ? 0 : durationDays;

  let units = 0;
  let landowner = 0;
  let saleUnits = 0;
  let revenue = 0n;
  let vat = 0n;
  let deed = 0n;
  let commission = 0n;
  let net = 0n;
  let rent = 0n;
  let lastSaleDays = 0;
  const byType: UnitTypePreview[] = [];
  for (const type of UNIT_TYPES) {
    const built = input.mix[type];
    const toLandowner = landownerUnits(built, input.landownerShareBp);
    const forSale = built - toLandowner;
    const fit = targetBuyerFit(input.targetBuyer, type, input.quality, input.amenities);
    const monthlyDemand = listingMonthlyDemand(
      input.demand[type].monthlyDemand,
      fit.demandBp,
      input.reputationBp,
      false,
    );
    const listed = input.unitsOnSale[type];
    assertInt(listed, `unitsOnSale.${type}`);
    let typeRevenue = 0n;
    for (let i = 0; i < forSale; i++) {
      const price = fittedUnitPrice(input.demand, type, input.quality, fit.priceBp, listed + i);
      const proceeds = saleProceeds(price, unitNetM2(type), presaleDays, country);
      typeRevenue += proceeds.price;
      vat += proceeds.vat;
      deed += proceeds.titleDeedFee;
      commission += proceeds.commission;
      net += proceeds.net;
      const days = timeToSellDays({ monthlyDemand, unitsOnSale: listed + i, askingPremiumBp: 0 });
      lastSaleDays = Math.max(lastSaleDays, offsetDays + days);
    }
    if (forSale > 0) {
      const value = fittedUnitPrice(input.demand, type, input.quality, fit.priceBp, 0);
      rent += monthlyRent(value, rentYieldBp(type, country)) * BigInt(forSale);
    }
    units += built;
    landowner += toLandowner;
    saleUnits += forSale;
    revenue += typeRevenue;
    byType.push({
      type,
      built,
      landowner: toLandowner,
      forSale,
      fit,
      averagePrice: forSale === 0 ? 0n : typeRevenue / BigInt(forSale),
    });
  }
  const profit = net - cost.total - input.landCost;
  const tax = corporateTax(profit, 0n).tax;
  return {
    grossM2,
    buildingCost: cost.building,
    cost: cost.total,
    durationDays,
    units,
    landownerUnits: landowner,
    saleUnits,
    revenue,
    vat,
    titleDeedFees: deed,
    commission,
    netRevenue: net,
    sellOutDays: lastSaleDays,
    profit,
    corporateTax: tax,
    profitAfterTax: profit - tax,
    monthlyRent: rent,
    walkOffRiskBp: walkOffRiskBp(input.subcontractor, durationDays),
    defectChanceBp: defectChanceBp(input.subcontractor, input.quality),
    byType,
  };
}
