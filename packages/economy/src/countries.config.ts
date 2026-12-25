/**
 * What makes the countries abroad differ: price levels, one strength and one weakness each, where
 * earthquakes strike and where big plants stand, the local rivals and the names of the people.
 * Like the province lists of Türkiye these are game design drawn from public knowledge, not
 * official data. Every company is made up. Türkiye is the neutral country: it is not listed, and
 * every formula leaves its numbers as they are.
 *
 * Provinces are named by their slug here (their id without the country's prefix).
 */
import type {
  ABROAD_COUNTRIES,
  INVESTMENT_KINDS,
  ORDER_KINDS,
  RivalConfig,
} from './economy.config';

type Abroad = (typeof ABROAD_COUNTRIES)[number];

/**
 * What a country's strength or weakness changes. Every effect is a factor in bp (10,000 = as in
 * Türkiye), except `loan_rate`, which is added to the bank's yearly rate.
 */
export const COUNTRY_EFFECTS = [
  /** Land prices. */
  'land',
  /** Homes a district absorbs per month (so how fast they sell). */
  'demand',
  /** Price of luxury homes. */
  'luxury_price',
  /** Rent of a home. */
  'rent',
  /** Yearly rate of a new bank loan (added). */
  'loan_rate',
  /** Build time of housing projects and of big investments (permits, weather, strikes). */
  'build_days',
  /** Title deed fee paid when buying land, and when selling a home. */
  'buyer_fee',
  'seller_fee',
  /** Income of big investments, by group. */
  'industry_income',
  'energy_income',
  'social_income',
  'tech_income',
  /** How often a crisis is an earthquake, or a materials crisis. */
  'quakes',
  'material_crises',
] as const;

export type CountryEffect = (typeof COUNTRY_EFFECTS)[number];

export interface CountryTrait {
  effect: CountryEffect;
  bp: number;
}

export interface CountryProfile {
  /** Price level of homes against Türkiye (land follows from it and the building cost). */
  homeBp: number;
  /** Level of building costs, and of what big investments cost and earn. Never above homeBp. */
  costBp: number;
  strength: CountryTrait;
  weakness: CountryTrait;
}

/** Price levels are rounded from what new homes and building cost in the real countries. */
export const COUNTRY_PROFILES: Readonly<Record<Abroad, CountryProfile>> = {
  us: {
    homeBp: 28_000,
    costBp: 26_000,
    strength: { effect: 'tech_income', bp: 12_500 },
    weakness: { effect: 'seller_fee', bp: 20_000 },
  },
  cn: {
    homeBp: 13_000,
    costBp: 11_000,
    strength: { effect: 'build_days', bp: 7_500 },
    weakness: { effect: 'demand', bp: 7_500 },
  },
  de: {
    homeBp: 22_000,
    costBp: 21_000,
    strength: { effect: 'industry_income', bp: 12_500 },
    weakness: { effect: 'build_days', bp: 12_500 },
  },
  jp: {
    homeBp: 22_000,
    costBp: 20_000,
    strength: { effect: 'loan_rate', bp: -1_000 },
    weakness: { effect: 'quakes', bp: 25_000 },
  },
  in: {
    homeBp: 6_000,
    costBp: 5_500,
    strength: { effect: 'demand', bp: 14_000 },
    weakness: { effect: 'rent', bp: 8_000 },
  },
  gb: {
    homeBp: 26_000,
    costBp: 23_000,
    strength: { effect: 'rent', bp: 12_000 },
    weakness: { effect: 'buyer_fee', bp: 25_000 },
  },
  fr: {
    homeBp: 22_000,
    costBp: 20_000,
    strength: { effect: 'social_income', bp: 12_000 },
    weakness: { effect: 'build_days', bp: 12_000 },
  },
  it: {
    homeBp: 16_000,
    costBp: 15_000,
    strength: { effect: 'luxury_price', bp: 11_500 },
    weakness: { effect: 'quakes', bp: 15_000 },
  },
  ca: {
    homeBp: 21_000,
    costBp: 20_000,
    strength: { effect: 'demand', bp: 12_500 },
    weakness: { effect: 'build_days', bp: 12_000 },
  },
  br: {
    homeBp: 8_000,
    costBp: 7_500,
    strength: { effect: 'land', bp: 8_000 },
    weakness: { effect: 'loan_rate', bp: 800 },
  },
  ru: {
    homeBp: 9_500,
    costBp: 9_000,
    strength: { effect: 'energy_income', bp: 12_000 },
    weakness: { effect: 'material_crises', bp: 20_000 },
  },
  es: {
    homeBp: 14_000,
    costBp: 13_000,
    strength: { effect: 'energy_income', bp: 12_000 },
    weakness: { effect: 'demand', bp: 8_000 },
  },
};

