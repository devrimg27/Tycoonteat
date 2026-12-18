/**
 * Opt-in local notices for constructions that finish while the app is in the background. The
 * player's choice is kept on the device; notices are scheduled when the app goes to the background
 * and cancelled when it comes back (the screen shows the news itself then).
 */
import { DISTRICTS, constructionAlerts, type GameState } from '@tycoon/game-core';
import { tr } from '../i18n/tr';
import type { Notifier, ScheduledNotice } from './bridge';

export const NOTIFY_KEY = 'tycoon.notifyConstruction';
/** Platforms limit pending notices; the soonest ones are kept. */
export const MAX_NOTICES = 32;
const FIRST_ID = 1_000;

type KeyStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function notifyEnabled(storage: KeyStore): boolean {
  return storage.getItem(NOTIFY_KEY) === 'on';
}

export function setNotifyEnabled(storage: KeyStore, on: boolean): void {
  if (on) storage.setItem(NOTIFY_KEY, 'on');
  else storage.removeItem(NOTIFY_KEY);
}

/** The notices for `state`, seen at real time `realNowMs`. */
export function constructionNotices(state: GameState, realNowMs: number): ScheduledNotice[] {
  return constructionAlerts(state)
    .slice(0, MAX_NOTICES)
    .map((alert, i) => ({
      id: FIRST_ID + i,
      title: tr.notify.doneTitle,
      body: tr.messages.constructionDone(
        DISTRICTS.find((d) => d.id === alert.districtId)?.name ?? alert.districtId,
        alert.units,
      ),
      atMs: realNowMs + alert.inMs,
    }));
}

/** Schedules the notices if the player opted in and allowed them; otherwise clears any left. */
export async function scheduleNotices(
  notifier: Notifier,
  storage: KeyStore,
  state: GameState,
  realNowMs: number,
): Promise<void> {
  if (!notifyEnabled(storage) || (await notifier.permission()) !== 'granted') {
    await notifier.cancelAll();
    return;
  }
  await notifier.replaceAll(constructionNotices(state, realNowMs));
}
