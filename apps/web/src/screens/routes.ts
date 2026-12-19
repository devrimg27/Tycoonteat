/** Screen ids, their hash routes, nav labels and icons. */
import type { IconName } from '../components/Icon';
import { tr } from '../i18n/tr';

export const SCREENS = [
  'city',
  'plots',
  'projects',
  'market',
  'company',
  'rich',
  'tasks',
  'store',
] as const;
export type ScreenId = (typeof SCREENS)[number];

/** Screens in the left menu; the Mağaza opens from the gold chip in the top bar. */
export const NAV_SCREENS = SCREENS.filter((id) => id !== 'store');

export const SCREEN_META: Record<ScreenId, { label: string; icon: IconName; hash: string }> = {
  city: { label: tr.nav.city, icon: 'city', hash: '#/sehrim' },
  plots: { label: tr.nav.plots, icon: 'plots', hash: '#/arsalar' },
  projects: { label: tr.nav.projects, icon: 'projects', hash: '#/projeler' },
  market: { label: tr.nav.market, icon: 'market', hash: '#/piyasa' },
  company: { label: tr.nav.company, icon: 'company', hash: '#/sirketim' },
  rich: { label: tr.nav.rich, icon: 'rich', hash: '#/zenginler' },
  tasks: { label: tr.nav.tasks, icon: 'tasks', hash: '#/gorevler' },
  store: { label: tr.nav.store, icon: 'store', hash: '#/magaza' },
};

/** Screen for a location hash (sub-paths such as #/projeler/pr4 included); unknown hashes open Şehrim. */
export function screenFromHash(hash: string): ScreenId {
  const path = hash.split('/').slice(0, 2).join('/');
  return SCREENS.find((id) => SCREEN_META[id].hash === path) ?? 'city';
}
