/**
 * Şirketim → Yatırımlar: the big investments beyond housing. Five tiers of facilities, each tier
 * opened with a licence once the company runs a facility of the tier below and has the reputation.
 * A facility goes in a district its location rule allows; energy and heavy industry may meet a
 * protest, answered here, and a company caught cheating sees its ban here. Every figure comes from
 * packages/economy via game-core.
 */
import { useState } from 'react';
import {
  HOME_COUNTRY,
  INVESTMENT_TIERS,
  OWN_MATERIALS,
  PROTESTS,
  SANCTIONS,
  annualYieldBp,
  detectionChanceBp,
  investmentPaybackDays,
  siteRule,
  tierKinds,
  type CountryId,
  type InvestmentKind,
} from '@tycoon/economy';
import {
  allowedDistricts,
  banAppealFee,
  banCompensationCost,
  banLeftMs,
  facilitiesMonthlyIncome,
  facilitiesOf,
  facilitiesValue,
  facilityQuote,
  findProvince,
  isBanned,
  kindBanned,
  nextTierCheck,
  openProtest,
  protestQuote,
  siteCheck,
  type Facility,
  type GameState,
} from '@tycoon/game-core';
import { suppliedMaterial } from '../game/desk';
import { useGame } from '../game/GameContext';
import { formatCount, formatPercentBp } from '../game/format';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

/** Whole game days until a facility opens (0 once open). */
export function daysToOpen(state: Pick<GameState, 'nowMs' | 'msPerGameDay'>, f: Facility): number {
  if (f.status === 'open') return 0;
  return daysUntil(state, f.opensAtMs);
}

/** Whole game days until `atMs` (rounded up, never negative). */
export function daysUntil(state: Pick<GameState, 'nowMs' | 'msPerGameDay'>, atMs: number): number {
  return Math.max(0, Math.ceil((atMs - state.nowMs) / state.msPerGameDay));
}

const STATUS_ORDER: Record<Facility['status'], number> = { building: 0, sealed: 1, open: 2 };

/** The company's facilities: those being built first (soonest opening), then sealed, then open. */
export function sortedFacilities(state: Pick<GameState, 'facilities'>): Facility[] {
  return Object.values(state.facilities).sort((a, b) => {
    if (a.status !== b.status) return STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    return a.opensAtMs - b.opensAtMs || a.id.localeCompare(b.id);
  });
}

/** Where a kind may be built, in words (Turkish). */
export function siteRuleText(kind: InvestmentKind, country: CountryId = HOME_COUNTRY): string {
  const rule = siteRule(kind, country);
  if (rule === null) return tr.investments.rule.homeOnly;
  const parts: string[] = [];
  if (rule.provinces !== undefined) {
    parts.push(
      tr.investments.rule.provinces(
        rule.provinces.map((id) => findProvince(id)?.name ?? id).join(', '),
      ),
    );
  }
  if (rule.sizes !== undefined) parts.push(tr.investments.rule.sizes);
  if (rule.minPopulation !== undefined) {
    parts.push(tr.investments.rule.population(formatCount(rule.minPopulation)));
  }
  if (rule.maxDensity !== undefined) {
    parts.push(tr.investments.rule.density(formatCount(rule.maxDensity)));
  }
  return parts.length === 0 ? tr.investments.rule.anywhere : parts.join(' ');
}

/** Opened districts that allow `kind`, the lowest protest risk first (then the state's order). */
export function siteChoices(state: GameState, kind: InvestmentKind): string[] {
  const ids = allowedDistricts(state, kind);
  const risk = new Map(ids.map((id) => [id, siteCheck(state, kind, id).protestChanceBp]));
  return ids
    .map((id, i) => ({ id, i }))
    .sort((a, b) => (risk.get(a.id) as number) - (risk.get(b.id) as number) || a.i - b.i)
    .map((x) => x.id);
}

/** First letter in Turkish upper case. */
function sentence(text: string): string {
  return text.charAt(0).toLocaleUpperCase('tr-TR') + text.slice(1);
}

function districtLabel(state: GameState, districtId: string): string {
  return state.districts[districtId]?.name ?? districtId;
}

function whoText(villagers: boolean): string {
  return tr.investments.who[villagers ? 'villagers' : 'residents'];
}

