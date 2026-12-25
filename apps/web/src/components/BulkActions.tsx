/**
 * Projeler › Toplu işlemler: speed up every site at once, and start one template on many idle plots
 * (each plot filled with the buyer group's unit pattern, scaled to the cash left).
 */
import { useState } from 'react';
import { QUALITY_LEVELS, SALE_MODES, SUBCONTRACTOR_TIERS, TARGET_BUYERS } from '@tycoon/economy';
import {
  canSpeedUp,
  idNumber,
  planBulkBuild,
  speedUpQuote,
  type BulkTemplate,
  type GameState,
} from '@tycoon/game-core';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { tr } from '../i18n/tr';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

/** Sites that can be sped up now and the overtime for all of them. */
export function speedUpSummary(state: GameState): { count: number; cost: bigint } {
  let count = 0;
  let cost = 0n;
  for (const project of Object.values(state.projects)) {
    if (canSpeedUp(state, project)) {
      count += 1;
      cost += speedUpQuote(state, project);
    }
  }
  return { count, cost };
}

const DEFAULT_TEMPLATE: BulkTemplate = {
  quality: 'standard',
  subcontractor: 'standard',
  amenities: [],
  targetBuyer: 'family',
  saleMode: 'completion',
};

function Select<T extends string>({
  label,
  options,
  value,
  text,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T;
  text: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <label className="bulk-select">
      <span className="muted small">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {text[o]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function BulkActions() {
  const { state, act } = useGame();
  const idle = Object.values(state.plots).filter(
    (p) => p.owner === 'player' && p.projectId === null,
  );
  const [selected, setSelected] = useState<string[]>([]);
  const [template, setTemplate] = useState<BulkTemplate>(DEFAULT_TEMPLATE);
  const chosen = selected.filter((id) => idle.some((p) => p.id === id));
  const plan = planBulkBuild(state, chosen, template);
  const planned = plan.filter((i) => i.input !== null);
  const total = planned.reduce((sum, i) => sum + i.cost, 0n);
  const speed = speedUpSummary(state);
  const toggle = (id: string) =>
    setSelected(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  return (
    <article className="card bulk-card" data-testid="bulk-card">
      <h2>
        <Icon name="crane" size={16} /> {tr.bulk.title}
      </h2>
      <div className="bulk-grid">
        <div className="bulk-speed">
          <p className="small">{tr.bulk.speedAllHint(speed.count, formatMoney(speed.cost))}</p>
          <button
            type="button"
            className="primary"
            disabled={speed.count === 0}
            onClick={() => act({ type: 'speedUpAll' })}
          >
            {tr.bulk.speedAll}
          </button>
        </div>
        <div className="bulk-build">
          <h3>{tr.bulk.build}</h3>
          {idle.length === 0 ? (
            <p className="muted small">{tr.bulk.none}</p>
          ) : (
            <>
              <p className="muted small">{tr.bulk.buildHint}</p>
              <div className="chips" role="group" aria-label={tr.bulk.build}>
                <button
                  type="button"
                  className="chip"
                  onClick={() => setSelected(idle.map((p) => p.id))}
                >
                  {tr.bulk.selectAll}
                </button>
                {idle.map((p) => {
                  const on = chosen.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={on}
                      className={`chip${on ? ' active' : ''}`}
                      onClick={() => toggle(p.id)}
                    >
                      <span className="dot" style={{ background: districtColor(p.districtId) }} />
                      {tr.plots.number(idNumber(p.id))} · {state.districts[p.districtId]?.name}
                    </button>
                  );
                })}
              </div>
              <div className="bulk-template">
                <Select
                  label={tr.projects.quality}
                  options={QUALITY_LEVELS}
                  value={template.quality}
                  text={tr.quality}
                  onChange={(quality) => setTemplate({ ...template, quality })}
                />
                <Select
                  label={tr.projects.subcontractor}
                  options={SUBCONTRACTOR_TIERS}
                  value={template.subcontractor}
                  text={tr.subcontractor}
                  onChange={(subcontractor) => setTemplate({ ...template, subcontractor })}
                />
                <Select
                  label={tr.detail.buyer}
                  options={TARGET_BUYERS}
                  value={template.targetBuyer}
                  text={tr.buyers}
                  onChange={(targetBuyer) => setTemplate({ ...template, targetBuyer })}
                />
                <Select
                  label={tr.detail.saleMode}
                  options={SALE_MODES}
                  value={template.saleMode}
                  text={tr.saleModes}
                  onChange={(saleMode) => setTemplate({ ...template, saleMode })}
                />
              </div>
              <p className="small" data-testid="bulk-total">
                {tr.bulk.total(planned.length, formatMoney(total))}
                {plan.length > planned.length && (
                  <span className="bad"> {tr.bulk.skipped(plan.length - planned.length)}</span>
                )}
              </p>
              <button
                type="button"
                className="primary"
                disabled={planned.length === 0}
                onClick={() => {
                  void act({ type: 'bulkBuild', plotIds: [...chosen], template });
                  setSelected([]);
                }}
              >
                {tr.bulk.start(planned.length)}
              </button>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
