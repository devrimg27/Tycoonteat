/** Turkish text of inbox messages, built from structured game-core messages. */
import {
  ADS,
  isBoostKind,
  isResearchId,
  isContractKind,
  isImprovementKind,
  type SiteEventKind,
} from '@tycoon/economy';
import {
  DECISION_KINDS,
  digestCounts,
  findProvince,
  idNumber,
  type GameState,
  type InboxMessage,
} from '@tycoon/game-core';
import { rivalName } from './plots';
import { tr } from '../i18n/tr';
import { isAchievementId, isSetId, landmarkName, setName } from './collections';
import { formatPercentBp } from './format';
import { taskName, taskOf, taskReward } from './seasons';
import { productName } from './store';
import { formatMoney } from './money';
import { countryName } from './countries';

function districtName(state: GameState, districtId: string | undefined): string {
  return (districtId === undefined ? undefined : state.districts[districtId]?.name) ?? '';
}

function facilityName(state: GameState, facilityId: string): string {
  const facility = state.facilities[facilityId];
  return facility === undefined ? '' : tr.investments.kinds[facility.kind];
}

function improvementName(kind: string | undefined): string {
  return isImprovementKind(kind) ? tr.development.kinds[kind] : '';
}

function rivalLabel(rivalId: string | null | undefined): string {
  return rivalName(rivalId ?? '');
}

/** "29 altın ve ₺50.000": what a gift or help brought. */
function giftText(message: InboxMessage): string {
  const gold = Number(message.detail ?? 0);
  const parts = gold > 0 ? [tr.gift.gold(gold)] : [];
  if (message.amount !== null) parts.push(formatMoney(message.amount));
  return parts.join(' ve ');
}

