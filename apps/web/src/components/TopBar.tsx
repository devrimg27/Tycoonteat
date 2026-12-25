import { formatUSD } from '@tycoon/economy';
import { useMemo } from 'react';
import { activeBoosts, gameDay, unreadMessages } from '@tycoon/game-core';
import { useBoard } from '../game/boards';
import { useGame } from '../game/GameContext';
import { RICH_LIST_MS, loadChallenge, loadRichList, myEntry } from '../screens/RichListScreen';
import { formatCount, formatPercentBp } from '../game/format';
import { formatMoney, moneySymbol, worthUsdCents } from '../game/money';
import type { Slot } from '../game/api';
import { tr } from '../i18n/tr';
import { SCREEN_META } from '../screens/routes';
import { BossAvatar } from './Avatar';
import { Icon, type IconName } from './Icon';

function Stat({
  icon,
  label,
  value,
  testId,
  tone,
  coin = false,
}: {
  icon: IconName;
  label: string;
  value: string;
  testId: string;
  tone: string;
  /** Drawn as the gold coin of the cash. */
  coin?: boolean;
}) {
  return (
    <div className={`stat tone-${tone}${coin ? ' stat-cash' : ''}`}>
      <span className="stat-icon" aria-hidden={coin}>
        {coin ? moneySymbol() : <Icon name={icon} size={16} />}
      </span>
      <div className="stat-text">
        <dt>{label}</dt>
        <dd data-testid={testId}>{value}</dd>
      </div>
    </div>
  );
}

/** The company's place: on the rich list, or on this week's board in the challenge. */
function useRank(slot: Slot): number | null {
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
    () => worthUsdCents(state),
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
      state.abroad,
      day,
    ],
  );
  const rank = useRank(slot);
  const boosted = activeBoosts(state).length > 0;
  return (
    <header className="topbar">
      <div className="brand" title={state.company.name}>
        <span
          className={`brand-avatar${state.cosmetics.frame === null ? '' : ` frame-${state.cosmetics.frame}`}`}
          data-testid="brand-avatar"
        >
          <BossAvatar />
        </span>
        <div className="brand-text">
          <span className="brand-name">{state.company.name}</span>
          <span className="brand-sub">
            {tr.top.reputation(
              formatPercentBp(state.reputationBp),
              state.cosmetics.title === null ? null : tr.seasons.cosmetics[state.cosmetics.title],
            )}
          </span>
          <div
            className="brand-bar"
            role="progressbar"
            aria-label={tr.top.reputationLabel}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(state.reputationBp / 100)}
          >
            <div style={{ width: `${state.reputationBp / 100}%` }} />
          </div>
        </div>
      </div>
      <dl className="stats">
        <Stat
          icon="cash"
          label={tr.top.cash}
          value={formatMoney(state.cash)}
          testId="cash"
          tone="green"
          coin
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
      <a
        href={SCREEN_META.store.hash}
        className="gold-chip"
        aria-label={tr.top.openStore(formatCount(state.premium.gold))}
        data-testid="gold-chip"
      >
        <span className="gold-coin" aria-hidden="true" />
        <span className="gold-count" data-testid="gold">
          {formatCount(state.premium.gold)}
        </span>
        {boosted && <Icon name="boost" size={14} />}
        <span className="gold-plus" aria-hidden="true">
          +
        </span>
      </a>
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
