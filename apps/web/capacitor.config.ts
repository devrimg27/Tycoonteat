import type { CapacitorConfig } from '@capacitor/cli';

/** The Android and iOS wrapper of apps/web (see docs/RELEASE.md). */
const config: CapacitorConfig = {
  appId: 'com.tycoonteat.zenginler',
  appName: 'En Zenginler',
  webDir: 'dist-app',
  backgroundColor: '#1a120c',
  android: {
    // Debug builds can be inspected from chrome://inspect.
    webContentsDebuggingEnabled: true,
  },
  plugins: {
    SplashScreen: {
      // Hidden by the app once the first screen is drawn (bridge.ready()).
      launchAutoHide: false,
      backgroundColor: '#1a120c',
      showSpinner: false,
    },
    LocalNotifications: {
      smallIcon: 'ic_stat_notify',
      iconColor: '#FFC83A',
    },
    CapacitorUpdater: {
      // Updates come from the game's own server only, driven by src/native/updater.ts: the plugin
      // never asks Capgo's service for them and reports nothing to it.
      autoUpdate: false,
      updateUrl: '',
      statsUrl: '',
      channelUrl: '',
      allowModifyUrl: false,
      shakeMenu: false,
      // A bundle that has shown no screen after this long is undone.
      appReadyTimeout: 20_000,
      autoDeleteFailed: true,
      autoDeletePrevious: true,
      // A new version from the store runs its own web part again.
      resetWhenUpdate: true,
      httpsOnly: true,
    },
  },
};

export default config;
