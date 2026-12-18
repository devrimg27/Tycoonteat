/**
 * Managers: salaries and salary demands, experience levels, what a site chief's supervision saves,
 * how a general manager sizes a project, and the overtime push that speeds up a site.
 */
import {
  BP_ONE,
  MANAGERS,
  MANAGER_ROLES,
  MANAGER_TRAITS,
  MIX_PATTERNS,
  SPEED_UP,
} from './economy.config';
import type { TargetBuyer } from './buyers';
import { UNIT_TYPES, type UnitType } from './demand';
import { applyBp, type Kurus } from './money';
import { projectGrossM2, type UnitMix } from './preview';
import { randomInt, type Rng } from './rng';
import type { SiteEvent } from './site';
import { assertInt, assertIntInRange, assertNonNegativeMoney } from './validate';

export type ManagerRole = (typeof MANAGER_ROLES)[number];
export type ManagerTrait = (typeof MANAGER_TRAITS)[number];

function assertLevel(level: number): void {
  assertIntInRange(level, 'level', 1, MANAGERS.maxLevel);
}

/** List monthly salary of a manager with a role, level and trait. */
export function managerSalary(role: ManagerRole, level: number, trait: ManagerTrait): Kurus {
  assertLevel(level);
  const byLevel = applyBp(
    MANAGERS.baseMonthlySalary[role],
    MANAGERS.levelSalaryBp[level - 1] as number,
  );
  return roundSalary(applyBp(byLevel, MANAGERS.traitSalaryBp[trait]));
}

/**
 * Salary a manager demands after moving from one level to another: the current salary scaled by
 * the ratio of the level multipliers, so a manager who was hired cheap stays relatively cheap.
 */
export function raisedSalary(salary: Kurus, fromLevel: number, toLevel: number): Kurus {
  assertNonNegativeMoney(salary, 'salary');
  assertLevel(fromLevel);
  assertLevel(toLevel);
  const from = BigInt(MANAGERS.levelSalaryBp[fromLevel - 1] as number);
  const to = BigInt(MANAGERS.levelSalaryBp[toLevel - 1] as number);
  return roundSalary((salary * to) / from);
}

/** Salaries are quoted in whole hundreds of lira (rounded half up). */
export function roundSalary(salary: Kurus): Kurus {
  assertNonNegativeMoney(salary, 'salary');
  const step = MANAGERS.salaryStep;
  return ((salary + step / 2n) / step) * step;
}

/** Level reached with `xp` experience points. */
export function levelForXp(xp: number): number {
  assertInt(xp, 'xp');
  let level = 1;
  while (level < MANAGERS.maxLevel && xp >= (MANAGERS.levelXp[level] as number)) {
    level += 1;
  }
  return level;
}

export interface CandidateRoll {
  role: ManagerRole;
  trait: ManagerTrait;
  level: number;
  /** Monthly salary the candidate demands. */
  monthlySalary: Kurus;
}

/** Rolls a job candidate: role, trait, level (low levels are common) and salary demand. */
export function rollCandidate(rng: Rng): CandidateRoll {
  const role = MANAGER_ROLES[randomInt(rng, MANAGER_ROLES.length)] as ManagerRole;
  const trait = MANAGER_TRAITS[randomInt(rng, MANAGER_TRAITS.length)] as ManagerTrait;
  const weights = MANAGERS.candidateLevelWeights;
  let roll = randomInt(
    rng,
    weights.reduce((sum, w) => sum + w, 0),
  );
  let level = 1;
  while (roll >= (weights[level - 1] as number)) {
    roll -= weights[level - 1] as number;
    level += 1;
  }
  const spread = MANAGERS.salarySpreadBp;
  const factor = BP_ONE - spread + randomInt(rng, 2 * spread + 1);
  return {
    role,
    trait,
    level,
    monthlySalary: roundSalary(applyBp(managerSalary(role, level, trait), factor)),
  };
}

