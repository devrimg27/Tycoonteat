/**
 * Şirketim → Risk ve sigorta: the property cycle (phase, days to the next one, today's price and
 * demand), the crises running now, the last earthquakes, DASK per building (buy, renew, repair
 * damage) and şantiye all-risk per site. Crises come without warning; this tab only shows them.
 */
import { HOME_COUNTRY } from '@tycoon/economy';
import { useGame } from '../game/GameContext';
import { buildingRows, crisisRows, cycleView, quakeRows, siteRows } from '../game/hazards';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

function CycleCard() {
  const { state } = useGame();
  const view = cycleView(state);
  const text = tr.risk.cycle;
  return (
    <article className="card risk-card" data-testid="cycle-card">
      <div className="card-title">
        <h2>
          <Icon name="market" size={18} /> {text.title}
        </h2>
        <span className={`tag cycle-${view.phase}`} data-testid="cycle-phase">
          {text.phases[view.phase]}
        </span>
      </div>
      <div className="cycle-track" aria-hidden="true">
        {(['bottom', 'rise', 'peak', 'fall'] as const).map((p) => (
          <span key={p} className={p === view.phase ? 'on' : ''}>
            {text.phases[p]}
          </span>
        ))}
      </div>
      <dl className="risk-facts">
        <div>
          <dt>{text.price}</dt>
          <dd data-testid="cycle-price">{view.price}</dd>
        </div>
        <div>
          <dt>{text.demand}</dt>
          <dd data-testid="cycle-demand">{view.demand}</dd>
        </div>
        <div>
          <dt>{text.next}</dt>
          <dd data-testid="cycle-next">{text.days(view.daysToNext)}</dd>
        </div>
      </dl>
      <p className="muted small">{text.hint[view.phase]}</p>
    </article>
  );
}

function CrisisCard() {
  const { state } = useGame();
  const crises = crisisRows(state);
  const quakes = quakeRows(state);
  const text = tr.risk;
  return (
    <article className="card risk-card" data-testid="crisis-card">
      <div className="card-title">
        <h2>
          <Icon name="alert" size={18} /> {text.crisis.title}
        </h2>
      </div>
      {crises.length === 0 ? (
        <p className="small muted" data-testid="crisis-none">
          {text.crisis.none}
        </p>
      ) : (
        <ul className="risk-list">
          {crises.map((c, i) => (
            <li key={i} data-testid={`crisis-${c.kind}`}>
              <strong>{text.crisis.kinds[c.kind]}</strong>
              <span className="small">{c.text}</span>
              <span className="tag tag-red">{text.cycle.days(c.daysLeft)}</span>
            </li>
          ))}
        </ul>
      )}
      <h3 className="small">{text.quakes.title}</h3>
      {quakes.length === 0 ? (
        <p className="small muted">{text.quakes.none}</p>
      ) : (
        <ul className="risk-list">
          {quakes.map((q) => (
            <li key={q.atMs} data-testid="quake-row">
              <strong>{text.quakes.row(q.province, q.size)}</strong>
              <span className="small">
                {q.damaged === 0
                  ? text.quakes.noDamage
                  : text.quakes.damage(q.damaged, formatMoney(q.loss), formatMoney(q.paid))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{text.crisis.hint}</p>
    </article>
  );
}

function DaskCard() {
  const { state, act } = useGame();
  const rows = buildingRows(state);
  const text =
    state.country === HOME_COUNTRY ? tr.risk.dask : { ...tr.risk.dask, ...tr.risk.dask.abroad };
  return (
    <article className="card risk-card" data-testid="dask-card">
      <div className="card-title">
        <h2>
          <Icon name="building" size={18} /> {text.title}
        </h2>
      </div>
      <p className="muted small">{text.intro}</p>
      {rows.length === 0 ? (
        <p className="small muted">{text.none}</p>
      ) : (
        <ul className="risk-list">
          {rows.map((row) => (
            <li key={row.id} data-testid={`dask-${row.id}`}>
              <strong>{row.name}</strong>
              <span className="small">
                {text.risk[row.risk]} · {text.value(formatMoney(row.quote.value))}
              </span>
              {row.damage !== null ? (
                <>
                  <span className="tag tag-red" data-testid={`damage-${row.id}`}>
                    {text.damaged[row.damage.level]}
                  </span>
                  <button
                    type="button"
                    className="primary"
                    disabled={state.cash < row.damage.repairCost}
                    onClick={() => act({ type: 'repairDamage', buildingId: row.id })}
                    data-testid={`repair-${row.id}`}
                  >
                    {text.repair(formatMoney(row.damage.repairCost))}
                  </button>
                </>
              ) : null}
              {row.daysLeft !== null ? (
                <span className="tag tag-green" data-testid={`dask-left-${row.id}`}>
                  {text.left(row.daysLeft)}
                </span>
              ) : null}
              {row.quote.canBuy ? (
                <button
                  type="button"
                  className="primary"
                  disabled={state.cash < row.quote.premium}
                  onClick={() => act({ type: 'insureBuilding', buildingId: row.id })}
                  data-testid={`dask-buy-${row.id}`}
                >
                  {(row.daysLeft === null ? text.buy : text.renew)(formatMoney(row.quote.premium))}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

function SiteCard() {
  const { state, act } = useGame();
  const rows = siteRows(state);
  const text = tr.risk.site;
  return (
    <article className="card risk-card" data-testid="site-card">
      <div className="card-title">
        <h2>
          <Icon name="crane" size={18} /> {text.title}
        </h2>
      </div>
      <p className="muted small">{text.intro}</p>
      {rows.length === 0 ? (
        <p className="small muted">{text.none}</p>
      ) : (
        <ul className="risk-list">
          {rows.map((row) => (
            <li key={row.id} data-testid={`site-${row.id}`}>
              <strong>{row.name}</strong>
              {row.insured ? (
                <span className="tag tag-green">{text.insured(formatMoney(row.paid))}</span>
              ) : (
                <button
                  type="button"
                  className="primary"
                  disabled={state.cash < row.premium}
                  onClick={() => act({ type: 'insureSite', projectId: row.id })}
                  data-testid={`site-buy-${row.id}`}
                >
                  {text.buy(formatMoney(row.premium))}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="muted small">{state.country === HOME_COUNTRY ? text.sgk : text.social}</p>
    </article>
  );
}

export function RiskPanel() {
  return (
    <div className="risk-panel">
      <CycleCard />
      <CrisisCard />
      <DaskCard />
      <SiteCard />
    </div>
  );
}
