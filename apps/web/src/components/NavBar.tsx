import { tr } from '../i18n/tr';
import { NAV_SCREENS, SCREEN_META, type ScreenId } from '../screens/routes';
import { Icon } from './Icon';
import { useGame } from '../game/GameContext';
import { claimableTasks } from '../game/seasons';

export function NavBar({ current }: { current: ScreenId }) {
  const { state } = useGame();
  const ready = claimableTasks(state);
  return (
    <nav className="nav" aria-label="Ana menü">
      {NAV_SCREENS.map((id) => {
        const meta = SCREEN_META[id];
        return (
          <a
            key={id}
            href={meta.hash}
            className={`nav-item${id === current ? ' active' : ''}`}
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
