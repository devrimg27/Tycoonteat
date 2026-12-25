import type { Closed } from '../game/GameContext';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';

/** Over everything while the game is closed to this player: what happened, why, until when. */
export function ClosedScreen({ closed }: { closed: Closed }) {
  const banned = closed.kind === 'BANNED';
  return (
    <div className="closed-screen" role="alertdialog" aria-modal="true" aria-labelledby="closed">
      <div className="card closed-card">
        <Icon name={banned ? 'alert' : 'crane'} size={34} />
        <h2 id="closed">{banned ? tr.closed.bannedTitle : tr.closed.maintenanceTitle}</h2>
        {closed.reason !== '' && (
          <p className="closed-reason">
            {banned ? tr.closed.reason(closed.reason) : closed.reason}
          </p>
        )}
        <p className="muted">
          {!banned
            ? tr.closed.maintenanceText
            : closed.untilMs === null
              ? tr.closed.forGood
              : tr.closed.until(
                  new Date(closed.untilMs).toLocaleString('tr-TR', {
                    dateStyle: 'long',
                    timeStyle: 'short',
                  }),
                )}
        </p>
      </div>
    </div>
  );
}
