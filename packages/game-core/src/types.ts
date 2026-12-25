/**
 * Serialisable game state. Money fields are bigint kuruş; times are integer game-clock
 * milliseconds since the game started (real milliseconds, see msPerGameDay).
 */
import type {
  AbroadCountry,
  Amenity,
  AchievementId,
  CosmeticId,
  CountryId,
  LuxuryId,
  Region,
  SetId,
  ResearchId,
  ResearchLevels,
  PropertyCycle,
  QuakeDamage,
  TimedCrisisKind,
  EventKind,
  StatKind,
  BoostKind,
  MilestoneKind,
  DistrictDemand,
  InvestmentKind,
  MarketAsset,
  MarketPrices,
  ManagerRole,
  ManagerTrait,
  Negotiator,
  OfferOutcome,
  TitleStatus,
  PlotSpec,
  Quality,
  SaleMode,
  SiteEventKind,
  SoilType,
  StockPrices,
  StockSymbol,
  SurveyKind,
  TargetBuyer,
  ContractKind,
  OrderKind,
  UnitType,
  WasteFinding,
  WasteMaterial,
  WasteStock,
  WasteTerm,
} from '@tycoon/economy';
import type { Ledger } from './ledger';
import type { SUBCONTRACTOR_TIERS } from '@tycoon/economy';

export type Id = string;
export type SubcontractorTier = (typeof SUBCONTRACTOR_TIERS)[number];

export interface Company {
  name: string;
}

export interface Provinces {
  start: Id;
  /** Opened provinces in the order they were opened, the start first. */
  unlocked: Id[];
}

export interface District {
  id: Id;
  provinceId: Id;
  name: string;
  /** Land price per m² at the reference emsal before development. */
  landBasePricePerM2: bigint;
  /** Demand before development and population growth (see development.ts for the market). */
  demand: DistrictDemand;
  /** Residents at the start (TÜİK, 2025); development moves the population from here. */
  basePopulation: number;
  /** What develops the district: finished buildings, open facilities, neighbourhood projects. */
  dev: DevSource[];
}

/**
 * One thing that develops a district, from the time it counts: `b:<building>` (a finished
 * building), `f:<facility>` (an opened facility) or `i:<kind>` (a neighbourhood project, which
 * counts from its completion and may still be under way).
 */
export interface DevSource {
  ref: string;
  atMs: number;
  points: number;
}

export interface Survey {
  kind: SurveyKind;
  status: 'pending' | 'done';
  commissionedAtMs: number;
  completesAtMs: number;
  /** Result rolled at commissioning; hidden from the player until the survey is done. */
  pendingResult: SoilType;
  /** Soil type shown to the player once done (may be wrong for a cheap survey). */
  reported: SoilType | null;
}

/** The NPC who owns a market plot and negotiates its sale. */
export interface Seller {
  /** Display name (fictional). */
  name: string;
  /** Hidden reserve, current ask, patience and trait. */
  negotiator: Negotiator;
  /** While set and in the future, the owner refuses to talk. */
  refusesUntilMs: number | null;
  /** The player's last offer in the current conversation. */
  lastOffer: bigint | null;
  /** The owner's last answer in the current conversation. */
  lastOutcome: OfferOutcome | null;
  /** Share of units (bp) asked for a floor-for-land deal, once the player asked for one. */
  floorForLandShareBp: number | null;
}

export interface Plot {
  id: Id;
  districtId: Id;
  spec: PlotSpec;
  titleStatus: TitleStatus;
  /** Opening asking price (the seller's current ask lives in seller.negotiator). */
  askingPrice: bigint;
  /** NPC owner while the plot is on the market; null once the player owns it. */
  seller: Seller | null;
  /** Share of the units (bp) promised to the former owner in a floor-for-land deal; 0 if bought. */
  landShareBp: number;
  /** Actual soil type; never shown to the player directly. */
  trueSoil: SoilType;
  /** 'rival': an NPC rival holding bought it before the player did. */
  owner: 'market' | 'player' | 'rival';
  /** Clock time the plot came on the market. */
  listedAtMs: number;
  /**
   * A rival holding that wants this plot: while the plot is for sale it buys it at `atMs`. Once
   * the rival bought it, the same record names the buyer.
   */
  rival: { rivalId: string; atMs: number } | null;
  /** An open auction on the plot (a rival's bid, or a bankrupt company's plot); null otherwise. */
  auction: PlotAuction | null;
  purchasedAtMs: number | null;
  purchasePrice: bigint | null;
  /** Latest survey on this plot. */
  survey: Survey | null;
  projectId: Id | null;
}