/** The group of each big investment, for the income effects; defence work is in none. */
export const INVESTMENT_GROUPS = {
  park: 'social_income',
  nursery: 'social_income',
  private_school: 'social_income',
  sports_center: 'social_income',
  hospital: 'social_income',
  mall: 'social_income',
  rnd_center: 'tech_income',
  technopark: 'tech_income',
  quarry: 'industry_income',
  cement_plant: 'industry_income',
  steel_mill: 'industry_income',
  solar_farm: 'energy_income',
  wind_farm: 'energy_income',
  hydro_plant: 'energy_income',
  thermal_plant: 'energy_income',
} as const satisfies Partial<Record<(typeof INVESTMENT_KINDS)[number], CountryEffect>>;

/** Seismic risk of a country: that of most provinces, and the provinces that differ. */
export interface SeismicMap {
  base: 'none' | 'low' | 'medium' | 'high';
  none?: readonly string[];
  low?: readonly string[];
  medium?: readonly string[];
  high?: readonly string[];
}

/** Splits a list of names written on one line. */
const list = (names: string): readonly string[] => names.trim().split(/\s+/);

export const ABROAD_SEISMIC: Readonly<Record<Abroad, SeismicMap>> = {
  us: {
    base: 'low',
    high: list('california alaska washington oregon nevada'),
    medium: list(
      'utah hawaii idaho montana wyoming tennessee missouri arkansas south-carolina arizona',
    ),
    none: list(
      'florida louisiana mississippi minnesota wisconsin michigan iowa nebraska north-dakota south-dakota',
    ),
  },
  cn: {
    base: 'low',
    high: list('sichuan yunnan xinjiang tibet gansu qinghai ningxia'),
    medium: list('beijing tianjin hebei shanxi shaanxi inner-mongolia fujian shandong'),
    none: list('hunan jiangxi guizhou zhejiang'),
  },
  de: {
    base: 'none',
    low: list(
      'baden-wurttemberg north-rhine-westphalia rhineland-palatinate hesse bavaria saxony thuringia',
    ),
  },
  jp: {
    base: 'high',
    medium: list('saga nagasaki fukuoka yamaguchi shimane okayama tottori hiroshima toyama'),
  },
  in: {
    base: 'low',
    high: list(
      'jammu-and-kashmir ladakh himachal-pradesh uttarakhand sikkim assam arunachal-pradesh nagaland manipur mizoram meghalaya tripura andaman-and-nicobar-islands gujarat bihar',
    ),
    medium: list('delhi haryana punjab uttar-pradesh chandigarh west-bengal maharashtra'),
  },
  gb: { base: 'none' },
  fr: {
    base: 'none',
    high: list('guadeloupe martinique'),
    medium: list('alpes-maritimes mayotte'),
    low: list(
      'isere savoie haute-savoie hautes-alpes alpes-de-haute-provence drome vaucluse var bouches-du-rhone pyrenees-orientales hautes-pyrenees pyrenees-atlantics ariege haut-rhin bas-rhin',
    ),
  },
  it: {
    base: 'medium',
    high: list(
      'l-aquila perugia terni rieti macerata ascoli-piceno teramo messina catania syracuse reggio-calabria cosenza catanzaro vibo-valentia crotone potenza avellino benevento campobasso isernia foggia udine',
    ),
    low: list(
      'turin milan cuneo asti alessandria novara vercelli biella varese como lecco lodi pavia monza-and-brianza cremona lecce brindisi taranto trentino trentino-south-tyrol aosta livorno',
    ),
    none: list(
      'cagliari sassari nuoro oristano olbia-tempio ogliastra carbonia-iglesias medio-campidano',
    ),
  },
  ca: {
    base: 'none',
    high: list('british-columbia'),
    medium: list('yukon'),
    low: list('ontario quebec new-brunswick northwest-territories nunavut'),
  },
  br: { base: 'none', low: list('acre amazonas ceara rio-grande-do-norte') },
  ru: {
    base: 'none',
    high: list(
      'kamchatka sakhalin irkutsk republic-of-buryatia tuva-republic altai-republic chechen-republic republic-of-dagestan republic-of-ingushetia republic-of-north-ossetia-alania',
    ),
    medium: list(
      'krasnodar stavropol republic-of-adygea karachay-cherkess-republic kabardino-balkaria zabaykalsky altai-krai kemerovo republic-of-khakassia',
    ),
    low: list('chukotka-autonomous magadan sakha-republic amur khabarovsk primorsky'),
  },
  es: {
    base: 'none',
    medium: list('granada almeria murcia malaga alicante'),
    low: list(
      'jaen seville cadiz huelva melilla girona barcelona lleida huesca navarre lugo valencia las-palmas santa-cruz-de-tenerife',
    ),
  },
};

