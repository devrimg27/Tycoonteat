/**
 * Sales card of a project: asking price per unit type with the expected sale time, the sales
 * office with its agents and waiting buyers, and the negotiation with a walk-in buyer (the same
 * engine as plot owners, buyer side). All maths comes from packages/economy via game-core.
 */
import { useState } from 'react';
import {
  BUYER_NEGOTIATION,
  DEMAND,
  SALES_OFFICE,
  officeMonthlyPayroll,
  salesOfficeCost,
} from '@tycoon/economy';
import {
  PRICING_RANGE_BP,
  buyersWaiting,
  idNumber,
  nextBuyerAtMs,
  type GameState,
  type Project,
  type SalesOffice,
} from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { formatPercentBp } from '../game/format';
import { askForBp, daysFromNow, typeQuotes } from '../game/sales';
import { buyerDialogue, buyerTraitHint, pickLine, traitName } from '../i18n/dialogue.tr';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { OwnerAvatar, moodFor } from './OwnerAvatar';
import { formatMoney, formatMoneyFull } from '../game/money';

const PRICE_STEP_BP = 100;
const ASK_STEP_BP = 50;

type Result = { kind: 'sold'; price: bigint } | { kind: 'left' };

function Pricing({ state, project }: { state: GameState; project: Project }) {
  const { act } = useGame();
  const quotes = typeQuotes(state, project);
  return (
    <div className="pricing">
      <h3>{tr.sales.pricing}</h3>
      <p className="muted small">{tr.sales.pricingHint}</p>
      <ul className="price-rows">
        {quotes.map((q) => (
          <li key={q.type} data-testid={`pricing-${q.type}`}>
            <span className="price-type">{tr.unitType[q.type]}</span>
            <div className="stepper">
              <button
                type="button"
                className="ghost"
                aria-label={tr.sales.lower(tr.unitType[q.type])}
                disabled={q.premiumBp - PRICE_STEP_BP < PRICING_RANGE_BP.min}
                onClick={() =>
                  act({
                    type: 'setPricing',
                    projectId: project.id,
                    unitType: q.type,
                    premiumBp: q.premiumBp - PRICE_STEP_BP,
                  })
                }
              >
                −
              </button>
              <span className={`premium ${q.premiumBp > 0 ? 'up' : q.premiumBp < 0 ? 'down' : ''}`}>
                {tr.sales.premium(q.premiumBp)}
              </span>
              <button
                type="button"
                className="ghost"
                aria-label={tr.sales.raise(tr.unitType[q.type])}
                disabled={q.premiumBp + PRICE_STEP_BP > PRICING_RANGE_BP.max}
                onClick={() =>
                  act({
                    type: 'setPricing',
                    projectId: project.id,
                    unitType: q.type,
                    premiumBp: q.premiumBp + PRICE_STEP_BP,
                  })
                }
              >
                +
              </button>
            </div>
            {q.left === 0 ? (
              <span className="muted small price-quote">{tr.sales.noneLeft}</span>
            ) : (
              <span className="price-quote">
                <strong>{formatMoney(q.price)}</strong>
                <span className="muted small">{tr.sales.sellsIn(q.days)}</span>
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Office({
  state,
  project,
  office,
}: {
  state: GameState;
  project: Project;
  office: SalesOffice;
}) {
  const { act } = useGame();
  const waiting = buyersWaiting(state, project);
  const nextAt = nextBuyerAtMs(state, project);
  return (
    <div className="office" data-testid="sales-office">
      <div className="office-row">
        <span className="small">{tr.sales.agents}</span>
        <div className="stepper">
          <button
            type="button"
            className="ghost"
            aria-label={tr.sales.removeAgent}
            disabled={office.agents <= 1}
            onClick={() =>
              act({ type: 'setAgents', projectId: project.id, agents: office.agents - 1 })
            }
          >
            −
          </button>
          <span className="agents" data-testid="agents">
            {Array.from({ length: office.agents }, (_, i) => (
              <Icon key={i} name="people" size={15} />
            ))}
          </span>
          <button
            type="button"
            className="ghost"
            aria-label={tr.sales.addAgent}
            disabled={office.agents >= SALES_OFFICE.maxAgents}
            onClick={() =>
              act({ type: 'setAgents', projectId: project.id, agents: office.agents + 1 })
            }
          >
            +
          </button>
        </div>
        <span className="muted small">
          {tr.sales.payroll(formatMoney(officeMonthlyPayroll(office.agents)))}
        </span>
      </div>
      <div className="office-row">
        <span className="small">{tr.sales.waiting}</span>
        <span
          className="seats"
          data-testid="buyers-waiting"
          aria-label={`${tr.sales.waiting}: ${waiting}`}
        >
          {Array.from({ length: SALES_OFFICE.maxWaitingLeads }, (_, i) => (
            <span key={i} className={`seat${i < waiting ? ' full' : ''}`} />
          ))}
        </span>
        <span className="muted small">
          {nextAt === null ? tr.sales.roomFull : tr.sales.nextBuyer(daysFromNow(state, nextAt))}
        </span>
      </div>
      {office.talk === null && <p className="muted small">{tr.sales.talkHint}</p>}
      <button
        type="button"
        className="link close-office"
        onClick={() => act({ type: 'closeSalesOffice', projectId: project.id })}
      >
        {tr.sales.closeOffice}
      </button>
    </div>
  );
}

function BuyerTalkPanel({
  state,
  project,
  office,
  onResult,
}: {
  state: GameState;
  project: Project;
  office: SalesOffice;
  onResult: (result: Result) => void;
}) {
  const { act } = useGame();
  const [bp, setBp] = useState(11_000);
  const talk = office.talk;
  if (talk === null) return null;
  const n = talk.negotiator;
  const unit = state.units[talk.unitId];
  const lines = buyerDialogue[n.trait];
  const seed = idNumber(talk.unitId) + n.patience;
  const bid = formatMoney(n.currentAsk);
  const outcome = talk.lastOutcome;
  const line =
    outcome?.kind === 'counter'
      ? pickLine(lines.counter, seed)(bid)
      : outcome?.kind === 'insulted'
        ? pickLine(lines.insulted, seed)(bid)
        : pickLine(lines.greeting, seed)(bid);
  const mood = moodFor(n.patience, n.maxPatience);
  const ask = askForBp(n.currentAsk, bp);

  const askAt = async (amount: bigint) => {
    const next = await act({ type: 'askBuyer', projectId: project.id, ask: amount });
    if (next !== null && next.projects[project.id]?.salesOffice?.talk === null) {
      const sold = next.units[talk.unitId]?.status === 'listed';
      onResult(
        sold
          ? { kind: 'sold', price: next.units[talk.unitId]?.sale?.price ?? 0n }
          : { kind: 'left' },
      );
    }
  };

  return (
    <div className="buyer-talk" data-testid="buyer-talk">
      <div className="owner-head">
        <OwnerAvatar name={talk.name} trait={n.trait} mood={mood} size={56} />
        <div>
          <strong>{talk.name}</strong>
          <p className="muted small">
            {unit === undefined ? '' : tr.sales.buyerFor(tr.unitType[unit.type], idNumber(unit.id))}
          </p>
          <span className="trait">{traitName[n.trait]}</span>
          <span className="muted small"> {buyerTraitHint[n.trait]}</span>
        </div>
      </div>
      <div className="patience" aria-label={`${tr.deal.patience}: ${n.patience}/${n.maxPatience}`}>
        <span className="small">{tr.deal.patience}</span>
        {Array.from({ length: n.maxPatience }, (_, i) => (
          <span key={i} className={`heart${i < n.patience ? ' full' : ''}`}>
            <Icon name="heart" size={13} />
          </span>
        ))}
      </div>
      <p className={`bubble mood-${mood}`} data-testid="buyer-line" aria-live="polite">
        {line}
      </p>
      <div className="ask-row">
        <span className="muted small">{tr.sales.bid}</span>
        <strong data-testid="buyer-bid">{bid}</strong>
      </div>
      {talk.lastAsk !== null && (
        <p className="muted small">{tr.sales.lastAsk(formatMoney(talk.lastAsk))}</p>
      )}
      <label className="offer-label" htmlFor="ask-slider">
        <span className="muted small">{tr.sales.yourAsk}</span>
        <strong data-testid="buyer-ask">{formatMoneyFull(ask)}</strong>
        <span className="muted small">{tr.sales.ofBid(formatPercentBp(bp))}</span>
      </label>
      <input
        id="ask-slider"
        type="range"
        aria-label={tr.sales.slider}
        min={10_000}
        max={BUYER_NEGOTIATION.maxAskShareBp}
        step={ASK_STEP_BP}
        value={bp}
        onChange={(e) => setBp(Number(e.target.value))}
      />
      <div className="deal-actions">
        <button type="button" className="primary" onClick={() => askAt(ask)}>
          <Icon name="handshake" size={16} /> {tr.sales.ask}
        </button>
        <button type="button" onClick={() => askAt(n.currentAsk)}>
          {tr.sales.acceptBid}
        </button>
        <button
          type="button"
          className="link walk"
          onClick={() => {
            void act({ type: 'endBuyerTalk', projectId: project.id });
            onResult({ kind: 'left' });
          }}
        >
          {tr.sales.endTalk}
        </button>
      </div>
    </div>
  );
}

export function SalesPanel({ project }: { project: Project }) {
  const { state, act } = useGame();
  const [result, setResult] = useState<Result | null>(null);
  const office = project.salesOffice;
  const hasUnsold = project.unitIds.some((id) => state.units[id]?.status === 'unsold');
  return (
    <article className="card sales-card" data-testid="sales-card">
      <div className="card-title">
        <h2>
          <Icon name="cash" size={16} /> {tr.sales.title}
        </h2>
      </div>
      <div className="sales-grid">
        <Pricing state={state} project={project} />
        <div className="office-box">
          <h3>{tr.sales.office}</h3>
          {office === null ? (
            <>
              <p className="muted small">{tr.sales.officeHint}</p>
              <button
                type="button"
                className="ghost"
                disabled={!hasUnsold}
                onClick={() => act({ type: 'openSalesOffice', projectId: project.id })}
              >
                <Icon name="company" size={15} />{' '}
                {tr.sales.openOffice(formatMoney(salesOfficeCost(project.unitIds.length)))}
              </button>
            </>
          ) : (
            <Office state={state} project={project} office={office} />
          )}
          {result !== null && (office === null || office.talk === null) && (
            <p
              className={`small result ${result.kind === 'sold' ? 'good' : 'bad'}`}
              data-testid="talk-result"
            >
              {result.kind === 'sold'
                ? tr.sales.sold(formatMoney(result.price), DEMAND.minDaysToSell)
                : tr.sales.left}
            </p>
          )}
        </div>
      </div>
      {office !== null && office.talk !== null && (
        <BuyerTalkPanel
          key={office.talk.unitId + office.leadsAnchorMs}
          state={state}
          project={project}
          office={office}
          onResult={setResult}
        />
      )}
    </article>
  );
}