export type UnitMix = Record<UnitType, number>;

/** A site event rolled at the start of construction and revealed when it happens. */
export interface ProjectSiteEvent {
  kind: SiteEventKind;
  /** Clock time it happens. */
  atMs: number;
  extraCost: bigint;
  delayDays: number;
  /** False until the clock reaches atMs; hidden events are never shown to the player. */
  revealed: boolean;
}

/** A walk-in buyer talking to the sales office about one unit. */
export interface BuyerTalk {
  unitId: Id;
  /** Display name (fictional). */
  name: string;
  /** Hidden highest price, current bid, patience and trait. */
  negotiator: Negotiator;
  /** The player's last asking price in this conversation. */
  lastAsk: bigint | null;
  /** The buyer's last answer in this conversation. */
  lastOutcome: OfferOutcome | null;
}

/** Sales office with a show flat at a project. */
export interface SalesOffice {
  openedAtMs: number;
  agents: number;
  /** Clock time between two walk-in buyers with the current agents and reputation. */
  leadIntervalMs: number;
  /** Walk-in buyers have been arriving since this time (see packages/economy office.ts). */
  leadsAnchorMs: number;
  /** Payroll accrues from this time... */
  payrollSinceMs: number;
  /** ...and this much of it is already paid. */
  payrollPaid: bigint;
  talk: BuyerTalk | null;
}

/** Asking price above (+) or below (−) market per unit type, in bp. */
export type Pricing = Record<UnitType, number>;

export interface Project {
  id: Id;
  plotId: Id;
  districtId: Id;
  mix: UnitMix;
  quality: Quality;
  subcontractor: SubcontractorTier;
  amenities: Amenity[];
  targetBuyer: TargetBuyer;
  saleMode: SaleMode;
  grossM2: number;
  /** Cost paid at the start (site events add to the spend when they happen). */
  cost: bigint;
  /** Planned work days, without delays. */
  durationDays: number;
  startedAtMs: number;
  /** Finish the plan promised at the start. */
  plannedFinishAtMs: number;
  /** Actual finish including every site event delay (hidden until the delays happen). */
  finishAtMs: number;
  /** Site events in time order; the unrevealed ones are hidden from the player. */
  siteEvents: ProjectSiteEvent[];
  status: 'under_construction' | 'completed';
  unitIds: Id[];
  buildingId: Id | null;
  /** Asking premium per unit type used when the project's units are listed. */
  pricing: Pricing;
  salesOffice: SalesOffice | null;
  /** Overtime pushes applied so far (see SPEED_UP in packages/economy). */
  speedUps: number;
  /**
   * Set by the last overtime push: work progress at that moment, and how much earlier the finish the
   * player expects moved in total. Null until the project is sped up.
   */
  pace: { atMs: number; progressBp: number; shiftMs: number } | null;
  /** General manager who started the project; null when the player started it. */
  managerId: Id | null;
}

export interface Building {
  id: Id;
  projectId: Id;
  plotId: Id;
  districtId: Id;
  completedAtMs: number;
  unitIds: Id[];
}

export interface Payment {
  atMs: number;
  amount: bigint;
  paid: boolean;
}

export interface Sale {
  kind: 'presale' | 'completion';
  /** 'broker': listed on the market; 'office': agreed with a walk-in buyer. */
  channel: 'broker' | 'office';
  listedAtMs: number;
  closesAtMs: number;
  /** Agreed (VAT-inclusive) price paid by the buyer. */
  price: bigint;
  vat: bigint;
  titleDeedFee: bigint;
  commission: bigint;
  /** True when a found defect was disclosed to the buyer (price already discounted). */
  disclosed: boolean;
  /** Buyer complaint about a hidden defect sold without disclosure; null if none will come. */
  complaint: Complaint | null;
  /** Cash the company receives: price − VAT − seller title deed fee − commission, split by time. */
  payments: Payment[];
}

