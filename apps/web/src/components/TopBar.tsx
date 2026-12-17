import { formatTL, formatUSD } from '@tycoon/economy';
import { gameDay, netWorthUsdCents, playerRank, unreadMessages } from '@tycoon/game-core';
import inboxIcon from '../assets/placeholder/icons/inbox.svg';
import { useGame } from '../game/GameContext';
import { formatCount } from '../game/format';
import { tr } from '../i18n/tr';

export function TopBar({
  inboxOpen,
  onToggleInbox,
}: {
  inboxOpen: boolean;
  onToggleInbox: () => void;
}) {
  const { state } = useGame();
  const unread = unreadMessages(state).length;
  return (
    <header className="topbar">
      <div className="brand" title={state.company.name}>
        {state.company.name}
      </div>
      <dl className="stats">
        <div className="stat">
          <dt>{tr.top.cash}</dt>
          <dd data-testid="cash">{formatTL(state.cash)}</dd>
        </div>
        <div className="stat">
          <dt>{tr.top.netWorth}</dt>
          <dd data-testid="net-worth">{formatUSD(netWorthUsdCents(state))}</dd>
        </div>
        <div className="stat">
          <dt>{tr.top.rank}</dt>
          <dd data-testid="rank">#{formatCount(playerRank(state))}</dd>
        </div>
        <div className="stat">
          <dt>{tr.top.day}</dt>
          <dd data-testid="day">{formatCount(gameDay(state) + 1)}</dd>
        </div>
      </dl>
      <button
        type="button"
        className={`inbox-button${inboxOpen ? ' active' : ''}`}
        onClick={onToggleInbox}
        aria-label={`${tr.top.inbox}: ${tr.top.unread(unread)}`}
        aria-expanded={inboxOpen}
      >
        <img src={inboxIcon} alt="" width={22} height={22} />
        {unread > 0 && (
          <span className="badge" data-testid="unread">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
    </header>
  );
}
