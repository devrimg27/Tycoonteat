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
 * Reference USD/TRY rate in kuruş per dollar (₺42.50): the dollar's equilibrium on the shared
 * FX market (MARKET.assets.usd_try) and the rate of the NPC rich list.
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

// ---------------------------------------------------------------------------
// Target buyer (buyers.ts)
// ---------------------------------------------------------------------------

export const TARGET_BUYERS = ['first_home', 'family', 'investor', 'upscale'] as const;

/** How a project's units are sold: off-plan, on completion, or held for a later decision. */
export const SALE_MODES = ['presale', 'completion', 'hold'] as const;

/**
 * How well a project fits the buyer group it is marketed to.
 * - typePriceBp / typeDemandBp: price and demand multiplier per unit type for this group.
 * - qualityPriceBp: price multiplier per quality level for this group.
 * - wantedAmenities: amenities this group pays extra for; each adds amenityBonusBp to the price.
 */
export const TARGET_BUYER_PROFILES = {
  /** First-time buyers: small, affordable units; luxury and frills do not pay off. */
  first_home: {
    typePriceBp: { '1+1': 10_400, '2+1': 10_300, '3+1': 9_700, luxury: 8_800 },
    typeDemandBp: { '1+1': 13_000, '2+1': 12_000, '3+1': 8_000, luxury: 4_000 },
    qualityPriceBp: { economy: 10_400, standard: 10_000, premium: 9_600, luxury: 9_000 },
    wantedAmenities: ['security'],
    amenityBonusBp: 150,
  },
  /** Families: 2+1 and 3+1, security, parking and a garden. */
  family: {
    typePriceBp: { '1+1': 9_600, '2+1': 10_300, '3+1': 10_400, luxury: 9_800 },
    typeDemandBp: { '1+1': 7_000, '2+1': 12_000, '3+1': 13_000, luxury: 7_000 },
    qualityPriceBp: { economy: 9_700, standard: 10_000, premium: 10_100, luxury: 9_800 },
    wantedAmenities: ['parking', 'security', 'landscaping'],
    amenityBonusBp: 200,
  },
  /** Investors buying to rent out: small units sell fast; amenities hardly matter. */
  investor: {
    typePriceBp: { '1+1': 10_200, '2+1': 10_100, '3+1': 9_800, luxury: 9_500 },
    typeDemandBp: { '1+1': 14_000, '2+1': 11_000, '3+1': 8_000, luxury: 6_000 },
    qualityPriceBp: { economy: 10_100, standard: 10_000, premium: 9_900, luxury: 9_600 },
    wantedAmenities: ['security'],
    amenityBonusBp: 100,
  },
  /** High-income buyers: large units, high quality, every amenity. */
  upscale: {
    typePriceBp: { '1+1': 9_200, '2+1': 9_700, '3+1': 10_300, luxury: 10_600 },
    typeDemandBp: { '1+1': 5_000, '2+1': 7_000, '3+1': 11_000, luxury: 14_000 },
    qualityPriceBp: { economy: 8_800, standard: 9_600, premium: 10_400, luxury: 10_800 },
    wantedAmenities: ['parking', 'security', 'gym', 'pool', 'landscaping'],
    amenityBonusBp: 200,
  },
} as const;

// ---------------------------------------------------------------------------
// Construction phases and site events (site.ts)
// ---------------------------------------------------------------------------

export const PHASES = ['foundation', 'structure', 'finishing', 'landscaping'] as const;

/** Share of the planned work time each phase takes, in order (sums to 10,000). */
export const PHASE_SHARE_BP = {
  foundation: 2_000,
  structure: 4_000,
  finishing: 3_000,
  landscaping: 1_000,
} as const;

export const SITE_EVENTS = {
  /** Probability that rebar prices jump while the structure is being built. */
  rebarJumpChanceBp: 2_500,
  /** Share of the building cost that is rebar. */
  rebarShareOfCostBp: 1_200,
  /** Rebar price jump range (bp of the rebar cost). */
  rebarJumpBp: [1_500, 4_000],
  /** Probability of a rain delay during foundation or structure work. */
  rainChanceBp: 4_000,
  /** Rain delay range in game days. */
  rainDelayDays: [3, 10],
  /** Chance of hitting rock when the true soil is rock but the plan assumed another soil. */
  rockWhenUnplannedBp: 9_000,
  /** Chance of hitting a large boulder on non-rock soil after no survey or a cheap one. */
  boulderUnsurveyedBp: 500,
  /** Chance of hitting a large boulder on non-rock soil after a detailed survey. */
  boulderSurveyedBp: 100,
  /** Extra cost of removing a single boulder, as a share of the foundation cost. */
  boulderCostBp: 2_500,
  /** Delay range in game days when rock or a boulder is hit. */
  rockDelayDays: [5, 15],
  /** Game days lost finding a new subcontractor after a walk-off. */
  walkOffDelayDays: [15, 30],
  /** Price premium of the replacement subcontractor on the remaining work. */
  walkOffPremiumBp: 1_500,
} as const;

// ---------------------------------------------------------------------------
// Hidden defects and complaints (defects.ts)
// ---------------------------------------------------------------------------

/** Multiplier on the subcontractor's defect risk per quality level (cheap finishes fail more). */
export const QUALITY_DEFECT_FACTOR_BP = {
  economy: 16_000,
  standard: 10_000,
  premium: 6_000,
  luxury: 4_000,
} as const;

export const DEFECTS = {
  /** Compensation a buyer claims for a hidden defect, as a share of the unit price (range). */
  compensationBp: [500, 1_500],
  /** Repair cost before handover, as a share of the compensation it avoids. */
  repairShareOfCompensationBp: 6_000,
  /** Price discount when the defect is disclosed to the buyer. */
  disclosureDiscountBp: 800,
  /** Game days between handover and the buyer's complaint (range: 2 to 6 game weeks). */
  complaintDelayDays: [14, 42],
  /** Reputation lost per complaint. */
  complaintReputationBp: 150,
} as const;

// ---------------------------------------------------------------------------
// Reputation (reputation.ts)
// ---------------------------------------------------------------------------

/** Days in a week, for the late-delivery penalty. Fixed by definition, not tunable. */
export const DAYS_PER_WEEK_FOR_REPUTATION = 7;

export const REPUTATION = {
  /** Monthly demand multiplier at 0% reputation; it rises linearly to demandAtMaxBp at 100%. */
  demandAtZeroBp: 7_000,
  /** Monthly demand multiplier at 100% reputation (10,000 at 50%). */
  demandAtMaxBp: 13_000,
  /** Reputation change when a building of this quality is delivered. */
  deliveryQualityBp: { economy: -100, standard: 50, premium: 150, luxury: 250 },
  /** Bonus for delivering on or before the date promised at the start. */
  onTimeBonusBp: 200,
  /** Penalty per started game week of delay. */
  lateBpPerWeek: 60,
  /** Largest penalty one late delivery can cause. */
  maxLatePenaltyBp: 600,
  /** Buyers' highest acceptable price moves by up to this much at 0% or 100% reputation. */
  buyerReserveShiftBp: 300,
} as const;

// ---------------------------------------------------------------------------
// Sales office, agents and walk-in buyers (office.ts)
// ---------------------------------------------------------------------------

export const SALES_OFFICE = {
  /** Fixed cost of a sales office with a show flat. */
  setupFixed: 15_000_000n,
  /** Extra setup cost per unit of the project. */
  setupPerUnit: 1_000_000n,
  /** Monthly salary of one sales agent. */
  agentMonthlySalary: 4_500_000n,
  /** Agents one office can employ. */
  maxAgents: 5,
  /** Walk-in buyers one agent brings per game month at 50% reputation. */
  leadsPerAgentPerMonth: 2,
  /** Walk-in buyers that wait at most; further visitors leave. */
  maxWaitingLeads: 3,
  /** Extra monthly demand for the project's listed units while the office is open. */
  listingDemandBoostBp: 2_000,
} as const;

/**
 * Buyer behaviour per trait (the negotiation engine is the owners' one; see OWNER_TRAIT_PROFILES
 * for patience, concession, closeEnough and lowball margin).
 * - reserveBp: hidden highest price the buyer accepts, as a share of the unit's market value.
 * - openingBidBp: the buyer's first bid as a share of the market value.
 */
export const BUYER_TRAIT_PROFILES = {
  stubborn: { reserveBp: [9_500, 10_100], openingBidBp: [8_300, 8_800] },
  hasty: { reserveBp: [10_000, 10_800], openingBidBp: [8_800, 9_300] },
  suspicious: { reserveBp: [9_700, 10_400], openingBidBp: [8_500, 9_000] },
} as const;

/** Buyer negotiation limits. */
export const BUYER_NEGOTIATION = {
  /** Highest ask the ask slider allows, as a share of the buyer's current bid. */
  maxAskShareBp: 15_000,
} as const;

// ---------------------------------------------------------------------------
// Bank loans and credit score (loans.ts)
// ---------------------------------------------------------------------------

export const LOANS = {
  /** Highest possible credit score. */
  maxScore: 1_000,
  /** Score points at 100% reputation (linear). */
  reputationPoints: 400,
  /** Score points with no debt, falling linearly to 0 when debt reaches equity. */
  leveragePoints: 300,
  /** History points of a company that never borrowed. */
  historyBasePoints: 150,
  /** History points per loan repaid on time. */
  repaidLoanPoints: 30,
  /** Most history points repaid loans can bring. */
  maxHistoryPoints: 300,
  /** History points lost per late repayment. */
  latePaymentPoints: 150,
  /** Lowest score the bank lends to. */
  minScore: 350,
  /** Debt limit as a share of equity at the maximum score (0 at the minimum score). */
  maxDebtToEquityBp: 15_000,
  /** Annual interest at the maximum score. */
  baseRateBp: 1_800,
  /** Extra annual interest per score point below the maximum. */
  spreadBpPerPoint: 2,
  /** One-off bank fee on the principal. */
  originationFeeBp: 100,
  /** Smallest loan the bank grants. */
  minPrincipal: 10_000_000n,
  /** Loan terms on offer, in game months. */
  termMonths: [6, 12, 24],
  /** Day count of a banking year (30/360). */
  daysPerYear: 360,
} as const;

// ---------------------------------------------------------------------------
// Milestones (milestones.ts)
// ---------------------------------------------------------------------------

export const MILESTONES = {
  /** Gain in net worth over the starting capital that counts as the first million: ₺1,000,000. */
  firstMillionGain: 100_000_000n,
} as const;

// ---------------------------------------------------------------------------
// Managers (managers.ts)
// ---------------------------------------------------------------------------

/** Manager jobs: a site chief runs the sites of a district, a general manager picks projects. */
export const MANAGER_ROLES = ['site_chief', 'general_manager'] as const;

/** Manager character: takes bold bets, saves money, or pushes sales. */
export const MANAGER_TRAITS = ['risk_taker', 'saver', 'salesperson'] as const;

