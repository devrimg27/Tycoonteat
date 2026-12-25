/**
 * Project designer: unit mix, target buyer, quality, subcontractor, amenities and sale mode, with
 * a live preview of cost, duration, revenue, time to sell and profit. The preview comes from
 * packages/economy (through game-core's previewProject), the same formulas the game applies.
 */
import { useState } from 'react';
import {
  AMENITIES,
  QUALITY_LEVELS,
  HOME_COUNTRY,
  SALE_MODES,
  SUBCONTRACTOR_TIERS,
  TARGET_BUYERS,
  UNIT_TYPES,
  buildableAreaM2,
  sgkPremium,
  type Amenity,
  type UnitType,
} from '@tycoon/economy';
import {
  idNumber,
  mixGrossM2,
  plannedSoil,
  previewProject,
  type GameState,
  type Plot,
  type StartProjectInput,
} from '@tycoon/game-core';
import { ownMaterialSavingBp } from '../game/desk';
import { useGame } from '../game/GameContext';
import { districtColor } from '../game/districts';
import { formatArea, formatPercentBp } from '../game/format';
import {
  areaUsedBp,
  canAddUnit,
  dayNumber,
  defaultDesign,
  mixUnits,
  projectHash,
} from '../game/projects';
import { tr } from '../i18n/tr';
import { BuildingArt } from './BuildingArt';
import { Icon, type IconName } from './Icon';
import { formatMoney } from '../game/money';

