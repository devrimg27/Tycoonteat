import { formatTL, formatUSD } from '@tycoon/economy';
import { useMemo } from 'react';
import { gameDay, netWorthUsdCents, unreadMessages } from '@tycoon/game-core';
import { useBoard } from '../game/boards';
import { useGame } from '../game/GameContext';
import { RICH_LIST_MS, loadChallenge, loadRichList, myEntry } from '../screens/RichListScreen';
import { formatCount } from '../game/format';
import { tr } from '../i18n/tr';
import { Icon, type IconName } from './Icon';

function Stat({
  icon,
  label,
  value,
  testId,
  tone,
}: {
  icon: IconName;
  label: string;
  value: string;
  testId: string;
  tone: string;
}) {
  return (
    <div className={`stat tone-${tone}`}>
      <span className="stat-icon">
        <Icon name={icon} size={16} />
      </span>
      <div className="stat-text">
        <dt>{label}</dt>
        <dd data-testid={testId}>{value}</dd>
      </div>
    </div>
  );
}

/** The company's place: on the rich list, or on this week's board in the challenge. */
function useRank(slot: 'main' | 'challenge'): number | null {
  const rich = useBoard(loadRichList, RICH_LIST_MS);
  const challenge = useBoard(loadChallenge, RICH_LIST_MS);
  if (slot === 'challenge') {
    const board = challenge.data;
    if (board === null) return null;
    return (board.entries.find((e) => e.you) ?? board.you)?.rank ?? null;
  }
  return rich.data === null ? null : (myEntry(rich.data)?.rank ?? null);
}

export function TopBar({
  inboxOpen,
  onToggleInbox,
}: {
  inboxOpen: boolean;
  onToggleInbox: () => void;
}) {
  const { state, slot } = useGame();
  const unread = unreadMessages(state).length;
  const day = gameDay(state);
  // Net worth reads cash, plots, projects, units, districts, loans (interest by whole days),
  // holdings, shares and contracts; the state is new on every sync but these change less often.
  const worthUsd = useMemo(
    () => netWorthUsdCents(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      state.cash,
      state.plots,
      state.projects,
      state.units,
      state.districts,
      state.loans,
      state.market,
      state.holdings,
      state.stocks,
      state.shares,
      state.contracts,
      day,
    ],
  );
  const rank = useRank(slot);
  return (
    <header className="topbar">
      <div className="brand" title={state.company.name}>
        <span className="brand-mark" aria-hidden="true">
          <Icon name="crane" size={18} />
        </span>
        <span className="brand-name">{state.company.name}</span>
      </div>
      <dl className="stats">
        <Stat
          icon="cash"
          label={tr.top.cash}
          value={formatTL(state.cash)}
          testId="cash"
          tone="green"
        />
        <Stat
          icon="worth"
          label={tr.top.netWorth}
          value={formatUSD(worthUsd)}
          testId="net-worth"
          tone="gold"
        />
        <Stat
          icon="rich"
          label={tr.top.rank}
          value={rank === null ? '—' : `#${formatCount(rank)}`}
          testId="rank"
          tone="purple"
        />
        <Stat icon="day" label={tr.top.day} value={formatCount(day + 1)} testId="day" tone="blue" />
      </dl>
      <button
        type="button"
        className={`inbox-button${inboxOpen ? ' active' : ''}`}
        onClick={onToggleInbox}
        aria-label={`${tr.top.inbox}: ${tr.top.unread(unread)}`}
        aria-expanded={inboxOpen}
      >
        <Icon name="inbox" size={20} />
        {unread > 0 && (
          <span className="badge" data-testid="unread">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
    </header>
  );
}
