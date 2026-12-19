import { NAV_SCREENS, SCREEN_META, type ScreenId } from '../screens/routes';
import { Icon } from './Icon';

export function NavBar({ current }: { current: ScreenId }) {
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
            <span>{meta.label}</span>
          </a>
        );
      })}
    </nav>
  );
}
