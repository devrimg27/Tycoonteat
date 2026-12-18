/**
 * Every tunable number of the economy lives here.
 *
 * Conventions:
 * - Money is bigint kuruş (1 TL = 100 kuruş).
 * - Rates, factors and probabilities are integer basis points (bp): 10_000 bp = 100% = 1.0x.
 * - Durations are whole game days; areas are whole square metres; distances whole metres.
 */

/** Basis points in 1.0 (100%). Fixed by definition, not tunable. */
export const BP_ONE = 10_000;

/** Kuruş in one Turkish lira. Fixed by definition, not tunable. */
export const KURUS_PER_TL = 100n;

/** Cents in one US dollar. Fixed by definition, not tunable. */
export const CENTS_PER_USD = 100n;

/**
 * Reference USD/TRY rate in kuruş per dollar (₺42.50). Used for net worth in USD until the shared
 * FX market (Part 10) sets the rate.
 */
export const REFERENCE_USD_TRY_KURUS = 4_250n;

/** Game days in one game month; used for rents, demand rates and presale timing. */
export const DAYS_PER_MONTH = 30;

// ---------------------------------------------------------------------------
// Plot pricing (plot.ts)
// ---------------------------------------------------------------------------

export const PLOT = {
  /** Zoning ratio (emsal) at which a district's base land price per m² applies: 1.50. */
  referenceEmsalBp: 15_000,
  /** Share of land value that exists regardless of what can be built on it (bare land value). */
  landOnlyShareBp: 2_500,
  /** Maximum ground coverage (TAKS): building footprint may cover at most 40% of the plot. */
  maxFootprintBp: 4_000,
  /** Price bonus for a plot right next to a metro station. */
  metroMaxBonusBp: 2_500,
  /** Distance (m) at which the metro bonus has linearly fallen to zero. */
  metroBonusRadiusM: 2_000,
  /** Price bonus for a corner plot (two street fronts). */
  cornerBonusBp: 800,
} as const;

export const TITLE_STATUSES = ['clean', 'shared', 'mortgaged'] as const;

/** Price factor by title deed status (tapu durumu). */
export const TITLE_PRICE_FACTOR_BP = {
  /** Clean, single-owner title (müstakil tapu). */
  clean: 10_000,
  /** Shared title (hisseli tapu): co-owners must all sign, so buyers pay less. */
  shared: 8_800,
  /** Mortgaged title (ipotekli): the mortgage must be cleared at transfer. */
  mortgaged: 9_400,
} as const;

// ---------------------------------------------------------------------------
// Negotiation with NPC owners (negotiation.ts)
// ---------------------------------------------------------------------------

export const OWNER_TRAITS = ['stubborn', 'hasty', 'suspicious'] as const;

/**
 * Behaviour of each owner trait. Reserve and patience are rolled once per owner inside the ranges.
 * - reserveBp: hidden lowest acceptable price as a share of the opening asking price.
 * - patience: offers the owner tolerates before refusing to talk.
 * - concessionBp: share of the gap between ask and offer the owner gives up on each counter.
 * - closeEnoughBp: an offer at or above the reserve this close to the ask is accepted.
 * - lowballMarginBp: an offer more than this far below the reserve is a lowball.
 * - lowballExtraPatience: extra patience a lowball costs on top of the normal 1.
 * - floorForLandShareBp: share of units the owner asks in a floor-for-land deal at 50% reputation.
 */
export const OWNER_TRAIT_PROFILES = {
  /** Stubborn: high reserve, lots of patience, concedes slowly. */
  stubborn: {
    reserveBp: [9_000, 9_700],
    patience: [5, 7],
    concessionBp: 2_500,
    closeEnoughBp: 150,
    lowballMarginBp: 1_500,
    lowballExtraPatience: 1,
    floorForLandShareBp: 5_200,
  },
  /** Hasty: wants a quick deal, low reserve, little patience, concedes fast. */
  hasty: {
    reserveBp: [8_000, 8_800],
    patience: [3, 4],
    concessionBp: 5_500,
    closeEnoughBp: 500,
    lowballMarginBp: 1_500,
    lowballExtraPatience: 1,
    floorForLandShareBp: 4_200,
  },
  /** Suspicious: mid reserve, takes lowballs badly. */
  suspicious: {
    reserveBp: [8_500, 9_300],
    patience: [4, 5],
    concessionBp: 3_500,
    closeEnoughBp: 250,
    lowballMarginBp: 1_000,
    lowballExtraPatience: 2,
    floorForLandShareBp: 4_700,
  },
} as const;