export const MANAGERS = {
  /** Highest manager level. */
  maxLevel: 5,
  /** Experience needed for each level (index = level − 1). */
  levelXp: [0, 3, 8, 15, 25],
  /** Monthly salary at level 1 per role. */
  baseMonthlySalary: { site_chief: 12_000_000n, general_manager: 25_000_000n },
  /** Salary multiplier per level (index = level − 1). */
  levelSalaryBp: [10_000, 13_500, 18_000, 24_000, 32_000],
  /** Salary multiplier per trait: salespeople ask more, savers less. */
  traitSalaryBp: { risk_taker: 10_000, saver: 9_000, salesperson: 11_000 },
  /** A candidate's demand varies by up to this share around the list salary. */
  salarySpreadBp: 1_000,
  /** Salaries are rounded to this step: ₺100. */
  salaryStep: 10_000n,
  /** Highest level a fresh candidate can have. */
  maxCandidateLevel: 3,
  /** Relative weights of candidate levels 1..maxCandidateLevel. */
  candidateLevelWeights: [6, 3, 1],
  /** Candidates a recruiter search brings. */
  candidatesPerSearch: 4,
  /** Recruiter fee per search. */
  recruiterFee: 2_500_000n,
  /** Severance on firing, in months of salary. */
  severanceMonths: 1,
  /** Site-event delay a site chief saves per level. */
  chiefDelayCutBpPerLevel: 800,
  /** Hidden-defect chance a site chief's supervision removes per level. */
  chiefDefectCutBpPerLevel: 1_000,
  /** Target buyer groups a general manager compares, per level (index = level − 1). */
  buyersConsidered: [1, 2, 3, 4, 4],
  /** Extra cash a saver keeps beyond the policy reserve, as a share of the project cost. */
  saverCashBufferBp: 2_000,
  /** Asking premium a salesperson sets on the projects they start. */
  salespersonPremiumBp: 300,
  /** Most decisions kept in the company's decision log. */
  logLimit: 200,
} as const;

/**
 * What each trait prefers when a general manager designs a project; the first option the district
 * policy allows is taken. Target buyers are compared in the listed order.
 */
export const MANAGER_PREFERENCES = {
  risk_taker: {
    quality: ['premium', 'luxury', 'standard', 'economy'],
    subcontractor: ['premium', 'standard', 'cheap'],
    saleMode: ['completion', 'hold', 'presale'],
    buyers: ['upscale', 'family', 'investor', 'first_home'],
    amenities: true,
  },
  saver: {
    quality: ['economy', 'standard', 'premium', 'luxury'],
    subcontractor: ['cheap', 'standard', 'premium'],
    saleMode: ['presale', 'completion', 'hold'],
    buyers: ['first_home', 'investor', 'family', 'upscale'],
    amenities: false,
  },
  salesperson: {
    quality: ['standard', 'premium', 'economy', 'luxury'],
    subcontractor: ['standard', 'premium', 'cheap'],
    saleMode: ['completion', 'presale', 'hold'],
    buyers: ['family', 'first_home', 'investor', 'upscale'],
    amenities: true,
  },
} as const;

/** Unit types a project for each buyer group repeats, in order, until the plot is full. */
export const MIX_PATTERNS = {
  first_home: ['1+1', '2+1'],
  family: ['2+1', '3+1', '2+1'],
  investor: ['1+1', '1+1', '2+1'],
  upscale: ['3+1', 'luxury'],
} as const;

// ---------------------------------------------------------------------------
// Speeding up a site (managers.ts)
// ---------------------------------------------------------------------------

export const SPEED_UP = {
  /** Share of the remaining time an overtime push removes. */
  cutBp: 2_500,
  /** Overtime cost as a share of the project cost still to be worked off. */
  costBp: 1_500,
  /** Pushes allowed per project. */
  maxPerProject: 2,
} as const;

// ---------------------------------------------------------------------------
// Shared markets: FX, gold and building materials (exchange.ts)
// ---------------------------------------------------------------------------

/** Assets every player trades on the one shared server-side market. */
export const MARKET_ASSETS = ['usd_try', 'eur_try', 'gold', 'rebar', 'cement'] as const;

export interface MarketAssetConfig {
  /**
   * Units in one tradable lot: 1,000 dollars or euros (so FX prices keep four decimals of a lira),
   * 1 g of gold, 1 t of rebar or cement. Prices are per lot; quantities are whole lots.
   */
  lotSize: bigint;
  /** Price the market returns to, in kuruş per lot. */
  equilibrium: bigint;
  /** k in P_new = P × (1 + k × Q / D), in bp (10,000 = 1.0). */
  impactBp: number;
  /** Market depth D (lots) with no active players. */
  baseDepth: bigint;
  /** Depth each active player adds: more players, deeper market, smaller moves per trade. */
  depthPerPlayer: bigint;
  /** Share of the gap to equilibrium closed every tick (mean reversion). */
  reversionBp: number;
  /** Largest allowed deviation from equilibrium; orders that would go further are refused. */
  capBp: number;
  /** Deviation beyond which the central bank trades against the move (0 = no central bank). */
  interventionBp: number;
  /** Share of the deviation beyond `interventionBp` the central bank removes in one tick. */
  interventionPullBp: number;
  /** NPC traders move the price by a random amount in [-noiseBp, +noiseBp] each tick. */
  noiseBp: number;
  /** Largest holding one player may have (lots). */
  positionLimit: bigint;
}

export const MARKET = {
  /** Real milliseconds between market ticks (noise, mean reversion, central bank). */
  tickMs: 10_000,
  /** A trade that moves its price at least this much is announced in the news ticker. */
  newsMinImpactBp: 50,
  /** A player counts as active for market depth if their game changed within this time. */
  activeWindowMs: 24 * 60 * 60 * 1000,
  /** Test bound: after a shock, the price is back within `bandBp` of equilibrium in `ticks` ticks. */
  recovery: { bandBp: 100, ticks: 120 },
  /** Share of construction cost that follows each material's price (the rest is labour etc.). */
  costShareBp: { rebar: 1_200, cement: 800 },
  assets: {
    usd_try: {
      lotSize: 1_000n,
      equilibrium: REFERENCE_USD_TRY_KURUS * 1_000n, // ₺42,50 per dollar
      impactBp: 10_000,
      baseDepth: 40_000_000n, // $40 Mr
      depthPerPlayer: 4_000n, // $4 Mn
      reversionBp: 500,
      capBp: 1_500,
      interventionBp: 500,
      interventionPullBp: 5_000,
      noiseBp: 8,
      positionLimit: 1_000_000n, // $1 Mr
    },
    eur_try: {
      lotSize: 1_000n,
      equilibrium: 4_950_000n, // ₺49,50 per euro
      impactBp: 10_000,
      baseDepth: 30_000_000n,
      depthPerPlayer: 3_000n,
      reversionBp: 500,
      capBp: 1_500,
      interventionBp: 500,
      interventionPullBp: 5_000,
      noiseBp: 8,
      positionLimit: 800_000n,
    },
    gold: {
      lotSize: 1n,
      equilibrium: 545_000n, // ₺5.450 per gram
      impactBp: 10_000,
      baseDepth: 400_000_000n, // 400 t
      depthPerPlayer: 40_000n,
      reversionBp: 400,
      capBp: 2_000,
      interventionBp: 0,
      interventionPullBp: 0,
      noiseBp: 12,
      positionLimit: 10_000_000n, // 10 t
    },
    rebar: {
      lotSize: 1n,
      equilibrium: 2_500_000n, // ₺25.000 per ton
      impactBp: 10_000,
      baseDepth: 20_000_000n,
      depthPerPlayer: 2_000n,
      reversionBp: 400,
      capBp: 2_500,
      interventionBp: 0,
      interventionPullBp: 0,
      noiseBp: 15,
      positionLimit: 400_000n,
    },
    cement: {
      lotSize: 1n,
      equilibrium: 300_000n, // ₺3.000 per ton
      impactBp: 10_000,
      baseDepth: 60_000_000n,
      depthPerPlayer: 6_000n,
      reversionBp: 400,
      capBp: 2_500,
      interventionBp: 0,
      interventionPullBp: 0,
      noiseBp: 15,
      positionLimit: 2_000_000n,
    },
  } satisfies Record<(typeof MARKET_ASSETS)[number], MarketAssetConfig>,
} as const;

/** How an NPC rival holding behaves in plots, tenders and on the stock market. */
export const RIVAL_PERSONALITIES = ['aggressive', 'cautious', 'opportunist'] as const;

export interface RivalPersonalityProfile {
  /** Relative weight of this rival when a market plot draws a rival bidder. */
  plotAppetite: number;
  /** Game days after a plot is listed before this rival buys it, [min, max]. */
  plotDelayDays: readonly [number, number];
  /** Margin over the cost estimate this rival bids in a tender, in bp, [min, max]. */
  tenderMarginBp: readonly [number, number];
  /** Stock trading style: buys cheap / sells dear, follows the trend, or trades against it. */
  stockStyle: 'value' | 'momentum' | 'contrarian';
  /** Chance per tick and company that this rival trades. */
  tradeChanceBp: number;
  /** Size of one order as a share of the market depth. */
  orderDepthBp: number;
  /** Value style: trades only when the price is this far from fair value. */
  valueGapBp: number;
}

export const RIVAL_PROFILES = {
  aggressive: {
    plotAppetite: 5,
    plotDelayDays: [8, 20],
    tenderMarginBp: [-400, 400],
    stockStyle: 'momentum',
    tradeChanceBp: 1_500,
    orderDepthBp: 8,
    valueGapBp: 0,
  },
  cautious: {
    plotAppetite: 2,
    plotDelayDays: [25, 60],
    tenderMarginBp: [600, 1_500],
    stockStyle: 'value',
    tradeChanceBp: 800,
    orderDepthBp: 5,
    valueGapBp: 500,
  },
  opportunist: {
    plotAppetite: 3,
    plotDelayDays: [15, 35],
    tenderMarginBp: [100, 900],
    stockStyle: 'contrarian',
    tradeChanceBp: 1_000,
    orderDepthBp: 6,
    valueGapBp: 0,
  },
} as const satisfies Record<(typeof RIVAL_PERSONALITIES)[number], RivalPersonalityProfile>;

/** A fictional NPC rival holding (no real people or companies). */
export interface RivalConfig {
  id: string;
  name: string;
  personality: (typeof RIVAL_PERSONALITIES)[number];
  /** Wealth outside the stock market and tenders (real estate, other businesses), in US cents. */
  baseWealthUsdCents: bigint;
  /** Kuruş the rival has for stock trading and tender work at the start. */
  tradingCash: bigint;
}

const USD = 100n;
/** A rival keeps this share of its wealth (at the reference dollar rate) in cash for trading. */
const RIVAL_CASH_SHARE = 10n;

