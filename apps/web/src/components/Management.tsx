/**
 * Şirketim › Yönetim: hired managers (district, level, salary, what they are waiting for), the
 * recruiter's candidates, district policies and the latest manager decisions.
 */
import { useState } from 'react';
import {
  MANAGERS,
  QUALITY_LEVELS,
  SALE_MODES,
  SUBCONTRACTOR_TIERS,
  formatTL,
  severancePay,
  tl,
  type ManagerTrait,
  type OwnerTrait,
} from '@tycoon/economy';
import {
  policyOf,
  type DistrictPolicy,
  type GameState,
  type Manager,
  type ManagerCandidate,
} from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { dayNumber } from '../game/projects';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { OwnerAvatar } from './OwnerAvatar';

/** Portrait look per manager trait (the avatar component is shared with NPC owners). */
const AVATAR_TRAIT: Record<ManagerTrait, OwnerTrait> = {
  risk_taker: 'hasty',
  saver: 'stubborn',
  salesperson: 'suspicious',
};

/** Cash reserve options of the policy form. */
export const RESERVE_OPTIONS: readonly bigint[] = [
  0n,
  tl(500_000),
  tl(1_000_000),
  tl(5_000_000),
  tl(10_000_000),
  tl(50_000_000),
];

/** Experience needed for the next level, or null at the top level. */
export function nextLevelXp(level: number): number | null {
  return level >= MANAGERS.maxLevel ? null : (MANAGERS.levelXp[level] as number);
}

/** What a manager is doing now, in Turkish. */
export function managerStatus(manager: Manager): string {
  if (manager.districtId === null) return tr.management.status.idle;
  if (manager.waiting === 'cash') {
    return tr.management.status.cash(formatTL(manager.waitCash ?? 0n));
  }
  if (manager.waiting === 'no_profit') return tr.management.status.no_profit;
  return tr.management.status.working;
}

function DistrictSelect({
  state,
  value,
  label,
  onChange,
}: {
  state: GameState;
  value: string | null;
  label: string;
  onChange: (districtId: string | null) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}
    >
      <option value="">{tr.management.unassigned}</option>
      {Object.values(state.districts).map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </select>
  );
}

function PersonHead({ person }: { person: Manager | ManagerCandidate }) {
  return (
    <div className="person-head">
      <OwnerAvatar name={person.name} trait={AVATAR_TRAIT[person.trait]} mood="happy" size={44} />
      <div>
        <strong>{person.name}</strong>
        <div className="person-tags">
          <span className={`tag ${person.role === 'general_manager' ? 'tag-blue' : 'tag-yellow'}`}>
            {tr.management.roles[person.role]}
          </span>
          <span className="tag tag-green" title={tr.management.traitHints[person.trait]}>
            {tr.management.traits[person.trait]}
          </span>
          <span className="tag tag-level">{tr.management.level(person.level)}</span>
        </div>
      </div>
    </div>
  );
}

function ManagerCard({ manager }: { manager: Manager }) {
  const { state, act } = useGame();
  const next = nextLevelXp(manager.level);
  const floor = MANAGERS.levelXp[manager.level - 1] as number;
  const share = next === null ? 100 : ((manager.xp - floor) * 100) / (next - floor);
  return (
    <li className="person" data-testid={`manager-${manager.id}`}>
      <PersonHead person={manager} />
      <div className="meter xp" title={tr.management.xp(manager.xp, next)}>
        <div style={{ width: `${share}%` }} />
      </div>
      <p className="muted small">
        {tr.management.xp(manager.xp, next)} · {tr.management.salary}{' '}
        {tr.management.perMonth(formatTL(manager.monthlySalary))}
      </p>
      <p className="small person-status">{managerStatus(manager)}</p>
      <div className="person-actions">
        <DistrictSelect
          state={state}
          value={manager.districtId}
          label={`${manager.name} · ${tr.management.district}`}
          onChange={(d) => act({ type: 'assignManager', managerId: manager.id, districtId: d })}
        />
        <button
          type="button"
          className="ghost warn"
          title={tr.management.fireHint(formatTL(severancePay(manager.monthlySalary)))}
          onClick={() => act({ type: 'fireManager', managerId: manager.id })}
        >
          {tr.management.fire}
        </button>
      </div>
    </li>
  );
}

