/** The device bridge and the last-seen store for the screens (the browser's by default). */
import { createContext, useContext, type ReactNode } from 'react';
import { webBridge, type NativeBridge } from './bridge';
import { indexedDbLastSeen, type LastSeenStore } from './lastSeen';

interface Device {
  bridge: NativeBridge;
  lastSeen: LastSeenStore;
}

const DeviceContext = createContext<Device | null>(null);

export function BridgeProvider({ bridge, lastSeen, children }: Device & { children: ReactNode }) {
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
