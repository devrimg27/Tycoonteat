/**
 * Monochrome icon drawn from a placeholder SVG file as a CSS mask, so it takes the text colour of
 * its parent. Real art replaces the files in assets/placeholder/icons without code changes.
 */
import alert from '../assets/placeholder/icons/alert.svg';
import area from '../assets/placeholder/icons/area.svg';
import boost from '../assets/placeholder/icons/boost.svg';
import building from '../assets/placeholder/icons/building.svg';
import cash from '../assets/placeholder/icons/cash.svg';
import city from '../assets/placeholder/icons/city.svg';
import company from '../assets/placeholder/icons/company.svg';
import corner from '../assets/placeholder/icons/corner.svg';
import crane from '../assets/placeholder/icons/crane.svg';
import day from '../assets/placeholder/icons/day.svg';
import demand from '../assets/placeholder/icons/demand.svg';
import emsal from '../assets/placeholder/icons/emsal.svg';
import floors from '../assets/placeholder/icons/floors.svg';
import handshake from '../assets/placeholder/icons/handshake.svg';
import heart from '../assets/placeholder/icons/heart.svg';
import inbox from '../assets/placeholder/icons/inbox.svg';
import key from '../assets/placeholder/icons/key.svg';
import market from '../assets/placeholder/icons/market.svg';
import metro from '../assets/placeholder/icons/metro.svg';
import plots from '../assets/placeholder/icons/plots.svg';
import people from '../assets/placeholder/icons/people.svg';
import projects from '../assets/placeholder/icons/projects.svg';
import rain from '../assets/placeholder/icons/rain.svg';
import rich from '../assets/placeholder/icons/rich.svg';
import recycle from '../assets/placeholder/icons/recycle.svg';
import research from '../assets/placeholder/icons/research.svg';
import soil from '../assets/placeholder/icons/soil.svg';
import star from '../assets/placeholder/icons/star.svg';
import store from '../assets/placeholder/icons/store.svg';
import tasks from '../assets/placeholder/icons/tasks.svg';
import title from '../assets/placeholder/icons/title.svg';
import world from '../assets/placeholder/icons/world.svg';
import worth from '../assets/placeholder/icons/worth.svg';
import wrench from '../assets/placeholder/icons/wrench.svg';

export const ICONS = {
  alert,
  area,
  boost,
  building,
  cash,
  city,
  company,
  corner,
  crane,
  day,
  demand,
  emsal,
  floors,
  handshake,
  heart,
  inbox,
  key,
  market,
  metro,
  people,
  plots,
  projects,
  rain,
  recycle,
  research,
  rich,
  soil,
  star,
  store,
  tasks,
  title,
  world,
  worth,
  wrench,
} as const;

export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const url = `url("${ICONS[name]}")`;
  return (
    <span
      className="icon"
      aria-hidden="true"
      style={{ width: size, height: size, maskImage: url, WebkitMaskImage: url }}
    />
  );
}