function CandidateCard({ candidate }: { candidate: ManagerCandidate }) {
  const { state, act } = useGame();
  const free = Object.values(state.districts).find(
    (d) =>
      !Object.values(state.managers).some(
        (m) => m.districtId === d.id && m.role === candidate.role,
      ),
  );
  const [district, setDistrict] = useState<string | null>(free?.id ?? null);
  return (
    <li className="person" data-testid={`candidate-${candidate.id}`}>
      <PersonHead person={candidate} />
      <p className="muted small">{tr.management.roleHints[candidate.role]}</p>
      <p className="small">
        {tr.management.demand}:{' '}
        <strong>{tr.management.perMonth(formatTL(candidate.monthlySalary))}</strong>
      </p>
      <div className="person-actions">
        <DistrictSelect
          state={state}
          value={district}
          label={`${candidate.name} · ${tr.management.district}`}
          onChange={setDistrict}
        />
        <button
          type="button"
          className="primary"
          onClick={() =>
            act({ type: 'hireManager', candidateId: candidate.id, districtId: district })
          }
        >
          {tr.management.hire}
        </button>
      </div>
    </li>
  );
}

function toggle<T>(values: readonly T[], value: T, all: readonly T[]): T[] {
  return values.includes(value)
    ? values.filter((v) => v !== value)
    : all.filter((v) => v === value || values.includes(v));
}