function ChoiceRow<T extends string>({
  label,
  icon,
  options,
  value,
  text,
  onChange,
}: {
  label: string;
  icon: IconName;
  options: readonly T[];
  value: T;
  text: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="design-row">
      <span className="design-label">
        <Icon name={icon} size={14} />
        {label}
      </span>
      <div className="chips" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={option === value}
            className={`chip${option === value ? ' active' : ''}`}
            onClick={() => onChange(option)}
          >
            {text[option]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Signed percentage of a bp factor around 10,000: 10_400 -> "+%4". */
export function fitText(priceBp: number): string {
  const delta = priceBp - 10_000;
  return `${delta >= 0 ? '+' : '−'}${formatPercentBp(Math.abs(delta))}`;
}

function PreviewRow({
  label,
  value,
  tone,
  id,
}: {
  label: string;
  value: string;
  tone?: string;
  id: string;
}) {
  return (
    <div className={tone} data-testid={`preview-${id}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function DesignForm({ state, plot }: { state: GameState; plot: Plot }) {
  const { act } = useGame();
  const [design, setDesign] = useState<StartProjectInput>(() => defaultDesign(state, plot));
  const update = (patch: Partial<StartProjectInput>) => setDesign((d) => ({ ...d, ...patch }));
  const setCount = (type: UnitType, count: number) =>
    update({ mix: { ...design.mix, [type]: Math.max(0, count) } });
  const toggleAmenity = (amenity: Amenity) =>
    update({
      amenities: design.amenities.includes(amenity)
        ? design.amenities.filter((a) => a !== amenity)
        : [...design.amenities, amenity],
    });

  const preview = previewProject(state, design);
  const saving = ownMaterialSavingBp(state);
  const units = mixUnits(design.mix);
  const usedBp = areaUsedBp(plot, design.mix);
  const soil = plannedSoil(plot);
  const surveyed = plot.survey?.status === 'done';
  const blocker =
    units === 0 ? tr.design.needUnits : state.cash < preview.cost ? tr.design.needCash : null;
  const color = districtColor(plot.districtId);
  const floors = Math.max(1, Math.min(plot.spec.floorLimit, Math.ceil(units / 2)));
  const start = async () => {
    const next = await act({ type: 'startProject', input: design });
    const projectId = next?.plots[plot.id]?.projectId ?? null;
    if (projectId !== null) window.location.hash = projectHash.detail(projectId);
  };
  return (
    <div className="design-layout">
      <div className="card design-form">
        <div className="design-row">
          <span className="design-label">
            <Icon name="floors" size={14} />
            {tr.design.mix}
          </span>
          <div className="area-bar" title={formatPercentBp(usedBp)}>
            <div className="meter">
              <div style={{ width: `${usedBp / 100}%` }} />
            </div>
            <span className="small muted">
              {tr.design.area(
                formatArea(mixGrossM2(design.mix)),
                formatArea(buildableAreaM2(plot.spec)),
              )}
            </span>
          </div>
        </div>
        <div className="mix-grid">
          {UNIT_TYPES.map((type) => {
            const row = preview.byType.find((r) => r.type === type);
            return (
              <div key={type} className="mix-cell" data-testid={`mix-${type}`}>
                <div className="mix-head">
                  <strong>{tr.unitType[type]}</strong>
                  {row !== undefined && (
                    <span
                      className={`fit ${row.fit.priceBp >= 10_000 ? 'good' : 'bad'}`}
                      title={tr.design.fit}
                    >
                      {fitText(row.fit.priceBp)}
                    </span>
                  )}
                </div>
                <div className="stepper">
                  <button
                    type="button"
                    className="ghost"
                    aria-label={tr.design.remove(tr.unitType[type])}
                    disabled={design.mix[type] === 0}
                    onClick={() => setCount(type, design.mix[type] - 1)}
                  >
                    −
                  </button>
                  <output aria-live="polite">{design.mix[type]}</output>
                  <button
                    type="button"
                    className="ghost"
                    aria-label={tr.design.add(tr.unitType[type])}
                    disabled={!canAddUnit(plot, design.mix, type)}
                    onClick={() => setCount(type, design.mix[type] + 1)}
                  >
                    +
                  </button>
                </div>
                <span className="small muted">
                  {row !== undefined && row.forSale > 0
                    ? tr.design.avgPrice(formatMoney(row.averagePrice))
                    : ' '}
                </span>
              </div>
            );
          })}
        </div>
        <ChoiceRow
          label={tr.design.buyer}
          icon="people"
          options={TARGET_BUYERS}
          value={design.targetBuyer}
          text={tr.buyers}
          onChange={(targetBuyer) => update({ targetBuyer })}
        />
        <ChoiceRow
          label={tr.design.quality}
          icon="building"
          options={QUALITY_LEVELS}
          value={design.quality}
          text={tr.quality}
          onChange={(quality) => update({ quality })}
        />
        <ChoiceRow
          label={tr.design.subcontractor}
          icon="crane"
          options={SUBCONTRACTOR_TIERS}
          value={design.subcontractor}
          text={tr.subcontractor}
          onChange={(subcontractor) => update({ subcontractor })}
        />
        <div className="design-row">
          <span className="design-label">
            <Icon name="heart" size={14} />
            {tr.design.amenities}
          </span>
          <div className="chips" role="group" aria-label={tr.design.amenities}>
            {AMENITIES.map((amenity) => {
              const on = design.amenities.includes(amenity);
              return (
                <button
                  key={amenity}
                  type="button"
                  aria-pressed={on}
                  className={`chip${on ? ' active' : ''}`}
                  onClick={() => toggleAmenity(amenity)}
                >
                  {tr.amenities[amenity]}
                </button>
              );
            })}
          </div>
        </div>
        <ChoiceRow
          label={tr.design.saleMode}
          icon="handshake"
          options={SALE_MODES}
          value={design.saleMode}
          text={tr.saleModes}
          onChange={(saleMode) => update({ saleMode })}
        />
        <p className="small muted mode-hint">{tr.saleModeHints[design.saleMode]}</p>
      </div>
      <aside className="card preview-card" aria-label={tr.design.preview} data-testid="preview">
        <div className="preview-head">
          <BuildingArt floors={floors} progressBp={10_000} color={color} width={84} height={68} />
          <div>
            <h2>{tr.design.preview}</h2>
            <span className="small muted">
              {tr.design.units(preview.saleUnits, preview.landownerUnits)}
            </span>
          </div>
        </div>
        {saving > 0 && (
          <p className="small good" data-testid="own-material">
            {tr.desk.ownMaterial(formatPercentBp(saving))}
          </p>
        )}
        <dl className="rows preview-rows">
          <PreviewRow label={tr.design.cost} id="cost" value={formatMoney(preview.cost)} />
          <PreviewRow
            label={state.country === HOME_COUNTRY ? tr.design.sgk : tr.design.socialInsurance}
            id="sgk"
            value={formatMoney(sgkPremium(preview.cost))}
          />
          <PreviewRow
            label={tr.design.duration}
            id="duration"
            value={`${tr.design.days(preview.durationDays)} · ${tr.design.finishDay(
              dayNumber(state, state.nowMs + preview.durationDays * state.msPerGameDay),
            )}`}
          />
          <PreviewRow
            label={tr.design.netRevenue}
            id="net"
            value={formatMoney(preview.netRevenue)}
          />
          <PreviewRow
            label={tr.design.sellOut}
            id="sellout"
            value={
              preview.saleUnits === 0
                ? '—'
                : tr.design.sellOutDay(
                    dayNumber(state, state.nowMs + preview.sellOutDays * state.msPerGameDay),
                  )
            }
          />
          <PreviewRow
            label={tr.design.landCost}
            id="land"
            value={formatMoney(plot.purchasePrice ?? 0n)}
          />
          <PreviewRow
            label={tr.design.profit}
            id="profit"
            value={formatMoney(preview.profit)}
            tone={preview.profit >= 0n ? 'good' : 'bad'}
          />
          <PreviewRow
            label={tr.design.profitAfterTax}
            id="after-tax"
            value={formatMoney(preview.profitAfterTax)}
            tone={preview.profitAfterTax >= 0n ? 'good strong' : 'bad strong'}
          />
          {design.saleMode === 'hold' && (
            <PreviewRow label={tr.design.rent} id="rent" value={formatMoney(preview.monthlyRent)} />
          )}
        </dl>
        <div className="risks">
          <span className="design-label">
            <Icon name="alert" size={14} />
            {tr.design.risks}
          </span>
          <span className="small">
            {tr.design.walkOff}: <strong>{formatPercentBp(preview.walkOffRiskBp)}</strong>
          </span>
          <span className="small">
            {tr.design.defects}: <strong>{formatPercentBp(preview.defectChanceBp)}</strong>
          </span>
          <span className="small">
            {surveyed ? tr.design.soilPlan(tr.soil[soil]) : tr.design.soilUnknown}
          </span>
        </div>
        {blocker !== null && <p className="small blocker">{blocker}</p>}
        <button type="button" className="primary start" disabled={blocker !== null} onClick={start}>
          <Icon name="crane" size={16} /> {tr.design.start}
        </button>
      </aside>
    </div>
  );
}

/** Designer for an owned plot without a project; explains why otherwise. */
export function ProjectDesigner({ plotId }: { plotId: string }) {
  const { state } = useGame();
  const plot = state.plots[plotId];
  const problem =
    plot === undefined || plot.owner !== 'player'
      ? tr.design.notOwned
      : plot.projectId !== null
        ? tr.design.hasProject
        : null;
  return (
    <>
      <div className="screen-head">
        <h1 id="projects-title">
          {plot === undefined
            ? tr.projects.title
            : tr.design.title(
                tr.plots.number(idNumber(plot.id)),
                state.districts[plot.districtId]?.name ?? '',
              )}
        </h1>
        <a className="button ghost" href={projectHash.list}>
          {tr.design.back}
        </a>
      </div>
      {problem !== null || plot === undefined ? (
        <p className="empty">{problem}</p>
      ) : (
        <DesignForm key={plot.id} state={state} plot={plot} />
      )}
    </>
  );
}
