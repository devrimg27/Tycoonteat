import { useGame } from '../game/GameContext';
import { tr } from '../i18n/tr';

/** Inline, dismissible notice for a refused action. It sits in the flow and blocks nothing. */
export function ErrorNotice() {
  const { error, dismissError } = useGame();
  if (error === null) return null;
  const text = error === 'INSUFFICIENT_CASH' ? tr.errors.INSUFFICIENT_CASH : tr.errors.generic;
  return (
    <div className="notice warning" role="status">
      <span>{text}</span>
      <button
        type="button"
        className="icon-button"
        onClick={dismissError}
        aria-label={tr.inbox.close}
      >
        ×
      </button>
    </div>
  );
}
