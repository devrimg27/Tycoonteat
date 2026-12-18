/** Turkish text of inbox messages, built from structured game-core messages. */
import { formatTL } from '@tycoon/economy';
import { idNumber, type GameState, type InboxMessage } from '@tycoon/game-core';
import { tr } from '../i18n/tr';

function districtName(state: GameState, districtId: string | undefined): string {
  return (districtId === undefined ? undefined : state.districts[districtId]?.name) ?? '';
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
        formatTL(message.amount ?? 0n),
      );
    }
    case 'rent_collected':
      return tr.messages.rentCollected(formatTL(message.amount ?? 0n));
    case 'plot_bought':
      return tr.messages.plotBought(
        tr.plots.number(idNumber(ref)),
        districtName(state, state.plots[ref]?.districtId),
        formatTL(message.amount ?? 0n),
      );
  }
}