/** Severance paid when a manager is let go. */
export function severancePay(monthlySalary: Kurus): Kurus {
  assertNonNegativeMoney(monthlySalary, 'monthlySalary');
  return monthlySalary * BigInt(MANAGERS.severanceMonths);
}

/** Site-event delay (game days) under a site chief of `level`; null = no chief. */
export function chiefDelayDays(delayDays: number, level: number | null): number {
  assertInt(delayDays, 'delayDays');
  if (level === null) return delayDays;
  assertLevel(level);
  return delayDays - Math.floor((delayDays * level * MANAGERS.chiefDelayCutBpPerLevel) / BP_ONE);
}

/** Hidden-defect chance (bp) under a site chief of `level`; null = no chief. */
export function chiefDefectChanceBp(chanceBp: number, level: number | null): number {
  assertInt(chanceBp, 'chanceBp');
  if (level === null) return chanceBp;
  assertLevel(level);
  return chanceBp - Math.floor((chanceBp * level * MANAGERS.chiefDefectCutBpPerLevel) / BP_ONE);
}

/** How many target buyer groups a general manager of `level` compares. */
export function buyersConsidered(level: number): number {
  assertLevel(level);
  return MANAGERS.buyersConsidered[level - 1] as number;
}

/** Mix of the first `units` units of a buyer group's pattern. */
export function patternMix(buyer: TargetBuyer, units: number): UnitMix {
  assertInt(units, 'units');
  const pattern: readonly UnitType[] = MIX_PATTERNS[buyer];
  const mix = Object.fromEntries(UNIT_TYPES.map((type) => [type, 0])) as UnitMix;
  for (let i = 0; i < units; i++) {
    const type = pattern[i % pattern.length] as UnitType;
    mix[type] += 1;
  }
  return mix;
}

/** Most units of a buyer group's pattern that fit `buildableM2` gross m². */
export function maxPatternUnits(buyer: TargetBuyer, buildableM2: number): number {
  assertInt(buildableM2, 'buildableM2');
  let units = 0;
  while (projectGrossM2(patternMix(buyer, units + 1)) <= buildableM2) {
    units += 1;
  }
  return units;
}

/**
 * Overtime cost of speeding up a site: a share of the project cost still to be worked off, taken
 * as the remaining share of the construction time.
 */
export function speedUpCost(projectCost: Kurus, remainingMs: number, totalMs: number): Kurus {
  assertNonNegativeMoney(projectCost, 'projectCost');
  assertInt(totalMs, 'totalMs', 1);
  assertIntInRange(remainingMs, 'remainingMs', 0, totalMs);
  return (
    (projectCost * BigInt(remainingMs) * BigInt(SPEED_UP.costBp)) /
    (BigInt(totalMs) * BigInt(BP_ONE))
  );
}

/**
 * Time of a future site moment after an overtime push at `nowMs`: what is left until it shrinks by
 * the speed-up cut (rounded up, so a moment still ahead stays ahead). Past moments do not move.
 */
export function compressedAtMs(nowMs: number, atMs: number): number {
  assertInt(nowMs, 'nowMs');
  assertInt(atMs, 'atMs');
  if (atMs <= nowMs) return atMs;
  return nowMs + Math.ceil(((atMs - nowMs) * (BP_ONE - SPEED_UP.cutBp)) / BP_ONE);
}

/**
 * Site events under a site chief of `level` (null = no chief): every delay is cut by the chief's
 * supervision and the wall days of later events move up by what was saved.
 */
export function supervisedSiteEvents(
  events: readonly SiteEvent[],
  level: number | null,
): SiteEvent[] {
  let delayed = 0;
  return events.map((event) => {
    const delayDays = chiefDelayDays(event.delayDays, level);
    const wallDay = event.workDay + delayed;
    delayed += delayDays;
    return { ...event, delayDays, wallDay };
  });
}
