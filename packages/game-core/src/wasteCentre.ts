/**
 * The recycling centre between player actions: what its contracts, sorting and yard earn and cost
 * up to a game day, and what happens on the days something is due (a level done, a contract's end,
 * an inspection). Everything runs in whole game days counted from the start of the game, so the
 * totals never depend on how often the centre is settled.
 */
import {
  DAYS_PER_MONTH,
  WASTE_MATERIALS,
  createRng,
  perMaterial,
  reputationAfterFinding,
  rollInspectionDays,
  runWasteBin,
  sortedWaste,
  wasteCondition,
  wasteDailyCost,
  wasteDailyUpkeep,
  wasteFinding,
  wastePenalty,
  wastePriceStep,
  wastePriceYear,
  wasteRoom,
  wasteSmell,
  wasteTargetPrice,
  type WasteBin,
  type WasteMaterial,
  type WasteStock,
} from '@tycoon/economy';
import { LEDGER_MONTHS, type Entry } from './ledger';
import type { InboxKind, WasteCentre } from './types';

/** The game day `atMs` falls in, counted from the start of the game. */
export function dayNumber(atMs: number, msPerGameDay: number): number {
  return Math.floor(atMs / msPerGameDay);
}

/** Tonnes a day the centre takes in under its contracts. */
export function wasteIntake(centre: Pick<WasteCentre, 'contracts'>): number {
  return centre.contracts.reduce((sum, c) => sum + c.tonnes, 0);
}

function binOf(centre: WasteCentre, material: WasteMaterial, seed: number): WasteBin {
  const target = centre.targets[material];
  return {
    stock: centre.stock[material],
    perDay: sortedWaste(wasteIntake(centre))[material],
    room: wasteRoom(centre.level, centre.yard)[material],
    sellFrom: target === null ? null : wasteTargetPrice(material, target),
    prices: wastePriceYear(seed, material),
  };
}

/** What a material fetches on a game day, kuruş per kg. */
export function wastePriceOn(seed: number, material: WasteMaterial, day: number): bigint {
  return wastePriceYear(seed, material)[wastePriceStep(day)] as bigint;
}

/** What the yard's stock would sell for on a game day. */
export function wasteStockValue(centre: WasteCentre, seed: number, day: number): bigint {
  return WASTE_MATERIALS.reduce(
    (sum, m) => sum + BigInt(centre.stock[m]) * wastePriceOn(seed, m, day),
    0n,
  );
}

/** What the centre pays a day: collecting and sorting, and upkeep when it is on. */
export function wasteCostPerDay(
  centre: Pick<WasteCentre, 'contracts' | 'upkeep' | 'value'>,
): bigint {
  return (
    wasteDailyCost(wasteIntake(centre)) + (centre.upkeep ? wasteDailyUpkeep(centre.value) : 0n)
  );
}

/** What the municipalities pay a day. */
export function wasteFeesPerDay(centre: Pick<WasteCentre, 'contracts'>): bigint {
  return centre.contracts.reduce((sum, c) => sum + c.feePerDay, 0n);
}

export interface WasteSettlement {
  centre: WasteCentre;
  /** Income and costs for the books, by the month they accrued in (at most one lump of older ones). */
  entries: Entry[];
}

/**
 * The centre as it stands when game day `toDay` starts, with what it earned and cost until then.
 * Nothing may be due before that day (see nextWasteDay).
 */
export function settleCentre(
  centre: WasteCentre,
  seed: number,
  toDay: number,
  msPerGameDay: number,
): WasteSettlement {
  if (toDay <= centre.settledDay) return { centre, entries: [] };
  if (centre.level === 0) return { centre: { ...centre, settledDay: toDay }, entries: [] };
  const entries: Entry[] = [];
  const bins = perMaterial((m) => binOf(centre, m, seed));
  const fees = wasteFeesPerDay(centre);
  const costs = wasteCostPerDay(centre);
  const oldest = Math.floor(toDay / DAYS_PER_MONTH) - LEDGER_MONTHS + 1;
  for (let day = centre.settledDay; day < toDay;) {
    // Months out of the books are one entry; each month still in them has its own.
    const month = Math.max(oldest - 1, Math.floor(day / DAYS_PER_MONTH));
    const end = Math.min(toDay, (month + 1) * DAYS_PER_MONTH);
    const days = BigInt(end - day);
    let income = fees * days;
    for (const m of WASTE_MATERIALS) {
      const run = runWasteBin(bins[m], day, end);
      income += run.revenue;
      bins[m] = { ...bins[m], stock: run.stock };
    }
    const atMs = month * DAYS_PER_MONTH * msPerGameDay;
    // Costs run every day and income may not: costs first keeps the books in the same order
    // however the days are split.
    if (costs > 0n) entries.push({ flow: 'waste_cost', amount: -costs * days, atMs });
    if (income > 0n) entries.push({ flow: 'waste_income', amount: income, atMs });
    day = end;
  }
  const conditionBp = wasteCondition(centre.conditionBp, toDay - centre.settledDay, centre.upkeep);
  return {
    centre: {
      ...centre,
      settledDay: toDay,
      conditionBp,
      stock: perMaterial((m) => bins[m].stock),
    },
    entries,
  };
}

