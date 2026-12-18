import { formatTL, formatUSD } from '@tycoon/economy';
import { useMemo } from 'react';
import { gameDay, richList, unreadMessages, type RichListEntry } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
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

export function TopBar({
  inboxOpen,
  onToggleInbox,
}: {
  inboxOpen: boolean;
  onToggleInbox: () => void;
}) {
  const { state } = useGame();
  const unread = unreadMessages(state).length;
  const day = gameDay(state);
  // Net worth reads cash, plots, projects, units, districts and loans (interest by whole days);
  // the clock ticks every second but these change far less often.
  const player = useMemo(
    () => richList(state).find((e) => e.isPlayer) as RichListEntry,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.cash, state.plots, state.projects, state.units, state.districts, state.loans, day],
  );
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
          value={formatUSD(player.netWorthUsdCents)}
          testId="net-worth"
          tone="gold"
        />
        <Stat
          icon="rich"
          label={tr.top.rank}
          value={`#${formatCount(player.rank)}`}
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
