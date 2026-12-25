/**
 * The Capacitor app's bridge: app state and back button from @capacitor/app, the splash screen
 * and local notifications from their plugins. Loaded only inside the app (see main.tsx).
 */
import { App } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { capacitorStorefront } from './storefront';
import { capacitorUpdater } from './updatePlugin';
import type { NativeBridge, NoticePermission, Notifier, Unsubscribe } from './bridge';

function listen(add: () => Promise<{ remove: () => Promise<void> }>): Unsubscribe {
  const handle = add();
  return () => {
    void handle.then((h) => h.remove());
  };
}

function permissionOf(display: string): NoticePermission {
  if (display === 'granted') return 'granted';
  if (display === 'denied') return 'denied';
  return 'prompt';
}

const notifier: Notifier = {
  async permission() {
    return permissionOf((await LocalNotifications.checkPermissions()).display);
  },
  async request() {
    return (await LocalNotifications.requestPermissions()).display === 'granted';
  },
  async replaceAll(notices) {
    await notifier.cancelAll();
    if (notices.length === 0) return;
    await LocalNotifications.schedule({
      notifications: notices.map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        schedule: { at: new Date(n.atMs), allowWhileIdle: true },
      })),
    });
  },
  async cancelAll() {
    const { notifications } = await LocalNotifications.getPending();
    if (notifications.length > 0) await LocalNotifications.cancel({ notifications });
  },
};

export function capacitorBridge(): NativeBridge {
  return {
    native: true,
    onResume: (listener) => listen(() => App.addListener('resume', listener)),
    onPause: (listener) => listen(() => App.addListener('pause', listener)),
    onBack: (listener) => listen(() => App.addListener('backButton', listener)),
    exit: () => void App.minimizeApp(),
    ready: () => void SplashScreen.hide(),
    notifier,
    store: capacitorStorefront(Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'),
    updates: capacitorUpdater(),
  };
}
