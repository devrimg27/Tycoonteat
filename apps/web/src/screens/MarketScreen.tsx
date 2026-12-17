import { REFERENCE_USD_TRY_KURUS, UNIT_TYPES, formatTLFull } from '@tycoon/economy';
import { useGame } from '../game/GameContext';
import { listingsByDistrict } from '../game/ticker';
import { tr } from '../i18n/tr';

export function MarketScreen() {
  const { state } = useGame();
  const listings = listingsByDistrict(state);
  return (
    <section className="screen" aria-labelledby="market-title">
      <div className="screen-head">
        <h1 id="market-title">{tr.market.title}</h1>
        <p className="rate">
          {tr.market.referenceRate}: <strong>{formatTLFull(REFERENCE_USD_TRY_KURUS)}</strong>
        </p>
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
            {Object.values(state.districts).map((d) => (
              <tr key={d.id}>
                <td>{d.name}</td>
                <td className="num">{formatTLFull(d.landBasePricePerM2)}</td>
                {UNIT_TYPES.map((t) => (
                  <td key={t} className="num">
                    {formatTLFull(d.demand[t].pricePerM2)}
                  </td>
                ))}
                <td className="num">
                  {UNIT_TYPES.reduce((sum, t) => sum + d.demand[t].monthlyDemand, 0)}
                </td>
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
