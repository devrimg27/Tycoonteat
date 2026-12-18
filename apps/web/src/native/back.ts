/**
 * The Android back button. Open layers (a card, the inbox) close first, newest first; then a
 * sub-view goes up one level (#/projeler/pr4 → #/projeler), a screen goes to Şehrim, and on
 * Şehrim the app goes to the background.
 */
import { useEffect } from 'react';
import { SCREEN_META } from '../screens/routes';

const layers: (() => void)[] = [];

/** While `open`, the back button calls `close` (newest layer first). */
export function useBackLayer(open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    layers.push(close);
    return () => {
      const at = layers.lastIndexOf(close);
      if (at >= 0) layers.splice(at, 1);
    };
  }, [open, close]);
}

/** Where back goes from a location hash; null on the home screen. */
export function backTarget(hash: string): string | null {
  const parts = hash
    .replace(/^#\/?/, '')
    .split('/')
    .filter((p) => p !== '');
  if (parts.length > 1) return `#/${parts.slice(0, -1).join('/')}`;
  const home = SCREEN_META.city.hash;
  if (parts.length === 0 || `#/${parts[0] ?? ''}` === home) return null;
  return home;
}

/** One press of the back button. */
export function handleBack(location: { hash: string }, exit: () => void): void {
  const close = layers.at(-1);
  if (close !== undefined) {
    close();
    return;
  }
  const target = backTarget(location.hash);
  if (target === null) exit();
  else location.hash = target;
}