function rival(
  id: string,
  name: string,
  personality: RivalConfig['personality'],
  dollars: bigint,
): RivalConfig {
  return {
    id,
    name,
    personality,
    baseWealthUsdCents: dollars * USD,
    tradingCash: (dollars * REFERENCE_USD_TRY_KURUS) / RIVAL_CASH_SHARE,
  };
}

/**
 * NPC rival holdings, richest first. Their net worth on the rich list is the base wealth plus what
 * their stocks, trading cash and tender contracts are worth now. The top sits at a few billion
 * dollars, the real-world scale.
 */
export const RIVALS: readonly RivalConfig[] = [
  rival('npc-lodos', 'Lodos Holding', 'cautious', 3_200_000_000n),
  rival('npc-yildizkent', 'Yıldızkent Grup', 'aggressive', 2_450_000_000n),
  rival('npc-maviliman', 'Mavi Liman Holding', 'opportunist', 1_900_000_000n),
  rival('npc-gokdere', 'Gökdere Yatırım', 'cautious', 1_350_000_000n),
  rival('npc-ayazma', 'Ayazma Holding', 'aggressive', 980_000_000n),
  rival('npc-camlitepe', 'Çamlıtepe Grup', 'opportunist', 720_000_000n),
  rival('npc-karaburun', 'Karaburun Yatırım', 'cautious', 510_000_000n),
  rival('npc-gumuskoy', 'Gümüşköy Holding', 'aggressive', 365_000_000n),
  rival('npc-saricam', 'Sarıçam Grup', 'opportunist', 240_000_000n),
  rival('npc-defne', 'Defne Yapı Holding', 'cautious', 160_000_000n),
  rival('npc-kumsal', 'Kumsal İnşaat', 'aggressive', 98_000_000n),
  rival('npc-ardic', 'Ardıç Gayrimenkul', 'opportunist', 61_000_000n),
  rival('npc-meltem', 'Meltem Yapı', 'cautious', 37_000_000n),
  rival('npc-sedir', 'Sedir Konut', 'aggressive', 22_000_000n),
  rival('npc-poyraz', 'Poyraz İnşaat', 'opportunist', 12_500_000n),
  rival('npc-kayalar', 'Kayalar Taahhüt', 'cautious', 6_800_000n),
  rival('npc-ihlamur', 'Ihlamur Yapı', 'aggressive', 3_400_000n),
  rival('npc-dere', 'Dere Boyu İnşaat', 'opportunist', 1_600_000n),
  rival('npc-kirec', 'Kireçburnu Yapı', 'cautious', 780_000n),
  rival('npc-tas', 'Taşocağı Müteahhitlik', 'aggressive', 390_000n),
];

/** Chance that a newly listed market plot draws a rival who will buy it unless the player is faster. */
export const RIVAL_PLOT_BID_CHANCE_BP = 3_500;

// ---------------------------------------------------------------------------
// Rival wars (rivalry.ts): construction arms, open auctions, poaching, bankruptcy
// ---------------------------------------------------------------------------

type ByPersonality<T> = Record<(typeof RIVAL_PERSONALITIES)[number], T>;

/**
 * Each rival holding runs a construction company in the player's market. It buys plots with
 * borrowed money, builds and sells; interest runs on its debt the whole time. When its cash cannot
 * cover the interest any more it goes bankrupt, its unsold plots are auctioned off cheaply and the
 * holding founds a new construction company some time later.
 */
export const RIVALRY = {
  /** Cash a construction company starts with. */
  startCash: {
    aggressive: 10_000_000_000n,
    opportunist: 15_000_000_000n,
    cautious: 25_000_000_000n,
  } satisfies ByPersonality<bigint>,
  /** Share of a project's cost it borrows. */
  leverageBp: {
    aggressive: 7_500,
    opportunist: 5_500,
    cautious: 2_500,
  } satisfies ByPersonality<number>,
  /** A project costs the plot's price times this (land plus building). */
  projectCostBp: 25_000,
  /** What it sells a finished project for over its cost, in a neutral market. */
  marginBp: {
    aggressive: 2_500,
    opportunist: 2_200,
    cautious: 1_800,
  } satisfies ByPersonality<number>,
  /** Game days from buying a plot to selling the finished building, [min, max]. */
  buildDays: [150, 270] as const,
  /** Yearly interest on its debt before crises (a rate shock adds its loan rate). */
  rateBp: 3_000,
  /** Before it buys, it keeps cash for this many days of interest on its debt after the buy. */
  reserveDays: { aggressive: 90, opportunist: 180, cautious: 360 } satisfies ByPersonality<number>,
  /** Most it bids in an open auction, as a share of the opening price, [min, max]. */
  maxBidBp: {
    aggressive: [11_500, 14_000],
    opportunist: [10_500, 12_500],
    cautious: [10_000, 11_200],
  } satisfies ByPersonality<readonly [number, number]>,
  /** Extra highest bid at a full grudge (10,000 bp), as a share of the opening price. */
  grudgeBidBp: 1_000,
  /** Grudge a rival takes when the player outbids it in an auction. */
  grudgeOutbidBp: 2_000,
  /** Grudge a rival takes when the player keeps a manager it tried to hire away. */
  grudgeMatchBp: 1_000,
  /** Grudge fades by this much a game day. */
  grudgeDecayPerDayBp: 20,
  /** A rival with at least this grudge targets the company in public tenders. */
  targetGrudgeBp: 3_000,
  /** A targeting rival's tender bid as a share of the estimate, [min, max] (never below the floor). */
  targetBidBp: [8_600, 9_400] as const,
  /** Game days after a bankruptcy before the holding founds a new construction company. */
  refoundDays: [90, 180] as const,
} as const;

/** Open plot auctions: a rival's interest in a plot, or a bankrupt company's plots. */
export const AUCTIONS = {
  /** Game days an auction runs. */
  days: 3,
  /** A bid in the last day moves the end to one game day after it. */
  extendDays: 1,
  /** Smallest raise over the leading bid, as a share of it. */
  minStepBp: 500,
  /** Smallest raise in money: ₺10,000. */
  minStep: 1_000_000n,
  /** Opening price of a bankrupt company's plot, as a share of what it paid, [min, max]. */
  liquidationBp: [5_500, 7_500] as const,
  /** Chance that another rival bids for a bankrupt company's plot. */
  liquidationRivalChanceBp: 6_000,
} as const;

/** Rivals trying to hire away the company's best managers. */
export const POACHING = {
  /** Game days to the first attempt and between attempts, [min, max]. */
  firstDays: [60, 120] as const,
  gapDays: [90, 180] as const,
  /** Only managers of at least this level are worth hiring away. */
  minLevel: 2,
  /** Raise the rival offers over the current salary, [min, max]. */
  raiseBp: [2_000, 5_000] as const,
  /** Game days the company has to answer. */
  answerDays: 7,
} as const;

/**
 * Consortium tenders: mega projects that only a consortium of 2–4 players can bid for. The
 * capital, the cost and the bid are split by each member's share.
 */
export const MEGA_TENDERS = {
  /** A new consortium tender opens this often (real milliseconds). */
  intervalMs: 120 * 60_000,
  /** Bids are taken for this long, so members have time to gather. */
  biddingMs: 90 * 60_000,
  /** Building size range, m². */
  m2: [40_000, 120_000] as const,
  /** Contract duration in game days, [min, max]. */
  durationDays: [200, 400] as const,
  /** Members of a consortium, [min, max]. */
  members: [2, 4] as const,
  /** Smallest share a member takes. */
  minShareBp: 1_000,
  /** Rival joint ventures bidding in one consortium tender, [min, max]. */
  rivalBidders: [2, 3] as const,
  /** Consortium tender ids start here, so they never meet public tender ids. */
  idBase: 1_000_000_000,
} as const;

/** What a consortium tender builds (the Turkish title comes from the strings file). */
export const MEGA_TENDER_KINDS = [
  'city_hospital',
  'stadium',
  'airport_terminal',
  'metro_station',
] as const;

/** Ticker symbols of the listed NPC companies. */
export const STOCK_SYMBOLS = ['MRCMT', 'BGZGY', 'ANDLJ', 'KZLDM', 'YSLTK', 'KYCAM'] as const;

/** A fictional company listed on the stock market. Prices are kuruş per share. */
export interface StockConfig {
  name: string;
  /** Sector label key (see the Turkish strings). */
  sector: 'cement' | 'reit' | 'logistics' | 'steel' | 'housing' | 'glass';
  shares: bigint;
  /** Book value (equity) at listing, in kuruş. */
  initialBook: bigint;
  /** Fair price as a multiple of book value per share, in bp (13,000 = 1.3×). */
  priceToBookBp: number;
  /** Average annual return on equity; each quarter draws a regime around it. */
  baseRoeBp: number;
  /** Rival holding that owns a founder block, and its share of the company. */
  founder: { rivalId: string; sharesBp: number };
}

export const STOCKS = {
  MRCMT: {
    name: 'Marmara Çimento A.Ş.',
    sector: 'cement',
    shares: 200_000_000n,
    initialBook: 1_600_000_000_000n, // ₺16 Mr
    priceToBookBp: 13_000,
    baseRoeBp: 1_600,
    founder: { rivalId: 'npc-lodos', sharesBp: 2_000 },
  },
  BGZGY: {
    name: 'Boğaziçi Gayrimenkul Y.O.',
    sector: 'reit',
    shares: 500_000_000n,
    initialBook: 3_000_000_000_000n, // ₺30 Mr
    priceToBookBp: 9_000,
    baseRoeBp: 1_100,
    founder: { rivalId: 'npc-yildizkent', sharesBp: 2_500 },
  },
  ANDLJ: {
    name: 'Anadolu Lojistik A.Ş.',
    sector: 'logistics',
    shares: 150_000_000n,
    initialBook: 600_000_000_000n, // ₺6 Mr
    priceToBookBp: 16_000,
    baseRoeBp: 2_000,
    founder: { rivalId: 'npc-maviliman', sharesBp: 2_200 },
  },
  KZLDM: {
    name: 'Kızıldemir Çelik A.Ş.',
    sector: 'steel',
    shares: 300_000_000n,
    initialBook: 1_800_000_000_000n, // ₺18 Mr
    priceToBookBp: 11_000,
    baseRoeBp: 1_400,
    founder: { rivalId: 'npc-gokdere', sharesBp: 1_800 },
  },
  YSLTK: {
    name: 'Yeşiltepe Konut A.Ş.',
    sector: 'housing',
    shares: 80_000_000n,
    initialBook: 240_000_000_000n, // ₺2,4 Mr
    priceToBookBp: 14_000,
    baseRoeBp: 1_800,
    founder: { rivalId: 'npc-ayazma', sharesBp: 1_500 },
  },
  KYCAM: {
    name: 'Kuyucak Cam Sanayi A.Ş.',
    sector: 'glass',
    shares: 60_000_000n,
    initialBook: 90_000_000_000n, // ₺900 Mn
    priceToBookBp: 12_000,
    baseRoeBp: 1_500,
    founder: { rivalId: 'npc-camlitepe', sharesBp: 1_200 },
  },
} as const satisfies Record<(typeof STOCK_SYMBOLS)[number], StockConfig>;

