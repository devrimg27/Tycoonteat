/**
 * Player intents: every action a player can take, as plain data. The client sends an intent, the
 * server checks its shape with parseIntent() and applies it with applyIntent(). Nothing else can
 * change a saved game, so a client cannot set its cash or any other field directly.
 */
import { assertChallengeOpen, clampElapsed } from './challenge';
import {
  AMENITIES,
  COSMETIC_IDS,
  IMPROVEMENT_KINDS,
  INVESTMENT_KINDS,
  RENTS,
  INVESTMENT_TIERS,
  MILESTONE_KINDS,
  QUALITY_LEVELS,
  SALE_MODES,
  SUBCONTRACTOR_TIERS,
  TARGET_BUYERS,
  UNIT_TYPES,
  type Amenity,
  ACHIEVEMENT_IDS,
  LUXURY_IDS,
  SET_IDS,
  type AchievementId,
  type LuxuryId,
  type SetId,
  type CosmeticId,
  type CosmeticKind,
  type ImprovementKind,
  type InvestmentKind,
  type MilestoneKind,
  type Quality,
  type SaleMode,
  type SurveyKind,
  type TargetBuyer,
  type UnitType,
  RESEARCH_IDS,
  type ResearchId,
  WASTE_MATERIALS,
  isWasteTarget,
  isWasteTerm,
  type WasteMaterial,
  type WasteTerm,
} from '@tycoon/economy';
import type { TaskPeriod } from './types';
import { advance } from './advance';
import { collectIncome } from './accounts';
import { bulkBuild, runManagers, type BulkTemplate } from './automation';
import { repayLoan, takeLoan } from './bank';
import { startImprovement } from './development';
import { buyCosmetic, claimTask, wearCosmetic } from './seasons';
import { foundHolding, speedUpResearch, startResearch } from './research';
import { insureBuilding, insureSite, repairDamage } from './hazards';
import { bidPlot, declinePoach, matchPoach } from './rivalry';
import { buyLuxury, claimAchievement, claimSet } from './collections';
import {
  WASTE_PARTS,
  buildWasteCentre,
  endWasteContract,
  improveWaste,
  openWaste,
  sellWaste,
  setWasteTarget,
  setWasteUpkeep,
  signWaste,
  type WastePart,
} from './waste';
import { acceptOrder, declineOrder } from './desk';
import { acceptStateOffer, declineStateOffer, rushContract } from './stateWork';
import { GameError } from './errors';
import { buildFacility, openTier } from './investments';
import { PROTEST_ANSWERS, answerProtest, appealBan, compensateBan } from './protests';
import { unlockProvince } from './provinces';
import { checkMilestones, dismissMilestone } from './milestones';
import {
  assignManager,
  fireManager,
  hireManager,
  searchCandidates,
  setPolicy,
  setPolicyForAll,
} from './managers';
import { acceptFloorForLand, makeOffer, requestFloorForLand, walkAway } from './negotiate';
import {
  askBuyer,
  closeSalesOffice,
  endBuyerTalk,
  openSalesOffice,
  setAgents,
  setPricing,
  startBuyerTalk,
} from './office';
import {
  buyPlot,
  commissionSurvey,
  markAllRead,
  markRead,
  rentUnit,
  repairDefect,
  setRent,
  sellUnit,
  startProject,
  type StartProjectInput,
} from './reducers';
import { speedUpAll, speedUpProject } from './speedUp';
import { goldSpeedUp } from './premium';
import type { DistrictPolicy, GameState, ProtestAnswer, SubcontractorTier, UnitMix } from './types';

export const SURVEY_KINDS = ['cheap', 'detailed'] as const satisfies readonly SurveyKind[];

/** Most units or plots one bulk intent may name. */
export const MAX_BULK_IDS = 5_000;
/** Longest id an intent may carry. */
export const MAX_ID_LENGTH = 64;

