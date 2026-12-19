/**
 * Şirketim → Hesap: the opt-in for "construction finished" notices. Off by default; turning it on
 * asks the phone's permission. In a browser there is no notifier, so the card says where it works.
 */
import { useEffect, useState } from 'react';
import { tr } from '../i18n/tr';
import { useBridge } from '../native/BridgeContext';
import { notifyEnabled, setNotifyEnabled } from '../native/notices';
import { Icon } from './Icon';

export function NotifyCard({
  storage = localStorage,
}: {
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}) {
  const { notifier } = useBridge();
  const [on, setOn] = useState(() => notifyEnabled(storage));
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);

  // A choice made while the permission was later taken away in the phone's settings shows as off.
  useEffect(() => {
    if (notifier === null || !on) return;
    let live = true;
    void notifier
      .permission()
      .then((p) => {
        if (live && p === 'denied') {
          setDenied(true);
          setOn(false);
          setNotifyEnabled(storage, false);
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [notifier, on, storage]);

  const toggle = async (want: boolean) => {
    if (notifier === null) return;
    setBusy(true);
    try {
      if (want && !(await notifier.request())) {
        setDenied(true);
        return;
      }
      setDenied(false);
      setNotifyEnabled(storage, want);
      setOn(want);
      if (!want) await notifier.cancelAll();
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="card notify-card" data-testid="notify-card">
      <h2>
        <Icon name="inbox" size={18} /> {tr.notify.title}
      </h2>
      {notifier === null ? (
        <p className="muted small" data-testid="notify-web">
          {tr.notify.webOnly}
        </p>
      ) : (
        <>
          <label className="switch-row">
            <input
              type="checkbox"
              role="switch"
              checked={on}
              disabled={busy}
              onChange={(e) => void toggle(e.target.checked)}
              data-testid="notify-toggle"
            />
            <span>{tr.notify.construction}</span>
          </label>
          <p className="muted small">{tr.notify.hint}</p>
          {denied && (
            <p className="notice warning small" data-testid="notify-denied">
              {tr.notify.denied}
            </p>
          )}
        </>
      )}
    </article>
  );
}