export const STOCK_MARKET = {
  /** One game year in real milliseconds (1 game day = 1 real minute): earnings accrue at this pace. */
  yearMs: 365 * 60_000,
  /** Earnings regimes change every quarter; dividends are paid at the end of each quarter. */
  quarterMs: (365 * 60_000) / 4,
  /** Dividend payout share of a quarter's profit until the controlling shareholder changes it. */
  defaultPayoutBp: 7_000,
  /** Holding at least this share of a company gives control (51 %). */
  controlBp: 5_100,
  /** No rival may hold more than this share of a company (players can always take control). */
  rivalMaxBp: 3_000,
  /** Quarter regimes: chance weight and multiplier of the base return on equity (bp). */
  regimes: [
    { weight: 2, roeFactorBp: 18_000 },
    { weight: 5, roeFactorBp: 10_000 },
    { weight: 2, roeFactorBp: 4_000 },
    { weight: 1, roeFactorBp: -6_000 },
  ],
  /** Price model of every stock; the equilibrium is the company's fair value per share. */
  model: {
    impactBp: 10_000,
    capBp: 2_000,
    reversionBp: 300,
    noiseBp: 20,
    interventionBp: 0,
    interventionPullBp: 0,
  },
  /** Market depth as a share of the company's shares, plus this many shares per active player. */
  depthShareBp: 3_000,
  depthPerPlayerShareBp: 1,
} as const;

export const TENDERS = {
  /** A new public tender opens this often (real milliseconds). */
  intervalMs: 20 * 60_000,
  /** Bids are taken for this long; then the lowest valid bid wins. */
  biddingMs: 15 * 60_000,
  /** Building size range, m². */
  m2: [3_000, 15_000] as const,
  /** Contract duration in game days, [min, max]. */
  durationDays: [60, 150] as const,
  /** Highest bid accepted, as a share of the cost estimate. */
  ceilingBp: 12_000,
  /** Lower bids are refused as abnormally low (aşırı düşük teklif). */
  floorBp: 8_500,
  /** Players need at least this reputation to bid. */
  minReputationBp: 4_000,
  /** Rivals bidding in one tender, [min, max]. */
  rivalBidders: [2, 4] as const,
} as const;

/**
 * State trust (Part 21): a company the state trusts is offered big, long state contracts directly,
 * without a tender. Trust is a score from 0 to 100 built from reputation and public work delivered
 * on time; late deliveries and cheating take it away, and a ban stops offers while it runs.
 */
export const STATE_WORK = {
  /** Reputation above this earns trust points, one per `repStepBp`, up to `repPointsMax`. */
  repFloorBp: 5_000,
  repStepBp: 100,
  repPointsMax: 40,
  /** Points per contract delivered on time, up to `onTimeMax`. */
  onTimePoints: 8,
  onTimeMax: 40,
  /** Points for a company never caught cheating. */
  cleanPoints: 20,
  /** Points lost per late delivery and per offence caught. */
  latePoints: 10,
  offencePoints: 25,
  /** Trust from which the state offers work, and from which it offers its biggest work. */
  offerTrust: 50,
  bigTrust: 75,
  /** Game days between offers, [min, max]. */
  gapDays: [60, 120] as const,
  /** Game days the company has to accept an offer. */
  answerDays: 10,
  /** Size as a multiple of a public tender's size (bp of TENDERS.m2), [min, max] per level. */
  sizeBp: { 1: [20_000, 30_000], 2: [30_000, 40_000] } as const,
  /** Work duration in game days, [min, max] (one to three game years). */
  durationDays: [365, 1_095] as const,
  /** The state's fixed price over the cost estimate, [min, max]. */
  marginBp: [1_200, 1_800] as const,
  /** Late delivery: this share of the price per day late, up to `lateCapBp`. */
  lateBpPerDay: 10,
  lateCapBp: 1_000,
  /** Taking back a delay (extra crews and shifts): this share of the cost per day won back. */
  rushBpPerDay: 30,
} as const;

/**
 * Own materials (Part 22): an open cement plant or steel mill of the company supplies its own
 * building work below the market price; what is left is sold, which is the plant's income.
 */
export const OWN_MATERIALS = {
  /** The plant that makes each material. */
  plants: { cement: 'cement_plant', rebar: 'steel_mill' } as const,
  /** Discount with one plant, more for each further one, and the most it can reach. */
  firstBp: 1_500,
  perPlantBp: 500,
  maxBp: 2_500,
} as const;

/** What private clients order at the contract desk. */
export const ORDER_KINDS = ['villa', 'warehouse', 'office_block', 'factory', 'hotel'] as const;

/**
 * Contract desk (Part 22): private clients bring building work at a fixed price and with a due
 * date. On-time delivery earns a bonus and reputation; late delivery costs both.
 */
export const DESK = {
  /** Per kind: the reputation it takes to be asked, and the size range in m². */
  kinds: {
    villa: { minReputationBp: 0, m2: [200, 600] },
    warehouse: { minReputationBp: 4_000, m2: [1_000, 3_000] },
    office_block: { minReputationBp: 5_000, m2: [3_000, 10_000] },
    factory: { minReputationBp: 5_500, m2: [5_000, 20_000] },
    hotel: { minReputationBp: 6_500, m2: [8_000, 25_000] },
  } satisfies Record<
    (typeof ORDER_KINDS)[number],
    { minReputationBp: number; m2: readonly [number, number] }
  >,
  /** Fictional clients; an order names one of its kind's. */
  clients: {
    villa: ['Selin Aksoy', 'Cem Ertan', 'Nermin Tuna'],
    warehouse: ['Hızlıyol Lojistik', 'Ovalı Gıda', 'Mavikutu Depo'],
    office_block: ['Pusula Sigorta', 'Nar Yazılım', 'Doruk Danışmanlık'],
    factory: ['Çeliköz Makina', 'Bereket Tekstil', 'Volta Elektrik'],
    hotel: ['Yakamoz Otelleri', 'Turkuaz Turizm', 'Kervan Konaklama'],
  } satisfies Record<(typeof ORDER_KINDS)[number], readonly string[]>,
  /** Game days to the first order and between orders, [min, max]. */
  firstDays: [3, 8] as const,
  gapDays: [10, 25] as const,
  /** Game days an order waits for an answer. */
  answerDays: 20,
  /** Orders waiting at once, and private jobs running at once. */
  maxOffers: 3,
  maxRunning: 3,
  /** Work duration in game days, [min, max]. */
  durationDays: [45, 150] as const,
  /** The client's fixed price over the market cost, [min, max]. */
  marginBp: [1_500, 2_500] as const,
  /** On-time delivery: extra pay as a share of the price, and reputation. */
  bonusBp: 500,
  onTimeReputationBp: 50,
  /** Late delivery: a share of the price per day late up to a cap, and reputation. */
  lateBpPerDay: 30,
  lateCapBp: 1_500,
  lateReputationBp: -150,
  /** Chance of a setback on a job, how far into the work it comes (bp) and the days it costs. */
  setbackChanceBp: 3_000,
  setbackAtBp: [3_000, 8_000] as const,
  setbackDays: [5, 20] as const,
} as const;

/** What a public tender builds (the Turkish title comes from the strings file). */
export const TENDER_KINDS = ['social_housing', 'school', 'hospital', 'urban_renewal'] as const;

// ---------------------------------------------------------------------------
// Investments (investments.ts)
// ---------------------------------------------------------------------------

/**
 * Big investments beyond housing that the company builds, owns and runs for a monthly income.
 * They come in five tiers; each tier opens with a licence fee once the company runs a facility of
 * the tier below and has the reputation the tier asks for. The Turkish titles come from the
 * strings file.
 */
export const INVESTMENT_KINDS = [
  'park',
  'nursery',
  'private_school',
  'sports_center',
  'hospital',
  'mall',
  'rnd_center',
  'technopark',
  'military_base',
  'defence_plant',
  // Energy and heavy industry (Part 16): they need the right place and can bring protests.
  'quarry',
  'cement_plant',
  'steel_mill',
  'solar_farm',
  'wind_farm',
  'hydro_plant',
  'thermal_plant',
] as const;

export interface InvestmentSpec {
  /** Tier 1 (neighbourhood) to 5 (state and defence). */
  tier: number;
  /** Cost of the first facility of this kind at a construction cost index of 10,000, kuruş. */
  baseCost: bigint;
  /** Game days the first facility takes to pay its base cost back from its income. */
  paybackDays: number;
  /** Game days from the start of construction to opening. */
  buildDays: number;
}

export const INVESTMENTS = {
  kinds: {
    /** Park with paid parking and a café (₺25 Mn). */
    park: { tier: 1, baseCost: 2_500_000_000n, paybackDays: 300, buildDays: 20 },
    /** Private nursery (₺35 Mn). */
    nursery: { tier: 1, baseCost: 3_500_000_000n, paybackDays: 300, buildDays: 25 },
    /** Private school (₺120 Mn). */
    private_school: { tier: 2, baseCost: 12_000_000_000n, paybackDays: 270, buildDays: 35 },
    /** Sports centre with pools and courts (₺150 Mn). */
    sports_center: { tier: 2, baseCost: 15_000_000_000n, paybackDays: 270, buildDays: 40 },
    /** Private hospital (₺500 Mn). */
    hospital: { tier: 3, baseCost: 50_000_000_000n, paybackDays: 240, buildDays: 50 },
    /** Shopping mall (₺650 Mn). */
    mall: { tier: 3, baseCost: 65_000_000_000n, paybackDays: 240, buildDays: 60 },
    /** R&D centre (₺2 Mr). */
    rnd_center: { tier: 4, baseCost: 200_000_000_000n, paybackDays: 210, buildDays: 70 },
    /** Technology park leased to tech companies (₺2,6 Mr). */
    technopark: { tier: 4, baseCost: 260_000_000_000n, paybackDays: 210, buildDays: 80 },
    /** Military base built and run under a state lease (₺8 Mr). */
    military_base: { tier: 5, baseCost: 800_000_000_000n, paybackDays: 180, buildDays: 90 },
    /** Defence industry plant (₺11 Mr). */
    defence_plant: { tier: 5, baseCost: 1_100_000_000_000n, paybackDays: 180, buildDays: 120 },
    /*
     * Energy and heavy industry pay back faster than the other kinds of their tier: the risk of a
     * protest (and of cheating one away) is the price of that yield.
     */
    /** Stone quarry (₺90 Mn). */
    quarry: { tier: 2, baseCost: 11_000_000_000n, paybackDays: 240, buildDays: 30 },
    /** Cement plant (₺600 Mn). */
    cement_plant: { tier: 3, baseCost: 60_000_000_000n, paybackDays: 210, buildDays: 60 },
    /** Steel mill rolling rebar (₺2 Mr). */
    steel_mill: { tier: 4, baseCost: 200_000_000_000n, paybackDays: 200, buildDays: 75 },
    /** Solar power plant, GES (₺400 Mn). */
    solar_farm: { tier: 3, baseCost: 48_000_000_000n, paybackDays: 240, buildDays: 45 },
    /** Wind farm, RES (₺1,8 Mr). */
    wind_farm: { tier: 4, baseCost: 200_000_000_000n, paybackDays: 210, buildDays: 70 },
    /** Hydroelectric plant with a dam, HES (₺2,4 Mr). */
    hydro_plant: { tier: 4, baseCost: 240_000_000_000n, paybackDays: 190, buildDays: 90 },
    /** Lignite thermal power plant (₺9 Mr). */
    thermal_plant: { tier: 5, baseCost: 900_000_000_000n, paybackDays: 160, buildDays: 110 },
  } satisfies Record<(typeof INVESTMENT_KINDS)[number], InvestmentSpec>,
  /**
   * Per tier (index 0 = tier 1): the licence fee that opens it and the lowest reputation that may
   * open it. Tier 1 is open from the start.
   */
  tiers: [
    { licenceFee: 0n, minReputationBp: 0 },
    { licenceFee: 2_000_000_000n, minReputationBp: 5_000 },
    { licenceFee: 8_000_000_000n, minReputationBp: 5_500 },
    { licenceFee: 30_000_000_000n, minReputationBp: 6_000 },
    { licenceFee: 120_000_000_000n, minReputationBp: 6_500 },
  ],
  /** Each facility the company already has of a kind makes the next one cost this much more. */
  copyCostGrowthBp: 13_500,
  /** ...and earn this much more: less than the cost, so copies pay back slower than a new tier. */
  copyIncomeGrowthBp: 11_500,
} as const;

