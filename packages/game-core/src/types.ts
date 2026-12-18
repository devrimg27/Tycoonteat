/**
 * Serialisable game state. Money fields are bigint kuruş; times are integer game-clock
 * milliseconds since the game started (real milliseconds, see msPerGameDay).
 */
import type {
  Amenity,
  DistrictDemand,
  Negotiator,
  OfferOutcome,
  TitleStatus,
  PlotSpec,
  Quality,
  SoilType,
  SurveyKind,
  UnitType,
} from '@tycoon/economy';
import type { SUBCONTRACTOR_TIERS } from '@tycoon/economy';

export type Id = string;
export type SubcontractorTier = (typeof SUBCONTRACTOR_TIERS)[number];

export interface Company {
  name: string;
}

export interface District {
  id: Id;
  name: string;
  landBasePricePerM2: bigint;
  demand: DistrictDemand;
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
  owner: 'market' | 'player';
  purchasedAtMs: number | null;
  purchasePrice: bigint | null;
  /** Latest survey on this plot. */
  survey: Survey | null;
  projectId: Id | null;
}

export type UnitMix = Record<UnitType, number>;

export interface Project {
  id: Id;
  plotId: Id;
  districtId: Id;
  mix: UnitMix;
  quality: Quality;
  subcontractor: SubcontractorTier;
  amenities: Amenity[];
  grossM2: number;
  cost: bigint;
  durationDays: number;
  startedAtMs: number;
  finishAtMs: number;
  status: 'under_construction' | 'completed';
  unitIds: Id[];
  buildingId: Id | null;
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
  listedAtMs: number;
  closesAtMs: number;
  /** Agreed (VAT-inclusive) price paid by the buyer. */
  price: bigint;
  vat: bigint;
  titleDeedFee: bigint;
  commission: bigint;
  /** Cash the company receives: price − VAT − seller title deed fee − commission, split by time. */
  payments: Payment[];
}

export interface Lease {
  startMs: number;
  monthlyRent: bigint;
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
  built: boolean;
  /** 'landowner': handed to the former land owner under a floor-for-land deal. */
  status: 'unsold' | 'listed' | 'sold' | 'rented' | 'landowner';
  sale: Sale | null;
  lease: Lease | null;
}

export type InboxKind =
  'welcome' | 'plot_bought' | 'survey_done' | 'construction_done' | 'unit_sold' | 'rent_collected';

export interface InboxMessage {
  id: Id;
  atMs: number;
  kind: InboxKind;
  /** Entity the message is about (plot, project, unit), if any. */
  refId: Id | null;
  amount: bigint | null;
  read: boolean;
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
  districts: Record<Id, District>;
  plots: Record<Id, Plot>;
  projects: Record<Id, Project>;
  buildings: Record<Id, Building>;
  units: Record<Id, Unit>;
  inbox: InboxMessage[];
}
