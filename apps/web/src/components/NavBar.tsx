import { tr } from '../i18n/tr';
import { NAV_SCREENS, SCREEN_META, type ScreenId } from '../screens/routes';
import { Icon } from './Icon';
import { useGame } from '../game/GameContext';
import { useMemo } from 'react';
import { claimableRewards } from '../game/collections';
import { gameDay } from '@tycoon/game-core';

export function NavBar({ current }: { current: ScreenId }) {
  const { state } = useGame();
  const day = gameDay(state);
  // The wealth achievement reads net worth, so this is counted again only when something that can
  // finish a reward changed, or a new game day began.
  const ready = useMemo(
    () => claimableRewards(state),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      state.tasks,
      state.stats,
      state.collections,
      state.achievements,
      state.provinces,
      state.holding,
      state.cash,
      day,
    ],
  );
  return (
    <nav className="nav" aria-label="Ana menü">
      {NAV_SCREENS.map((id) => {
        const meta = SCREEN_META[id];
        return (
          <a
            key={id}
            href={meta.hash}
            className={`nav-item${id === (current === 'world' ? 'plots' : current) ? ' active' : ''}`}
            aria-current={id === current ? 'page' : undefined}
          >
            <Icon name={meta.icon} size={22} />
            {id === 'tasks' && ready > 0 && (
              <span
                className="nav-badge"
                data-testid="tasks-ready"
                aria-label={tr.seasons.claimable(ready)}
              >
                {ready}
              </span>
            )}
            <span>{meta.label}</span>
          </a>
        );
      })}
    </nav>
  );
}