// ---------------------------------------------------------------------------
// Sites, protests and sanctions (sites.ts)
// ---------------------------------------------------------------------------

/**
 * Where a facility may be built: every condition given must hold. `provinces`: only these
 * provinces (ids); `sizes`: only provinces of these sizes; `minPopulation`: the district has at
 * least this many residents; `maxDensity`: the district has fewer people per km² than this.
 */
export interface SiteRule {
  provinces?: readonly string[];
  sizes?: readonly ('small' | 'medium' | 'large')[];
  minPopulation?: number;
  maxDensity?: number;
}

/**
 * Location rules, modelled on where such facilities are in Türkiye (lignite basins, windy coasts,
 * sunny plateaus, dammed rivers, garrisons and defence industry cities). Province lists are game
 * design drawn from public knowledge, not an official register.
 */
export const SITES = {
  park: {},
  nursery: { minPopulation: 10_000 },
  private_school: { minPopulation: 30_000 },
  sports_center: { minPopulation: 30_000 },
  hospital: { minPopulation: 100_000 },
  mall: { minPopulation: 150_000 },
  rnd_center: { sizes: ['medium', 'large'] },
  technopark: { sizes: ['medium', 'large'], minPopulation: 100_000 },
  military_base: {
    provinces: [
      'ankara',
      'balikesir',
      'canakkale',
      'diyarbakir',
      'edirne',
      'erzurum',
      'eskisehir',
      'hakkari',
      'hatay',
      'izmir',
      'kars',
      'kayseri',
      'konya',
      'malatya',
      'sirnak',
      'van',
    ],
  },
  defence_plant: {
    provinces: [
      'ankara',
      'bursa',
      'eskisehir',
      'istanbul',
      'izmir',
      'kayseri',
      'kirikkale',
      'kocaeli',
      'konya',
      'sakarya',
    ],
  },
  quarry: { maxDensity: 200 },
  cement_plant: { maxDensity: 1_000 },
  steel_mill: {
    provinces: [
      'bursa',
      'canakkale',
      'hatay',
      'izmir',
      'karabuk',
      'kirikkale',
      'kocaeli',
      'osmaniye',
      'samsun',
      'sivas',
      'zonguldak',
    ],
    maxDensity: 1_500,
  },
  solar_farm: {
    provinces: [
      'adana',
      'afyonkarahisar',
      'aksaray',
      'antalya',
      'burdur',
      'denizli',
      'gaziantep',
      'isparta',
      'karaman',
      'kayseri',
      'konya',
      'mardin',
      'mersin',
      'nigde',
      'sanliurfa',
    ],
    maxDensity: 500,
  },
  wind_farm: {
    provinces: [
      'aydin',
      'balikesir',
      'canakkale',
      'edirne',
      'hatay',
      'istanbul',
      'izmir',
      'kirklareli',
      'manisa',
      'mugla',
      'osmaniye',
      'sivas',
      'tekirdag',
    ],
    maxDensity: 500,
  },
  hydro_plant: {
    provinces: [
      'adana',
      'adiyaman',
      'antalya',
      'artvin',
      'bingol',
      'diyarbakir',
      'elazig',
      'erzincan',
      'erzurum',
      'giresun',
      'kahramanmaras',
      'mersin',
      'ordu',
      'rize',
      'sanliurfa',
      'trabzon',
      'tunceli',
    ],
    maxDensity: 300,
  },
  thermal_plant: {
    provinces: [
      'adana',
      'ankara',
      'bartin',
      'canakkale',
      'eskisehir',
      'kahramanmaras',
      'kutahya',
      'manisa',
      'mugla',
      'sivas',
      'zonguldak',
    ],
    maxDensity: 500,
  },
} satisfies Record<(typeof INVESTMENT_KINDS)[number], SiteRule>;

/**
 * Protests against energy and heavy-industry sites. The chance that the people around a site
 * protest is `impactBp[kind]` × the district's rural factor (by people per km², first match from
 * the bottom up: sparse districts care most about their land and water).
 */
export const PROTESTS = {
  /** Chance (bp) of a protest at a fully rural site; kinds not listed never meet one. */
  impactBp: {
    quarry: 4_000,
    cement_plant: 5_000,
    steel_mill: 5_500,
    solar_farm: 1_000,
    wind_farm: 1_800,
    hydro_plant: 6_000,
    thermal_plant: 8_500,
  } as Partial<Record<(typeof INVESTMENT_KINDS)[number], number>>,
  /** Rural factor (bp) by district density: [below this many people per km², factor]. */
  ruralFactorBp: [
    [50, 10_000],
    [200, 8_000],
    [1_000, 5_000],
  ] as const,
  /** Factor for districts denser than every step above. */
  urbanFactorBp: 2_500,
  /** Districts sparser than this have villagers; denser ones have neighbourhood residents. */
  villagersBelowDensity: 200,
  /** The protest starts between these shares (bp) of the build time. */
  startFromBp: 1_500,
  startToBp: 5_000,
  /** Game days to answer before the case goes to court on its own. */
  answerDays: 10,
  /** Settling: a share of the facility's cost, from the base to base + rural part. */
  settleBaseBp: 800,
  settleRuralBp: 800,
  /** Court: lawyers' fee (share of cost), how long it takes, the chance to win. */
  legalFeeBp: 200,
  courtDays: 30,
  courtWinBp: 4_500,
  /** Losing in court: compensation as a multiple (bp) of the settlement. */
  courtLossBp: 15_000,
  reputationWinBp: -100,
  reputationLossBp: -300,
  /** Cheating (a forged impact report and a payment under the table): its cost, share of cost. */
  cheatCostBp: 300,
  /** An inspection comes this many game days later, picked at random in the range. */
  inspectionFromDays: 20,
  inspectionToDays: 60,
  /** Chance the inspection finds the fraud, plus this much per earlier offence, at most the cap. */
  detectBp: 4_000,
  detectPerOffenceBp: 1_500,
  detectMaxBp: 8_500,
  /** Caught: a fine (share of cost, at least the floor), lost reputation, the facility sealed. */
  fineBp: 4_000,
  fineFloor: 1_000_000_000n,
  reputationCaughtBp: -1_000,
  sealDays: 60,
} as const;

/**
 * A company caught cheating is banned from state work and heavy industry for a while: no state
 * tenders, no new energy, heavy-industry, military or defence facilities. Housing, sales, rent and
 * the markets go on. The ban grows with each offence and can be shortened.
 */
export const SANCTIONS = {
  /** Ban length in game days by offence (the last one repeats). */
  banDays: [30, 60, 90] as const,
  /** Appeal: fee (share of the last fine, at least the floor); chance to halve what is left. */
  appealFeeBp: 100,
  appealFeeFloor: 200_000_000n,
  appealWinBp: 5_000,
  /** Compensation programme for the people around the site: share of the last fine. */
  compensationBp: 5_000,
  /** ...cuts the ban left by 1/compensationCutDivisor (a third) and gives back some reputation. */
  compensationCutDivisor: 3,
  compensationReputationBp: 300,
} as const;

// ---------------------------------------------------------------------------
// Store: boosts, gold and rewarded ads (store.ts)
// ---------------------------------------------------------------------------

/** Paid boosts. Patron raises income, builder speeds up sites, sales brings buyers faster. */
export const BOOST_KINDS = ['patron', 'builder', 'sales'] as const;

/**
 * Boost lengths on sale, in game days (1 game day = 1 real minute, so 15 = 15 minutes); null is
 * permanent. Index = tier, shared by every boost kind.
 */
export const BOOST_DAYS = [15, 30, 60, 120, 240, null] as const;

export const BOOSTS = {
  /**
   * Store prices in kuruş per tier (same order as BOOST_DAYS). Longer tiers cost less per minute;
   * the permanent one is expensive on purpose.
   */
  priceKurus: {
    /** ₺14,99 · ₺24,99 · ₺39,99 · ₺69,99 · ₺119,99 · ₺999,99. */
    patron: [1_499n, 2_499n, 3_999n, 6_999n, 11_999n, 99_999n],
    /** About 60 % of the Patron prices. */
    builder: [899n, 1_499n, 2_399n, 4_199n, 7_199n, 59_999n],
    sales: [899n, 1_499n, 2_399n, 4_199n, 7_199n, 59_999n],
  },
  /**
   * Strengths are calibrated by game-core's boost balance test on a scripted profitable company:
   * a permanent Patron makes the company's ten-day net-worth gain in about eight days, and all
   * three together stay under one and a half times the unboosted pace.
   *
   * Patron: extra income as a share of rent, facility income and the margin (over land and
   * building cost) of every unit sold while it runs.
   */
  patronIncomeBp: 1_500,
  /** Builder: sites work this much faster while it runs (1.1 × the pace). */
  builderSpeedBp: 1_000,
  /** Sales: walk-in buyers arrive this much more often while it runs... */
  salesLeadBp: 1_000,
  /** ...and every unit sold while it runs fetches this much more. */
  salesPriceBp: 100,
} as const;

export interface GoldPack {
  /** Gold the pack adds. */
  gold: number;
  /** Store price in kuruş. */
  priceKurus: bigint;
}

