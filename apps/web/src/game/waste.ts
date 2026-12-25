/** What the Atık işi tab shows: the centre's day, its yard by material and the municipalities. */
import {
  BP_ONE,
  WASTE,
  WASTE_MATERIALS,
  sortedWaste,
  wasteCapacity,
  wasteContractFee,
  wasteRoom,
  wasteTargetPrice,
  type WasteMaterial,
  type WasteTerm,
} from '@tycoon/economy';
import {
  centreSmell,
  dayNumber,
  wasteCostPerDay,
  wasteDensity,
  wasteFeesPerDay,
  wasteIntake,
  wasteOffers,
  wastePriceOn,
  type GameState,
  type WasteCentre,
  type WasteOffer,
} from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import { formatCount } from './format';

export type Crowd = 'low' | 'mid' | 'high';

/** How crowded a place is, as far as the smell of a centre goes. */
export function crowdOf(density: number): Crowd {
  const [, mid, high] = WASTE.smell.byDensity;
  return density >= high.from ? 'high' : density >= mid.from ? 'mid' : 'low';
}

/** Places for a centre, the least crowded first. */
export function centrePlaces(state: GameState): { id: string; name: string; density: number }[] {
  return Object.values(state.districts)
    .map((d) => ({ id: d.id, name: d.name, density: wasteDensity(d.id) }))
    .sort((a, b) => a.density - b.density || a.id.localeCompare(b.id));
}

/** Kilograms as tonnes ("0", "0,4 t", "1.250 t"). */
export function tonnesText(kg: number): string {
  if (kg === 0) return '0';
  if (kg < 10_000) {
    return `${(Math.max(kg, 100) / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} t`;
  }
  return `${formatCount(Math.floor(kg / 1_000))} t`;
}

export interface CentreView {
  intake: number;
  capacity: number;
  loadBp: number;
  smellBp: number;
  smelly: boolean;
  fees: bigint;
  costs: bigint;
  /** What a day's sorted materials are worth at average prices. */
  materials: bigint;
}

export function centreView(centre: WasteCentre): CentreView {
  const intake = wasteIntake(centre);
  const capacity = wasteCapacity(centre.level);
  const smellBp = centreSmell(centre, wasteDensity(centre.districtId));
  const sorted = sortedWaste(intake);
  return {
    intake,
    capacity,
    loadBp: Math.round((intake * BP_ONE) / capacity),
    smellBp,
    smelly: smellBp > WASTE.inspection.complaintAboveBp,
    fees: wasteFeesPerDay(centre),
    costs: wasteCostPerDay(centre),
    materials: WASTE_MATERIALS.reduce((sum, m) => sum + BigInt(sorted[m]) * WASTE.basePrice[m], 0n),
  };
}

export interface YardRow {
  material: WasteMaterial;
  name: string;
  stock: number;
  fillBp: number;
  /** Kuruş per tonne today, and against the average price. */
  pricePerTonne: bigint;
  ofAverageBp: number;
  worth: bigint;
  /** The last 120 game days of the price, one per price step. */
  history: bigint[];
  targetBp: number | null;
}

const HISTORY_STEPS = 12;

export function yardRows(state: GameState, centre: WasteCentre): YardRow[] {
  const today = dayNumber(state.nowMs, state.msPerGameDay);
  const room = wasteRoom(centre.level, centre.yard);
  return WASTE_MATERIALS.map((material) => {
    const price = wastePriceOn(state.seed, material, today);
    const stock = centre.stock[material];
    const history: bigint[] = [];
    for (let i = HISTORY_STEPS - 1; i >= 0; i--) {
      const day = today - i * WASTE.prices.stepDays;
      if (day >= 0) history.push(wastePriceOn(state.seed, material, day));
    }
    return {
      material,
      name: tr.waste.materials[material],
      stock,
      fillBp: Math.min(BP_ONE, Math.round((stock * BP_ONE) / room[material])),
      pricePerTonne: price * 1_000n,
      ofAverageBp: Number((price * BigInt(BP_ONE)) / WASTE.basePrice[material]),
      worth: BigInt(stock) * price,
      history,
      targetBp: centre.targets[material],
    };
  });
}

/** Targets the player may pick, and the price per tonne each stands for. */
export function targetChoices(material: WasteMaterial): { bp: number; pricePerTonne: bigint }[] {
  const { minBp, maxBp, stepBp } = WASTE.target;
  const out = [];
  // Every second step keeps the list short.
  for (let bp: number = minBp; bp <= maxBp; bp += 2 * stepBp) {
    out.push({ bp, pricePerTonne: wasteTargetPrice(material, bp) * 1_000n });
  }
  return out;
}

export interface TownChoice extends WasteOffer {
  name: string;
}

/** Municipalities without a contract, those with the most waste first. */
export function townChoices(state: GameState): TownChoice[] {
  return wasteOffers(state)
    .filter((o) => !o.signed)
    .map((o) => ({ ...o, name: state.districts[o.districtId]?.name ?? o.districtId }));
}

/** What a contract for these tonnes pays a day. */
export function feeFor(tonnes: number, term: WasteTerm): bigint {
  return tonnes === 0 ? 0n : wasteContractFee(tonnes, term);
}