/** Human-readable text of one inbox message. */
export function messageText(state: GameState, message: InboxMessage): string {
  const ref = message.refId ?? '';
  switch (message.kind) {
    case 'welcome':
      return tr.messages.welcome;
    case 'survey_done': {
      const plot = state.plots[ref];
      const soil = plot?.survey?.reported;
      return tr.messages.surveyDone(tr.plots.number(idNumber(ref)), soil ? tr.soil[soil] : '');
    }
    case 'construction_started': {
      const project = state.projects[ref];
      return tr.messages.constructionStarted(
        districtName(state, project?.districtId),
        project?.unitIds.length ?? 0,
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'site_event': {
      const project = state.projects[ref];
      const kind = message.detail as SiteEventKind;
      const event = project?.siteEvents.find((e) => e.atMs === message.atMs && e.kind === kind);
      const cost = message.amount ?? 0n;
      return tr.messages.siteEvent(
        districtName(state, project?.districtId),
        tr.siteEvents[kind],
        cost > 0n ? formatMoney(cost) : '',
        event?.delayDays ?? 0,
      );
    }
    case 'defects_found':
      return tr.messages.defectsFound(
        districtName(state, state.projects[ref]?.districtId),
        Number(message.detail ?? 0),
      );
    case 'complaint': {
      const unit = state.units[ref];
      return tr.messages.complaint(
        unit ? tr.unitType[unit.type] : '',
        districtName(state, unit?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'construction_done': {
      const project = state.projects[ref];
      return tr.messages.constructionDone(
        districtName(state, project?.districtId),
        project?.unitIds.length ?? 0,
      );
    }
    case 'unit_sold': {
      const unit = state.units[ref];
      return tr.messages.unitSold(
        unit ? tr.unitType[unit.type] : '',
        districtName(state, unit?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'rent_collected':
      return tr.messages.rentCollected(formatMoney(message.amount ?? 0n));
    case 'reputation': {
      const delta = Number(message.detail ?? 0);
      const district = districtName(state, state.projects[ref]?.districtId);
      const points = `${delta >= 0 ? '+' : '−'}${formatPercentBp(Math.abs(delta))}`;
      return delta >= 0
        ? tr.messages.reputationUp(district, points)
        : tr.messages.reputationDown(district, points);
    }
    case 'office_closed':
      return tr.messages.officeClosed(districtName(state, state.projects[ref]?.districtId));
    case 'loan_taken':
      return tr.messages.loanTaken(formatMoney(message.amount ?? 0n));
    case 'loan_repaid':
      return tr.messages.loanRepaid(formatMoney(message.amount ?? 0n));
    case 'loan_late':
      return tr.messages.loanLate(formatMoney(message.amount ?? 0n));
    case 'manager_report': {
      const counts = digestCounts(message.detail);
      const parts = DECISION_KINDS.filter((k) => counts[k] > 0)
        .map((k) => tr.messages.decisionCount[k](counts[k]))
        .join(', ');
      const spent = message.amount ?? 0n;
      return tr.messages.managerReport(parts, spent > 0n ? formatMoney(spent) : '');
    }
    case 'manager_level':
      return tr.messages.managerLevel(
        state.managers[ref]?.name ?? '',
        Number(message.detail ?? 0),
        formatMoney(message.amount ?? 0n),
      );
    case 'plot_bought':
      return tr.messages.plotBought(
        tr.plots.number(idNumber(ref)),
        districtName(state, state.plots[ref]?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    case 'rival_bought': {
      const plot = state.plots[ref];
      return tr.messages.rivalBought(
        rivalLabel(message.detail),
        tr.plots.number(idNumber(ref)),
        districtName(state, plot?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'contract_won': {
      const contract = state.contracts[ref];
      if (contract !== undefined && contract.client !== null) {
        return tr.messages.orderTaken(
          contract.client,
          tr.tenders.kinds[contract.kind],
          districtName(state, contract.districtId),
          formatMoney(contract.bid),
        );
      }
      const won = contract?.tenderId.startsWith('state:')
        ? tr.messages.stateContractWon
        : tr.messages.contractWon;
      return won(
        contract ? tr.tenders.kinds[contract.kind] : '',
        districtName(state, contract?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'contract_done': {
      const contract = state.contracts[ref];
      if (contract !== undefined && contract.client !== null) {
        return tr.messages.orderDone(
          contract.client,
          tr.tenders.kinds[contract.kind],
          districtName(state, contract.districtId),
          formatMoney(message.amount ?? 0n),
        );
      }
      return tr.messages.contractDone(
        contract ? tr.tenders.kinds[contract.kind] : '',
        districtName(state, contract?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'order_delayed': {
      const contract = state.contracts[ref];
      return tr.messages.orderDelayed(
        contract ? tr.tenders.kinds[contract.kind] : '',
        districtName(state, contract?.districtId),
        message.detail ?? '',
      );
    }
    case 'contract_late': {
      const contract = state.contracts[ref];
      const late =
        (contract?.client ?? null) === null ? tr.messages.contractLate : tr.messages.orderLate;
      return late(
        contract ? tr.tenders.kinds[contract.kind] : '',
        districtName(state, contract?.districtId),
        message.detail ?? '',
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'state_offer': {
      // "kind:districtId"
      const [kind = '', districtId] = (message.detail ?? '').split(':');
      return tr.messages.stateOffer(
        isContractKind(kind) ? tr.tenders.kinds[kind] : '',
        districtName(state, districtId),
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'dividend':
      return tr.messages.dividend(message.detail ?? '', formatMoney(message.amount ?? 0n));
    case 'tier_opened':
      return tr.messages.tierOpened(Number(message.detail ?? 0), formatMoney(message.amount ?? 0n));
    case 'facility_started':
      return tr.messages.facilityStarted(
        facilityName(state, ref),
        formatMoney(message.amount ?? 0n),
      );
    case 'facility_opened':
      return tr.messages.facilityOpened(
        facilityName(state, ref),
        formatMoney(message.amount ?? 0n),
      );
    case 'purchase':
      return tr.messages.purchase(productName(message.detail ?? ''));
    case 'task_done': {
      const task = taskOf(message.detail);
      if (task === null) return tr.messages.taskDoneShort;
      return tr.messages.taskDone(
        taskName(task.stat, task.target),
        taskReward(task.period, message.amount),
        task.xp,
      );
    }
    case 'season_tier':
      return tr.messages.seasonTier(Number(message.detail ?? 0));
    case 'season_pass':
      return tr.messages.seasonPass(Number(message.detail ?? 0) + 1);
    case 'research_done': {
      const [branch, level] = (message.detail ?? '').split(':');
      const name = isResearchId(branch) ? tr.research.branches[branch].name : '';
      return tr.messages.researchDone(name, Number(level ?? 0));
    }
    case 'card_earned':
      return tr.messages.cardEarned(landmarkName(message.detail));
    case 'set_done': {
      const [set, gold] = (message.detail ?? '').split(':');
      return tr.messages.setDone(isSetId(set) ? setName(set) : '', Number(gold ?? 0));
    }
    case 'achievement': {
      const [id, tier, gold] = (message.detail ?? '').split(':');
      return tr.messages.achievement(
        isAchievementId(id) ? tr.achievements.items[id].name : '',
        tr.achievements.tiers[Number(tier) - 1] ?? '',
        Number(gold ?? 0),
      );
    }
    case 'crisis': {
      const [kind, strength, days] = (message.detail ?? '').split(':');
      const pct = formatPercentBp(Number(strength ?? 0));
      return kind === 'rates'
        ? tr.messages.crisisRates(pct, Number(days ?? 0))
        : tr.messages.crisisMaterials(pct, Number(days ?? 0));
    }
    case 'quake': {
      const [province, magnitude, damaged] = (message.detail ?? '').split(':');
      return tr.messages.quake(
        findProvince(province ?? '')?.name ?? province ?? '',
        (Number(magnitude ?? 0) / 10).toLocaleString('tr-TR', { minimumFractionDigits: 1 }),
        Number(damaged ?? 0),
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'insurance_paid':
      return tr.messages.insurancePaid(formatMoney(message.amount ?? 0n));
    case 'holding_founded':
      return tr.messages.holdingFounded(
        Number(message.detail ?? 0),
        formatMoney(message.amount ?? 0n),
      );
    case 'boost_ended':
      return tr.messages.boostEnded(
        isBoostKind(message.detail) ? tr.store.boostNames[message.detail] : '',
      );
    case 'ad_reward':
      return message.detail === 'patron'
        ? tr.messages.adPatron(ADS.patronDays)
        : tr.messages.adCash(formatMoney(message.amount ?? 0n));
    case 'gift':
      return tr.messages.gift(ref, giftText(message));
    case 'support':
      return tr.messages.support(giftText(message));
    case 'renamed':
      return tr.messages.renamed(message.detail ?? '');
    case 'province_opened':
      return tr.messages.provinceOpened(
        findProvince(ref)?.name ?? ref,
        message.amount === null ? null : formatMoney(message.amount),
      );
    case 'country_opened':
      return tr.messages.countryOpened(
        countryName(message.detail),
        message.amount === null ? null : formatMoney(message.amount),
      );
    case 'money_sent':
      return tr.messages.moneySent(countryName(message.detail), formatMoney(message.amount ?? 0n));
    case 'money_received':
      return tr.messages.moneyReceived(
        countryName(message.detail),
        formatMoney(message.amount ?? 0n),
      );
    case 'protest_started': {
      const who = tr.investments.who[message.detail === 'villagers' ? 'villagers' : 'residents'];
      return tr.messages.protestStarted(
        who.charAt(0).toLocaleUpperCase('tr') + who.slice(1),
        facilityName(state, ref),
        formatMoney(message.amount ?? 0n),
      );
    }
    case 'protest_settled':
      return tr.messages.protestSettled(
        facilityName(state, ref),
        formatMoney(message.amount ?? 0n),
      );
    case 'protest_court':
      return tr.messages.protestCourt(
        facilityName(state, ref),
        formatMoney(message.amount ?? 0n),
        message.detail === 'auto',
      );
    case 'protest_cheated':
      return tr.messages.protestCheated(
        facilityName(state, ref),
        formatMoney(message.amount ?? 0n),
      );
    case 'court_verdict':
      return message.detail === 'won'
        ? tr.messages.courtWon(facilityName(state, ref))
        : tr.messages.courtLost(facilityName(state, ref), formatMoney(message.amount ?? 0n));
    case 'inspection_clean':
      return tr.messages.inspectionClean(facilityName(state, ref));
    case 'cheat_caught':
      return tr.messages.cheatCaught(
        facilityName(state, ref),
        formatMoney(message.amount ?? 0n),
        Number(message.detail ?? 0),
      );
    case 'facility_unsealed':
      return tr.messages.facilityUnsealed(facilityName(state, ref));
    case 'ban_appeal':
      return tr.messages.banAppeal(message.detail === 'won', formatMoney(message.amount ?? 0n));
    case 'ban_compensation':
      return tr.messages.banCompensation(formatMoney(message.amount ?? 0n));
    case 'improvement_started':
      return tr.messages.improvementStarted(
        districtName(state, ref),
        improvementName(message.detail),
        formatMoney(message.amount ?? 0n),
      );
    case 'improvement_done':
      return tr.messages.improvementDone(districtName(state, ref), improvementName(message.detail));
    case 'district_level':
      return tr.messages.districtLevel(districtName(state, ref), Number(message.detail ?? 0));
    case 'auction_open':
      return tr.messages.auctionOpen(
        rivalLabel(message.detail),
        tr.plots.number(idNumber(ref)),
        districtName(state, state.plots[ref]?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    case 'auction_won':
      return tr.messages.auctionWon(
        tr.plots.number(idNumber(ref)),
        districtName(state, state.plots[ref]?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    case 'auction_lost':
      return tr.messages.auctionLost(
        rivalLabel(message.detail),
        tr.plots.number(idNumber(ref)),
        districtName(state, state.plots[ref]?.districtId),
        formatMoney(message.amount ?? 0n),
      );
    case 'rival_bankrupt':
      return tr.messages.rivalBankrupt(rivalLabel(ref), Number(message.amount ?? 0n));
    case 'rival_refounded':
      return tr.messages.rivalRefounded(rivalLabel(ref), formatMoney(message.amount ?? 0n));
    case 'poach_offer':
      return tr.messages.poachOffer(
        rivalLabel(message.detail),
        state.managers[ref]?.name ?? '',
        formatMoney(message.amount ?? 0n),
      );
    case 'manager_kept':
      return tr.messages.managerKept(
        state.managers[ref]?.name ?? '',
        formatMoney(message.amount ?? 0n),
      );
    case 'waste_opened':
      return tr.messages.wasteOpened(message.amount === null ? null : formatMoney(message.amount));
    case 'waste_built':
      return tr.messages.wasteBuilt(Number(message.detail ?? 1));
    case 'waste_ended':
      return tr.messages.wasteEnded(state.districts[ref]?.name ?? ref);
    case 'waste_fine':
      return tr.messages.wasteFine(formatMoney(message.amount ?? 0n));
    case 'waste_complaint':
      return tr.messages.wasteComplaint(formatMoney(message.amount ?? 0n));
    case 'manager_poached': {
      const [rivalId, ...name] = (message.detail ?? '').split(':');
      return tr.messages.managerPoached(name.join(':'), rivalLabel(rivalId));
    }
  }
}