export type Intent =
  | { type: 'buyPlot'; plotId: string }
  | { type: 'commissionSurvey'; plotId: string; kind: SurveyKind }
  | { type: 'makeOffer'; plotId: string; offer: bigint }
  | { type: 'walkAway'; plotId: string }
  | { type: 'requestFloorForLand'; plotId: string }
  | { type: 'acceptFloorForLand'; plotId: string }
  | { type: 'startProject'; input: StartProjectInput }
  | { type: 'bulkBuild'; plotIds: string[]; template: BulkTemplate }
  | { type: 'sellUnits'; unitIds: string[]; disclose: boolean }
  | { type: 'rentUnits'; unitIds: string[]; premiumBp: number }
  | { type: 'setRent'; unitIds: string[]; premiumBp: number }
  | { type: 'startImprovement'; districtId: string; kind: ImprovementKind }
  | { type: 'claimTask'; period: TaskPeriod; index: number }
  | { type: 'buyCosmetic'; id: CosmeticId }
  | { type: 'wearCosmetic'; kind: CosmeticKind; id: CosmeticId | null }
  | { type: 'startResearch'; id: ResearchId }
  | { type: 'speedUpResearch' }
  | { type: 'foundHolding' }
  | { type: 'insureBuilding'; buildingId: string }
  | { type: 'insureSite'; projectId: string }
  | { type: 'repairDamage'; buildingId: string }
  | { type: 'bidPlot'; plotId: string; amount: bigint }
  | { type: 'matchPoach' }
  | { type: 'declinePoach' }
  | { type: 'acceptStateOffer' }
  | { type: 'declineStateOffer' }
  | { type: 'rushContract'; contractId: string }
  | { type: 'acceptOrder'; orderId: string }
  | { type: 'declineOrder'; orderId: string }
  | { type: 'buyLuxury'; id: LuxuryId }
  | { type: 'openWaste' }
  | { type: 'buildWasteCentre'; districtId: string }
  | { type: 'improveWaste'; part: WastePart }
  | { type: 'setWasteUpkeep'; on: boolean }
  | { type: 'signWaste'; districtId: string; term: WasteTerm }
  | { type: 'endWasteContract'; districtId: string }
  | { type: 'sellWaste'; material: WasteMaterial }
  | { type: 'setWasteTarget'; material: WasteMaterial; targetBp: number | null }
  | { type: 'claimSet'; id: SetId }
  | { type: 'claimAchievement'; id: AchievementId }
  | { type: 'repairDefect'; unitId: string }
  | { type: 'speedUpProject'; projectId: string }
  | { type: 'speedUpAll' }
  | { type: 'setPricing'; projectId: string; unitType: UnitType; premiumBp: number }
  | { type: 'openSalesOffice'; projectId: string }
  | { type: 'closeSalesOffice'; projectId: string }
  | { type: 'setAgents'; projectId: string; agents: number }
  | { type: 'startBuyerTalk'; projectId: string; unitId: string }
  | { type: 'askBuyer'; projectId: string; ask: bigint }
  | { type: 'endBuyerTalk'; projectId: string }
  | { type: 'takeLoan'; principal: bigint; termMonths: number }
  | { type: 'repayLoan'; loanId: string }
  | { type: 'markRead'; messageId: string }
  | { type: 'markAllRead' }
  | { type: 'dismissMilestone'; kind: MilestoneKind }
  | { type: 'searchCandidates' }
  | { type: 'hireManager'; candidateId: string; districtId: string | null }
  | { type: 'fireManager'; managerId: string }
  | { type: 'assignManager'; managerId: string; districtId: string | null }
  | { type: 'setPolicy'; districtId: string; policy: DistrictPolicy }
  | { type: 'setPolicyForAll'; policy: DistrictPolicy }
  | { type: 'openTier'; tier: number }
  | { type: 'buildFacility'; kind: InvestmentKind; districtId: string }
  | { type: 'answerProtest'; facilityId: string; answer: ProtestAnswer }
  | { type: 'appealBan' }
  | { type: 'compensateBan' }
  | { type: 'unlockProvince'; provinceId: string }
  | { type: 'goldSpeedUp'; projectId: string; days: number };

export type IntentType = Intent['type'];

function invalid(message: string): never {
  throw new GameError('INVALID_INPUT', message);
}

type Fields = Record<string, unknown>;

function record(raw: unknown, what: string): Fields {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    invalid(`${what} must be an object`);
  }
  return raw as Fields;
}