export const GOLD = {
  /** Gold packs on sale: bigger packs give more gold per lira. */
  packs: [
    { gold: 80, priceKurus: 1_999n },
    { gold: 450, priceKurus: 9_999n },
    { gold: 1_000, priceKurus: 19_999n },
    { gold: 2_800, priceKurus: 49_999n },
  ] satisfies GoldPack[],
  /** Gold to pull a site's finish one game day closer. */
  perSiteDay: 1,
  /** Gold given when the player closes a milestone card. */
  milestoneReward: 20,
  /**
   * One-time starter pack: gold plus one hour of Patron. It never gives cash, so nothing bought
   * with money lands in the shared markets.
   */
  starter: { gold: 150, patronDays: 60, priceKurus: 2_999n },
} as const;

export const ADS = {
  /** Rewarded ads for cash a player may watch per day (Turkey time). */
  cashPerDay: 8,
  /** Cash per ad as a share of net worth, so it follows the player's size... */
  cashRewardBp: 30,
  /** ...but never below this (₺250.000)... */
  minCashReward: 25_000_000n,
  /** ...nor above this (₺50 Mn). */
  maxCashReward: 5_000_000_000n,
  /** Patron-only ads to watch in a week (cash ads do not count) for a free Patron... */
  patronAdsPerWeek: 8,
  /** ...of this many game days (one real hour), once a week. */
  patronDays: 60,
  /** Days and weeks change at midnight Turkey time (UTC+3); weeks start on Monday. */
  utcOffsetMs: 3 * 60 * 60 * 1_000,
} as const;

// ---------------------------------------------------------------------------
// Geography: provinces and districts (geo.ts)
// ---------------------------------------------------------------------------

/** The seven geographical regions of Turkey. */
export const REGIONS = [
  'marmara',
  'ege',
  'akdeniz',
  'ic-anadolu',
  'karadeniz',
  'dogu-anadolu',
  'guneydogu-anadolu',
] as const;

/** Province size classes, which set the price of opening a province. */
export const PROVINCE_SIZES = ['small', 'medium', 'large'] as const;

export const GEO = {
  /** A province of at least this many people is medium-sized... */
  mediumFromPopulation: 600_000,
  /** ...and of at least this many large (İstanbul, Ankara, İzmir, Bursa, Antalya in 2025). */
  largeFromPopulation: 2_500_000,
  /**
   * Price per net m² of a 2+1 in a rural district of a small province (₺42.000): new building
   * cost at standard quality (₺27.500 per net m²) plus a developer margin and bare land.
   */
  baseUnitPricePerM2: 4_200_000n,
  /** Price factor (bp) by province population, first match from the top: [at least, factor]. */
  provinceFactorBp: [
    [10_000_000, 14_000],
    [5_000_000, 12_500],
    [2_500_000, 12_000],
    [1_000_000, 11_000],
    [500_000, 10_500],
    [0, 10_000],
  ] as const,
  /** Price factor (bp) by district density in people per km², first match from the top. */
  densityFactorBp: [
    [10_000, 14_000],
    [3_000, 12_500],
    [1_000, 11_500],
    [200, 10_800],
    [50, 10_300],
    [0, 10_000],
  ] as const,
  /**
   * Land price per m² follows the residual line through the five calibrated İstanbul districts:
   * land ≈ 0.839 × unit price − ₺31.300 (each ₺1 of sale price beyond building cost goes to land).
   */
  landSlopeBp: 8_390,
  landOffsetPerM2: 3_130_000n,
  /** People per unit absorbed each month: a district of 70.000 people buys 10 units a month. */
  peoplePerMonthlyUnit: 7_000,
  /** Monthly demand of a district (all types) stays within these bounds. */
  minMonthlyDemand: 3,
  maxMonthlyDemand: 150,
  /** Share (bp) of luxury demand by price factor (province × density, bp): [at least, share]. */
  luxuryShareBp: [
    [18_000, 900],
    [13_500, 600],
    [0, 300],
  ] as const,
  /** Share of 1+1 demand in dense districts (≥ 3.000 per km²) and elsewhere. */
  smallUnitShareBp: { dense: 3_000, other: 2_000 },
  /** Share of 3+1 demand in sparse districts (< 1.000 per km²) and elsewhere. */
  familyUnitShareBp: { sparse: 2_500, other: 2_000 },
  /** Density (people per km²) from which a district is dense, and below which it is sparse. */
  denseFrom: 3_000,
  sparseBelow: 1_000,
  /** Plot shapes by density: dense, town (sparse but ≥ 50 per km²) and rural. */
  plots: {
    dense: {
      areaM2: [200, 1_500],
      emsalChoicesBp: [15_000, 18_000, 20_000, 25_000],
      floorLimit: [5, 15],
    },
    town: {
      areaM2: [300, 2_000],
      emsalChoicesBp: [10_000, 12_000, 15_000, 20_000],
      floorLimit: [3, 8],
    },
    rural: {
      areaM2: [400, 3_000],
      emsalChoicesBp: [8_000, 10_000, 12_000, 15_000],
      floorLimit: [2, 5],
    },
  },
  /** Density (people per km²) below which a district is rural. */
  ruralBelow: 50,
  /** Distance to rail (m) in provinces with urban rail, dense and other districts... */
  railDistanceM: { dense: [200, 3_000], other: [500, 6_000] },
  /** ...and in provinces without any (always beyond the metro bonus radius). */
  noRailDistanceM: [3_000, 15_000],
  cornerChanceBp: 2_000,
  soilWeights: { rock: 1, firm: 4, soft: 3, fill: 2 },
  /** Market plots per district by population: [at least, plots], first match from the top. */
  plotsByPopulation: [
    [400_000, 5],
    [150_000, 4],
    [50_000, 3],
    [0, 2],
  ] as const,
} as const;

/**
 * Opening another province in game: at least the floor, or this many days of the company's
 * average operating profit, whichever is higher, and the reputation shown. The starting province
 * is free; a province bought in the store skips both.
 */
export const PROVINCE_UNLOCK = {
  small: { days: 2, floor: 200_000_000n, reputationBp: 5_000 },
  medium: { days: 4, floor: 400_000_000n, reputationBp: 5_500 },
  large: { days: 7, floor: 700_000_000n, reputationBp: 6_000 },
} as const;

/** Store prices (kuruş) of one province by size and of a whole region at once. */
export const PROVINCE_PRICES = {
  province: { small: 499n, medium: 999n, large: 1_999n },
  region: 4_999n,
} as const;

// ---------------------------------------------------------------------------
// Countries abroad (countries.ts)
// ---------------------------------------------------------------------------

/** The company's home country. */
export const HOME_COUNTRY = 'tr';

/** Countries a company can open: the twelve largest economies, largest first. */
export const ABROAD_COUNTRIES = [
  'us',
  'cn',
  'de',
  'jp',
  'in',
  'gb',
  'fr',
  'it',
  'ca',
  'br',
  'ru',
  'es',
] as const;

export interface CurrencyConfig {
  symbol: string;
  /** The live market rate the currency follows. */
  follows: 'usd_try' | 'eur_try';
  /** Worth of one unit in millionths of the dollar or euro it follows. */
  micros: bigint;
}

/**
 * Currencies abroad. The dollar and the euro are quoted live on the shared market; every other
 * currency keeps its cross rate to the dollar (rounded real rates of late 2025) and so moves
 * against the lira with it.
 */
export const CURRENCIES = {
  usd: { symbol: '$', follows: 'usd_try', micros: 1_000_000n },
  eur: { symbol: '€', follows: 'eur_try', micros: 1_000_000n },
  gbp: { symbol: '£', follows: 'usd_try', micros: 1_320_000n },
  cny: { symbol: 'CN¥', follows: 'usd_try', micros: 141_000n },
  jpy: { symbol: '¥', follows: 'usd_try', micros: 6_500n },
  inr: { symbol: '₹', follows: 'usd_try', micros: 11_300n },
  cad: { symbol: 'C$', follows: 'usd_try', micros: 715_000n },
  brl: { symbol: 'R$', follows: 'usd_try', micros: 186_000n },
  rub: { symbol: '₽', follows: 'usd_try', micros: 12_500n },
} as const satisfies Record<string, CurrencyConfig>;

/** Each country's currency and the province (id) that opens with it: the one with its capital. */
export const COUNTRIES = {
  us: { currency: 'usd', capital: 'us-district-of-columbia' },
  cn: { currency: 'cny', capital: 'cn-beijing' },
  de: { currency: 'eur', capital: 'de-berlin' },
  jp: { currency: 'jpy', capital: 'jp-tokyo' },
  in: { currency: 'inr', capital: 'in-delhi' },
  gb: { currency: 'gbp', capital: 'gb-greater-london' },
  fr: { currency: 'eur', capital: 'fr-paris' },
  it: { currency: 'eur', capital: 'it-rome' },
  ca: { currency: 'cad', capital: 'ca-ontario' },
  br: { currency: 'brl', capital: 'br-federal-district' },
  ru: { currency: 'rub', capital: 'ru-moscow' },
  es: { currency: 'eur', capital: 'es-community-of-madrid' },
} as const satisfies Record<
  (typeof ABROAD_COUNTRIES)[number],
  { currency: keyof typeof CURRENCIES; capital: string }
>;

/**
 * Opening a country in game: at least the floor (doubled for every country already opened), or
 * this many game days of the company's average operating profit, whichever is higher, and the
 * reputation shown. A game day is one real minute, so 14.400 days are ten real days. A country
 * bought in the store skips all of it.
 */
export const COUNTRY_UNLOCK = {
  days: 14_400,
  /**
   * ₺1 Mr. Every growing company is priced by its profit instead (see the simulation in
   * game-core/test/countryBalance.test.ts); the floor stops one that stands still for a year, and
   * so shows no profit, from opening a country for next to nothing.
   */
  floor: 100_000_000_000n,
  floorGrowth: 2n,
  reputationBp: 6_500,
  /** Store price (kuruş) of one country of the player's choice. */
  priceKurus: 2_999n,
} as const;

/**
 * Moving money between countries: the bank keeps this share (bp) of what is sent. The cost of a
 * round trip (6 %) covers what one player can move a rate by with a full position (under 3 % up
 * and 3 % down), so nobody earns by pushing the rate between two transfers.
 */
export const TRANSFER = {
  feeBp: 300,
  /** Smallest transfer: ₺10.000, or as much in the sender's currency. */
  min: 1_000_000n,
} as const;

/** How the market of a town abroad is built, where only its population is known. */
export const ABROAD_GEO = {
  /** People per km² assumed by town population: [at least, density], first match from the top. */
  densityByPopulation: [
    [1_000_000, 10_000],
    [250_000, 4_000],
    [100_000, 2_000],
    [30_000, 800],
    [10_000, 150],
    [0, 40],
  ] as const,
  /** A province with a town of at least this many people counts as having urban rail. */
  railFromPopulation: 1_000_000,
  /** Largest share (bp) of a country's provinces that are large, and medium or larger. */
  largeShareBp: 1_500,
  mediumShareBp: 5_000,
} as const;

// ---------------------------------------------------------------------------
// District development and rents (development.ts)
// ---------------------------------------------------------------------------

