import { REFERENCE_USD_TRY_KURUS, UNIT_TYPES, formatTL, formatTLFull } from '@tycoon/economy';
import { Icon } from '../components/Icon';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { districtMonthlyDemand } from '../game/plots';
import { listingsByDistrict } from '../game/ticker';
import { tr } from '../i18n/tr';

/** Bar width in percent of the largest value (integer maths on bigint prices). */
export function barPercent(value: bigint, max: bigint): number {
  return max <= 0n ? 0 : Number((value * 1_000n) / max) / 10;
}

export function MarketScreen() {
  const { state } = useGame();
  const listings = listingsByDistrict(state);
  const districts = Object.values(state.districts);
  const maxPrice = districts.reduce(
    (m, d) => (d.demand['2+1'].pricePerM2 > m ? d.demand['2+1'].pricePerM2 : m),
    0n,
  );
  const maxDemand = Math.max(0, ...districts.map((d) => districtMonthlyDemand(state, d.id)));
  return (
    <section className="screen" aria-labelledby="market-title">
      <div className="screen-head">
        <h1 id="market-title">{tr.market.title}</h1>
        <p className="rate">
          <Icon name="cash" size={16} />
          {tr.market.referenceRate}: <strong>{formatTLFull(REFERENCE_USD_TRY_KURUS)}</strong>
        </p>
      </div>
      <div className="card-grid two">
        <article className="card chart-card">
          <h2>{tr.market.priceChart}</h2>
          <ul className="bars">
            {districts.map((d) => (
              <li key={d.id}>
                <span className="bar-label">{d.name}</span>
                <div className="bar">
                  <div
                    style={{
                      width: `${barPercent(d.demand['2+1'].pricePerM2, maxPrice)}%`,
                      background: districtColor(d.id),
                    }}
                  />
                </div>
                <span className="bar-value">{formatTL(d.demand['2+1'].pricePerM2)}</span>
              </li>
            ))}
          </ul>
        </article>
        <article className="card chart-card">
          <h2>{tr.market.demandChart}</h2>
          <ul className="bars">
            {districts.map((d) => {
              const demand = districtMonthlyDemand(state, d.id);
              return (
                <li key={d.id}>
                  <span className="bar-label">{d.name}</span>
                  <div className="bar">
                    <div
                      className="striped"
                      style={{
                        width: `${maxDemand === 0 ? 0 : (demand * 100) / maxDemand}%`,
                        background: districtColor(d.id),
                      }}
                    />
                  </div>
                  <span className="bar-value">{demand}</span>
                </li>
              );
            })}
          </ul>
        </article>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>{tr.market.district}</th>
              <th className="num">{tr.market.landPrice}</th>
              {UNIT_TYPES.map((t) => (
                <th key={t} className="num">
                  {tr.market.pricePerM2(tr.unitType[t])}
                </th>
              ))}
              <th className="num">{tr.market.demand}</th>
              <th className="num">{tr.market.listings}</th>
            </tr>
          </thead>
          <tbody>
            {districts.map((d) => (
              <tr key={d.id}>
                <td>
                  <span className="dot" style={{ background: districtColor(d.id) }} />
                  {d.name}
                </td>
                <td className="num">{formatTLFull(d.landBasePricePerM2)}</td>
                {UNIT_TYPES.map((t) => (
                  <td key={t} className="num">
                    {formatTLFull(d.demand[t].pricePerM2)}
                  </td>
                ))}
                <td className="num">{districtMonthlyDemand(state, d.id)}</td>
                <td className="num">{listings[d.id] ?? 0}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">{tr.market.referenceNote}</p>
    </section>
  );
}