/** Big plants that stand only in certain provinces abroad, as in Türkiye. */
export const REGIONAL_KINDS = [
  'steel_mill',
  'solar_farm',
  'wind_farm',
  'hydro_plant',
  'thermal_plant',
] as const satisfies readonly (typeof INVESTMENT_KINDS)[number][];

export type RegionalKind = (typeof REGIONAL_KINDS)[number];

/**
 * Only towns are known abroad, not the land around them, so quarries and plants are kept out of
 * the cities of a million (10,000 people per km² assumed) instead of the finer rules at home.
 */
export const ABROAD_PLANT_MAX_DENSITY = 5_000;

/** Where the regional plants stand: steel regions, sunny, windy and river provinces, coal and gas. */
export const ABROAD_SITES: Readonly<Record<Abroad, Record<RegionalKind, readonly string[]>>> = {
  us: {
    steel_mill: list('pennsylvania ohio indiana alabama michigan illinois texas arkansas'),
    solar_farm: list(
      'california arizona nevada new-mexico texas florida utah colorado georgia north-carolina',
    ),
    wind_farm: list(
      'texas iowa oklahoma kansas illinois nebraska minnesota north-dakota south-dakota colorado wyoming',
    ),
    hydro_plant: list(
      'washington oregon new-york idaho montana tennessee alabama california arizona',
    ),
    thermal_plant: list(
      'west-virginia wyoming kentucky texas indiana missouri ohio pennsylvania illinois',
    ),
  },
  cn: {
    steel_mill: list('hebei liaoning shandong jiangsu shanxi inner-mongolia hubei'),
    solar_farm: list('qinghai gansu xinjiang ningxia inner-mongolia tibet hebei'),
    wind_farm: list('inner-mongolia xinjiang hebei gansu jiangsu fujian heilongjiang jilin'),
    hydro_plant: list('sichuan yunnan hubei guizhou guangxi chongqing tibet'),
    thermal_plant: list('shanxi shaanxi inner-mongolia anhui henan shandong heilongjiang'),
  },
  de: {
    steel_mill: list(
      'north-rhine-westphalia lower-saxony saarland brandenburg free-hanseatic-bremen',
    ),
    solar_farm: list('bavaria baden-wurttemberg brandenburg saxony-anhalt rhineland-palatinate'),
    wind_farm: list(
      'lower-saxony schleswig-holstein brandenburg mecklenburg-western-pomerania saxony-anhalt north-rhine-westphalia',
    ),
    hydro_plant: list('bavaria baden-wurttemberg rhineland-palatinate thuringia'),
    thermal_plant: list('north-rhine-westphalia brandenburg saxony saxony-anhalt'),
  },
  jp: {
    steel_mill: list('fukuoka hyogo chiba hiroshima aichi okayama oita ibaraki'),
    solar_farm: list('miyazaki kagoshima shizuoka okayama ibaraki fukushima kumamoto mie'),
    wind_farm: list('hokkaido aomori akita iwate kagoshima'),
    hydro_plant: list('toyama nagano gifu niigata fukushima nara miyazaki'),
    thermal_plant: list('aichi chiba fukushima kanagawa ibaraki hyogo nagasaki yamaguchi hokkaido'),
  },
  in: {
    steel_mill: list('jharkhand odisha chhattisgarh west-bengal karnataka andhra-pradesh'),
    solar_farm: list(
      'rajasthan gujarat karnataka tamil-nadu telangana andhra-pradesh ladakh madhya-pradesh',
    ),
    wind_farm: list('tamil-nadu gujarat karnataka maharashtra rajasthan andhra-pradesh'),
    hydro_plant: list(
      'himachal-pradesh uttarakhand sikkim arunachal-pradesh jammu-and-kashmir kerala karnataka punjab meghalaya',
    ),
    thermal_plant: list(
      'chhattisgarh jharkhand odisha madhya-pradesh uttar-pradesh west-bengal maharashtra',
    ),
  },
  gb: {
    steel_mill: list('yorkshire wales north-east'),
    solar_farm: list('south-west south-east east'),
    wind_farm: list('scotland wales north-east yorkshire northern-ireland east'),
    hydro_plant: list('scotland wales'),
    thermal_plant: list('yorkshire east-midlands north-west'),
  },
  fr: {
    steel_mill: list('nord bouches-du-rhone moselle loire meurthe-et-moselle'),
    solar_farm: list(
      'herault gard bouches-du-rhone var vaucluse gironde landes pyrenees-orientales alpes-de-haute-provence',
    ),
    wind_farm: list('somme oise aisne marne aube pas-de-calais finistere aude'),
    hydro_plant: list(
      'isere savoie haute-savoie hautes-alpes ain drome ariege hautes-pyrenees cantal correze',
    ),
    thermal_plant: list('loire-atlantique moselle bouches-du-rhone seine-maritime nord'),
  },
  it: {
    steel_mill: list('taranto brescia terni udine cremona trieste livorno'),
    solar_farm: list('lecce brindisi foggia bari ragusa syracuse viterbo cagliari trapani'),
    wind_farm: list('foggia potenza benevento avellino trapani catanzaro sassari crotone'),
    hydro_plant: list(
      'sondrio aosta trentino trentino-south-tyrol belluno verbano-cusio-ossola cuneo bergamo terni',
    ),
    thermal_plant: list('brindisi rome savona venice la-spezia rovigo cagliari'),
  },
  ca: {
    steel_mill: list('ontario quebec saskatchewan alberta'),
    solar_farm: list('alberta ontario saskatchewan'),
    wind_farm: list('ontario quebec alberta nova-scotia prince-edward-island new-brunswick'),
    hydro_plant: list('quebec british-columbia manitoba newfoundland-and-labrador ontario yukon'),
    thermal_plant: list('alberta saskatchewan nova-scotia new-brunswick'),
  },
  br: {
    steel_mill: list('minas-gerais rio-de-janeiro espirito-santo sao-paulo para ceara'),
    solar_farm: list('bahia piaui minas-gerais ceara rio-grande-do-norte paraiba pernambuco'),
    wind_farm: list('rio-grande-do-norte bahia ceara piaui rio-grande-do-sul'),
    hydro_plant: list('parana para rondonia minas-gerais goias sao-paulo tocantins amapa'),
    thermal_plant: list('santa-catarina rio-grande-do-sul rio-de-janeiro maranhao ceara'),
  },
  ru: {
    steel_mill: list('chelyabinsk lipetsk vologda sverdlovsk kemerovo belgorod tula'),
    solar_farm: list(
      'orenburg astrakhan altai-republic republic-of-kalmykia stavropol volgograd saratov',
    ),
    wind_farm: list('rostov stavropol republic-of-adygea ulyanovsk murmansk republic-of-kalmykia'),
    hydro_plant: list(
      'krasnoyarsk irkutsk republic-of-khakassia amur volgograd samara republic-of-dagestan',
    ),
    thermal_plant: list(
      'kemerovo khanty-mansi-autonomous tyumen sverdlovsk krasnoyarsk moscow-oblast primorsky',
    ),
  },
  es: {
    steel_mill: list('asturias biscay gipuzkoa cantabria valencia'),
    solar_farm: list(
      'badajoz caceres seville ciudad-real murcia almeria cuenca cordoba toledo albacete granada',
    ),
    wind_farm: list('a-coruna lugo burgos soria zaragoza albacete cadiz navarre'),
    hydro_plant: list('salamanca zamora ourense huesca lleida caceres leon'),
    thermal_plant: list('a-coruna asturias almeria cadiz tarragona castellon'),
  },
};