/** The object, which must have exactly these keys: an unknown field is a rejected request. */
function exact(raw: unknown, what: string, keys: readonly string[]): Fields {
  const fields = record(raw, what);
  for (const key of Object.keys(fields)) {
    if (!keys.includes(key)) invalid(`${what} has an unknown field ${key}`);
  }
  for (const key of keys) {
    if (!(key in fields)) invalid(`${what} is missing ${key}`);
  }
  return fields;
}

function id(raw: unknown, what: string): string {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > MAX_ID_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(raw)
  ) {
    invalid(`${what} must be an id`);
  }
  return raw;
}

function nullableId(raw: unknown, what: string): string | null {
  return raw === null ? null : id(raw, what);
}

function ids(raw: unknown, what: string): string[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_BULK_IDS) {
    invalid(`${what} must be a list of 1 to ${MAX_BULK_IDS} ids`);
  }
  const list = raw.map((v) => id(v, what));
  if (new Set(list).size !== list.length) invalid(`${what} has duplicates`);
  return list;
}

function int(raw: unknown, what: string, min: number, max: number): number {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < min || raw > max) {
    invalid(`${what} must be an integer from ${min} to ${max}`);
  }
  return raw;
}

function bool(raw: unknown, what: string): boolean {
  if (typeof raw !== 'boolean') invalid(`${what} must be true or false`);
  return raw;
}

/** Money travels as a string of kuruş digits, so no float ever touches it. */
function money(raw: unknown, what: string): bigint {
  if (typeof raw !== 'string' || !/^[0-9]{1,30}$/.test(raw)) {
    invalid(`${what} must be a whole number of kuruş as a string`);
  }
  return BigInt(raw);
}

function oneOf<T extends string>(raw: unknown, all: readonly T[], what: string): T {
  if (typeof raw !== 'string' || !(all as readonly string[]).includes(raw)) {
    invalid(`${what} must be one of ${all.join(', ')}`);
  }
  return raw as T;
}

function someOf<T extends string>(raw: unknown, all: readonly T[], what: string): T[] {
  if (!Array.isArray(raw) || raw.length > all.length) invalid(`${what} must be a list`);
  const list = raw.map((v) => oneOf(v, all, what));
  if (new Set(list).size !== list.length) invalid(`${what} has duplicates`);
  return list;
}

function mix(raw: unknown): UnitMix {
  const fields = exact(raw, 'mix', UNIT_TYPES);
  return Object.fromEntries(
    UNIT_TYPES.map((t) => [t, int(fields[t], `mix ${t}`, 0, 10_000)]),
  ) as UnitMix;
}

function template(raw: unknown): BulkTemplate {
  const f = exact(raw, 'template', [
    'quality',
    'subcontractor',
    'amenities',
    'targetBuyer',
    'saleMode',
  ]);
  return {
    quality: oneOf<Quality>(f['quality'], QUALITY_LEVELS, 'quality'),
    subcontractor: oneOf<SubcontractorTier>(
      f['subcontractor'],
      SUBCONTRACTOR_TIERS,
      'subcontractor',
    ),
    amenities: someOf<Amenity>(f['amenities'], AMENITIES, 'amenities'),
    targetBuyer: oneOf<TargetBuyer>(f['targetBuyer'], TARGET_BUYERS, 'targetBuyer'),
    saleMode: oneOf<SaleMode>(f['saleMode'], SALE_MODES, 'saleMode'),
  };
}

function projectInput(raw: unknown): StartProjectInput {
  const f = exact(raw, 'input', [
    'plotId',
    'mix',
    'quality',
    'subcontractor',
    'amenities',
    'targetBuyer',
    'saleMode',
  ]);
  const { plotId, mix: rawMix, ...rest } = f;
  return { plotId: id(plotId, 'plotId'), mix: mix(rawMix), ...template(rest) };
}

function policy(raw: unknown): DistrictPolicy {
  const f = exact(raw, 'policy', [
    'qualities',
    'subcontractors',
    'saleModes',
    'autoBuild',
    'speedUp',
    'disclose',
    'cashReserve',
  ]);
  return {
    qualities: someOf<Quality>(f['qualities'], QUALITY_LEVELS, 'qualities'),
    subcontractors: someOf<SubcontractorTier>(
      f['subcontractors'],
      SUBCONTRACTOR_TIERS,
      'subcontractors',
    ),
    saleModes: someOf<SaleMode>(f['saleModes'], SALE_MODES, 'saleModes'),
    autoBuild: bool(f['autoBuild'], 'autoBuild'),
    speedUp: bool(f['speedUp'], 'speedUp'),
    disclose: bool(f['disclose'], 'disclose'),
    cashReserve: money(f['cashReserve'], 'cashReserve'),
  };
}

