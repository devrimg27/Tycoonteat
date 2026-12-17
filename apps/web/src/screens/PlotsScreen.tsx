import { useState } from 'react';
import { formatTL } from '@tycoon/economy';
import { idNumber, type Plot } from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatArea, formatDistance, formatEmsal } from '../game/format';
import { tr } from '../i18n/tr';

function soilText(plot: Plot): string {
  if (plot.survey === null) return tr.plots.noSurvey;
  if (plot.survey.status === 'pending' || plot.survey.reported === null)
    return tr.plots.surveyPending;
  return tr.soil[plot.survey.reported];
}

export function PlotsScreen() {
  const { state } = useGame();
  const [district, setDistrict] = useState<string | null>(null);
  const plots = Object.values(state.plots).filter(
    (p) => district === null || p.districtId === district,
  );
  return (
    <section className="screen" aria-labelledby="plots-title">
      <div className="screen-head">
        <h1 id="plots-title">{tr.plots.title}</h1>
        <div className="chips" role="group">
          <button
            type="button"
            className={`chip${district === null ? ' active' : ''}`}
            onClick={() => setDistrict(null)}
          >
            {tr.plots.all}
          </button>
          {Object.values(state.districts).map((d) => (
            <button
              key={d.id}
              type="button"
              className={`chip${district === d.id ? ' active' : ''}`}
              onClick={() => setDistrict(d.id)}
            >
              {d.name}
            </button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{tr.plots.plot}</th>
              <th>{tr.market.district}</th>
              <th className="num">{tr.plots.area}</th>
              <th className="num">{tr.plots.emsal}</th>
              <th className="num">{tr.plots.floors}</th>
              <th className="num">{tr.plots.metro}</th>
              <th>{tr.plots.corner}</th>
              <th>{tr.plots.soil}</th>
              <th className="num">{tr.plots.price}</th>
              <th>{tr.plots.status}</th>
            </tr>
          </thead>
          <tbody>
            {plots.map((p) => (
              <tr key={p.id} className={p.owner === 'player' ? 'mine' : undefined}>
                <td>#{idNumber(p.id)}</td>
                <td>{state.districts[p.districtId]?.name}</td>
                <td className="num">{formatArea(p.spec.areaM2)}</td>
                <td className="num">{formatEmsal(p.spec.emsalBp)}</td>
                <td className="num">{p.spec.floorLimit}</td>
                <td className="num">{formatDistance(p.spec.metroDistanceM)}</td>
                <td>{p.spec.isCorner ? tr.plots.yes : tr.plots.no}</td>
                <td>{soilText(p)}</td>
                <td className="num">{formatTL(p.askingPrice)}</td>
                <td>
                  <span className={`tag ${p.owner === 'player' ? 'tag-blue' : 'tag-yellow'}`}>
                    {p.owner === 'player' ? tr.plots.owned : tr.plots.forSale}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