/** A rival as the housing market sees it. */
export type LocalRival = Pick<RivalConfig, 'id' | 'name' | 'personality'>;

/** Four made-up companies of a country, in the order cautious, opportunist, aggressive ×2. */
function locals(country: Abroad, names: readonly [string, string, string, string]): LocalRival[] {
  const personalities = ['cautious', 'opportunist', 'aggressive', 'aggressive'] as const;
  return names.map((name, i) => ({
    id: `npc-${country}-${i + 1}`,
    name,
    personality: personalities[i] as LocalRival['personality'],
  }));
}

export const LOCAL_RIVALS: Readonly<Record<Abroad, readonly LocalRival[]>> = {
  us: locals('us', [
    'Harborwick Homes',
    'Copperfen Development',
    'Brightmoor Builders',
    'Stonequill Realty',
  ]),
  cn: locals('cn', ['Yunling Zhiye', 'Lanxi Jianshe', 'Haiyue Dichan', 'Baishi Fangchan']),
  de: locals('de', [
    'Eichgrund Wohnbau',
    'Falkenried Immobilien',
    'Nordheide Bau',
    'Silberbach Hausbau',
  ]),
  jp: locals('jp', ['Shirakaba Jūtaku', 'Tsukimi Kensetsu', 'Hayate Fudōsan', 'Minamo Kaihatsu']),
  in: locals('in', [
    'Suryadeep Developers',
    'Chandravan Realty',
    'Himgiri Nirman',
    'Kesarbagh Estates',
  ]),
  gb: locals('gb', [
    'Thornmere Homes',
    'Ashcombe Vale Developments',
    'Kingsfold Estates',
    'Wrenbury Construction',
  ]),
  fr: locals('fr', [
    'Bâtisseurs de Valombre',
    'Clairbois Habitat',
    'Maisons Rochebrune',
    'Lutécia Promotion',
  ]),
  it: locals('it', [
    'Pietrachiara Costruzioni',
    'Borgoverde Immobiliare',
    'Colledoro Case',
    'Vallombra Edilizia',
  ]),
  ca: locals('ca', [
    'Maplefen Homes',
    'Northgale Builders',
    'Habitations Rivière-Claire',
    'Cedarholt Developments',
  ]),
  br: locals('br', [
    'Construtora Ipê Dourado',
    'Serra Clara Imóveis',
    'Vale do Cajá Empreendimentos',
    'Construções Mar de Areia',
  ]),
  ru: locals('ru', ['Severny Bereg Stroy', 'Zolotaya Roshcha', 'Belokamen Dom', 'Rassvet Kvartal']),
  es: locals('es', [
    'Costa Almendro Promociones',
    'Construcciones Piedralba',
    'Viviendas Sierra Olivar',
    'Nuevo Alcor Inmobiliaria',
  ]),
};

