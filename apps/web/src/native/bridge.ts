/**
 * What the app needs from the device: foreground and background, the Android back button, the
 * splash screen and local notifications. The browser build uses `webBridge`; the Capacitor app
 * uses `capacitorBridge` (capacitor.ts). Screens reach it through BridgeProvider.
 */

/** A local notification to show at a real time. */
export interface ScheduledNotice {
  /** Stable positive integer id (the platform replaces a notice with the same id). */
  id: number;
  title: string;
  body: string;
  /** Real time to show it, ms since epoch. */
  atMs: number;
}

export type NoticePermission = 'granted' | 'denied' | 'prompt';

export interface Notifier {
  permission(): Promise<NoticePermission>;
  /** Asks the player; resolves to whether notices may be shown. */
  request(): Promise<boolean>;
  /** Replaces every pending notice of this app with `notices`. */
  replaceAll(notices: readonly ScheduledNotice[]): Promise<void>;
  cancelAll(): Promise<void>;
}

export type Unsubscribe = () => void;

export interface NativeBridge {
  /** True inside the mobile app. */
  native: boolean;
  /** The app came back to the foreground. */
  onResume(listener: () => void): Unsubscribe;
  /** The app is going to the background. */
  onPause(listener: () => void): Unsubscribe;
  /** The Android back button (never fires in a browser). */
  onBack(listener: () => void): Unsubscribe;
  /** Leaves the app (Android: to the home screen, the app keeps running). */
  exit(): void;
  /** The first screen is ready: hide the splash screen. */
  ready(): void;
  /** Local notifications, or null where the platform has none. */
  notifier: Notifier | null;
}

/** The browser: foreground and background from the page's visibility; no back button. */
export function webBridge(doc: Document = document): NativeBridge {
  const onVisibility = (visible: boolean) => (listener: () => void) => {
    const handler = () => {
      if ((doc.visibilityState === 'visible') === visible) listener();
    };
    doc.addEventListener('visibilitychange', handler);
    return () => doc.removeEventListener('visibilitychange', handler);
  };
  return {
    native: false,
    onResume: onVisibility(true),
    onPause: onVisibility(false),
    onBack: () => () => undefined,
    exit: () => undefined,
    ready: () => undefined,
    notifier: null,
  };
}
