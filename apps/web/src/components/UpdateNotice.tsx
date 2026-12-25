/** A line over the screen when a new version is downloaded: the player may take it now or later. */
import { useState } from 'react';
import { tr } from '../i18n/tr';
import { useBridge } from '../native/BridgeContext';
import { useUpdate } from '../native/useUpdate';

export function UpdateNotice() {
  const { updates } = useBridge();
  const state = useUpdate(updates);
  const [later, setLater] = useState(false);
  const [starting, setStarting] = useState(false);
  if (updates === null || state.kind !== 'ready' || later) return null;
  const restart = () => {
    setStarting(true);
    void updates.apply().finally(() => setStarting(false));
  };
  return (
    <div className="notice update-notice" role="status" data-testid="update-notice">
      <span>{starting ? tr.update.starting : tr.update.ready}</span>
      <span className="update-actions">
        <button type="button" className="primary" disabled={starting} onClick={restart}>
          {tr.update.restart}
        </button>
        <button type="button" className="ghost" disabled={starting} onClick={() => setLater(true)}>
          {tr.update.later}
        </button>
      </span>
    </div>
  );
}
