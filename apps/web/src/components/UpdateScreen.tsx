/**
 * Over everything when the server no longer understands this version. The app downloads the new
 * one and starts it; what only the store can bring is asked for there; a browser loads the page
 * again, which always brings the newest version.
 */
import { useEffect, useRef } from 'react';
import { tr } from '../i18n/tr';
import { useBridge } from '../native/BridgeContext';
import type { Updater } from '../native/updater';
import { useUpdate } from '../native/useUpdate';
import { Icon } from './Icon';

export const PLAY_URL = 'https://play.google.com/store/apps/details?id=com.tycoonteat.zenginler';
const RELOADED = 'update.reloadedAt';
/** A reload that did not help is not repeated by itself for this long. */
const RELOAD_AGAIN_MS = 60_000;
/** The new version may reach the server a little later than the refusal: look again this often. */
const LOOK_AGAIN_MS = 15_000;

/** Loads the page again, unless that was just tried; false then. */
export function reloadOnce(
  storage: Pick<Storage, 'getItem' | 'setItem'> = sessionStorage,
  reload: () => void = () => window.location.reload(),
  nowMs: number = Date.now(),
): boolean {
  if (nowMs - Number(storage.getItem(RELOADED) ?? 0) < RELOAD_AGAIN_MS) return false;
  storage.setItem(RELOADED, String(nowMs));
  reload();
  return true;
}

export function UpdateScreen() {
  const { native, updates, store } = useBridge();
  if (!native) return <BrowserUpdate />;
  if (updates === null) return <StoreUpdate android={store?.platform === 'android'} />;
  return <AppUpdate updates={updates} android={store?.platform === 'android'} />;
}

function Card({ title, text, children }: CardProps) {
  return (
    <div className="closed-screen" role="alertdialog" aria-modal="true" aria-labelledby="closed">
      <div className="card closed-card">
        <Icon name="crane" size={34} />
        <h2 id="closed">{title}</h2>
        <p className="muted">{text}</p>
        {children}
      </div>
    </div>
  );
}

interface CardProps {
  title: string;
  text: string;
  children?: React.ReactNode;
}

function BrowserUpdate() {
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    reloadOnce();
  }, []);
  return (
    <Card title={tr.update.browserTitle} text={tr.update.browserText}>
      <button type="button" className="primary" onClick={() => window.location.reload()}>
        {tr.update.restart}
      </button>
    </Card>
  );
}

function StoreUpdate({ android }: { android: boolean }) {
  return (
    <Card title={tr.update.storeTitle} text={tr.update.storeText}>
      {android && (
        <a className="button primary" href={PLAY_URL} target="_blank" rel="noreferrer">
          {tr.update.openStore}
        </a>
      )}
    </Card>
  );
}

function AppUpdate({ updates, android }: { updates: Updater; android: boolean }) {
  const state = useUpdate(updates);
  const { kind } = state;
  useEffect(() => {
    // The app looked at the start too, maybe before this version was offered.
    if (kind === 'ready') void updates.apply();
    else if (kind === 'idle') void updates.check();
  }, [updates, kind]);
  // Nothing newer yet, or no connection: look again.
  useEffect(() => {
    if (kind !== 'idle' && kind !== 'failed') return;
    const timer = window.setInterval(() => void updates.check(), LOOK_AGAIN_MS);
    return () => window.clearInterval(timer);
  }, [updates, kind]);

  if (state.kind === 'store') return <StoreUpdate android={android} />;
  if (state.kind === 'failed') {
    return (
      <Card title={tr.update.failedTitle} text={tr.update.failedText}>
        <button type="button" className="primary" onClick={() => void updates.retry()}>
          {tr.update.retry}
        </button>
      </Card>
    );
  }
  const percent = state.kind === 'downloading' ? state.percent : state.kind === 'ready' ? 100 : 0;
  return (
    <Card title={tr.update.title} text={tr.update.text}>
      <div
        className="update-bar"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={tr.update.title}
      >
        <span style={{ transform: `scaleX(${percent / 100})` }} />
      </div>
      <p className="update-percent">
        {state.kind === 'ready' ? tr.update.starting : tr.update.progress(percent)}
      </p>
    </Card>
  );
}
