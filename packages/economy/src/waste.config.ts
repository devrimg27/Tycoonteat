/**
 * The waste business (Part 26): a recycling centre that sorts municipal waste and the company's own
 * site waste, and a yard that stores and sells what it sorts. The quantities are rounded to what is
 * usual (about 1 kg of household waste per person and day); prices, fees and costs are game design.
 */

/** Materials the centre sorts out and the yard sells. */
export const WASTE_MATERIALS = ['metal', 'plastic', 'paper', 'glass', 'rubble'] as const;

/** Months a municipal contract may run, in game days. */
export const WASTE_TERMS = [360, 720, 1_440] as const;

/** What an inspection finds. */
export const WASTE_FINDINGS = ['fine', 'complaint', 'clean'] as const;

export const WASTE = {
  /** Opening the business: like a province or a country, once and for good. */
  unlock: {
    /** In game: this many game days (three real days) of the company's average profit ... */
    days: 4_320,
    /** ... and at least ₺50 Mn, with this reputation. */
    floor: 5_000_000_000n,
    reputationBp: 5_500,
    /** Store price (kuruş). The same business opens either way. */
    priceKurus: 1_499n,
  },
  /** Average price, kuruş per kg. */
  basePrice: { metal: 1_400n, plastic: 1_200n, paper: 450n, glass: 180n, rubble: 15n },
  /** Kilograms of each material sorted out of a tonne of municipal waste. The rest is disposed of. */
  kgPerTonne: { metal: 30, plastic: 90, paper: 100, glass: 60, rubble: 0 },
  /** Kilograms of waste a finished site leaves per m². */
  siteKgPerM2: { metal: 8, plastic: 0, paper: 0, glass: 0, rubble: 90 },
  prices: {
    /** Game days a price holds, and how many such steps make a price year, which then repeats. */
    stepDays: 10,
    steps: 36,
    /** Turning points a year; prices move evenly between them. */
    nodes: 6,
    /** Range of the turning points against the average price, bp. */
    minBp: 7_000,
    maxBp: 14_000,
  },
  /** What a full yard fetches for the material it has no room for, against the day's price. */
  overflowBp: 6_000,
  /** Targets for selling on its own: the price against the average, bp. */
  target: { minBp: 7_000, maxBp: 14_000, stepBp: 500 },
  /** Centre levels: tonnes a day, and what reaching the level costs at a cost index of 10,000. */
  levels: [
    { tonnesPerDay: 150, cost: 4_000_000_000n },
    { tonnesPerDay: 400, cost: 8_000_000_000n },
    { tonnesPerDay: 900, cost: 17_000_000_000n },
    { tonnesPerDay: 1_800, cost: 32_000_000_000n },
    { tonnesPerDay: 3_500, cost: 60_000_000_000n },
  ],
  /** Game days that building the centre or raising its level takes. */
  buildDays: 30,
  /** Yard levels: days of a full centre's output it holds. Each level costs a share of the centre. */
  yard: { days: [30, 60, 120, 240], costBp: 800 },
  /** Rubble room, as kilograms per tonne of capacity (municipal waste holds none). */
  rubbleRoomKg: 100,
  /** Filters: each level takes this much of the smell away and costs a share of the centre. */
  filter: { levels: 3, reductionBp: 2_500, costBp: 1_000 },
  /** Municipal contracts. */
  contract: {
    /** People whose waste makes a tonne a day. */
    peoplePerTonne: 1_000,
    /** What the municipality pays per tonne, kuruş; longer terms pay a little less, bp. */
    feePerTonne: 60_000n,
    termFeeBp: { 360: 10_000, 720: 9_500, 1440: 9_000 },
    reputationBp: 4_000,
  },
  /** Collecting, sorting and disposal, kuruş per tonne. */
  costPerTonne: 90_000n,
  /** Upkeep per month as a share of what the centre cost, bp. */
  upkeepBp: 150,
  /** The centre's condition (bp): what a day without upkeep costs and a day with it repairs. */
  condition: { decayBp: 25, repairBp: 100 },
  /** Smell: from people per km² around the centre, at full load, without filters. */
  smell: {
    byDensity: [
      { from: 0, bp: 2_000 },
      { from: 500, bp: 5_000 },
      { from: 5_000, bp: 8_000 },
    ],
    /** Even an idle centre smells as if loaded this much, bp. */
    minLoadBp: 3_000,
  },
  inspection: {
    /** Game days between two visits, from and to. */
    minDays: 90,
    maxDays: 150,
    /** Below this condition the visit ends in a fine; above this smell in a complaint. */
    fineBelowBp: 5_000,
    complaintAboveBp: 2_500,
    /**
     * Shares of what the centre cost: the fine (repairs included), dearer than the upkeep saved
     * until it comes, and the neighbours' payment.
     */
    fineBp: 2_000,
    complaintBp: 200,
    reputation: { fine: -300, complaint: -50, clean: 10 },
    /** Smell and fines alone never push the reputation below this. */
    reputationFloorBp: 4_000,
  },
} as const;
