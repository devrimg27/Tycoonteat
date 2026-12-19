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
  },
};

export default config;
