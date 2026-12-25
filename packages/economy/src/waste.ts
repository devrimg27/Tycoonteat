/**
 * The waste business: prices of sorted materials over a repeating price year, what the yard sells
 * and holds over any number of days, and the centre's costs, contracts, condition and smell. Pure
 * formulas; game-core keeps the state.
 *
 * Offline time costs the same for a day or a year: the yard is worked out price step by price step
 * for at most a few price years, then whole years are multiplied.
 */
import { BP_ONE, DAYS_PER_MONTH, KURUS_PER_TL } from './economy.config';
import { applyBp, maxMoney, type Kurus } from './money';
import { createRng, randomInt, type Rng } from './rng';
import { assertInt, assertIntInRange } from './validate';
import { WASTE, WASTE_FINDINGS, WASTE_MATERIALS, WASTE_TERMS } from './waste.config';

export type WasteMaterial = (typeof WASTE_MATERIALS)[number];
export type WasteTerm = (typeof WASTE_TERMS)[number];
export type WasteFinding = (typeof WASTE_FINDINGS)[number];

/** Kilograms of each material. */
export type WasteStock = Record<WasteMaterial, number>;

/** A material's price in each step of the price year, kuruş per kg. */
export type WastePriceYear = readonly bigint[];

export function isWasteMaterial(value: unknown): value is WasteMaterial {
  return (WASTE_MATERIALS as readonly unknown[]).includes(value);
}

export function isWasteTerm(value: unknown): value is WasteTerm {
  return (WASTE_TERMS as readonly unknown[]).includes(value);
}

/** One value for every material. */
export function perMaterial<T>(make: (material: WasteMaterial) => T): Record<WasteMaterial, T> {
  return Object.fromEntries(WASTE_MATERIALS.map((m) => [m, make(m)])) as Record<WasteMaterial, T>;
}

/** Days in a price year. */
export const WASTE_YEAR_DAYS = WASTE.prices.stepDays * WASTE.prices.steps;

/** Mixed into the game seed for the price years. */
const PRICE_SALT = 0x3a91_c07b;

/** Price levels (bp of the average) of a material's price year in a game with this seed. */
export function wastePriceLevels(seed: number, material: WasteMaterial): number[] {
  const { steps, nodes, minBp, maxBp } = WASTE.prices;
  const index = WASTE_MATERIALS.indexOf(material);
  const rng = createRng((seed ^ Math.imul(PRICE_SALT, index + 1)) >>> 0);
  const turns = Array.from({ length: nodes }, () => minBp + randomInt(rng, maxBp - minBp + 1));
  const span = steps / nodes;
  return Array.from({ length: steps }, (_, step) => {
    const at = Math.floor(step / span);
    const from = turns[at] as number;
    const to = turns[(at + 1) % nodes] as number;
    return Math.floor(from + ((to - from) * (step % span)) / span);
  });
}

/** Prices (kuruş per kg) of a material's price year. */
export function wastePriceYear(seed: number, material: WasteMaterial): bigint[] {
  return wastePriceLevels(seed, material).map((bp) => applyBp(WASTE.basePrice[material], bp));
}

/** The step of the price year that game day `day` falls in. */
export function wastePriceStep(day: number): number {
  assertInt(day, 'day');
  return Math.floor(day / WASTE.prices.stepDays) % WASTE.prices.steps;
}

/** The least price (kuruş per kg) a target of `targetBp` of the average sells at. */
export function wasteTargetPrice(material: WasteMaterial, targetBp: number): bigint {
  return applyBp(WASTE.basePrice[material], targetBp);
}

/** Whether `value` is a target the yard can be given. */
export function isWasteTarget(value: unknown): value is number {
  const { minBp, maxBp, stepBp } = WASTE.target;
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= minBp &&
    (value as number) <= maxBp &&
    (value as number) % stepBp === 0
  );
}

/** Price (kuruş per kg) for material a full yard has no room for. */
export function wasteOverflowPrice(price: bigint): bigint {
  return (price * BigInt(WASTE.overflowBp)) / BigInt(BP_ONE);
}

/** One material's place in the yard. */
export interface WasteBin {
  /** Kilograms stored. */
  stock: number;
  /** Kilograms that come in a day. */
  perDay: number;
  /** Kilograms it holds. */
  room: number;
  /** Everything is sold on days with at least this price; null: only what has no room. */
  sellFrom: bigint | null;
  prices: WastePriceYear;
}

export interface WasteRun {
  stock: number;
  revenue: Kurus;
}