const TASK_PERIODS = ['daily', 'weekly', 'event'] as const;
const COSMETIC_KINDS = ['frame', 'title'] as const;

/**
 * Checks an untrusted request body and returns the intent it names. Throws INVALID_INPUT on an
 * unknown type, a missing or extra field, or a value of the wrong kind or out of range.
 */
export function parseIntent(raw: unknown): Intent {
  const type = record(raw, 'intent')['type'];
  const shape = (...keys: string[]): Fields =>
    exact(raw, `intent ${String(type)}`, ['type', ...keys]);
  switch (type) {
    case 'buyPlot':
    case 'walkAway':
    case 'requestFloorForLand':
    case 'acceptFloorForLand':
      return { type, plotId: id(shape('plotId')['plotId'], 'plotId') };
    case 'commissionSurvey': {
      const f = shape('plotId', 'kind');
      return {
        type,
        plotId: id(f['plotId'], 'plotId'),
        kind: oneOf<SurveyKind>(f['kind'], SURVEY_KINDS, 'kind'),
      };
    }
    case 'makeOffer': {
      const f = shape('plotId', 'offer');
      return { type, plotId: id(f['plotId'], 'plotId'), offer: money(f['offer'], 'offer') };
    }
    case 'bidPlot': {
      const f = shape('plotId', 'amount');
      return { type, plotId: id(f['plotId'], 'plotId'), amount: money(f['amount'], 'amount') };
    }
    case 'startProject':
      return { type, input: projectInput(shape('input')['input']) };
    case 'bulkBuild': {
      const f = shape('plotIds', 'template');
      return { type, plotIds: ids(f['plotIds'], 'plotIds'), template: template(f['template']) };
    }
    case 'sellUnits': {
      const f = shape('unitIds', 'disclose');
      return {
        type,
        unitIds: ids(f['unitIds'], 'unitIds'),
        disclose: bool(f['disclose'], 'disclose'),
      };
    }
    case 'rentUnits':
    case 'setRent': {
      const f = shape('unitIds', 'premiumBp');
      return {
        type,
        unitIds: ids(f['unitIds'], 'unitIds'),
        premiumBp: int(f['premiumBp'], 'premiumBp', RENTS.minPremiumBp, RENTS.maxPremiumBp),
      };
    }
    case 'startImprovement': {
      const f = shape('districtId', 'kind');
      return {
        type,
        districtId: id(f['districtId'], 'districtId'),
        kind: oneOf<ImprovementKind>(f['kind'], IMPROVEMENT_KINDS, 'kind'),
      };
    }
    case 'repairDefect':
      return { type, unitId: id(shape('unitId')['unitId'], 'unitId') };
    case 'openWaste':
      shape();
      return { type };
    case 'buildWasteCentre':
    case 'endWasteContract':
      return { type, districtId: id(shape('districtId')['districtId'], 'districtId') };
    case 'improveWaste':
      return { type, part: oneOf<WastePart>(shape('part')['part'], WASTE_PARTS, 'part') };
    case 'setWasteUpkeep':
      return { type, on: bool(shape('on')['on'], 'on') };
    case 'signWaste': {
      const f = shape('districtId', 'term');
      if (!isWasteTerm(f['term'])) throw new GameError('INVALID_INPUT', 'term is not offered');
      return { type, districtId: id(f['districtId'], 'districtId'), term: f['term'] };
    }
    case 'sellWaste':
      return {
        type,
        material: oneOf<WasteMaterial>(shape('material')['material'], WASTE_MATERIALS, 'material'),
      };
    case 'setWasteTarget': {
      const f = shape('material', 'targetBp');
      const targetBp = f['targetBp'];
      if (targetBp !== null && !isWasteTarget(targetBp)) {
        throw new GameError('INVALID_INPUT', 'targetBp is not a target');
      }
      return {
        type,
        material: oneOf<WasteMaterial>(f['material'], WASTE_MATERIALS, 'material'),
        targetBp,
      };
    }
    case 'buyLuxury':
      return { type, id: oneOf<LuxuryId>(shape('id')['id'], LUXURY_IDS, 'id') };
    case 'claimSet':
      return { type, id: oneOf<SetId>(shape('id')['id'], SET_IDS, 'id') };
    case 'claimAchievement':
      return { type, id: oneOf<AchievementId>(shape('id')['id'], ACHIEVEMENT_IDS, 'id') };
    case 'acceptOrder':
    case 'declineOrder':
      return { type, orderId: id(shape('orderId')['orderId'], 'orderId') };
    case 'rushContract':
      return { type, contractId: id(shape('contractId')['contractId'], 'contractId') };
    case 'insureBuilding':
    case 'repairDamage':
      return { type, buildingId: id(shape('buildingId')['buildingId'], 'buildingId') };
    case 'insureSite':
      return { type, projectId: id(shape('projectId')['projectId'], 'projectId') };
    case 'speedUpProject':
    case 'openSalesOffice':
    case 'closeSalesOffice':
    case 'endBuyerTalk':
      return { type, projectId: id(shape('projectId')['projectId'], 'projectId') };
    case 'claimTask': {
      const f = shape('period', 'index');
      return {
        type,
        period: oneOf<TaskPeriod>(f['period'], TASK_PERIODS, 'period'),
        index: int(f['index'], 'index', 0, 9),
      };
    }
    case 'buyCosmetic':
      return { type, id: oneOf<CosmeticId>(shape('id')['id'], COSMETIC_IDS, 'id') };
    case 'wearCosmetic': {
      const f = shape('kind', 'id');
      return {
        type,
        kind: oneOf<CosmeticKind>(f['kind'], COSMETIC_KINDS, 'kind'),
        id: f['id'] === null ? null : oneOf<CosmeticId>(f['id'], COSMETIC_IDS, 'id'),
      };
    }
    case 'startResearch':
      return { type, id: oneOf<ResearchId>(shape('id')['id'], RESEARCH_IDS, 'id') };
    case 'speedUpResearch':
    case 'foundHolding':
    case 'speedUpAll':
    case 'matchPoach':
    case 'declinePoach':
    case 'acceptStateOffer':
    case 'declineStateOffer':
    case 'markAllRead':
    case 'searchCandidates':
    case 'appealBan':
    case 'compensateBan':
      shape();
      return { type };
    case 'setPricing': {
      const f = shape('projectId', 'unitType', 'premiumBp');
      return {
        type,
        projectId: id(f['projectId'], 'projectId'),
        unitType: oneOf<UnitType>(f['unitType'], UNIT_TYPES, 'unitType'),
        premiumBp: int(f['premiumBp'], 'premiumBp', -10_000, 10_000),
      };
    }
    case 'setAgents': {
      const f = shape('projectId', 'agents');
      return {
        type,
        projectId: id(f['projectId'], 'projectId'),
        agents: int(f['agents'], 'agents', 0, 1_000),
      };
    }
    case 'startBuyerTalk': {
      const f = shape('projectId', 'unitId');
      return {
        type,
        projectId: id(f['projectId'], 'projectId'),
        unitId: id(f['unitId'], 'unitId'),
      };
    }
    case 'askBuyer': {
      const f = shape('projectId', 'ask');
      return { type, projectId: id(f['projectId'], 'projectId'), ask: money(f['ask'], 'ask') };
    }
    case 'takeLoan': {
      const f = shape('principal', 'termMonths');
      return {
        type,
        principal: money(f['principal'], 'principal'),
        termMonths: int(f['termMonths'], 'termMonths', 1, 1_200),
      };
    }
    case 'repayLoan':
      return { type, loanId: id(shape('loanId')['loanId'], 'loanId') };
    case 'markRead':
      return { type, messageId: id(shape('messageId')['messageId'], 'messageId') };
    case 'dismissMilestone':
      return {
        type,
        kind: oneOf<MilestoneKind>(shape('kind')['kind'], MILESTONE_KINDS, 'kind'),
      };
    case 'hireManager': {
      const f = shape('candidateId', 'districtId');
      return {
        type,
        candidateId: id(f['candidateId'], 'candidateId'),
        districtId: nullableId(f['districtId'], 'districtId'),
      };
    }
    case 'fireManager':
      return { type, managerId: id(shape('managerId')['managerId'], 'managerId') };
    case 'assignManager': {
      const f = shape('managerId', 'districtId');
      return {
        type,
        managerId: id(f['managerId'], 'managerId'),
        districtId: nullableId(f['districtId'], 'districtId'),
      };
    }
    case 'setPolicy': {
      const f = shape('districtId', 'policy');
      return { type, districtId: id(f['districtId'], 'districtId'), policy: policy(f['policy']) };
    }
    case 'setPolicyForAll':
      return { type, policy: policy(shape('policy')['policy']) };
    case 'openTier':
      return { type, tier: int(shape('tier')['tier'], 'tier', 2, INVESTMENT_TIERS) };
    case 'buildFacility': {
      const f = shape('kind', 'districtId');
      return {
        type,
        kind: oneOf<InvestmentKind>(f['kind'], INVESTMENT_KINDS, 'kind'),
        districtId: id(f['districtId'], 'districtId'),
      };
    }
    case 'answerProtest': {
      const f = shape('facilityId', 'answer');
      return {
        type,
        facilityId: id(f['facilityId'], 'facilityId'),
        answer: oneOf<ProtestAnswer>(f['answer'], PROTEST_ANSWERS, 'answer'),
      };
    }
    case 'unlockProvince':
      return { type, provinceId: id(shape('provinceId')['provinceId'], 'provinceId') };
    case 'goldSpeedUp': {
      const f = shape('projectId', 'days');
      return {
        type,
        projectId: id(f['projectId'], 'projectId'),
        days: int(f['days'], 'days', 1, 3650),
      };
    }
    default:
      return invalid(`unknown intent type ${String(type)}`);
  }
}