/** The centre with more material in the yard. What has no room is sold on the next day. */
export function withWaste(centre: WasteCentre, more: WasteStock): WasteCentre {
  return { ...centre, stock: perMaterial((m) => centre.stock[m] + more[m]) };
}

/** The next game day something is due: a level done, a contract's end or an inspection. */
export function nextWasteDay(centre: WasteCentre): number {
  return Math.min(
    centre.building?.doneDay ?? Number.MAX_SAFE_INTEGER,
    centre.nextInspectionDay ?? Number.MAX_SAFE_INTEGER,
    ...centre.contracts.map((c) => c.endsDay),
  );
}

/** How much the centre smells now (0 to 10,000) with `density` people per km² around it. */
export function centreSmell(centre: WasteCentre, density: number): number {
  return wasteSmell({
    density,
    tonnes: wasteIntake(centre),
    level: centre.level,
    filter: centre.filter,
    conditionBp: centre.conditionBp,
  });
}

export interface WasteNews {
  kind: InboxKind;
  refId: string | null;
  amount: bigint | null;
  detail?: string;
}

export interface WasteDay {
  centre: WasteCentre;
  entries: Entry[];
  reputationBp: number;
  news: WasteNews[];
}

/**
 * What is due on game day `day`, for a centre settled up to it: a level is done, contracts end,
 * inspectors visit. Neighbours' complaints pay out every time, but only the first of a row is news.
 */
export function wasteDayComes(
  settled: WasteCentre,
  day: number,
  around: { density: number; reputationBp: number },
): WasteDay {
  let centre = settled;
  let reputationBp = around.reputationBp;
  const entries: Entry[] = [];
  const news: WasteNews[] = [];
  const next = (from: WasteCentre): Pick<WasteCentre, 'rngState' | 'nextInspectionDay'> => {
    const rng = createRng(from.rngState);
    const days = rollInspectionDays(rng);
    return { rngState: rng.state(), nextInspectionDay: day + days };
  };
  if (centre.building !== null && centre.building.doneDay <= day) {
    const { level } = centre.building;
    // The first inspection comes a few months after the centre opens.
    const first = centre.nextInspectionDay === null ? next(centre) : {};
    centre = { ...centre, ...first, level, building: null };
    news.push({ kind: 'waste_built', refId: null, amount: null, detail: String(level) });
  }
  const ended = centre.contracts.filter((c) => c.endsDay <= day);
  if (ended.length > 0) {
    centre = { ...centre, contracts: centre.contracts.filter((c) => c.endsDay > day) };
    for (const c of ended) news.push({ kind: 'waste_ended', refId: c.districtId, amount: null });
  }
  if (centre.nextInspectionDay !== null && centre.nextInspectionDay <= day) {
    const finding = wasteFinding(centre.conditionBp, centreSmell(centre, around.density));
    const amount = wastePenalty(finding, centre.value);
    const known = centre.lastFinding === 'complaint';
    reputationBp = reputationAfterFinding(reputationBp, finding);
    centre = { ...centre, ...next(centre), lastFinding: finding };
    if (finding !== 'clean') entries.push({ flow: 'fines', amount: -amount });
    if (finding === 'fine') {
      // The fine includes the repairs the inspectors order.
      centre = { ...centre, conditionBp: 10_000 };
      news.push({ kind: 'waste_fine', refId: null, amount });
    } else if (finding === 'complaint' && !known) {
      news.push({ kind: 'waste_complaint', refId: null, amount });
    }
  }
  return { centre, entries, reputationBp, news };
}