/**
 * Neighbourhood projects a company can pay for in a district, once each: street lighting and
 * pavements, a square with green space, a culture centre and a pedestrian high street.
 */
export const IMPROVEMENT_KINDS = ['streets', 'square', 'culture', 'high_street'] as const;

export interface ImprovementSpec {
  /** Development points it adds once finished. */
  points: number;
  /** Cost as this many m² at the district's 2+1 price per m² (so it follows the local market). */
  costM2: number;
  /** Game days from payment to completion. */
  buildDays: number;
}

/**
 * District development: points from finished buildings, open facilities and neighbourhood
 * projects set a level from 0 to 5. The level raises unit prices and luxury demand at once; the
 * points move the population slowly, which moves the monthly demand. Game design numbers.
 */
export const DEVELOPMENT = {
  /** Points from which a district reaches level 1, 2, 3, 4 and 5. */
  levelFromPoints: [5, 12, 22, 35, 50] as const,
  /** Points of a finished building by its quality. */
  buildingPoints: { economy: 0, standard: 1, premium: 2, luxury: 4 },
  /**
   * Points of an open facility by kind: services and jobs attract people; mines, cement and a
   * thermal plant push them away; military and the other energy kinds are neutral.
   */
  facilityPoints: {
    park: 3,
    nursery: 2,
    private_school: 4,
    sports_center: 4,
    hospital: 6,
    mall: 6,
    rnd_center: 5,
    technopark: 6,
    military_base: 0,
    defence_plant: 0,
    quarry: -3,
    cement_plant: -4,
    steel_mill: -5,
    solar_farm: 0,
    wind_farm: 0,
    hydro_plant: 0,
    thermal_plant: -8,
  },
  /** Neighbourhood projects (see IMPROVEMENT_KINDS). */
  improvements: {
    streets: { points: 3, costM2: 400, buildDays: 20 },
    square: { points: 5, costM2: 700, buildDays: 30 },
    culture: { points: 7, costM2: 1_200, buildDays: 45 },
    high_street: { points: 9, costM2: 2_000, buildDays: 60 },
  } satisfies Record<(typeof IMPROVEMENT_KINDS)[number], ImprovementSpec>,
  /** Price rise per level on every unit type (+4 %, so +20 % at level 5). */
  priceBpPerLevel: 400,
  /** Further rise per level on luxury units (+6 %, so luxury is +50 % at level 5). */
  luxuryExtraBpPerLevel: 600,
  /** Extra luxury buyers a month per level: this share of the district's base demand, ≥ 1. */
  luxuryDemandBpPerLevel: 300,
  /** Long-run population change of one point, as a share of the district's base (1,2 %). */
  populationBpPerPoint: 120,
  /** Game days over which a source's population change builds up, linearly (one game year). */
  populationRampDays: 360,
  /** The population never falls below this share of its base. */
  minPopulationBp: 5_000,
} as const;

/** Rents a company sets on its units, against the market rent of the unit's value. */
export const RENTS = {
  /** Lowest and highest asking rent against the market rent (−30 % to +50 %). */
  minPremiumBp: -3_000,
  maxPremiumBp: 5_000,
  /**
   * Occupancy lost per unit of premium at level 0 (×2: +10 % rent loses 20 % occupancy), less
   * this much per development level, never under the floor: developed districts take dear rents.
   */
  occupancyLossBp: 20_000,
  occupancyLossCutBpPerLevel: 2_500,
  minOccupancyLossBp: 7_500,
  /** Occupancy never falls below this. A rent at or under the market is always full. */
  minOccupancyBp: 2_000,
  /** Game days to find a tenant at the market rent, by unit type. */
  vacancyDays: { '1+1': 7, '2+1': 10, '3+1': 14, luxury: 30 },
  /** Days off the luxury search per development level. */
  luxuryVacancyCutPerLevel: 4,
  /** Search stretch per unit of premium (×3: +10 % rent searches 30 % longer). */
  vacancyElasticityBp: 30_000,
  /** The search never shrinks below this share of the market search, nor under the minimum. */
  minVacancyShareBp: 2_000,
  minVacancyDays: 2,
} as const;

/** Company counters that tasks track (each only ever grows). */
export const STAT_KINDS = [
  'projects_started',
  'projects_finished',
  'units_sold',
  'units_rented',
  'plots_bought',
  'facilities_started',
  'improvements_started',
] as const;

/** A task: reach `target` more of a counter within its day, week or event. */
export interface TaskSpec {
  target: number;
  xp: number;
}

/** Weekend events: one each week, Friday 00:00 to Monday 00:00 Turkey time. */
export const EVENT_KINDS = [
  'build_fair',
  'tenant_festival',
  'investment_summit',
  'urban_renewal',
] as const;

/**
 * Daily and weekly tasks, the same for every company on the same day or week (they are drawn
 * from the calendar, never from a company's seed), and the event task of each weekend.
 */
export const TASKS = {
  dailyCount: 3,
  weeklyCount: 3,
  daily: {
    projects_started: { target: 1, xp: 40 },
    projects_finished: { target: 1, xp: 40 },
    units_sold: { target: 3, xp: 40 },
    units_rented: { target: 2, xp: 40 },
    plots_bought: { target: 1, xp: 40 },
  } satisfies Partial<Record<(typeof STAT_KINDS)[number], TaskSpec>>,
  weekly: {
    projects_started: { target: 6, xp: 200 },
    projects_finished: { target: 5, xp: 200 },
    units_sold: { target: 25, xp: 200 },
    units_rented: { target: 15, xp: 200 },
    plots_bought: { target: 5, xp: 200 },
    facilities_started: { target: 1, xp: 250 },
    improvements_started: { target: 1, xp: 250 },
  } satisfies Record<(typeof STAT_KINDS)[number], TaskSpec>,
  event: {
    build_fair: { stat: 'projects_started', target: 3, xp: 150 },
    tenant_festival: { stat: 'units_rented', target: 6, xp: 150 },
    investment_summit: { stat: 'facilities_started', target: 1, xp: 150 },
    urban_renewal: { stat: 'improvements_started', target: 1, xp: 150 },
  } satisfies Record<
    (typeof EVENT_KINDS)[number],
    TaskSpec & { stat: (typeof STAT_KINDS)[number] }
  >,
  /** A daily task also pays one rewarded ad's cash (see adCashReward); a weekly one pays gold. */
  weeklyGold: 10,
} as const;

/** What a weekend event changes, for actions taken while it runs. */
export const EVENTS = {
  /** First day of the event in the Monday-based week (4 = Friday), and its length in days. */
  startWeekday: 4,
  days: 3,
  /** İnşaat Fuarı: construction cost per m² of projects started (−5 %). */
  buildCostBp: -500,
  /** Kiracı Festivali: days to find a tenant (halved, at least one day). */
  vacancyShareBp: 5_000,
  /** Yatırım Zirvesi: build cost of big investments (−5 %). */
  facilityCostBp: -500,
  /** Kentsel Dönüşüm: cost of neighbourhood projects (−10 %). */
  improvementCostBp: -1_000,
} as const;

/** Avatar frames and titles: looks only, never an advantage. */
export const COSMETIC_IDS = [
  'frame_bronze',
  'frame_silver',
  'frame_gold',
  'frame_emerald',
  'frame_ruby',
  'frame_marble',
  'frame_obsidian',
  'title_builder',
  'title_tycoon',
  'title_baron',
  'title_architect',
  'title_star',
  'title_skyline',
  'frame_atlas',
  'frame_collector',
  'title_mason',
  'title_seller',
  'title_landlord',
  'title_surveyor',
  'title_industrialist',
  'title_beautifier',
  'title_punctual',
  'title_magnate',
  'title_national',
  'title_curator',
  'title_chairman',
] as const;

/**
 * Seasons of four Turkey weeks, numbered from the week of Monday 14 December 2026. XP from tasks
 * climbs 30 tiers; the free track pays cash, a little gold and looks, the Sezon Kartı track
 * (bought with real money) pays gold and looks only.
 */
export const SEASON = {
  /** Calendar week (see adWeek) the first season starts in. */
  firstWeek: 2_972,
  weeks: 4,
  tiers: 30,
  xpPerTier: 150,
  /** Free track: gold on these tiers, a frame and a title on these, cash on the rest. */
  freeGoldTiers: [5, 15, 25],
  freeGold: 10,
  freeFrameTier: 10,
  freeTitleTier: 30,
  /** A free-track cash tier pays this many rewarded ads' cash. */
  freeCashAds: 2,
  /** Sezon Kartı track: frames and a title on these tiers, gold on the rest. */
  premiumFrameTiers: [10, 20],
  premiumTitleTier: 30,
  premiumGold: 15,
  /** Gold given instead of a look the company already owns. */
  duplicateGold: 25,
  /** Looks that only seasons give, in the order seasons rotate through them. */
  seasonFrames: ['frame_emerald', 'frame_ruby', 'frame_marble', 'frame_obsidian'],
  seasonTitles: ['title_architect', 'title_star', 'title_skyline', 'title_baron'],
  /** Price of the Sezon Kartı (₺59,99). */
  passPriceKurus: 5_999n,
} as const;

/** Looks on sale for gold (the season looks are earned only). */
export const COSMETIC_GOLD_PRICES = {
  frame_bronze: 100,
  frame_silver: 250,
  frame_gold: 500,
  title_builder: 100,
  title_tycoon: 400,
} as const satisfies Partial<Record<(typeof COSMETIC_IDS)[number], number>>;

/** The landmark cards of each region, in the order building work there earns them. */
export const LANDMARKS = {
  marmara: ['galata_tower', 'maidens_tower', 'green_tomb', 'canakkale_bridge', 'selimiye'],
  ege: ['izmir_clock_tower', 'bodrum_castle', 'pergamon', 'pamukkale', 'ephesus'],
  akdeniz: ['stone_bridge', 'red_tower', 'maidens_castle', 'side_temple', 'aspendos'],
  'ic-anadolu': ['ankara_castle', 'gok_medrese', 'mevlana', 'goreme', 'anitkabir'],
  karadeniz: ['sinop_castle', 'uzungol', 'amasya_houses', 'safranbolu', 'sumela'],
  'dogu-anadolu': ['twin_minaret', 'van_castle', 'akdamar', 'ani', 'ishak_pasha'],
  'guneydogu-anadolu': ['zeugma', 'mardin_houses', 'diyarbakir_walls', 'nemrut', 'gobekli_tepe'],
} as const satisfies Record<(typeof REGIONS)[number], readonly string[]>;

