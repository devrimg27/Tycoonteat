/**
 * The Ar-Ge (R&D) tree and the holding stars: costs, times, requirements and the small permanent
 * effects they have on a company's own work. None of them reaches shared-market prices.
 */
import { BP_ONE, HOLDING, RESEARCH, RESEARCH_IDS } from './economy.config';
import { applyBp, divRound, type Kurus } from './money';
import { assertInt } from './validate';

export type ResearchId = (typeof RESEARCH_IDS)[number];
export type ResearchLevels = Record<ResearchId, number>;

/** Whether `value` names a branch of the tree. */
export function isResearchId(value: unknown): value is ResearchId {
  return typeof value === 'string' && (RESEARCH_IDS as readonly string[]).includes(value);
}

/** Every branch at level 0. */
export function noResearch(): ResearchLevels {
  return Object.fromEntries(RESEARCH_IDS.map((id) => [id, 0])) as ResearchLevels;
}

function assertLevel(level: number): void {
  assertInt(level, 'level', 1);
  if (level > RESEARCH.maxLevel) throw new RangeError(`level must be at most ${RESEARCH.maxLevel}`);
}

/** Cost of researching `level` of a branch, kuruş. */
export function researchCost(level: number): Kurus {
  assertLevel(level);
  let cost: Kurus = RESEARCH.baseCost;
  for (let l = 1; l < level; l++) cost = applyBp(cost, RESEARCH.costGrowthBp);
  return cost;
}

/** Share of research time cut by `centres` open Ar-Ge centres, bp. */
export function centreCutBp(centres: number): number {
  assertInt(centres, 'centres');
  return Math.min(centres * RESEARCH.centreCutBp, RESEARCH.maxCentreCutBp);
}

/** Game days researching `level` takes with `centres` open Ar-Ge centres (at least one). */
export function researchDays(level: number, centres: number): number {
  assertLevel(level);
  const days = RESEARCH.baseDays * RESEARCH.daysGrowth ** (level - 1);
  return Math.max(1, Math.ceil((days * (BP_ONE - centreCutBp(centres))) / BP_ONE));
}

/** The branch level `id` needs first, or null when it has no requirement. */
export function researchRequirement(id: ResearchId): { id: ResearchId; level: number } | null {
  return RESEARCH.branches[id].requires;
}

/** Whether the next level of `id` may be researched with `levels` done. */
export function canResearch(levels: ResearchLevels, id: ResearchId): boolean {
  if (levels[id] >= RESEARCH.maxLevel) return false;
  const need = researchRequirement(id);
  return need === null || levels[need.id] >= need.level;
}

/** A branch's effect at `level`, bp (a cut or a rise, see RESEARCH.branches). */
export function researchEffectBp(id: ResearchId, level: number): number {
  assertInt(level, 'level');
  return Math.min(level, RESEARCH.maxLevel) * RESEARCH.branches[id].bpPerLevel;
}

/** Construction cost per m² after Malzeme bilimi and the collections' cost bonus. */
export function researchedBuildCost(
  costPerM2: Kurus,
  levels: ResearchLevels,
  collectionBp = 0,
): Kurus {
  const cut = researchEffectBp('materials', levels.materials) + collectionBp;
  return applyBp(costPerM2, BP_ONE - cut);
}

/** Construction days after Yapım teknikleri (at least one). */
export function researchedDuration(days: number, levels: ResearchLevels): number {
  assertInt(days, 'days');
  const cut = researchEffectBp('methods', levels.methods);
  return Math.max(1, Math.ceil((days * (BP_ONE - cut)) / BP_ONE));
}

/** Hidden-defect chance (bp) after Kalite kontrol. */
export function researchedDefectChance(chanceBp: number, levels: ResearchLevels): number {
  assertInt(chanceBp, 'chanceBp');
  const cut = researchEffectBp('quality', levels.quality);
  return Math.floor((chanceBp * (BP_ONE - cut)) / BP_ONE);
}

/** A big investment's build cost after Enerji verimliliği. */
export function researchedFacilityCost(cost: Kurus, levels: ResearchLevels): Kurus {
  return applyBp(cost, BP_ONE - researchEffectBp('energy', levels.energy));
}

function assertStars(stars: number): void {
  assertInt(stars, 'stars');
  if (stars > HOLDING.maxStars) throw new RangeError(`stars must be at most ${HOLDING.maxStars}`);
}

/** Market rent after Mülk yönetimi, the holding's stars and the collections' rent bonus. */
export function brandedRent(
  rent: Kurus,
  levels: ResearchLevels,
  stars: number,
  collectionBp = 0,
): Kurus {
  assertStars(stars);
  const rise =
    researchEffectBp('property', levels.property) + stars * HOLDING.incomeBpPerStar + collectionBp;
  return applyBp(rent, BP_ONE + rise);
}

/** A big investment's monthly income after the holding's stars. */
export function starredIncome(income: Kurus, stars: number): Kurus {
  assertStars(stars);
  return applyBp(income, BP_ONE + stars * HOLDING.incomeBpPerStar);
}

/** What a sale at `price` earns on top from Pazarlama, the holding's stars and collections. */
export function brandSaleBonus(
  price: Kurus,
  levels: ResearchLevels,
  stars: number,
  collectionBp = 0,
): Kurus {
  assertStars(stars);
  const rise =
    researchEffectBp('marketing', levels.marketing) +
    stars * HOLDING.salePriceBpPerStar +
    collectionBp;
  return divRound(price * BigInt(rise), BigInt(BP_ONE));
}

/** Net worth needed to found the holding's next star after `stars`, or null at the last star. */
export function holdingThreshold(stars: number): Kurus | null {
  assertStars(stars);
  if (stars === HOLDING.maxStars) return null;
  return HOLDING.firstThreshold * HOLDING.thresholdGrowth ** BigInt(stars);
}