export interface Complaint {
  atMs: number;
  /** Compensation the buyer claims. */
  amount: bigint;
  done: boolean;
}

/** A hidden defect rolled at the start of construction. */
export interface UnitDefect {
  /** Compensation a buyer would claim, as a share of the sale price. */
  compensationBp: number;
  /** Game days between handover and the complaint. */
  complaintDelayDays: number;
  /** True once the completion inspection found it (presold units are inspected too late). */
  found: boolean;
  resolution: 'none' | 'repaired' | 'disclosed';
}

export interface Lease {
  /** When the first tenant moves in (later than the letting while a tenant is searched for). */
  startMs: number;
  /** What the lease earns a month on average: the asked rent at its occupancy. */
  monthlyRent: bigint;
  /** Rent asked of a tenant. */
  askedRent: bigint;
  /** Asked rent against the market rent at the letting, bp. */
  premiumBp: number;
  /** Share of the time the unit is let at that rent, bp. */
  occupancyBp: number;
  /** Rent already moved to cash. */
  collected: bigint;
}

export interface Unit {
  id: Id;
  projectId: Id;
  districtId: Id;
  type: UnitType;
  netM2: number;
  quality: Quality;
  /** Buyer-fit price multiplier (bp) from the project's target buyer. */
  fitPriceBp: number;
  /** Buyer-fit demand multiplier (bp) from the project's target buyer. */
  fitDemandBp: number;
  built: boolean;
  defect: UnitDefect | null;
  /** 'landowner': handed to the former land owner under a floor-for-land deal. */
  status: 'unsold' | 'listed' | 'sold' | 'rented' | 'landowner';
  sale: Sale | null;
  lease: Lease | null;
}

export type InboxKind =
  | 'welcome'
  | 'plot_bought'
  | 'survey_done'
  | 'construction_started'
  | 'site_event'
  | 'construction_done'
  | 'defects_found'
  | 'unit_sold'
  | 'complaint'
  | 'rent_collected'
  | 'reputation'
  | 'office_closed'
  | 'loan_taken'
  | 'loan_repaid'
  | 'loan_late'
  | 'manager_report'
  | 'manager_level'
  | 'rival_bought'
  | 'contract_won'
  | 'contract_done'
  | 'contract_late'
  | 'order_delayed'
  | 'card_earned'
  | 'set_done'
  | 'achievement'
  | 'state_offer'
  | 'dividend'
  | 'tier_opened'
  | 'facility_started'
  | 'facility_opened'
  | 'purchase'
  | 'boost_ended'
  | 'province_opened'
  | 'country_opened'
  | 'money_sent'
  | 'money_received'
  | 'ad_reward'
  | 'protest_started'
  | 'protest_settled'
  | 'protest_court'
  | 'protest_cheated'
  | 'court_verdict'
  | 'inspection_clean'
  | 'cheat_caught'
  | 'facility_unsealed'
  | 'ban_appeal'
  | 'ban_compensation'
  | 'improvement_started'
  | 'improvement_done'
  | 'district_level'
  | 'task_done'
  | 'season_tier'
  | 'season_pass'
  | 'research_done'
  | 'holding_founded'
  | 'crisis'
  | 'quake'
  | 'insurance_paid'
  | 'auction_open'
  | 'auction_won'
  | 'auction_lost'
  | 'rival_bankrupt'
  | 'rival_refounded'
  | 'poach_offer'
  | 'manager_kept'
  | 'manager_poached'
  | 'waste_opened'
  | 'waste_built'
  | 'waste_ended'
  | 'waste_fine'
  | 'waste_complaint'
  | 'gift'
  | 'support'
  | 'renamed';

export interface InboxMessage {
  id: Id;
  atMs: number;
  kind: InboxKind;
  /** Entity the message is about (plot, project, unit), if any. */
  refId: Id | null;
  /** Detail of the message, e.g. the site event kind or the number of defects found. */
  detail?: string;
  amount: bigint | null;
  read: boolean;
}

