/** The device bridge and the last-seen store for the screens (the browser's by default). */
import { createContext, useContext, useEffect, type ReactNode } from 'react';
import { webBridge, type NativeBridge } from './bridge';
import { indexedDbLastSeen, type LastSeenStore } from './lastSeen';

interface Device {
  bridge: NativeBridge;
  lastSeen: LastSeenStore;
}

const DeviceContext = createContext<Device | null>(null);

/** Coming back to the app looks for an update again after this long. */
export const CHECK_AGAIN_MS = 30 * 60_000;

export function BridgeProvider({ bridge, lastSeen, children }: Device & { children: ReactNode }) {
  // A first screen is on, whichever it is: the splash screen can go, and this version works. It
  // must not wait for the server, or an update would be undone whenever the server is away.
  useEffect(() => {
    bridge.ready();
    const { updates } = bridge;
    if (updates === null) return;
    updates.confirm();
    let checkedAt = Date.now();
    void updates.check();
    return bridge.onResume(() => {
      if (Date.now() - checkedAt < CHECK_AGAIN_MS) return;
      checkedAt = Date.now();
      void updates.check();
    });
  }, [bridge]);
  return <DeviceContext.Provider value={{ bridge, lastSeen }}>{children}</DeviceContext.Provider>;
}

let fallback: Device | null = null;

function useDevice(): Device {
  const device = useContext(DeviceContext);
  if (device !== null) return device;
  fallback ??= { bridge: webBridge(), lastSeen: indexedDbLastSeen() };
  return fallback;
}

export function useBridge(): NativeBridge {
  return useDevice().bridge;
}

export function useLastSeen(): LastSeenStore {
  return useDevice().lastSeen;
}
