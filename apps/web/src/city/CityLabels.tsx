/**
 * Name tags over the player's lots: number, stage and a progress ring for sites, a coin for
 * buildings that earn rent. Positions come from CSS variables the canvas updates on every camera
 * move, so moving the camera re-renders nothing. Tags let taps and drags through to the canvas,
 * so a tag never hides the building under it.
 */
import { memo } from 'react';
import { tr } from '../i18n/tr';
import { Icon } from '../components/Icon';
import { lotStageText } from './info';
import { isoPoint, lotHeight, type CityLot } from './scene';

/** Gap in world pixels between the top of what stands on a lot and its tag. */
const LIFT = 12;
/** Screen pixels kept free around a tag. */
const TAG_GAP = 3;

/** A tag on screen: its anchor (bottom centre), size and how much it matters. */
export interface TagBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Higher is shown first. */
  priority: number;
}

/**
 * Which tags to show so that none covers another: greedy by priority (then list order), keeping a
 * tag only if its box is clear of every tag kept so far. Tags hang above their anchor point.
 */
export function keepTags(tags: readonly TagBox[]): boolean[] {
  const order = tags
    .map((tag, i) => ({ tag, i }))
    .sort((a, b) => b.tag.priority - a.tag.priority || a.i - b.i);
  const kept: { l: number; r: number; t: number; b: number }[] = [];
  const keep = tags.map(() => false);
  for (const { tag, i } of order) {
    const box = {
      l: tag.x - tag.w / 2 - TAG_GAP,
      r: tag.x + tag.w / 2 + TAG_GAP,
      t: tag.y - tag.h - TAG_GAP,
      b: tag.y + TAG_GAP,
    };
    if (kept.every((k) => box.r <= k.l || box.l >= k.r || box.b <= k.t || box.t >= k.b)) {
      kept.push(box);
      keep[i] = true;
    }
  }
  return keep;
}

/** Priority of a tag: the selected lot, then sites, then buildings earning rent, then the rest. */
function tagPriority(el: HTMLElement): number {
  if (el.classList.contains('selected')) return 3;
  if (el.classList.contains('site')) return 2;
  return el.classList.contains('earning') ? 1 : 0;
}

/**
 * Hides the tags that would cover others at zoom `scale` (relative places only change with the
 * zoom, so panning never needs this). Hidden tags keep their size, so they can be measured.
 */
export function declutterTags(root: HTMLElement, scale: number): void {
  const els = [...root.querySelectorAll<HTMLElement>('.city-label')];
  const tags = els.map((el) => ({
    x: Number(el.style.getPropertyValue('--wx')) * scale,
    y: Number(el.style.getPropertyValue('--wy')) * scale,
    w: el.offsetWidth,
    h: el.offsetHeight,
    priority: tagPriority(el),
  }));
  const keep = keepTags(tags);
  els.forEach((el, i) => el.classList.toggle('culled', keep[i] !== true));
}

export const CityLabels = memo(function CityLabels({
  lots,
  selected,
}: {
  lots: readonly CityLot[];
  selected: string | null;
}) {
  return (
    <div className="city-labels" aria-hidden="true">
      <div className="city-labels-move">
        {lots.map((lot) => {
          const p = isoPoint(lot.gx, lot.gy);
          const site = lot.phase !== null;
          const percent = Math.floor(lot.progressBp / 100);
          return (
            <div
              key={lot.plotId}
              className={`city-label${site ? ' site' : ''}${lot.earning ? ' earning' : ''}${lot.plotId === selected ? ' selected' : ''}`}
              data-testid={`city-label-${lot.plotId}`}
              style={
                {
                  '--wx': p.x,
                  '--wy': p.y - lotHeight(lot) - (lot.crane ? 40 : 0) - LIFT,
                  '--p': percent,
                } as React.CSSProperties
              }
            >
              {site ? (
                <span className="city-ring">{percent}%</span>
              ) : (
                <span className="city-ring-icon">
                  <Icon
                    name={lot.earning ? 'cash' : lot.stage === 'empty' ? 'plots' : 'key'}
                    size={12}
                  />
                </span>
              )}
              <div>
                <strong>{tr.plots.number(lot.number)}</strong>
                <span>{lotStageText(lot)}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});