/** A bullet bank loan: principal and simple interest are due at maturity or on early repayment. */
export interface Loan {
  id: Id;
  principal: bigint;
  /** Annual interest rate fixed when the loan was taken. */
  rateBp: number;
  takenAtMs: number;
  termMonths: number;
  dueAtMs: number;
}

export interface CreditHistory {
  repaidLoans: number;
  latePayments: number;
}

export interface Milestone {
  atMs: number;
  /** True once the player closed the card. */
  seen: boolean;
}

/** A hired manager. Salary accrues per whole game day like the sales agents' payroll. */
export interface Manager {
  id: Id;
  /** Display name (fictional). */
  name: string;
  role: ManagerRole;
  trait: ManagerTrait;
  level: number;
  /** Experience: projects started (general manager) or finished (site chief). */
  xp: number;
  monthlySalary: bigint;
  hiredAtMs: number;
  /** District the manager works in; null while unassigned. */
  districtId: Id | null;
  payrollSinceMs: number;
  payrollPaid: bigint;
  /**
   * A general manager with idle plots who could not start a project: 'cash' waits until the
   * company has `waitCash`, 'no_profit' waits for the player's next action.
   */
  waiting: 'cash' | 'no_profit' | null;
  waitCash: bigint | null;
}

/** A job candidate from the recruiter. */
export interface ManagerCandidate {
  id: Id;
  name: string;
  role: ManagerRole;
  trait: ManagerTrait;
  level: number;
  /** Monthly salary the candidate asks for. */
  monthlySalary: bigint;
}

/** What the player lets managers do in one district. */
export interface DistrictPolicy {
  /** Quality levels a general manager may build. */
  qualities: Quality[];
  /** Subcontractor tiers a general manager may hire. */
  subcontractors: SubcontractorTier[];
  /** Sale modes a general manager may choose. */
  saleModes: SaleMode[];
  /** General manager may start projects on idle plots. */
  autoBuild: boolean;
  /** Site chief may pay overtime to speed up a delayed site. */
  speedUp: boolean;
  /** Site chief may list a unit with a found defect at a disclosed discount instead of repairing. */
  disclose: boolean;
  /** Managers never spend if cash would fall below this. */
  cashReserve: bigint;
}

export type DecisionKind = 'start_project' | 'speed_up' | 'repair' | 'disclose';

/** One decision a manager took, kept in the company's decision log. */
export interface ManagerDecision {
  atMs: number;
  managerId: Id;
  districtId: Id;
  kind: DecisionKind;
  /** Project or unit the decision is about. */
  refId: Id;
  /** Cash spent (0 for a disclosed listing). */
  amount: bigint;
  /** Company cash right after the decision. */
  cashAfter: bigint;
  /** Choices of a started project; null for other decisions. */
  design: { quality: Quality; subcontractor: SubcontractorTier; saleMode: SaleMode } | null;
}