/** Names of a country's people: plot owners, home buyers, managers. */
export interface PeopleNames {
  first: readonly string[];
  last: readonly string[];
  /** The family name comes first. */
  familyFirst?: true;
}

/** Common first and family names, in Latin letters. */
export const ABROAD_PEOPLE: Readonly<Record<Abroad, PeopleNames>> = {
  us: {
    first: list('Emily Jacob Olivia Ethan Madison Tyler Abigail Logan Hannah Caleb Megan Austin'),
    last: list('Miller Walker Hughes Bennett Parker Foster Coleman Hayes Turner Brooks Reed Ward'),
  },
  cn: {
    first: list('Wei Fang Min Jing Lei Yan Hao Mei Jun Xia Peng Ling'),
    last: list('Wang Li Zhang Liu Chen Yang Zhao Huang Zhou Wu Xu Sun'),
    familyFirst: true,
  },
  de: {
    first: list('Anna Lukas Lena Jonas Katrin Stefan Julia Markus Sabine Felix Petra Florian'),
    last: list(
      'Schneider Fischer Weber Wagner Becker Hoffmann Krüger Richter Schäfer Vogel Lehmann Brandt',
    ),
  },
  jp: {
    first: list('Haruto Yui Sota Sakura Ren Hina Daiki Aoi Kenta Misaki Takumi Emi'),
    last: list(
      'Satō Suzuki Takahashi Tanaka Watanabe Itō Yamamoto Nakamura Kobayashi Katō Yoshida Mori',
    ),
    familyFirst: true,
  },
  in: {
    first: list('Aarav Priya Rohan Ananya Vikram Kavita Arjun Neha Sanjay Pooja Rahul Meera'),
    last: list('Sharma Verma Patel Gupta Reddy Iyer Nair Joshi Mehta Desai Kapadia Rao'),
  },
  gb: {
    first: list('Oliver Charlotte Harry Amelia George Sophie Jack Poppy Alfie Grace Callum Isla'),
    last: list('Taylor Evans Wright Robinson Clarke Hall Wood Turner Cooper Bailey Marsh Fletcher'),
  },
  fr: {
    first: list('Camille Lucas Chloé Hugo Manon Théo Élodie Antoine Claire Julien Margaux Nicolas'),
    last: list(
      'Martin Bernard Dubois Moreau Laurent Lefebvre Roux Fournier Girard Mercier Faure Blanc',
    ),
  },
  it: {
    first: list('Giulia Marco Chiara Luca Francesca Matteo Elena Davide Sara Andrea Paola Simone'),
    last: list('Rossi Bianchi Romano Ricci Marino Greco Bruno Gallo Conti Costa Fontana Barbieri'),
  },
  ca: {
    first: list('Liam Emma Noah Sophie Owen Zoé Nathan Claire Connor Maëlle Ryan Julie'),
    last: list(
      'Tremblay Smith Gagnon Campbell Roy MacDonald Bouchard Wilson Côté Fraser Morin Reid',
    ),
  },
  br: {
    first: list(
      'Ana João Beatriz Pedro Larissa Gabriel Mariana Rafael Camila Thiago Juliana Bruno',
    ),
    last: list(
      'Silva Santos Oliveira Souza Pereira Lima Carvalho Ribeiro Almeida Gomes Martins Araújo',
    ),
  },
  ru: {
    // Family names that do not change with gender.
    first: list('Anna Ivan Olga Dmitri Elena Sergei Natalia Mikhail Tatiana Andrei Irina Nikolai'),
    last: list(
      'Shevchenko Bondarenko Kravets Melnik Koval Moroz Tkach Sidorenko Marchenko Gorelik Savchenko Lysenko',
    ),
  },
  es: {
    first: list('Lucía Pablo Carmen Javier Marta Álvaro Elena Diego Rocío Sergio Pilar Manuel'),
    last: list(
      'García Fernández López Martínez Sánchez Pérez Gómez Ruiz Moreno Jiménez Navarro Molina',
    ),
  },
};