/** `days` days within one price step. */
function runStep(bin: WasteBin, stock: number, day: number, days: number): WasteRun {
  const price = bin.prices[wastePriceStep(day)] as bigint;
  const total = stock + bin.perDay * days;
  if (bin.sellFrom !== null && price >= bin.sellFrom) {
    return { stock: 0, revenue: BigInt(total) * price };
  }
  const over = Math.max(0, total - bin.room);
  return { stock: total - over, revenue: BigInt(over) * wasteOverflowPrice(price) };
}

/** Steps from `day` to `to`, one price step at a time. */
function runSteps(bin: WasteBin, stock: number, day: number, to: number): WasteRun {
  const { stepDays } = WASTE.prices;
  let at = day;
  let run: WasteRun = { stock, revenue: 0n };
  while (at < to) {
    const end = Math.min(to, (Math.floor(at / stepDays) + 1) * stepDays);
    const next = runStep(bin, run.stock, at, end - at);
    run = { stock: next.stock, revenue: run.revenue + next.revenue };
    at = end;
  }
  return run;
}

/**
 * What a bin sells from game day `from` up to `to` (exclusive) and what it holds then. Each day the
 * day's material comes in first; then everything is sold if the price is right, else what does not
 * fit goes at the overflow price. Any split of the days gives exactly the same result.
 */
export function runWasteBin(bin: WasteBin, from: number, to: number): WasteRun {
  assertInt(from, 'from');
  assertInt(to, 'to', from);
  const { sellFrom, prices, perDay, room } = bin;
  let day = from;
  let run: WasteRun = { stock: bin.stock, revenue: 0n };
  if ((sellFrom === null || prices.every((p) => p < sellFrom)) && bin.stock <= room) {
    // Nothing sells until the bin is full: go straight to that day.
    const free = perDay === 0 ? to - from : Math.floor((room - bin.stock) / perDay);
    const days = Math.min(to - from, free);
    day += days;
    run = { stock: bin.stock + perDay * days, revenue: 0n };
  }
  // After one price year the bin ends every year as it began it, so whole years repeat.
  const first = Math.min(to, day + WASTE_YEAR_DAYS);
  const start = runSteps(bin, run.stock, day, first);
  const years = Math.floor((to - first) / WASTE_YEAR_DAYS);
  let revenue = run.revenue + start.revenue;
  let stock = start.stock;
  let at = first;
  if (years > 0) {
    const year = runSteps(bin, stock, at, at + WASTE_YEAR_DAYS);
    revenue += year.revenue * BigInt(years);
    stock = year.stock;
    at += years * WASTE_YEAR_DAYS;
  }
  const rest = runSteps(bin, stock, at, to);
  return { stock: rest.stock, revenue: revenue + rest.revenue };
}

/** In-game price of opening the waste business (whole thousands of lira). */
export function wasteUnlockPrice(dailyProfit: Kurus): Kurus {
  const byProfit = dailyProfit > 0n ? dailyProfit * BigInt(WASTE.unlock.days) : 0n;
  const step = 100_000n;
  return ((maxMoney(WASTE.unlock.floor, byProfit) + step - 1n) / step) * step;
}

/** The highest level of the centre. */
export const WASTE_MAX_LEVEL = WASTE.levels.length;

/** Tonnes a day a centre of this level (1 to 5) sorts. */
export function wasteCapacity(level: number): number {
  assertIntInRange(level, 'level', 1, WASTE_MAX_LEVEL);
  return (WASTE.levels[level - 1] as { tonnesPerDay: number }).tonnesPerDay;
}

/** What reaching this level costs at a construction cost index. */
export function wasteLevelCost(level: number, costIndexBp: number): Kurus {
  assertIntInRange(level, 'level', 1, WASTE_MAX_LEVEL);
  return applyBp((WASTE.levels[level - 1] as { cost: bigint }).cost, costIndexBp);
}

/** Cost of the next filter, for a centre that cost `value`. */
export function wasteFilterCost(value: Kurus): Kurus {
  return applyBp(value, WASTE.filter.costBp);
}

/** Cost of the next yard level, for a centre that cost `value`. */
export function wasteYardCost(value: Kurus): Kurus {
  return applyBp(value, WASTE.yard.costBp);
}

/** Kilograms of each material a centre of this level with this yard (0 to 3) holds. */
export function wasteRoom(level: number, yard: number): WasteStock {
  assertIntInRange(yard, 'yard', 0, WASTE.yard.days.length - 1);
  const tonnes = wasteCapacity(level) * (WASTE.yard.days[yard] as number);
  return perMaterial((m) => tonnes * (m === 'rubble' ? WASTE.rubbleRoomKg : WASTE.kgPerTonne[m]));
}