/** JSON body for an intent: bigints become strings of digits, as parseIntent() expects. */
export function encodeIntent(intent: Intent): string {
  return JSON.stringify(intent, (_key, value: unknown) =>
    typeof value === 'bigint' ? value.toString() : value,
  );
}

function reduce(state: GameState, intent: Intent): GameState {
  switch (intent.type) {
    case 'buyPlot':
      return buyPlot(state, intent.plotId);
    case 'commissionSurvey':
      return commissionSurvey(state, intent.plotId, intent.kind);
    case 'makeOffer':
      return makeOffer(state, intent.plotId, intent.offer);
    case 'walkAway':
      return walkAway(state, intent.plotId);
    case 'requestFloorForLand':
      return requestFloorForLand(state, intent.plotId);
    case 'acceptFloorForLand':
      return acceptFloorForLand(state, intent.plotId);
    case 'startProject':
      return startProject(state, intent.input);
    case 'bulkBuild':
      return bulkBuild(state, intent.plotIds, intent.template).state;
    case 'sellUnits':
      return intent.unitIds.reduce(
        (s, unitId) => sellUnit(s, unitId, undefined, intent.disclose),
        state,
      );
    case 'rentUnits':
      return intent.unitIds.reduce((s, unitId) => rentUnit(s, unitId, intent.premiumBp), state);
    case 'setRent':
      return intent.unitIds.reduce((s, unitId) => setRent(s, unitId, intent.premiumBp), state);
    case 'startImprovement':
      return startImprovement(state, intent.districtId, intent.kind);
    case 'claimTask':
      return claimTask(state, intent.period, intent.index);
    case 'buyCosmetic':
      return buyCosmetic(state, intent.id);
    case 'wearCosmetic':
      return wearCosmetic(state, intent.kind, intent.id);
    case 'startResearch':
      return startResearch(state, intent.id);
    case 'speedUpResearch':
      return speedUpResearch(state);
    case 'foundHolding':
      return foundHolding(state);
    case 'insureBuilding':
      return insureBuilding(state, intent.buildingId);
    case 'insureSite':
      return insureSite(state, intent.projectId);
    case 'repairDamage':
      return repairDamage(state, intent.buildingId);
    case 'bidPlot':
      return bidPlot(state, intent.plotId, intent.amount);
    case 'matchPoach':
      return matchPoach(state);
    case 'declinePoach':
      return declinePoach(state);
    case 'acceptStateOffer':
      return acceptStateOffer(state);
    case 'declineStateOffer':
      return declineStateOffer(state);
    case 'rushContract':
      return rushContract(state, intent.contractId);
    case 'openWaste':
      return openWaste(state);
    case 'buildWasteCentre':
      return buildWasteCentre(state, intent.districtId);
    case 'improveWaste':
      return improveWaste(state, intent.part);
    case 'setWasteUpkeep':
      return setWasteUpkeep(state, intent.on);
    case 'signWaste':
      return signWaste(state, intent.districtId, intent.term);
    case 'endWasteContract':
      return endWasteContract(state, intent.districtId);
    case 'sellWaste':
      return sellWaste(state, intent.material);
    case 'setWasteTarget':
      return setWasteTarget(state, intent.material, intent.targetBp);
    case 'buyLuxury':
      return buyLuxury(state, intent.id);
    case 'claimSet':
      return claimSet(state, intent.id);
    case 'claimAchievement':
      return claimAchievement(state, intent.id);
    case 'acceptOrder':
      return acceptOrder(state, intent.orderId);
    case 'declineOrder':
      return declineOrder(state, intent.orderId);
    case 'repairDefect':
      return repairDefect(state, intent.unitId);
    case 'speedUpProject':
      return speedUpProject(state, intent.projectId);
    case 'speedUpAll':
      return speedUpAll(state).state;
    case 'setPricing':
      return setPricing(state, intent.projectId, intent.unitType, intent.premiumBp);
    case 'openSalesOffice':
      return openSalesOffice(state, intent.projectId);
    case 'closeSalesOffice':
      return closeSalesOffice(state, intent.projectId);
    case 'setAgents':
      return setAgents(state, intent.projectId, intent.agents);
    case 'startBuyerTalk':
      return startBuyerTalk(state, intent.projectId, intent.unitId);
    case 'askBuyer':
      return askBuyer(state, intent.projectId, intent.ask);
    case 'endBuyerTalk':
      return endBuyerTalk(state, intent.projectId);
    case 'takeLoan':
      return takeLoan(state, intent.principal, intent.termMonths);
    case 'repayLoan':
      return repayLoan(state, intent.loanId);
    case 'markRead':
      return markRead(state, intent.messageId);
    case 'markAllRead':
      return markAllRead(state);
    case 'dismissMilestone':
      return dismissMilestone(state, intent.kind);
    case 'searchCandidates':
      return searchCandidates(state);
    case 'hireManager':
      return hireManager(state, intent.candidateId, intent.districtId);
    case 'fireManager':
      return fireManager(state, intent.managerId);
    case 'assignManager':
      return assignManager(state, intent.managerId, intent.districtId);
    case 'setPolicy':
      return setPolicy(state, intent.districtId, intent.policy);
    case 'setPolicyForAll':
      return setPolicyForAll(state, intent.policy);
    case 'openTier':
      return openTier(state, intent.tier);
    case 'buildFacility':
      return buildFacility(state, intent.kind, intent.districtId);
    case 'answerProtest':
      return answerProtest(state, intent.facilityId, intent.answer);
    case 'appealBan':
      return appealBan(state);
    case 'compensateBan':
      return compensateBan(state);
    case 'unlockProvince':
      return unlockProvince(state, intent.provinceId);
    case 'goldSpeedUp':
      return goldSpeedUp(state, intent.projectId, intent.days);
  }
}

/**
 * Applies a player intent: the action itself, then the managers who react to every player action,
 * then the milestone check. Throws a GameError when the game rules refuse the action.
 */
export function applyIntent(state: GameState, intent: Intent): GameState {
  assertChallengeOpen(state);
  return checkMilestones(runManagers(reduce(state, intent)));
}

/**
 * Lets game time pass: events from advance(), then rent and facility income in and payroll out (analytic, so how often
 * this runs never changes the totals), then the milestone check.
 */
export function passTime(state: GameState, elapsedMs: number): GameState {
  return checkMilestones(collectIncome(advance(state, clampElapsed(state, elapsedMs))));
}
