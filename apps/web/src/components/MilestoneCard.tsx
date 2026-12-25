/**
 * Milestone moment (first project, first building, first million) as a celebratory card. "Paylaş"
 * renders the same card to a PNG on a canvas and hands it to the system share sheet, or downloads
 * it where sharing files is not supported.
 */
import { type MilestoneKind } from '@tycoon/economy';
import { netWorth, unseenMilestone, type GameState } from '@tycoon/game-core';
import { useCallback } from 'react';
import { useGame } from '../game/GameContext';
import { useBackLayer } from '../native/back';
import { dayNumber } from '../game/projects';
import { tr } from '../i18n/tr';
import { BuildingArt } from './BuildingArt';
import { Icon } from './Icon';
import { formatMoney } from '../game/money';

const CARD_W = 1080;
const CARD_H = 1350;

export interface MilestoneCardData {
  kind: MilestoneKind;
  title: string;
  text: string;
  day: string;
  company: string;
  netWorth: string;
}

/** Text of the card for a reached milestone. */
export function milestoneCardData(state: GameState, kind: MilestoneKind): MilestoneCardData {
  const milestone = state.milestones[kind];
  return {
    kind,
    title: tr.milestones[kind],
    text: tr.milestones[`${kind}Text`],
    day: tr.milestones.day(milestone === null ? 0 : dayNumber(state, milestone.atMs)),
    company: state.company.name,
    netWorth: formatMoney(netWorth(state).total),
  };
}

const ACCENT: Record<MilestoneKind, string> = {
  first_project: '#e0a800',
  first_building: '#1f6fb2',
  first_million: '#2e9e6b',
};

/** Draws the share image of a card on a 1080×1350 canvas context. */
export function drawMilestoneCard(ctx: CanvasRenderingContext2D, data: MilestoneCardData): void {
  const accent = ACCENT[data.kind];
  ctx.fillStyle = '#16202c';
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, CARD_W, 24);
  // Skyline.
  ctx.fillStyle = '#223244';
  const towers = [180, 320, 260, 420, 300, 220, 380, 240];
  towers.forEach((h, i) => ctx.fillRect(40 + i * 130, 1000 - h, 110, h));
  ctx.fillStyle = accent;
  ctx.fillRect(470, 560, 140, 440);
  ctx.fillStyle = '#ffd96a';
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 3; col++) {
      ctx.fillRect(490 + col * 42, 590 + row * 50, 22, 26);
    }
  }
  ctx.fillStyle = '#0f1720';
  ctx.fillRect(0, 1000, CARD_W, CARD_H - 1000);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffc21a';
  ctx.font = '600 40px Rubik, sans-serif';
  ctx.fillText(tr.milestones.label.toLocaleUpperCase('tr-TR'), CARD_W / 2, 130);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 76px Rubik, sans-serif';
  ctx.fillText(data.title, CARD_W / 2, 240);
  ctx.fillStyle = '#c9d4e0';
  ctx.font = '400 38px Rubik, sans-serif';
  ctx.fillText(data.text, CARD_W / 2, 320, CARD_W - 120);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 60px Rubik, sans-serif';
  ctx.fillText(data.company, CARD_W / 2, 1110, CARD_W - 120);
  ctx.fillStyle = '#c9d4e0';
  ctx.font = '400 40px Rubik, sans-serif';
  ctx.fillText(`${tr.milestones.netWorth}: ${data.netWorth} · ${data.day}`, CARD_W / 2, 1190);
}

/** Renders the card to a PNG file. */
export async function milestoneCardFile(data: MilestoneCardData): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Canvas 2D is not available');
  }
  drawMilestoneCard(ctx, data);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (blob === null) {
    throw new Error('Could not render the card');
  }
  return new File([blob], `${data.kind}.png`, { type: 'image/png' });
}

/** Shares the card through the system share sheet, or downloads it as a PNG. */
export async function shareMilestoneCard(
  data: MilestoneCardData,
): Promise<'shared' | 'downloaded'> {
  const file = await milestoneCardFile(data);
  const payload = { files: [file], title: tr.milestones.shareTitle, text: data.title };
  if (typeof navigator.canShare === 'function' && navigator.canShare(payload)) {
    await navigator.share(payload);
    return 'shared';
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  URL.revokeObjectURL(url);
  return 'downloaded';
}

/** The card of the earliest milestone the player has not closed yet, over the game. */
export function MilestoneCard() {
  const { state, act, slot } = useGame();
  const kind = unseenMilestone(state);
  // Milestones celebrate the main company; the weekly challenge starts rich and short.
  const open = kind !== null && slot !== 'challenge';
  const close = useCallback(() => {
    if (kind !== null) void act({ type: 'dismissMilestone', kind });
  }, [act, kind]);
  useBackLayer(open, close);
  if (!open) return null;
  const data = milestoneCardData(state, kind);
  const canShareFiles = typeof navigator.canShare === 'function';
  return (
    <div className="milestone-backdrop">
      <div
        className={`milestone-card ${kind}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="milestone-title"
        data-testid="milestone-card"
      >
        <span className="milestone-label">{tr.milestones.label}</span>
        <div className="milestone-art">
          <BuildingArt
            floors={kind === 'first_project' ? 3 : 7}
            progressBp={kind === 'first_project' ? 2_500 : 10_000}
            color={ACCENT[kind]}
            width={150}
            height={120}
          />
          {kind === 'first_million' && (
            <span className="milestone-coin">
              <Icon name="cash" size={28} />
            </span>
          )}
        </div>
        <h2 id="milestone-title">{data.title}</h2>
        <p>{data.text}</p>
        <dl className="milestone-facts">
          <div>
            <dt>{state.company.name}</dt>
            <dd>{data.day}</dd>
          </div>
          <div>
            <dt>{tr.milestones.netWorth}</dt>
            <dd>{data.netWorth}</dd>
          </div>
        </dl>
        <div className="milestone-actions">
          <button
            type="button"
            className="ghost"
            onClick={() => {
              void shareMilestoneCard(data).catch(() => undefined);
            }}
          >
            <Icon name="market" size={16} />{' '}
            {canShareFiles ? tr.milestones.share : tr.milestones.download}
          </button>
          <button type="button" className="primary" onClick={close}>
            {tr.milestones.close}
          </button>
        </div>
      </div>
    </div>
  );
}
