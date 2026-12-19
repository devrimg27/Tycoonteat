/**
 * Şirketim → Yatırımlar: the big investments beyond housing. Five tiers of facilities, each tier
 * opened with a licence once the company runs a facility of the tier below and has the reputation.
 * Every figure (cost, monthly income, payback, yield) comes from packages/economy via game-core.
 */
import {
  INVESTMENT_TIERS,
  annualYieldBp,
  formatTL,
  investmentPaybackDays,
  tierKinds,
  type InvestmentKind,
} from '@tycoon/economy';
import {
  facilitiesMonthlyIncome,
  facilitiesOf,
  facilitiesValue,
  facilityQuote,
  nextTierCheck,
  type Facility,
  type GameState,
} from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';

/** Whole game days until a facility opens (0 once open). */
export function daysToOpen(state: Pick<GameState, 'nowMs' | 'msPerGameDay'>, f: Facility): number {
  if (f.status === 'open') return 0;
  return Math.max(0, Math.ceil((f.opensAtMs - state.nowMs) / state.msPerGameDay));
}

/** The company's facilities: those being built first (soonest opening), then the open ones. */
export function sortedFacilities(state: Pick<GameState, 'facilities'>): Facility[] {
  return Object.values(state.facilities).sort((a, b) => {
    if (a.status !== b.status) return a.status === 'building' ? -1 : 1;
    return a.opensAtMs - b.opensAtMs || a.id.localeCompare(b.id);
  });
}

function FacilityCard({ kind, unlocked }: { kind: InvestmentKind; unlocked: boolean }) {
  const { state, act } = useGame();
  const quote = facilityQuote(state, kind);
  const owned = facilitiesOf(state, kind);
  const canPay = state.cash >= quote.cost;
  return (
    <div className={`facility${unlocked ? '' : ' locked'}`} data-testid={`facility-${kind}`}>
      <div className="facility-head">
        <strong>{tr.investments.kinds[kind]}</strong>
        <span className="muted small">{tr.investments.owned(owned)}</span>
      </div>
      <dl className="mini-stats">
        <div>
          <dt>{tr.investments.cost}</dt>
          <dd>{formatTL(quote.cost)}</dd>
        </div>
        <div>
          <dt>{tr.investments.monthly}</dt>
          <dd className="good">{formatTL(quote.monthlyIncome)}</dd>
        </div>
        <div>
          <dt>{tr.investments.payback}</dt>
          <dd>{tr.investments.days(investmentPaybackDays(quote.cost, quote.monthlyIncome))}</dd>
        </div>
        <div>
          <dt>{tr.investments.yield}</dt>
          <dd>{formatPercentBp(annualYieldBp(quote.cost, quote.monthlyIncome))}</dd>
        </div>
        <div>
          <dt>{tr.investments.build}</dt>
          <dd>{tr.investments.days(quote.buildDays)}</dd>
        </div>
      </dl>
      <button
        type="button"
        className="primary"
        disabled={!unlocked || !canPay}
        title={!unlocked ? tr.errors.TIER_LOCKED : !canPay ? tr.errors.INSUFFICIENT_CASH : ''}
        onClick={() => void act({ type: 'buildFacility', kind })}
      >
        {tr.investments.buildButton}
      </button>
    </div>
  );
}

function NextTierCard() {
  const { state, act } = useGame();
  const check = nextTierCheck(state);
  if (check === null) {
    return (
      <article className="card tier-next" data-testid="next-tier">
        <h2>
          <Icon name="rich" size={16} /> {tr.investments.title}
        </h2>
        <p className="good">{tr.investments.allOpen}</p>
      </article>
    );
  }
  const needs = [
    { ok: check.runsPrevious, text: tr.investments.needRuns(check.tier - 1) },
    {
      ok: check.reputationOk,
      text: tr.investments.needReputation(formatPercentBp(check.minReputationBp)),
    },
    { ok: check.cashOk, text: tr.investments.needCash(formatTL(check.fee)) },
  ];
  const ready = needs.every((n) => n.ok);
  return (
    <article className="card tier-next" data-testid="next-tier">
      <div className="card-title">
        <h2>
          <Icon name="key" size={16} /> {tr.investments.nextTier(check.tier)}
        </h2>
        <span className="tag tag-yellow">{tr.investments.tierNames[check.tier]}</span>
      </div>
      <ul className="checklist">
        {needs.map((n) => (
          <li key={n.text} className={n.ok ? 'good' : 'bad'}>
            <span aria-hidden>{n.ok ? '✓' : '✗'}</span> {n.text}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="primary"
        disabled={!ready}
        onClick={() => void act({ type: 'openTier', tier: check.tier })}
      >
        {tr.investments.openTier} · {formatTL(check.fee)}
      </button>
    </article>
  );
}

function YourFacilities() {
  const { state } = useGame();
  const list = sortedFacilities(state);
  return (
    <article className="card" data-testid="your-facilities">
      <h2>
        <Icon name="building" size={16} /> {tr.investments.yours}
      </h2>
      <dl className="rows">
        <div>
          <dt>{tr.investments.totalMonthly}</dt>
          <dd className="good" data-testid="facilities-monthly">
            {formatTL(facilitiesMonthlyIncome(state))}
          </dd>
        </div>
        <div>
          <dt>{tr.investments.totalValue}</dt>
          <dd>{formatTL(facilitiesValue(state))}</dd>
        </div>
      </dl>
      {list.length === 0 ? (
        <p className="muted small">{tr.investments.none}</p>
      ) : (
        <ul className="facility-list">
          {list.map((f) => (
            <li key={f.id} className={f.status}>
              <Icon name={f.status === 'open' ? 'building' : 'crane'} size={14} />{' '}
              {f.status === 'open'
                ? tr.investments.running(tr.investments.kinds[f.kind], formatTL(f.monthlyIncome))
                : tr.investments.building(tr.investments.kinds[f.kind], daysToOpen(state, f))}
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function InvestmentsPanel() {
  const { state } = useGame();
  const tiers = Array.from({ length: INVESTMENT_TIERS }, (_, i) => i + 1);
  return (
    <div className="investments">
      <p className="muted small intro">{tr.investments.intro}</p>
      <div className="card-grid two">
        <NextTierCard />
        <YourFacilities />
      </div>
      {tiers.map((tier) => {
        const unlocked = tier <= state.investmentTier;
        return (
          <section
            key={tier}
            className={`card tier-card${unlocked ? '' : ' locked'}`}
            data-testid={`tier-${tier}`}
          >
            <div className="card-title">
              <h2>
                {tr.investments.tier(tier)} · {tr.investments.tierNames[tier]}
              </h2>
              <span className={`tag ${unlocked ? 'tag-green' : 'tag-red'}`}>
                {unlocked ? tr.investments.open : tr.investments.locked}
              </span>
            </div>
            <div className="facility-grid">
              {tierKinds(tier).map((kind) => (
                <FacilityCard key={kind} kind={kind} unlocked={unlocked} />
              ))}
            </div>
          </section>
        );
      })}
      <p className="muted small">{tr.investments.nextCopy}</p>
    </div>
  );
}
