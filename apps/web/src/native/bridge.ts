/**
 * What the app needs from the device: foreground and background, the Android back button, the
 * splash screen and local notifications. The browser build uses `webBridge`; the Capacitor app
 * uses `capacitorBridge` (capacitor.ts). Screens reach it through BridgeProvider.
 */
import type { Updater } from './updater';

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

/** A purchase the platform store made: its token goes to the server, which checks and grants it. */
export interface StorePurchase {
  platform: 'android' | 'ios';
  productId: string;
  token: string;
  /** For a province pack: the province it opens (chosen in the game, not known to the store). */
  target?: string;
}

/** The platform store and rewarded ads (only inside the mobile app). */
export interface Storefront {
  platform: 'android' | 'ios';
  /** Store prices by product id, in the player's currency, as the store shows them. */
  prices(productIds: readonly string[]): Promise<Record<string, string>>;
  /** Runs the store's purchase sheet; null when the player cancels it. */
  buy(productId: string, accountId: string): Promise<StorePurchase | null>;
  /** Purchases the store still holds undelivered (an app closed mid-purchase), to send again. */
  pending(): Promise<StorePurchase[]>;
  /**
   * Shows a rewarded ad the player asked for. The reward is paid by the server when the ad network
   * confirms it (signed callback), never on this answer; resolves to whether it was watched.
   */
  rewardedAd(kind: 'cash' | 'patron', accountId: string): Promise<boolean>;
}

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
  /** The store and rewarded ads, or null (the browser has neither). */
  store: Storefront | null;
  /** Updates of the app's own web part; null in a browser, which always loads the newest. */
  updates: Updater | null;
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
    store: null,
    updates: null,
  };
}
