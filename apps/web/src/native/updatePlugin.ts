/**
 * The app's updates through @capgo/capacitor-updater, in its manual mode: the plugin only
 * downloads, checks, unpacks and swaps bundles; which one is taken is decided in updater.ts.
 */
import { App } from '@capacitor/app';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { apiBase } from '../game/endpoint';
import { createUpdater, updateBase, type UpdatePlugin, type Updater } from './updater';

/** Set by vite.app.config.ts. */
declare const __BUILT_IN__: number;

/** The plugin's name for the web part inside the store app. */
const BUILT_IN_ID = 'builtin';

const plugin: UpdatePlugin = {
  async current() {
    const { bundle } = await CapacitorUpdater.current();
    return bundle.id === BUILT_IN_ID ? null : bundle.version;
  },
  async ids() {
    return (await CapacitorUpdater.list()).bundles.map((b) => b.id);
  },
  async download(url, version, sha256) {
    return (await CapacitorUpdater.download({ url, version, checksum: sha256 })).id;
  },
  start: (id) => CapacitorUpdater.set({ id }),
  async confirm() {
    await CapacitorUpdater.notifyAppReady();
  },
  onProgress(listener) {
    void CapacitorUpdater.addListener('download', ({ percent }) => listener(percent));
  },
  async build() {
    return Number((await App.getInfo()).build);
  },
};

/**
 * Null when the app was built without a server or without the owner's update key
 * (VITE_UPDATE_KEY): such an app only changes through the store.
 */
export function capacitorUpdater(
  api: string = apiBase(),
  publicKey: string = import.meta.env['VITE_UPDATE_KEY'] ?? '',
): Updater | null {
  if (api.startsWith('/') || publicKey === '') return null;
  return createUpdater({
    plugin,
    baseUrl: updateBase(api),
    publicKey,
    builtIn: __BUILT_IN__,
    storage: localStorage,
  });
}
