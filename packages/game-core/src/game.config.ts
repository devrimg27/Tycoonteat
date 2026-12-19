/**
 * Tunable numbers of the game world and clock. Money is bigint kuruş; rates are basis points.
 */
import { tl, type SoilType, type UnitType } from '@tycoon/economy';

/** Real milliseconds per game day by default: 1 game day = 1 real minute. */
export const DEFAULT_MS_PER_GAME_DAY = 60_000;

/** Cash a new company starts with: ₺10 million. */
export const START_CASH = tl(10_000_000);

/** Starting reputation in bp of the maximum (5,000 = 50%). */
export const START_REPUTATION_BP = 5_000;

/** The province a new game starts in unless the player picks another. */
export const DEFAULT_PROVINCE_ID = 'istanbul';

/**
 * Small starter plots added to one district so a ₺10M company can afford its first project
 * without a loan. They use that district's prices and ranges except for area and emsal.
 */
export const STARTER_PLOTS = {
  /** District of İstanbul that receives the starter plots; elsewhere the most populous one. */
  istanbulDistrictId: 'istanbul-esenyurt',
  /** Number of starter plots. */
  count: 2,
  /** Inclusive area range in m². */
  plotAreaM2: [180, 260] as const,
  /** Emsal choices (bp) of starter plots. */
  emsalChoicesBp: [15_000] as const,
};

/** Price per net m² of each unit type relative to the district's 2+1 price. */
export const UNIT_TYPE_PRICE_FACTOR_BP: Record<UnitType, number> = {
  /** Small units fetch more per m². */
  '1+1': 10_800,
  '2+1': 10_000,
  /** Large family units fetch a bit less per m². */
  '3+1': 9_700,
  /** Luxury units carry a premium per m². */
  luxury: 13_500,
};

/** Static data of one district, used to build the world of a new game. */
export interface DistrictSeed {
  /** `<province>-<district>`, e.g. istanbul-kadikoy. */
  id: string;
  provinceId: string;
  /** Display name (Turkish, in-game text). */
  name: string;
  /** Residents (TÜİK ADNKS, 31 December 2025). */
  population: number;
  /** Surface in km² (sets the density that location rules and protests read). */
  areaKm2: number;
  /** Market plots on offer at the start. */
  plots: number;
  /** Land price per m² at the reference emsal. */
  landBasePricePerM2: bigint;
  /** Market price per net m² of a standard 2+1 unit with no competing supply. */
  unitPricePerM2: bigint;
  /** Units absorbed per game month by type. */
  monthlyDemand: Record<UnitType, number>;
  /** Inclusive plot area range in m². */
  plotAreaM2: readonly [number, number];
  /** Zoning ratios (emsal, bp) that plots in this district can have. */
  emsalChoicesBp: readonly number[];
  /** Inclusive floor limit range. */
  floorLimit: readonly [number, number];
  /** Inclusive metro distance range in metres. */
  metroDistanceM: readonly [number, number];
  /** Probability (bp) that a plot is a corner plot. */
  cornerChanceBp: number;
  /** Relative weights of the true soil type. */
  soilWeights: Record<SoilType, number>;
}

/**
 * Five İstanbul districts calibrated by hand: land prices are set so that a standard project on
 * a reference plot earns roughly 20% on total cost before saturation and time effects. They also
 * anchor the formula every other district is priced by (economy GEO.landSlopeBp). The other
 * fields (name, population, plots) come from the province data.
 */
export const CALIBRATED_DISTRICTS: readonly Omit<
  DistrictSeed,
  'provinceId' | 'name' | 'population' | 'areaKm2' | 'plots'