export interface GameState {
  schemaVersion: number;
  seed: number;
  rngState: number;
  msPerGameDay: number;
  /** Game clock in milliseconds since the game started. */
  nowMs: number;
  nextId: number;
  company: Company;
  cash: bigint;
  reputationBp: number;
  /** The province the company started in and every province it has opened. */
  provinces: Provinces;
  /** Districts of the opened provinces. */
  districts: Record<Id, District>;
  plots: Record<Id, Plot>;
  projects: Record<Id, Project>;
  buildings: Record<Id, Building>;
  units: Record<Id, Unit>;
  inbox: InboxMessage[];
  /** Open bank loans. */
  loans: Loan[];
  credit: CreditHistory;
  milestones: Record<MilestoneKind, Milestone | null>;
  managers: Record<Id, Manager>;
  /** Candidates of the last recruiter search. */
  candidates: ManagerCandidate[];
  /** Manager policy per district. */
  policies: Record<Id, DistrictPolicy>;
  /** Most recent manager decisions, oldest first (capped, see MANAGERS.logLimit). */
  decisions: ManagerDecision[];
  /**
   * Shared-market prices (kuruş per lot) as the server last quoted them. They price construction
   * materials, holdings and the dollar rate of the net worth.
   */
  market: MarketPrices;
  /** Lots the company holds of each market asset. */
  holdings: Record<MarketAsset, Holding>;
  /** Stock prices (kuruş per share) as the server last quoted them. */
  stocks: StockPrices;
  /** Shares the company holds of each listed company. */
  shares: Record<StockSymbol, Holding>;
  /** Public tender contracts won. */
  contracts: Record<Id, Contract>;
  /** Highest investment tier opened (1-5; tier 1 is open from the start). */
  investmentTier: number;
  /** Big investments (park, school, hospital ...) built or being built. */
  facilities: Record<Id, Facility>;
  /** Offences, fines and the ban on state work and heavy industry after cheating was found. */
  sanctions: Sanctions;
  /** Gold, paid boosts and rewarded-ad counters (granted by the server only). */
  premium: Premium;
  /** The company's books (every cash flow by month, project and plot). */
  ledger: Ledger;
  /** Set in a weekly challenge game: the week and when the challenge ends. */
  challenge: Challenge | null;
  /** The country the company works in: 'tr' for the main game, else a branch abroad. */
  country: CountryId;
  /** Main game only: the branches abroad, by country (see countries.ts). */
  abroad: Partial<Record<AbroadCountry, Branch>>;
  /**
   * Real time (ms since 1970) minus the game clock: the server sets it on every request, so the
   * Turkey calendar (tasks, seasons, weekend events) can be read from the game clock.
   */
  realOffsetMs: number;
  /** Counters that tasks track; they only ever grow. */
  stats: Record<StatKind, number>;
  /** Today's, this week's and this weekend's tasks. */
  tasks: Tasks;
  season: SeasonState;
  /** Looks the company owns and wears. */
  cosmetics: Cosmetics;
  /** The Ar-Ge tree: levels done and the research running (kept through a holding reset). */
  research: Research;
  /** The company's property cycle, crises to come and those that struck (see hazards.ts). */
  hazards: Hazards;
  /** Earthquake (DASK) and site (all-risk) policies, and quake damage not yet repaired. */
  insurance: Insurance;
  /** Rival construction companies in the company's market, and their attempts to hire away staff. */
  rivalry: Rivalry;
  /** What the state thinks of the company: trust record and its direct offer (see stateWork.ts). */
  stateWork: StateWork;
  /** Private clients' orders (see desk.ts). */
  desk: Desk;
  /** Landmark cards, luxury goods and claimed sets (see collections.ts). */
  collections: Collections;
  /** Tiers claimed (0 to 3) of each achievement. */
  achievements: Record<AchievementId, number>;
  /** Holding stars earned by starting the company over (see foundHolding). */
  holding: HoldingState;
  /** The waste business (see waste.ts); the main game only. */
  waste: Waste;
}

/** The waste business: opened once and for good, with at most one recycling centre. */
export interface Waste {
  openedAtMs: number | null;
  centre: WasteCentre | null;
}

/** A municipality's collection contract. */
export interface WasteContract {
  districtId: Id;
  /** Tonnes a day the company collects there. */
  tonnes: number;
  term: WasteTerm;
  feePerDay: bigint;
  /** The first game day it no longer runs. */
  endsDay: number;
}

/** The recycling centre and its yard. Days are whole game days since the game started. */
export interface WasteCentre {
  districtId: Id;
  /** 0 while the first level is being built, then 1 to 5. */
  level: number;
  filter: number;
  yard: number;
  /** What the centre cost so far. */
  value: bigint;
  /** The level being built, and the day it is done. */
  building: { level: number; doneDay: number } | null;
  upkeep: boolean;
  conditionBp: number;
  /** Everything before this day is settled. */
  settledDay: number;
  contracts: WasteContract[];
  /** Kilograms in the yard. */
  stock: WasteStock;
  /** Sell a material on its own from this share (bp) of its average price; null: never. */
  targets: Record<WasteMaterial, number | null>;
  /** Own generator: inspections never shift the game's other rolls. */
  rngState: number;
  /** Null until the centre has opened. */
  nextInspectionDay: number | null;
  lastFinding: WasteFinding | null;
}

/** What the main game knows of a branch abroad: its own game keeps the rest. */
export interface Branch {
  openedAtMs: number;
  /** Net worth of the branch in lira, at the rate when it was last seen. */
  worth: bigint;
  /** Average daily operating profit of the branch in lira, as last seen. */
  dailyProfit: bigint;
}

