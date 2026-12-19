/**
 * The bridge for where the app runs: inside the Capacitor app the native one (loaded only there,
 * so the browser build never pulls the plugins in), in a browser the page-visibility one.
 */
import { Capacitor } from '@capacitor/core';
import { webBridge, type NativeBridge } from './bridge';

export async function deviceBridge(
  isNative: () => boolean = () => Capacitor.isNativePlatform(),
): Promise<NativeBridge> {
  if (!isNative()) return webBridge();
  const { capacitorBridge } = await import('./capacitor');
  return capacitorBridge();
}