function FacilityCard({ kind, unlocked }: { kind: InvestmentKind; unlocked: boolean }) {
  const { state, act } = useGame();
  const quote = facilityQuote(state, kind);
  const owned = facilitiesOf(state, kind);
  const choices = siteChoices(state, kind);
  const [picked, setPicked] = useState<string | null>(null);
  const districtId = picked !== null && choices.includes(picked) ? picked : (choices[0] ?? null);
  const site = districtId === null ? null : siteCheck(state, kind, districtId);
  const banned = kindBanned(state, kind);
  const supply = suppliedMaterial(state, kind);
  const canPay = state.cash >= quote.cost;
  const blocked = !unlocked
    ? tr.errors.TIER_LOCKED
    : districtId === null
      ? siteRule(kind, state.country) === null
        ? tr.investments.rule.homeOnly
        : tr.investments.noSite
      : banned
        ? tr.investments.bannedKind
        : !canPay
          ? tr.errors.INSUFFICIENT_CASH
          : '';
  return (
    <div className={`facility${unlocked ? '' : ' locked'}`} data-testid={`facility-${kind}`}>
      <div className="facility-head">
        <strong>{tr.investments.kinds[kind]}</strong>
        <span className="muted small">{tr.investments.owned(owned)}</span>
      </div>
      <dl className="mini-stats">
        <div>
          <dt>{tr.investments.cost}</dt>
          <dd>{formatMoney(quote.cost)}</dd>
        </div>
        <div>
          <dt>{tr.investments.monthly}</dt>
          <dd className="good">{formatMoney(quote.monthlyIncome)}</dd>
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
      {supply !== null && (
        <p className="small supply" data-testid={`supply-${kind}`}>
          {supply.discountBp > 0
            ? tr.investments.supply.active(
                sentence(tr.investments.supply[supply.material]),
                formatPercentBp(supply.discountBp),
              )
            : tr.investments.supply.hint(
                tr.investments.supply[supply.material],
                formatPercentBp(OWN_MATERIALS.firstBp),
                formatPercentBp(OWN_MATERIALS.perPlantBp),
                formatPercentBp(OWN_MATERIALS.maxBp),
              )}
        </p>
      )}
      <p className="muted small site-rule">{siteRuleText(kind, state.country)}</p>
      {districtId === null ? (
        siteRule(kind, state.country) !== null && (
          <p className="small bad">{tr.investments.noSite}</p>
        )
      ) : (
        <div className="site-pick">
          <label className="small">
            {tr.investments.site}
            <select
              value={districtId}
              onChange={(e) => setPicked(e.target.value)}
              data-testid={`site-${kind}`}
            >
              {choices.map((id) => (
                <option key={id} value={id}>
                  {districtLabel(state, id)}
                </option>
              ))}
            </select>
          </label>
          {site !== null && site.protestChanceBp > 0 ? (
            <span className="small risk" data-testid={`risk-${kind}`}>
              {tr.investments.risk(formatPercentBp(site.protestChanceBp), whoText(site.villagers))}
            </span>
          ) : (
            <span className="small muted">{tr.investments.noRisk}</span>
          )}
        </div>
      )}
      <button
        type="button"
        className="primary"
        disabled={blocked !== ''}
        title={blocked}
        onClick={() => {
          if (districtId !== null) void act({ type: 'buildFacility', kind, districtId });
        }}
      >
        {tr.investments.buildButton}
      </button>
    </div>
  );
}