/** What the company collected and the lifetime record behind it (kept through a holding reset). */
export interface Collections {
  /** Projects, contracts and facilities finished in each region: they earn its landmark cards. */
  builds: Record<Region, number>;
  /** Contracts and private jobs delivered on time. */
  delivered: number;
  luxuries: LuxuryId[];
  /** Finished sets whose reward was claimed, in the order claimed. */
  sets: SetId[];
}

/** The research running: one level of one branch, paid when it started. */
export interface ActiveResearch {
  id: ResearchId;
  level: number;
  startedAtMs: number;
  finishAtMs: number;
  cost: bigint;
}

export interface Research {
  levels: ResearchLevels;
  active: ActiveResearch | null;
}

export interface HoldingState {
  stars: number;
  /** When the last star was earned, or null before the first. */
  foundedAtMs: number | null;
}

export type TaskPeriod = 'daily' | 'weekly' | 'event';

export interface Task {
  stat: StatKind;
  target: number;
  xp: number;
  /** The counter when the task was given: progress is the counter minus this. */
  base: number;
  claimed: boolean;
}

export interface Tasks {
  /** Calendar day of the daily tasks (−1: none given, e.g. while away). */
  day: number;
  daily: Task[];
  /** Calendar week of the weekly tasks (−1: none). */
  week: number;
  weekly: Task[];
  /** Week of the weekend event the event task belongs to (−1: none). */
  eventWeek: number;
  eventKind: EventKind | null;
  event: Task[];
}

export interface SeasonState {
  /** Season index (see seasonAt). */
  index: number;
  xp: number;
  /** Highest tier paid on each track. */
  freeTier: number;
  premiumTier: number;
  /** The Sezon Kartı was bought for this season. */
  pass: boolean;
}

export interface Cosmetics {
  owned: CosmeticId[];
  frame: CosmeticId | null;
  title: CosmeticId | null;
}

/** A running paid boost: from `sinceMs` until `untilMs` (null = permanent). */
export interface Boost {
  sinceMs: number;
  untilMs: number | null;
}

/** Rewarded ads watched in the current Turkey day and week. */
export interface AdCounters {
  /** Turkey day number of `cash` (see adDay). */
  day: number;
  /** Cash ads watched that day. */
  cash: number;
  /** Turkey week number of `patron` (see adWeek). */
  week: number;
  /** Patron ads watched that week (cash ads do not count). */
  patron: number;
  /** Whether that week's free Patron was already given. */
  patronGiven: boolean;
}

export interface Premium {
  /** Gold: bought in the store or earned (milestones), spent on speed-ups. */
  gold: number;
  boosts: Record<BoostKind, Boost | null>;
  /** Rent and facility income earned while Patron ran, in all (the base of its bonus). */
  patronBase: bigint;
  /** Patron bonus already paid on that base. */
  patronPaid: bigint;
  ads: AdCounters;
  /** The one-time starter pack was bought. */
  starterBought: boolean;
}

/** A public tender won: the company builds for `cost` and is paid `bid` on completion. */
export interface Contract {
  id: Id;
  tenderId: string;
  kind: ContractKind;
  districtId: Id;
  m2: number;
  /** The company's share of a consortium's work (10,000 for a contract of its own). */
  shareBp: number;
  bid: bigint;
  cost: bigint;
  startedAtMs: number;
  finishAtMs: number;
  /** When the work is due: later delivery is late (a quake can push finishAtMs past it). */
  dueAtMs: number;
  /** The private client who ordered it (see desk.ts); null for public work. */
  client: string | null;
  /** A setback still to come (hidden from the player): the work then takes `days` longer. */
  setback: { atMs: number; days: number } | null;
  status: 'running' | 'completed';
}

/** A private client's order at the contract desk, open until `expiresAtMs`. */
export interface OrderOffer {
  id: string;
  kind: OrderKind;
  client: string;
  districtId: Id;
  m2: number;
  durationDays: number;
  price: bigint;
  atMs: number;
  expiresAtMs: number;
}

