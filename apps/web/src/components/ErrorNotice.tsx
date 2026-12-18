import { useGame } from '../game/GameContext';
import { tr } from '../i18n/tr';

/** Turkish text for an action error code. */
export function errorText(code: string): string {
  return (tr.errors as Record<string, string>)[code] ?? tr.errors.generic;
}

/** Inline, dismissible notice for a refused action. It sits in the flow and blocks nothing. */
export function ErrorNotice() {
  const { error, dismissError } = useGame();
  if (error === null) return null;
  return (
    <div className="notice warning" role="status">
      <span>{errorText(error)}</span>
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