function OptionChips<T extends string>({
  label,
  all,
  values,
  text,
  onChange,
}: {
  label: string;
  all: readonly T[];
  values: readonly T[];
  text: Record<T, string>;
  onChange: (values: T[]) => void;
}) {
  return (
    <div className="design-row">
      <span className="design-label">{label}</span>
      <div className="chips" role="group" aria-label={label}>
        {all.map((option) => {
          const on = values.includes(option);
          return (
            <button
              key={option}
              type="button"
              aria-pressed={on}
              className={`chip${on ? ' active' : ''}`}
              onClick={() => onChange(toggle(values, option, all))}
            >
              {text[option]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PolicyForm({ districtId }: { districtId: string }) {
  const { state, act } = useGame();
  const stored = policyOf(state, districtId);
  const [draft, setDraft] = useState<DistrictPolicy>(stored);
  const update = (change: Partial<DistrictPolicy>) => setDraft({ ...draft, ...change });
  const valid =
    draft.qualities.length > 0 && draft.subcontractors.length > 0 && draft.saleModes.length > 0;
  const check = (key: 'autoBuild' | 'speedUp' | 'disclose') => (
    <label className="policy-check">
      <input
        type="checkbox"
        checked={draft[key]}
        onChange={(e) => update({ [key]: e.target.checked })}
      />
      <span>{tr.policy[key]}</span>
    </label>
  );
  return (
    <div className="policy-form" data-testid="policy-form">
      <OptionChips
        label={tr.policy.qualities}
        all={QUALITY_LEVELS}
        values={draft.qualities}
        text={tr.quality}
        onChange={(qualities) => update({ qualities })}
      />
      <OptionChips
        label={tr.policy.subcontractors}
        all={SUBCONTRACTOR_TIERS}
        values={draft.subcontractors}
        text={tr.subcontractor}
        onChange={(subcontractors) => update({ subcontractors })}
      />
      <OptionChips
        label={tr.policy.saleModes}
        all={SALE_MODES}
        values={draft.saleModes}
        text={tr.saleModes}
        onChange={(saleModes) => update({ saleModes })}
      />
      <div className="checks">
        {check('autoBuild')}
        {check('speedUp')}
        {check('disclose')}
      </div>
      <label className="reserve">
        {tr.policy.reserve}
        <select
          value={draft.cashReserve.toString()}
          onChange={(e) => update({ cashReserve: BigInt(e.target.value) })}
        >
          {[...new Set([...RESERVE_OPTIONS, stored.cashReserve])]
            .sort((a, b) => (a < b ? -1 : 1))
            .map((v) => (
              <option key={v.toString()} value={v.toString()}>
                {formatTL(v)}
              </option>
            ))}
        </select>
      </label>
      {!valid && <p className="bad small">{tr.policy.atLeastOne}</p>}
      <div className="person-actions">
        <button
          type="button"
          className="primary"
          disabled={!valid}
          onClick={() => act({ type: 'setPolicy', districtId, policy: draft })}
        >
          {tr.policy.save}
        </button>
        <button
          type="button"
          className="ghost"
          disabled={!valid}
          onClick={() => act({ type: 'setPolicyForAll', policy: draft })}
        >
          {tr.policy.applyAll}
        </button>
      </div>
    </div>
  );
}

function Policies() {
  const { state } = useGame();
  const districts = Object.values(state.districts);
  const [districtId, setDistrictId] = useState(districts[0]?.id ?? '');
  return (
    <article className="card">
      <h2>{tr.policy.title}</h2>
      <p className="muted small">{tr.policy.hint}</p>
      <div
        className="chips city-tabs policy-districts"
        role="radiogroup"
        aria-label={tr.policy.title}
      >
        {districts.map((d) => (
          <button
            key={d.id}
            type="button"
            role="radio"
            aria-checked={d.id === districtId}
            className={`chip${d.id === districtId ? ' active' : ''}`}
            onClick={() => setDistrictId(d.id)}
          >
            <span className="dot" style={{ background: districtColor(d.id) }} />
            {d.name}
          </button>
        ))}
      </div>
      {/* Keyed by district and stored policy so the draft resets when either changes. */}
      <PolicyForm
        key={`${districtId}|${JSON.stringify(policyOf(state, districtId), (_k, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))}`}
        districtId={districtId}
      />
    </article>
  );
}

function Decisions() {
  const { state } = useGame();
  const recent = [...state.decisions].reverse().slice(0, 8);
  return (
    <article className="card" data-testid="decisions">
      <h2>{tr.management.decisions}</h2>
      {recent.length === 0 ? (
        <p className="muted small">{tr.management.noDecisions}</p>
      ) : (
        <ul className="decisions">
          {recent.map((d, i) => (
            <li key={`${d.atMs}-${d.refId}-${i}`}>
              <span className="muted small">{tr.inbox.day(dayNumber(state, d.atMs))}</span>
              <span>
                <strong>{state.managers[d.managerId]?.name ?? '—'}</strong> ·{' '}
                {tr.management.decisionKinds[d.kind]} ({state.districts[d.districtId]?.name})
              </span>
              <span className="small">{d.amount > 0n ? formatTL(d.amount) : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function Management() {
  const { state, act } = useGame();
  const managers = Object.values(state.managers);
  return (
    <div className="card-grid two management">
      <article className="card">
        <h2>
          <Icon name="people" size={16} /> {tr.management.staff}
        </h2>
        {managers.length === 0 ? (
          <p className="muted small">{tr.management.noStaff}</p>
        ) : (
          <ul className="people">
            {managers.map((m) => (
              <ManagerCard key={m.id} manager={m} />
            ))}
          </ul>
        )}
      </article>
      <article className="card">
        <div className="card-title">
          <h2>{tr.management.candidates}</h2>
          <button type="button" className="ghost" onClick={() => act({ type: 'searchCandidates' })}>
            {tr.management.search(formatTL(MANAGERS.recruiterFee))}
          </button>
        </div>
        {state.candidates.length === 0 ? (
          <p className="muted small">{tr.management.noCandidates}</p>
        ) : (
          <ul className="people">
            {state.candidates.map((c) => (
              <CandidateCard key={c.id} candidate={c} />
            ))}
          </ul>
        )}
      </article>
      <Policies />
      <Decisions />
    </div>
  );
}