/** The contract desk: orders waiting for an answer and when the next one comes. */
export interface Desk {
  /** Own generator: orders never shift the game's other rolls. */
  rngState: number;
  offers: OrderOffer[];
  /** Orders brought so far (numbers their ids). */
  made: number;
  nextOrderAtMs: number;
}

/** Big work the state offers a trusted company directly, open until `expiresAtMs`. */
export interface StateOffer {
  id: string;
  kind: ContractKind;
  districtId: Id;
  m2: number;
  durationDays: number;
  cost: bigint;
  price: bigint;
  marginBp: number;
  atMs: number;
  expiresAtMs: number;
}

/** How the state sees the company's record, and the offer it has open. */
export interface StateWork {
  /** Own generator: offers never shift the game's other rolls. */
  rngState: number;
  /** Public contracts delivered on time, and late. */
  onTime: number;
  late: number;
  offer: StateOffer | null;
  /** Offers made so far (numbers the offer ids). */
  offers: number;
  /** When the state next looks at the company. */
  nextOfferAtMs: number;
}

/**
 * A big investment the company owns and runs. It earns `monthlyIncome` from `opensAtMs` on, as a
 * rate settled with rent (see accounts.ts), while it is open.
 */
export interface Facility {
  id: Id;
  kind: InvestmentKind;
  /** The district it stands in. */
  districtId: Id;
  /** Which facility of its kind this was for the company (0 for the first): sets its income. */
  ordinal: number;
  /** What it cost to build (paid when construction started). */
  cost: bigint;
  monthlyIncome: bigint;
  startedAtMs: number;
  /**
   * When it opens (building) or when its income started (open, sealed). A halt or a seal moves it
   * later by its length, so the income of the days it stood still is never earned.
   */
  opensAtMs: number;
  /** sealed: closed by the state after a cheat was found, until `sealedUntilMs`. */
  status: 'building' | 'open' | 'sealed';
  /** Income moved to cash so far. */
  collected: bigint;
  /** Set while a protest halts the construction: the instant it stopped. */
  haltedAtMs: number | null;
  /** Set while the state keeps the facility sealed: when the seal lifts. */
  sealedUntilMs: number | null;
  /** The protest against the site, if one was rolled when construction started. */
  protest: Protest | null;
}

/**
 * Protest against an energy or heavy-industry site, rolled when construction starts.
 * pending: it starts at `atMs`; open: the company must answer by `dueAtMs`, or the case goes to
 * court on its own; court: the verdict comes at `dueAtMs`; inspection: cheated, the state's
 * inspection comes at `dueAtMs`; closed: over, see `outcome`.
 */
export interface Protest {
  atMs: number;
  /** Villagers (a sparse district) or neighbourhood residents. */
  villagers: boolean;
  stage: 'pending' | 'open' | 'court' | 'inspection' | 'closed';
  dueAtMs: number;
  /** What the protesters ask to settle (a lost court case costs 1.5 times this). */
  settlement: bigint;
  answer: ProtestAnswer | null;
  outcome: 'settled' | 'won' | 'lost' | 'clean' | 'caught' | null;
}

/** settle: pay the people; legal: go to court; cheat: a forged impact report. */
export type ProtestAnswer = 'settle' | 'legal' | 'cheat';

/** The company's record with the state. Banned while `nowMs < banUntilMs`. */
export interface Sanctions {
  /** Times cheating was found. */
  offences: number;
  banUntilMs: number;
  /** The last fine: appeal and compensation programme are priced on it. */
  lastFine: bigint;
  /** Whether the current ban was already appealed, or shortened by a compensation programme. */
  appealUsed: boolean;
  compensationUsed: boolean;
}

/** A weekly challenge game: same scenario and cash for everyone, scored at `endsAtMs`. */
export interface Challenge {
  /** ISO week, e.g. "2026-W51". */
  week: string;
  endsAtMs: number;
}

/** A market position: lots held and what they cost in total (for the profit shown). */
export interface Holding {
  quantity: bigint;
  cost: bigint;
}

/** A crisis that lasts a while (materials or interest rates). */
export interface ActiveCrisis {
  kind: TimedCrisisKind;
  startMs: number;
  untilMs: number;
  /** Extra construction and big-investment cost (materials). */
  costBp: number;
  /** Extra interest on new loans (rates). */
  loanRateBp: number;
  /** Fewer buyers and tenants (rates). */
  demandCutBp: number;
}

