/**
 * Zenginler → Rakipler: the rival holdings' construction companies that fight the company for
 * plots and tenders. Money and debt (interest paid up to now), plots they hold, how angry each is
 * with the company, and which ones went bankrupt and when they come back.
 */
import { useGame } from '../game/GameContext';
import { grudgePercent, rivalRows } from '../game/rivalry';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

export function RivalsPanel() {
  const { state } = useGame();
  const rows = rivalRows(state);
  const text = tr.rivals;
  return (
    <>
      <p className="muted small">{text.intro}</p>
      <div className="rival-grid" data-testid="rivals">
        {rows.map((r) => (
          <article
            key={r.id}
            className={`card rival-card${r.status === 'bankrupt' ? ' bankrupt' : ''}`}
            data-testid={`rival-${r.id}`}
          >
            <div className="card-title">
              <h2>{r.name}</h2>
              <span className={`tag ${r.status === 'active' ? 'tag-blue' : 'tag-red'}`}>
                {r.status === 'active' ? text.personality[r.personality] : text.bankrupt}
              </span>
            </div>
            {r.status === 'bankrupt' ? (
              <p className="small muted">{text.refounds(r.refoundDays ?? 0)}</p>
            ) : (
              <>
                <dl className="rival-facts">
                  <div>
                    <dt>{text.cash}</dt>
                    <dd>{formatMoney(r.cash)}</dd>
                  </div>
                  <div>
                    <dt>{text.debt}</dt>
                    <dd>{formatMoney(r.debt)}</dd>
                  </div>
                  <div>
                    <dt>{text.equity}</dt>
                    <dd className={r.equity < 0n ? 'bad' : undefined}>{formatMoney(r.equity)}</dd>
                  </div>
                  <div>
                    <dt>{text.plots}</dt>
                    <dd>{r.plots}</dd>
                  </div>
                </dl>
                <div
                  className="grudge-row"
                  title={`${text.grudge}: ${text.grudgeLevel(r.grudgeBp)}`}
                >
                  <span className="small">{text.grudge}</span>
                  <div className="meter grudge">
                    <div style={{ width: `${grudgePercent(r.grudgeBp)}%` }} />
                  </div>
                  <span className="small" data-testid="grudge">
                    {text.grudgeLevel(r.grudgeBp)}
                  </span>
                </div>
                {r.targets && (
                  <p className="small bad" data-testid="rival-targets">
                    <Icon name="alert" size={13} /> {text.targets}
                  </p>
                )}
              </>
            )}
            {r.bankruptcies > 0 && (
              <p className="small muted">{text.bankruptcies(r.bankruptcies)}</p>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