export const NEGOTIATION = {
  /** Game days an owner refuses to talk after running out of patience. */
  refusalDays: 3,
  /** Floor-for-land share moves by this many bp per 1,000 bp of reputation away from 50%. */
  floorForLandReputationStepBp: 150,
  /** Lowest share of units any owner accepts in a floor-for-land deal. */
  floorForLandMinShareBp: 3_500,
  /** Highest share of units any owner asks in a floor-for-land deal. */
  floorForLandMaxShareBp: 6_000,
  /** Lowest offer the offer slider allows, as a share of the current ask. */
  minOfferShareBp: 5_000,
} as const;

// ---------------------------------------------------------------------------
// Unit types and demand (demand.ts)
// ---------------------------------------------------------------------------

/** Typical net (sellable) area in m² per unit type. */
export const UNIT_NET_M2 = {
  '1+1': 60,
  '2+1': 95,
  '3+1': 135,
  luxury: 220,
} as const;

/** Ratio of gross built area to net sellable area: walls, stairs, corridors, shafts (1.25x). */
export const GROSS_TO_NET_BP = 12_500;

export const DEMAND = {
  /** Price drop when units on sale equal exactly one month of district demand for that type. */
  saturationDropBpPerMonthOfSupply: 600,
  /** Saturation can never cut the price by more than this. */
  maxSaturationDropBp: 3_500,
  /** Minimum days to close a sale even in an empty market (paperwork, bank, tapu appointment). */
  minDaysToSell: 7,
  /** Upper bound on time-to-sell; also used when a district has no demand at all. */
  maxDaysToSell: 720,
  /** Extra time-to-sell per 1% of asking price above market (in bp of base time, per 100 bp premium). */
  premiumDaysElasticityBp: 1_500,
  /** Time-to-sell can at most shrink to this share of the base when the asking price is under market. */
  minDiscountTimeShareBp: 5_000,
} as const;

// ---------------------------------------------------------------------------
// Construction (construction.ts)
// ---------------------------------------------------------------------------

/** Default base construction cost per gross m² at standard quality (₺22,000). */
export const BASE_CONSTRUCTION_COST_PER_M2 = 2_200_000n;

export const QUALITY_LEVELS = ['economy', 'standard', 'premium', 'luxury'] as const;

/** Cost multiplier per quality level. */
export const QUALITY_COST_FACTOR_BP = {
  economy: 8_000,
  standard: 10_000,
  premium: 13_500,
  luxury: 19_000,
} as const;

/** Duration multiplier per quality level (finer finishing takes longer). */
export const QUALITY_DURATION_FACTOR_BP = {
  economy: 9_000,
  standard: 10_000,
  premium: 11_500,
  luxury: 13_500,
} as const;

/** Sale price multiplier per quality level applied to district market price. */
export const QUALITY_PRICE_FACTOR_BP = {
  economy: 8_800,
  standard: 10_000,
  premium: 11_800,
  luxury: 14_500,
} as const;

export const SUBCONTRACTOR_TIERS = ['cheap', 'standard', 'premium'] as const;

/** Reference subcontractor profiles. Individual subcontractors may deviate from these. */
export const SUBCONTRACTOR_PROFILES = {
  /** Cheap: lower price, slower, more likely to walk off and to leave defects. */
  cheap: {
    costFactorBp: 8_500,
    speedFactorBp: 8_500,
    walkOffRiskBpPerMonth: 250,
    defectRiskBp: 2_500,
  },
  /** Standard market subcontractor. */
  standard: {
    costFactorBp: 10_000,
    speedFactorBp: 10_000,
    walkOffRiskBpPerMonth: 80,
    defectRiskBp: 800,
  },
  /** Premium: expensive, fast and reliable. */
  premium: {
    costFactorBp: 12_000,
    speedFactorBp: 12_500,
    walkOffRiskBpPerMonth: 20,
    defectRiskBp: 200,
  },
} as const;