/** An earthquake that struck the company. */
export interface QuakeRecord {
  atMs: number;
  provinceId: string;
  /** Magnitude × 10. */
  magnitude: number;
  /** Buildings and sites damaged. */
  damaged: number;
  /** Value lost (repairs owed or paid, and site losses). */
  loss: bigint;
  /** What insurance paid. */
  paid: bigint;
}

export interface Hazards {
  /** Own generator: crises never shift the game's other rolls. */
  rngState: number;
  cycle: PropertyCycle;
  /** When the next crisis strikes (no warning is given to the player). */
  nextCrisisAtMs: number;
  /** Crises that last, newest last (ended ones are dropped when the next crisis strikes). */
  active: ActiveCrisis[];
  /** The latest earthquakes, newest last (see HAZARDS_QUAKES_KEPT). */
  quakes: QuakeRecord[];
}

/**
 * Quake damage on a building, not yet repaired: its company-held units cannot be sold or let until
 * it is. The repair cost is the value its company-held units lost.
 */
export interface BuildingDamage {
  level: Exclude<QuakeDamage, 'none'>;
  repairCost: bigint;
  atMs: number;
}

/** A year of DASK on a building's company-held units. */
export interface DaskPolicy {
  startMs: number;
  untilMs: number;
  premium: bigint;
  /** Value insured when bought; one earthquake pays at most this. */
  insuredValue: bigint;
}

/** Şantiye all-risk on a project under construction, from when it was bought to completion. */
export interface SitePolicy {
  startMs: number;
  premium: bigint;
  /** What it has paid so far. */
  paid: bigint;
}

export interface Insurance {
  dask: Record<Id, DaskPolicy>;
  site: Record<Id, SitePolicy>;
  /** By building. */
  damage: Record<Id, BuildingDamage>;
}

/**
 * An open auction on a market plot. A rival bids the opening price when it starts and answers each
 * player bid up to its highest bid; the leading bid when it ends buys the plot.
 */
export interface PlotAuction {
  /** 'rival': a rival wants the plot; 'liquidation': a bankrupt company's plot is sold off. */
  kind: 'rival' | 'liquidation';
  /** Price the auction opened at (the lowest first bid). */
  opening: bigint;
  /** The rival bidding, if any. */
  rivalId: string | null;
  /** The most that rival bids (never shown to the player). */
  rivalMax: bigint;
  /** The rival's leading bid, null if it has not bid. */
  rivalBid: bigint | null;
  /** The player's latest bid, null if none. */
  playerBid: bigint | null;
  endsAtMs: number;
}

/** A plot a rival's construction company bought and builds on, until it sells the building. */
export interface ArmHolding {
  plotId: Id;
  /** What it paid for the plot. */
  price: bigint;
  /** What the project costs it (land plus building). */
  cost: bigint;
  /** The part of the cost it borrowed. */
  debtPart: bigint;
  sellAtMs: number;
}

/** A rival holding's construction company in the company's market. */
export interface RivalArm {
  rivalId: string;
  status: 'active' | 'bankrupt';
  cash: bigint;
  debt: bigint;
  /** Interest is paid up to here. */
  sinceMs: number;
  holdings: ArmHolding[];
  /** Grudge against the company at `grudgeAtMs` (it fades by the day). */
  grudgeBp: number;
  grudgeAtMs: number;
  /** When a bankrupt company is founded again; null while active. */
  refoundAtMs: number | null;
  /** Times it went bankrupt. */
  bankruptcies: number;
}

/** A rival's offer to one of the company's managers. */
export interface PoachOffer {
  managerId: Id;
  rivalId: string;
  /** Salary offered (the raise over the current salary). */
  salary: bigint;
  raiseBp: number;
  atMs: number;
  /** The manager leaves at this time unless the company matches the offer. */
  expiresAtMs: number;
}

export interface Rivalry {
  /** Own generator: rival moves never shift the game's other rolls. */
  rngState: number;
  arms: Record<string, RivalArm>;
  poach: PoachOffer | null;
  nextPoachAtMs: number;
}
