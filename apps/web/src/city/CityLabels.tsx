/**
 * Name tags over the player's lots: number, stage and a progress ring for sites, a coin for
 * buildings that earn rent. Positions come from CSS variables the canvas updates on every camera
 * move, so moving the camera re-renders nothing.
 */
import { memo } from 'react';
import { tr } from '../i18n/tr';
import { Icon } from '../components/Icon';
import { lotStageText } from './info';
import { isoPoint, lotHeight, type CityLot } from './scene';

/** Gap in world pixels between the top of what stands on a lot and its tag. */
const LIFT = 12;

export const CityLabels = memo(function CityLabels({
  lots,
  selected,
  onSelect,
}: {
  lots: readonly CityLot[];
  selected: string | null;
  onSelect: (plotId: string) => void;
}) {
  return (
    <div className="city-labels" aria-hidden="true">
      {lots.map((lot) => {
        const p = isoPoint(lot.gx, lot.gy);
        const site = lot.phase !== null;
        const percent = Math.floor(lot.progressBp / 100);
        return (
          <div
            key={lot.plotId}
            className={`city-label${site ? ' site' : ''}${lot.plotId === selected ? ' selected' : ''}`}
            data-testid={`city-label-${lot.plotId}`}
            style={
              {
                '--wx': p.x,
                '--wy': p.y - lotHeight(lot) - (lot.crane ? 40 : 0) - LIFT,
                '--p': percent,
              } as React.CSSProperties
            }
            onClick={() => onSelect(lot.plotId)}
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
  );
});
