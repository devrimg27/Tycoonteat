/** Screen ids, their hash routes, nav labels and icons. */
import cityIcon from '../assets/placeholder/icons/city.svg';
import plotsIcon from '../assets/placeholder/icons/plots.svg';
import projectsIcon from '../assets/placeholder/icons/projects.svg';
import marketIcon from '../assets/placeholder/icons/market.svg';
import companyIcon from '../assets/placeholder/icons/company.svg';
import richIcon from '../assets/placeholder/icons/rich.svg';
import { tr } from '../i18n/tr';

export const SCREENS = ['city', 'plots', 'projects', 'market', 'company', 'rich'] as const;
export type ScreenId = (typeof SCREENS)[number];

export const SCREEN_META: Record<ScreenId, { label: string; icon: string; hash: string }> = {
  city: { label: tr.nav.city, icon: cityIcon, hash: '#/sehrim' },
  plots: { label: tr.nav.plots, icon: plotsIcon, hash: '#/arsalar' },
  projects: { label: tr.nav.projects, icon: projectsIcon, hash: '#/projeler' },
  market: { label: tr.nav.market, icon: marketIcon, hash: '#/piyasa' },
  company: { label: tr.nav.company, icon: companyIcon, hash: '#/sirketim' },
  rich: { label: tr.nav.rich, icon: richIcon, hash: '#/zenginler' },
};

/** Screen for a location hash; unknown hashes open Şehrim. */
export function screenFromHash(hash: string): ScreenId {
  return SCREENS.find((id) => SCREEN_META[id].hash === hash) ?? 'city';
}
