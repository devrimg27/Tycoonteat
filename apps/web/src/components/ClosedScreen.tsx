import type { Closed } from '../game/GameContext';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { UpdateScreen } from './UpdateScreen';

/** Over everything while the game is closed to this player: what happened, why, until when. */
export function ClosedScreen({ closed }: { closed: Closed }) {
  if (closed.kind === 'UPDATE_REQUIRED') return <UpdateScreen />;
  const banned = closed.kind === 'BANNED';
  const serverOld = closed.kind === 'SERVER_OLD';
  const title = serverOld ? tr.closed.serverOldTitle : tr.closed.maintenanceTitle;
  return (
    <div className="closed-screen" role="alertdialog" aria-modal="true" aria-labelledby="closed">
      <div className="card closed-card">
        <Icon name={banned ? 'alert' : 'crane'} size={34} />
        <h2 id="closed">{banned ? tr.closed.bannedTitle : title}</h2>
        {closed.reason !== '' && (
          <p className="closed-reason">
            {banned ? tr.closed.reason(closed.reason) : closed.reason}
          </p>
        )}
        <p className="muted">
          {!banned
            ? serverOld
              ? tr.closed.serverOldText
              : tr.closed.maintenanceText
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