>[] = [
  {
    id: 'istanbul-kadikoy',
    landBasePricePerM2: tl(60_000),
    unitPricePerM2: tl(110_000),
    monthlyDemand: { '1+1': 25, '2+1': 30, '3+1': 15, luxury: 5 },
    plotAreaM2: [250, 1_200],
    emsalChoicesBp: [12_000, 15_000, 18_000, 20_000],
    floorLimit: [4, 10],
    metroDistanceM: [100, 2_500],
    cornerChanceBp: 2_000,
    soilWeights: { rock: 1, firm: 5, soft: 3, fill: 1 },
  },
  {
    id: 'istanbul-uskudar',
    landBasePricePerM2: tl(42_000),
    unitPricePerM2: tl(88_000),
    monthlyDemand: { '1+1': 20, '2+1': 28, '3+1': 18, luxury: 4 },
    plotAreaM2: [250, 1_500],
    emsalChoicesBp: [10_000, 12_000, 15_000, 18_000],
    floorLimit: [3, 8],
    metroDistanceM: [200, 3_500],
    cornerChanceBp: 2_000,
    soilWeights: { rock: 3, firm: 5, soft: 1, fill: 1 },
  },
  {
    id: 'istanbul-besiktas',
    landBasePricePerM2: tl(82_000),
    unitPricePerM2: tl(135_000),
    monthlyDemand: { '1+1': 18, '2+1': 20, '3+1': 10, luxury: 8 },
    plotAreaM2: [200, 1_000],
    emsalChoicesBp: [10_000, 12_000, 15_000],
    floorLimit: [3, 8],
    metroDistanceM: [200, 3_000],
    cornerChanceBp: 1_500,
    soilWeights: { rock: 4, firm: 4, soft: 1, fill: 1 },
  },
  {
    id: 'istanbul-atasehir',
    landBasePricePerM2: tl(37_000),
    unitPricePerM2: tl(82_000),
    monthlyDemand: { '1+1': 22, '2+1': 30, '3+1': 20, luxury: 6 },
    plotAreaM2: [500, 3_000],
    emsalChoicesBp: [15_000, 20_000, 25_000],
    floorLimit: [6, 20],
    metroDistanceM: [200, 3_000],
    cornerChanceBp: 2_500,
    soilWeights: { rock: 1, firm: 4, soft: 3, fill: 2 },
  },
  {
    id: 'istanbul-esenyurt',
    landBasePricePerM2: tl(9_000),
    unitPricePerM2: tl(48_000),
    monthlyDemand: { '1+1': 45, '2+1': 50, '3+1': 25, luxury: 2 },
    plotAreaM2: [200, 2_500],
    emsalChoicesBp: [15_000, 20_000, 25_000, 30_000],
    floorLimit: [4, 12],
    metroDistanceM: [500, 6_000],
    cornerChanceBp: 2_500,
    soilWeights: { rock: 1, firm: 3, soft: 4, fill: 2 },
  },
];

/** Relative weights of title deed statuses for generated plots. */
export const TITLE_STATUS_WEIGHTS = { clean: 70, shared: 20, mortgaged: 10 } as const;

/** First names for fictional NPC plot owners. */
export const OWNER_FIRST_NAMES = [
  'Ahmet',
  'Mehmet',
  'Hasan',
  'Hüseyin',
  'Mustafa',
  'İsmail',
  'Osman',
  'Yusuf',
  'Kemal',
  'Halil',
  'Ayşe',
  'Fatma',
  'Emine',
  'Hatice',
  'Zeynep',
  'Meryem',
  'Şerife',
  'Sultan',
  'Hacer',
  'Nurten',
] as const;

/** Family names for fictional NPC plot owners. */
export const OWNER_LAST_NAMES = [
  'Yılmaz',
  'Kaya',
  'Demir',
  'Şahin',
  'Çelik',
  'Yıldız',
  'Aydın',
  'Öztürk',
  'Arslan',
  'Doğan',
  'Kılıç',
  'Aslan',
  'Çetin',
  'Kara',
  'Koç',
  'Kurt',
  'Özdemir',
  'Polat',
  'Erdem',
  'Aksoy',
] as const;

/** Range (bp) of the asking premium the player can set per unit type: −20% to +30%. */
export const PRICING_RANGE_BP = { min: -2_000, max: 3_000 } as const;

/** Cash a district policy keeps untouched by managers unless the player changes it: ₺1,000,000. */
export const DEFAULT_CASH_RESERVE = tl(1_000_000);

/** The weekly challenge: the same world and cash for everyone, scored on net worth at the end. */
export const CHALLENGE = {
  /** Cash at the start: ₺50 million. */
  cash: tl(50_000_000),
  /** The only district of the challenge world. */
  districtId: 'istanbul-kadikoy',
  /** Market plots on offer at the start. */
  plots: 10,
  /** Length of the challenge in game days. */
  days: 30,
} as const;
