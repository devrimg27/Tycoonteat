/**
 * The isometric city canvas (PixiJS). Loaded lazily so the renderer is its own chunk. Draws the
 * lots it is given, keeps the selection highlighted and reports taps on lots.
 */
import { useEffect, useRef, useState } from 'react';
import { tr } from '../i18n/tr';
import { CityLabels } from './CityLabels';
import { CityEngine } from './engine';
import {
  lotAt,
  plotNeighbourAt,
  TILE_H,
  type CityLayout,
  type CityLot,
  type Neighbour,
  type View,
} from './scene';

/** Below this zoom only the labels of active sites stay, so a large company stays readable. */
const FAR_SCALE = 0.55;
/** World y of the district's far corner: the backdrop's shore line is pinned there. */
const HORIZON_Y = -TILE_H / 2;

export interface CityViewProps {
  lots: readonly CityLot[];
  layout: CityLayout;
  /** The district's other plots: rival buildings and lots for sale (tappable too). */
  neighbours: readonly Neighbour[];
  selected: string | null;
  onSelect: (plotId: string | null) => void;
  label: string;
  /** The camera goes back to the first view when this changes (another district). */
  sceneId: string;
}

export default function CityView({
  lots,
  layout,
  neighbours,
  selected,
  onSelect,
  label,
  sceneId,
}: CityViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<CityEngine | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  // Latest props for the engine's callbacks, which are created once.
  const latest = useRef({ lots, neighbours, onSelect });
  useEffect(() => {
    latest.current = { lots, neighbours, onSelect };
  });

  useEffect(() => {
    const el = host.current as HTMLDivElement;
    let cancelled = false;
    let created: CityEngine | null = null;
    CityEngine.create(el, {
      onTap: (x, y) => {
        const { lots: shownLots, neighbours: others, onSelect: select } = latest.current;
        select(lotAt(shownLots, x, y)?.plotId ?? plotNeighbourAt(others, x, y)?.plotId ?? null);
      },
      // Written straight to the elements: a React render per pointer move would cost frames.
      onView: (v: View) => {
        el.setAttribute('data-view', `${v.scale} ${v.x} ${v.y}`);
        el.style.setProperty('--vs', String(v.scale));
        el.style.setProperty('--vx', String(v.x));
        el.style.setProperty('--vy', String(v.y));
        el.style.setProperty('--hz', String(v.y + HORIZON_Y * v.scale));
        el.querySelector('.city-labels')?.setAttribute('data-far', String(v.scale < FAR_SCALE));
      },
    }).then(
      (e) => {
        if (cancelled) {
          e.destroy();
          return;
        }
        created = e;
        e.app.canvas.setAttribute('aria-hidden', 'true');
        el.prepend(e.app.canvas);
        engine.current = e;
        setStatus('ready');
      },
      () => {
        if (!cancelled) setStatus('failed');
      },
    );
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => engine.current?.resize(el.clientWidth, el.clientHeight));
    observer?.observe(el);
    return () => {
      cancelled = true;
      observer?.disconnect();
      created?.destroy();
      engine.current = null;
    };
  }, []);

  // The scene shown last, to tell a new district from an update of the same one.
  const shown = useRef<string | null>(null);
  useEffect(() => {
    if (status !== 'ready') return;
    engine.current?.setScene(lots, layout, neighbours, shown.current !== sceneId);
    shown.current = sceneId;
  }, [status, lots, layout, neighbours, sceneId]);

  useEffect(() => {
    if (status === 'ready') engine.current?.setSelected(selected);
  }, [status, selected, lots, neighbours]);

  return (
    <div
      ref={host}
      className="city-view"
      role="img"
      aria-label={label}
      data-testid="city-view"
      data-status={status}
    >
      <div className="city-sky" aria-hidden="true" />
      {status === 'loading' && <p className="city-status">{tr.city.loading}</p>}
      {status === 'failed' && <p className="city-status">{tr.city.failed}</p>}
      {status === 'ready' && <CityLabels lots={lots} selected={selected} onSelect={onSelect} />}
      {status === 'ready' && (
        <div className="city-zoom">
          <button
            type="button"
            aria-label={tr.city.zoomIn}
            onClick={() => engine.current?.zoom(1.4)}
          >
            +
          </button>
          <button
            type="button"
            aria-label={tr.city.zoomOut}
            onClick={() => engine.current?.zoom(1 / 1.4)}
          >
            −
          </button>
          <button type="button" aria-label={tr.city.fit} onClick={() => engine.current?.fit()}>
            ⤢
          </button>
        </div>
      )}
    </div>
  );
}