/** Luxury goods by set, with their prices (kuruş). They are bought with game money only. */
export const LUXURIES = {
  cars: {
    car_roadster: 500_000_000n,
    car_coupe: 1_200_000_000n,
    car_limousine: 2_500_000_000n,
    car_racer: 6_000_000_000n,
  },
  paintings: {
    painting_harbour: 1_000_000_000n,
    painting_portrait: 3_000_000_000n,
    painting_miniature: 8_000_000_000n,
    painting_bosphorus: 20_000_000_000n,
  },
  yachts: {
    yacht_gulet: 5_000_000_000n,
    yacht_sail: 15_000_000_000n,
    yacht_motor: 40_000_000_000n,
    yacht_mega: 120_000_000_000n,
  },
  mansions: {
    mansion_stone: 10_000_000_000n,
    mansion_palace: 40_000_000_000n,
    mansion_island: 100_000_000_000n,
    mansion_yali: 300_000_000_000n,
  },
} as const;

/** What a set's bonus changes: sale income, rent of new leases or the cost of new projects. */
export const COLLECTIONS = {
  /** Work finished in a region (projects, contracts, facilities) that earns its 1st … 5th card. */
  cardBuilds: [1, 3, 6, 10, 15] as const,
  /** Effect of each set. */
  effects: {
    marmara: 'sale',
    ege: 'rent',
    akdeniz: 'rent',
    'ic-anadolu': 'cost',
    karadeniz: 'cost',
    'dogu-anadolu': 'cost',
    'guneydogu-anadolu': 'sale',
    cars: 'sale',
    paintings: 'rent',
    yachts: 'sale',
    mansions: 'rent',
  },
  /** Bonus of a set, and how many sets give one: the first claimed, so all sets give at most 5 %. */
  setBp: 100,
  bonusSets: 5,
  /** Gold of a set, and of a set past the bonus limit. */
  gold: 20,
  extraGold: 40,
  /** Frame of the first landmark set and of the first luxury set. */
  landmarkFrame: 'frame_atlas',
  luxuryFrame: 'frame_collector',
} as const;

/**
 * Achievements: the targets of the bronze, silver and gold tier, and the title the silver tier
 * gives. `wealth` counts net worth in millions of TL; every other target is a count.
 */
export const ACHIEVEMENTS = {
  builder: { targets: [5, 25, 100], title: 'title_mason' },
  seller: { targets: [50, 500, 3_000], title: 'title_seller' },
  landlord: { targets: [20, 150, 800], title: 'title_landlord' },
  land: { targets: [10, 50, 200], title: 'title_surveyor' },
  investor: { targets: [2, 8, 20], title: 'title_industrialist' },
  beautifier: { targets: [3, 12, 40], title: 'title_beautifier' },
  punctual: { targets: [3, 15, 50], title: 'title_punctual' },
  wealth: { targets: [100, 10_000, 1_000_000], title: 'title_magnate' },
  explorer: { targets: [3, 12, 40], title: 'title_national' },
  collector: { targets: [1, 4, 9], title: 'title_curator' },
  holding: { targets: [1, 3, 7], title: 'title_chairman' },
} as const satisfies Record<
  string,
  { targets: readonly [number, number, number]; title: (typeof COSMETIC_IDS)[number] }
>;

/** Gold of an achievement's bronze, silver and gold tier. */
export const ACHIEVEMENT_GOLD = [5, 10, 25] as const;

/** Branches of the Ar-Ge (R&D) tree. */
export const RESEARCH_IDS = [
  'materials',
  'methods',
  'quality',
  'marketing',
  'property',
  'energy',
] as const;

/**
 * The Ar-Ge tree: each branch has levels 1 to maxLevel, bought one at a time with game money and
 * game days. Effects are small and permanent, and survive a holding reset. Nothing here touches
 * shared-market prices.
 */
export const RESEARCH = {
  maxLevel: 5,
  branches: {
    /** Malzeme bilimi: construction cost per m² −1 % a level. */
    materials: { requires: null, bpPerLevel: 100 },
    /** Yapım teknikleri: construction duration −2 % a level. */
    methods: { requires: { id: 'materials', level: 1 }, bpPerLevel: 200 },
    /** Kalite kontrol: the chance of a hidden defect −10 % (of itself) a level. */
    quality: { requires: { id: 'materials', level: 1 }, bpPerLevel: 1_000 },
    /** Pazarlama: units sell for +0,5 % a level (paid when the sale closes). */
    marketing: { requires: null, bpPerLevel: 50 },
    /** Mülk yönetimi: market rent +1 % a level (for leases signed from then on). */
    property: { requires: { id: 'marketing', level: 1 }, bpPerLevel: 100 },
    /** Enerji verimliliği: big investments cost −2 % a level to build. */
    energy: { requires: { id: 'methods', level: 2 }, bpPerLevel: 200 },
  },
  /** Level 1 costs ₺2 Mn; each next level costs 2.5 × the one before. */
  baseCost: 200_000_000n,
  costGrowthBp: 25_000,
  /** Level 1 takes 5 game days; each next level twice as long. */
  baseDays: 5,
  daysGrowth: 2,
  /** Each open Ar-Ge merkezi cuts research time by 20 %, at most 50 % in all. */
  centreCutBp: 2_000,
  maxCentreCutBp: 5_000,
} as const;

/**
 * Holding: a company worth at least the next threshold may found a holding. Its company starts
 * over (₺10 Mn in the starting province) and the holding earns a permanent star.
 */
export const HOLDING = {
  maxStars: 10,
  /** Net worth needed for the first star (₺250 Mn); each next star needs twice the one before. */
  firstThreshold: 25_000_000_000n,
  thresholdGrowth: 2n,
  /** Each star: rent and big-investment income +5 % (leases and facilities from then on). */
  incomeBpPerStar: 500,
  /** Each star: units sell for +1 % (paid when the sale closes). */
  salePriceBpPerStar: 100,
} as const;

// ---------------------------------------------------------------------------
// Property cycle, crises and insurance (hazards.ts)
// ---------------------------------------------------------------------------

/**
 * Each company's housing market runs through its own cycle (bottom, rise, peak, fall), rolled from
 * its seed when the game starts. Prices and demand follow a triangle wave around their level.
 */
export const CYCLE = {
  /** Game days of one full cycle. */
  periodDays: [150, 240],
  /** How far prices (sale and land) rise at the peak and fall at the bottom. */
  priceAmpBp: [800, 1_500],
  /** How far monthly demand rises at the peak and falls at the bottom. */
  demandAmpBp: [1_500, 2_500],
} as const;

/** Phases of the property cycle, from the bottom up and back. */
export const CYCLE_PHASES = ['bottom', 'rise', 'peak', 'fall'] as const;

/** Crisis kinds. An earthquake strikes once; the others last a while. */
export const CRISIS_KINDS = ['earthquake', 'materials', 'rates'] as const;

/** Seismic risk of a province, for earthquakes and their insurance (DASK). */
export const SEISMIC_RISKS = ['none', 'low', 'medium', 'high'] as const;

/**
 * Provinces on or near the big fault lines (North and East Anatolian faults, the Aegean grabens)
 * and provinces far from them. Every other province is medium. Game design drawn from public
 * hazard maps, not an official zoning.
 */
export const SEISMIC = {
  high: [
    'istanbul',
    'kocaeli',
    'sakarya',
    'duzce',
    'bolu',
    'yalova',
    'bursa',
    'balikesir',
    'canakkale',
    'tekirdag',
    'izmir',
    'manisa',
    'aydin',
    'denizli',
    'mugla',
    'afyonkarahisar',
    'burdur',
    'isparta',
    'kutahya',
    'bilecik',
    'erzincan',
    'bingol',
    'mus',
    'van',
    'elazig',
    'malatya',
    'kahramanmaras',
    'adiyaman',
    'hatay',
    'osmaniye',
    'tokat',
    'amasya',
    'tunceli',
    'hakkari',
  ],
  low: [
    'konya',
    'karaman',
    'aksaray',
    'nigde',
    'nevsehir',
    'kirsehir',
    'sinop',
    'rize',
    'trabzon',
    'artvin',
    'giresun',
    'ordu',
    'zonguldak',
    'bartin',
    'kirklareli',
    'edirne',
    'mardin',
    'sanliurfa',
    'batman',
    'kilis',
    'siirt',
    'sirnak',
    'bayburt',
    'gumushane',
  ],
} as const;

/**
 * Crises come without warning. The first one comes after firstDelayDays, each next one gapDays
 * after the one before (so one or two a game year).
 */
export const CRISES = {
  firstDelayDays: [90, 200],
  gapDays: [360, 720],
  /** Relative chance of each kind. */
  weights: { earthquake: 4, materials: 3, rates: 3 },
  /** Malzeme krizi: construction and big investments cost more while it lasts. */
  materials: { costBp: [2_000, 4_000], days: [30, 90] },
  /** Faiz şoku: new loans cost more and buyers and tenants are fewer while it lasts. */
  rates: { loanRateBp: [500, 1_000], demandCutBp: [2_000, 3_500], days: [60, 120] },
  earthquake: {
    /** Magnitude × 10 (5.5 to 7.5). */
    magnitude: [55, 75],
    /** Which opened province it strikes: weighted by seismic risk. */
    provinceWeight: { none: 0, low: 1, medium: 2, high: 4 },
    /**
     * Chance (bp) a building is damaged lightly, heavily or collapses, by magnitude band (the
     * first band whose upTo is at least the magnitude).
     */
    bands: [
      { upTo: 62, light: 3_000, heavy: 500, collapse: 0 },
      { upTo: 69, light: 4_000, heavy: 1_500, collapse: 300 },
      { upTo: 75, light: 4_000, heavy: 3_000, collapse: 1_000 },
    ],
    /** Heavy damage and collapse are this much likelier (bp) by the building's quality. */
    qualityFactorBp: { economy: 15_000, standard: 10_000, premium: 7_000, luxury: 5_000 },
    /** Repair cost as a share of the value: light and heavy (ranges); a collapse loses it all. */
    lightBp: [500, 1_200],
    heavyBp: [2_500, 4_500],
    /** A damaged site: the share of the work done that is lost, and the days the work stops. */
    siteLossBp: { light: 1_000, heavy: 3_000, collapse: 6_000 },
    siteDelayDays: { light: [5, 10], heavy: [20, 45], collapse: [45, 90] },
  },
} as const;

export const INSURANCE = {
  /**
   * SGK: every worker is insured; the employer's premium is part of the labour cost (already in
   * the construction cost). Shown as its own line.
   */
  sgk: { labourShareBp: 3_500, employerRateBp: 2_250 },
  /** İş kazası: chance per project; the work stops for an inspection, SGK pays the worker. */
  accident: { chanceBp: 800, delayDays: [2, 6] },
  /** DASK: earthquake insurance of a building's company-held units, for a year. */
  dask: { rateBp: { none: 0, low: 30, medium: 60, high: 100 }, termDays: 360, deductibleBp: 1_000 },
  /**
   * Şantiye all-risk: bought when construction starts, pays physical site losses (rock, boulder,
   * a subcontractor walking off, earthquake damage) less the deductible. Price risk (rebar) is
   * not covered. Cheaper with a better soil survey.
   */
  allRisk: { rateBp: { none: 300, cheap: 200, detailed: 100 }, deductibleBp: 1_000 },
} as const;
