import { useSyncExternalStore } from 'react';
import type { UpdateState, Updater } from './updater';

const IDLE: UpdateState = { kind: 'idle' };
const never = () => () => undefined;

/** What the updater is doing (idle without one). */
export function useUpdate(updates: Updater | null): UpdateState {
  return useSyncExternalStore(updates?.subscribe ?? never, updates?.state ?? (() => IDLE));
}