export const CONSTRUCTION = {
  /** Fixed days every project needs regardless of size (permits, mobilisation, handover). */
  fixedDays: 60,
  /** Gross m² a standard crew completes per day at standard quality and speed. */
  m2PerDay: 40,
  /** Hard cap on the probability that a subcontractor walks off during one project. */
  maxWalkOffRiskBp: 5_000,
} as const;

export const AMENITIES = ['parking', 'security', 'gym', 'pool', 'landscaping'] as const;

/** Amenity cost = fixed part + part per gross built m². */
export const AMENITY_COST = {
  /** Underground parking. */
  parking: { fixed: 150_000_000n, perM2: 120_000n },
  /** 24/7 security booth, cameras, access control. */
  security: { fixed: 40_000_000n, perM2: 5_000n },
  /** Fitness room. */
  gym: { fixed: 60_000_000n, perM2: 10_000n },
  /** Outdoor pool. */
  pool: { fixed: 250_000_000n, perM2: 20_000n },
  /** Landscaped garden. */
  landscaping: { fixed: 30_000_000n, perM2: 15_000n },
} as const;

// ---------------------------------------------------------------------------
// Sales and rent (sales.ts)
// ---------------------------------------------------------------------------

export const SALES = {
  /** Presale discount that applies even when completion is imminent. */
  presaleBaseDiscountBp: 500,
  /** Additional presale discount per month remaining until completion. */
  presaleDiscountBpPerMonth: 100,
  /** Maximum presale discount. */
  presaleMaxDiscountBp: 3_000,
  /** Share of the presale price the buyer pays at signing; the rest at delivery. */
  presaleDownPaymentBp: 5_000,
  /** Sales agent / office commission on every sale. */
  salesCommissionBp: 200,
} as const;

/** Gross annual rent yield by unit type (Istanbul: small units yield more). */
export const RENT_YIELD_BP = {
  '1+1': 600,
  '2+1': 520,
  '3+1': 460,
  luxury: 380,
} as const;

// ---------------------------------------------------------------------------
// Taxes (tax.ts)
// ---------------------------------------------------------------------------

export const TAX = {
  /** Title deed fee (tapu harcı) paid by the buyer: 2% of declared value. */
  titleDeedBuyerBp: 200,
  /** Title deed fee (tapu harcı) paid by the seller: 2% of declared value. */
  titleDeedSellerBp: 200,
  /** Net area (m²) at or above which a residential unit carries the higher VAT rate. */
  vatLargeUnitThresholdM2: 150,
  /** VAT on residential units below the threshold. */
  vatSmallUnitBp: 1_000,
  /** VAT on residential units at or above the threshold. */
  vatLargeUnitBp: 2_000,
  /** Corporate income tax (kurumlar vergisi). */
  corporateTaxBp: 2_500,
} as const;

// ---------------------------------------------------------------------------
// Soil survey (survey.ts)
// ---------------------------------------------------------------------------

export const SOIL_TYPES = ['rock', 'firm', 'soft', 'fill'] as const;

/** Foundation cost multiplier by actual soil type. */
export const SOIL_FOUNDATION_FACTOR_BP = {
  /** Rock: hard excavation, breakers needed. */
  rock: 14_000,
  /** Firm soil: the reference case. */
  firm: 10_000,
  /** Soft clay: deeper footing. */
  soft: 13_000,
  /** Fill ground: piles required. */
  fill: 17_000,
} as const;

/** Share of total construction cost that is foundation work at firm soil. */
export const FOUNDATION_SHARE_BP = 1_500;

export const SURVEY = {
  /** Flat price of a cheap survey (a few boreholes). */
  cheapCost: 7_500_000n,
  /** Probability that a cheap survey reports the wrong soil type. */
  cheapErrorBp: 2_500,
  /** Fixed part of a detailed geotechnical survey. */
  detailedFixedCost: 25_000_000n,
  /** Per plot m² part of a detailed survey. */
  detailedCostPerM2: 4_000n,
  /** Probability that a detailed survey is wrong. */
  detailedErrorBp: 0,
  /** Game days a cheap survey takes. */
  cheapDays: 2,
  /** Game days a detailed survey takes. */
  detailedDays: 10,
} as const;