/** Kilograms of each material sorted from `tonnes` of municipal waste. */
export function sortedWaste(tonnes: number): WasteStock {
  assertInt(tonnes, 'tonnes');
  return perMaterial((m) => tonnes * WASTE.kgPerTonne[m]);
}

/** Kilograms of each material a finished site of `m2` leaves. */
export function siteWaste(m2: number): WasteStock {
  assertInt(m2, 'm2');
  return perMaterial((m) => m2 * WASTE.siteKgPerM2[m]);
}

/** Tonnes of waste a district's people make a day (at least 1). */
export function districtWaste(population: number): number {
  assertInt(population, 'population');
  return Math.max(1, Math.floor(population / WASTE.contract.peoplePerTonne));
}

/** What a municipality pays a day for `tonnes` under a contract of this term. */
export function wasteContractFee(tonnes: number, term: WasteTerm): Kurus {
  assertInt(tonnes, 'tonnes', 1);
  const { feePerTonne, termFeeBp } = WASTE.contract;
  return applyBp(BigInt(tonnes) * feePerTonne, termFeeBp[term]);
}

/** Collecting, sorting and disposal of `tonnes` a day. */
export function wasteDailyCost(tonnes: number): Kurus {
  assertInt(tonnes, 'tonnes');
  return BigInt(tonnes) * WASTE.costPerTonne;
}

/** Upkeep a day of a centre that cost `value`, in whole lira. */
export function wasteDailyUpkeep(value: Kurus): Kurus {
  const perDay = applyBp(value, WASTE.upkeepBp) / BigInt(DAYS_PER_MONTH);
  return (perDay / KURUS_PER_TL) * KURUS_PER_TL;
}

/** The centre's condition (bp) after `days` with or without upkeep. */
export function wasteCondition(conditionBp: number, days: number, upkeep: boolean): number {
  assertIntInRange(conditionBp, 'conditionBp', 0, BP_ONE);
  assertInt(days, 'days');
  const { repairBp, decayBp } = WASTE.condition;
  return upkeep
    ? Math.min(BP_ONE, conditionBp + days * repairBp)
    : Math.max(0, conditionBp - days * decayBp);
}

export interface SmellInput {
  /** People per km² around the centre. */
  density: number;
  tonnes: number;
  level: number;
  filter: number;
  conditionBp: number;
}

/** How much the centre smells to its neighbours (0 to 10,000). */
export function wasteSmell(input: SmellInput): number {
  assertInt(input.density, 'density');
  assertInt(input.tonnes, 'tonnes');
  assertIntInRange(input.filter, 'filter', 0, WASTE.filter.levels);
  assertIntInRange(input.conditionBp, 'conditionBp', 0, BP_ONE);
  let base = 0;
  for (const step of WASTE.smell.byDensity) if (input.density >= step.from) base = step.bp;
  const load = Math.floor((input.tonnes * BP_ONE) / wasteCapacity(input.level));
  const loaded = (base * Math.max(WASTE.smell.minLoadBp, Math.min(BP_ONE, load))) / BP_ONE;
  const filtered = (loaded * (BP_ONE - input.filter * WASTE.filter.reductionBp)) / BP_ONE;
  return Math.min(BP_ONE, Math.floor((filtered * (2 * BP_ONE - input.conditionBp)) / BP_ONE));
}

/** What an inspection finds at a centre in this condition that smells this much. */
export function wasteFinding(conditionBp: number, smellBp: number): WasteFinding {
  if (conditionBp < WASTE.inspection.fineBelowBp) return 'fine';
  return smellBp > WASTE.inspection.complaintAboveBp ? 'complaint' : 'clean';
}

/** What a finding costs a centre that cost `value`. */
export function wastePenalty(finding: WasteFinding, value: Kurus): Kurus {
  if (finding === 'clean') return 0n;
  const { fineBp, complaintBp } = WASTE.inspection;
  return applyBp(value, finding === 'fine' ? fineBp : complaintBp);
}

/** The reputation (bp) after a finding. */
export function reputationAfterFinding(reputationBp: number, finding: WasteFinding): number {
  assertIntInRange(reputationBp, 'reputationBp', 0, BP_ONE);
  const { reputation, reputationFloorBp } = WASTE.inspection;
  const next = reputationBp + reputation[finding];
  if (finding === 'clean') return Math.min(BP_ONE, next);
  return Math.min(reputationBp, Math.max(reputationFloorBp, next));
}

/** Game days until the next inspection. */
export function rollInspectionDays(rng: Rng): number {
  const { minDays, maxDays } = WASTE.inspection;
  return minDays + randomInt(rng, maxDays - minDays + 1);
}