/** Client companies abroad: three house names, and what a client of each kind is called ({}). */
export interface ClientNames {
  houses: readonly [string, string, string];
  kinds: Readonly<Record<Exclude<(typeof ORDER_KINDS)[number], 'villa'>, string>>;
}

export const ABROAD_CLIENTS: Readonly<Record<Abroad, ClientNames>> = {
  us: {
    houses: ['Larkspur Bay', 'Ironbrook', 'Willowmere'],
    kinds: {
      warehouse: '{} Logistics',
      office_block: '{} Insurance',
      factory: '{} Machinery',
      hotel: '{} Hotels',
    },
  },
  cn: {
    houses: ['Xinglan', 'Mingzhu He', 'Fuyun'],
    kinds: {
      warehouse: '{} Wuliu',
      office_block: '{} Baoxian',
      factory: '{} Jixie',
      hotel: '{} Jiudian',
    },
  },
  de: {
    houses: ['Lindental', 'Rabenstein', 'Morgenau'],
    kinds: {
      warehouse: '{} Logistik',
      office_block: '{} Versicherung',
      factory: '{} Maschinenbau',
      hotel: '{} Hotels',
    },
  },
  jp: {
    houses: ['Komorebi', 'Hoshizora', 'Kazemachi'],
    kinds: {
      warehouse: '{} Butsuryū',
      office_block: '{} Hoken',
      factory: '{} Kikai',
      hotel: '{} Ryokan',
    },
  },
  in: {
    houses: ['Sagarika', 'Vanashree', 'Meghdoot'],
    kinds: {
      warehouse: '{} Logistics',
      office_block: '{} Insurance',
      factory: '{} Udyog',
      hotel: '{} Hotels',
    },
  },
  gb: {
    houses: ['Hollowbrook', 'Penrose Hill', 'Marlowfen'],
    kinds: {
      warehouse: '{} Logistics',
      office_block: '{} Insurance',
      factory: '{} Engineering',
      hotel: '{} Hotels',
    },
  },
  fr: {
    houses: ['Belrive', 'Montclair-sur-Eau', 'Aubépine'],
    kinds: {
      warehouse: 'Logistique {}',
      office_block: 'Assurances {}',
      factory: 'Mécanique {}',
      hotel: 'Hôtels {}',
    },
  },
  it: {
    houses: ['Acquarossa', 'Montelieve', 'Ginestra'],
    kinds: {
      warehouse: 'Logistica {}',
      office_block: 'Assicurazioni {}',
      factory: 'Meccanica {}',
      hotel: 'Alberghi {}',
    },
  },
  ca: {
    houses: ['Tamarack Bay', 'Loonwater', 'Belle-Érablière'],
    kinds: {
      warehouse: '{} Logistics',
      office_block: '{} Insurance',
      factory: '{} Machinery',
      hotel: '{} Lodges',
    },
  },
  br: {
    houses: ['Jacarandá', 'Lagoa Serena', 'Beija-Flor'],
    kinds: {
      warehouse: 'Logística {}',
      office_block: 'Seguros {}',
      factory: 'Metalúrgica {}',
      hotel: 'Hotéis {}',
    },
  },
  ru: {
    houses: ['Beryozka', 'Snegir', 'Yasny Bor'],
    kinds: {
      warehouse: '{} Logistika',
      office_block: '{} Strakhovanie',
      factory: '{} Mashzavod',
      hotel: '{} Otel',
    },
  },
  es: {
    houses: ['Valdeluna', 'Marisma Azul', 'Encinar'],
    kinds: {
      warehouse: 'Logística {}',
      office_block: 'Seguros {}',
      factory: 'Talleres {}',
      hotel: 'Hoteles {}',
    },
  },
};