function ProtestCard({ facility }: { facility: Facility }) {
  const { state, act } = useGame();
  const protest = openProtest(facility);
  if (protest === null) return null;
  const quote = protestQuote(facility);
  const name = tr.investments.kinds[facility.kind];
  const district = districtLabel(state, facility.districtId);
  const t = tr.investments.protests;
  const options = [
    { answer: 'settle' as const, title: t.settle, text: t.settleText },
    {
      answer: 'legal' as const,
      title: t.legal,
      text: t.legalText(PROTESTS.courtDays, formatPercentBp(PROTESTS.courtWinBp)),
    },
    {
      answer: 'cheat' as const,
      title: t.cheat,
      text: t.cheatText(formatPercentBp(detectionChanceBp(state.sanctions.offences))),
    },
  ];
  return (
    <div className="protest" data-testid={`protest-${facility.id}`}>
      <strong className="bad">
        <Icon name="alert" size={14} /> {t.open(whoText(protest.villagers), name, district)}
      </strong>
      <p className="small">
        {t.openText(daysUntil(state, protest.dueAtMs), formatMoney(protest.settlement))}
      </p>
      <div className="protest-options">
        {options.map((o) => (
          <div key={o.answer} className={`protest-option ${o.answer}`}>
            <button
              type="button"
              className={o.answer === 'cheat' ? 'primary danger' : 'primary'}
              disabled={state.cash < quote[o.answer]}
              onClick={() =>
                void act({ type: 'answerProtest', facilityId: facility.id, answer: o.answer })
              }
              data-testid={`answer-${o.answer}`}
            >
              {o.title} · {formatMoney(quote[o.answer])}
            </button>
            <p className="muted small">{o.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Open protests to answer, and court cases and inspections under way. */
function ProtestsCard() {
  const { state } = useGame();
  const list = sortedFacilities(state).filter(
    (f) => f.protest !== null && f.protest.stage !== 'closed' && f.protest.stage !== 'pending',
  );
  if (list.length === 0) return null;
  const t = tr.investments.protests;
  return (
    <article className="card protests" data-testid="protests">
      <h2>
        <Icon name="alert" size={16} /> {t.title}
      </h2>
      {list.map((f) => {
        const p = f.protest as NonNullable<Facility['protest']>;
        const name = tr.investments.kinds[f.kind];
        const district = districtLabel(state, f.districtId);
        if (p.stage === 'open') return <ProtestCard key={f.id} facility={f} />;
        return (
          <p key={f.id} className="small" data-testid={`case-${f.id}`}>
            <Icon name="title" size={13} />{' '}
            {p.stage === 'court'
              ? t.court(name, district, daysUntil(state, p.dueAtMs))
              : t.inspection(name, district)}
          </p>
        );
      })}
    </article>
  );
}

/** The ban after cheating was found, with the appeal and the compensation programme. */
function BanCard() {
  const { state, act } = useGame();
  if (!isBanned(state)) return null;
  const t = tr.investments.ban;
  const fee = banAppealFee(state);
  const cost = banCompensationCost(state);
  const { appealUsed, compensationUsed } = state.sanctions;
  return (
    <article className="card ban" data-testid="ban">
      <div className="card-title">
        <h2>
          <Icon name="alert" size={16} /> {t.title}
        </h2>
        <span className="tag tag-red">
          {t.left(Math.ceil(banLeftMs(state) / state.msPerGameDay))}
        </span>
      </div>
      <p className="small">{t.text}</p>
      <p className="muted small">{t.record(state.sanctions.offences)}</p>
      <div className="protest-options">
        <div className="protest-option">
          <button
            type="button"
            className="primary"
            disabled={appealUsed || state.cash < fee}
            onClick={() => void act({ type: 'appealBan' })}
            data-testid="ban-appeal"
          >
            {t.appeal} · {formatMoney(fee)}
          </button>
          <p className="muted small">
            {appealUsed ? t.used : t.appealText(formatPercentBp(SANCTIONS.appealWinBp))}
          </p>
        </div>
        <div className="protest-option">
          <button
            type="button"
            className="primary"
            disabled={compensationUsed || state.cash < cost}
            onClick={() => void act({ type: 'compensateBan' })}
            data-testid="ban-compensate"
          >
            {t.compensate} · {formatMoney(cost)}
          </button>
          <p className="muted small">
            {compensationUsed
              ? t.used
              : t.compensateText(formatPercentBp(SANCTIONS.compensationReputationBp))}
          </p>
        </div>
      </div>
    </article>
  );
}

/** One line of the facility list. */
export function facilityLine(state: GameState, f: Facility): string {
  const name = tr.investments.kinds[f.kind];
  const district = districtLabel(state, f.districtId);
  if (f.status === 'open')
    return tr.investments.runningAt(name, district, formatMoney(f.monthlyIncome));
  if (f.status === 'sealed') {
    return tr.investments.sealed(name, district, daysUntil(state, f.sealedUntilMs ?? state.nowMs));
  }
  if (f.haltedAtMs !== null) return tr.investments.halted(name, district);
  return tr.investments.buildingAt(name, district, daysToOpen(state, f));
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
    { ok: check.cashOk, text: tr.investments.needCash(formatMoney(check.fee)) },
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
        {tr.investments.openTier} · {formatMoney(check.fee)}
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
            {formatMoney(facilitiesMonthlyIncome(state))}
          </dd>
        </div>
        <div>
          <dt>{tr.investments.totalValue}</dt>
          <dd>{formatMoney(facilitiesValue(state))}</dd>
        </div>
      </dl>
      {list.length === 0 ? (
        <p className="muted small">{tr.investments.none}</p>
      ) : (
        <ul className="facility-list">
          {list.map((f) => (
            <li key={f.id} className={f.haltedAtMs !== null ? 'halted' : f.status}>
              <Icon name={f.status === 'open' ? 'building' : 'crane'} size={14} />{' '}
              {facilityLine(state, f)}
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
      <BanCard />
      <ProtestsCard />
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
