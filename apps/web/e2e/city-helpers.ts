/** Helpers to drive the city canvas from tests: open it, read its camera, tap a lot. */
import { expect, type Page } from '@playwright/test';
import type { GameState } from '@tycoon/game-core';
import {
  districtLots,
  isoPoint,
  lotAt,
  lotHeight,
  toScreen,
  type CityLot,
  type View,
} from '../src/city/scene';
import { openWithSave } from './fixtures';

export async function openCity(page: Page, state: GameState): Promise<void> {
  await openWithSave(page, state, undefined, '#/sehrim');
  await expect(page.getByTestId('city-view')).toHaveAttribute('data-status', 'ready');
}

export async function currentView(page: Page): Promise<View> {
  const raw = (await page.getByTestId('city-view').getAttribute('data-view')) ?? '';
  const [scale, x, y] = raw.split(' ').map(Number);
  return { scale: scale!, x: x!, y: y! };
}

/** A page point on `lot` (half way up what stands on it) that hit-tests to that lot. */
async function pointOn(
  page: Page,
  lots: CityLot[],
  lot: CityLot,
): Promise<{ x: number; y: number } | null> {
  const box = (await page.getByTestId('city-view').locator('canvas').boundingBox())!;
  const view = await currentView(page);
  const c = isoPoint(lot.gx, lot.gy);
  const world = { x: c.x, y: c.y - lotHeight(lot) / 2 };
  if (lotAt(lots, world.x, world.y)?.plotId !== lot.plotId) return null;
  const p = toScreen(view, world.x, world.y);
  const inside = p.x > 40 && p.y > 10 && p.x < box.width - 50 && p.y < box.height - 30;
  if (!inside) return null;
  const at = { x: box.x + p.x, y: box.y + p.y };
  // The open lot card floats over the canvas: a tap there lands on the card.
  const card = page.getByTestId('lot-card');
  const cardBox = (await card.count()) > 0 ? await card.boundingBox() : null;
  const underCard =
    cardBox !== null &&
    at.x > cardBox.x - 8 &&
    at.x < cardBox.x + cardBox.width + 8 &&
    at.y > cardBox.y - 8 &&
    at.y < cardBox.y + cardBox.height + 8;
  return underCard ? null : at;
}

/** Drags the camera so that `lot` comes to the middle of the canvas. */
async function centerOn(page: Page, lot: CityLot): Promise<void> {
  const box = (await page.getByTestId('city-view').locator('canvas').boundingBox())!;
  const view = await currentView(page);
  const c = isoPoint(lot.gx, lot.gy);
  const p = toScreen(view, c.x, c.y - lotHeight(lot) / 2);
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + (box.width / 2 - p.x), from.y + (box.height / 2 - p.y), {
    steps: 8,
  });
  await page.mouse.up();
}

/**
 * Taps the first lot matching `pick` that is visible and not hidden by a building in front. When
 * every match is outside the canvas (a small phone screen), the camera is dragged to the first
 * one that is not hidden.
 */
export async function tapLot(
  page: Page,
  state: GameState,
  pick: (lot: CityLot) => boolean,
  districtId = 'istanbul-kadikoy',
): Promise<CityLot> {
  const lots = districtLots(state, districtId);
  const picked = lots.filter(pick);
  for (const lot of picked) {
    const p = await pointOn(page, lots, lot);
    if (p !== null) {
      await page.mouse.click(p.x, p.y);
      return lot;
    }
  }
  for (const lot of picked) {
    const c = isoPoint(lot.gx, lot.gy);
    if (lotAt(lots, c.x, c.y - lotHeight(lot) / 2)?.plotId !== lot.plotId) continue;
    await centerOn(page, lot);
    const p = await pointOn(page, lots, lot);
    if (p !== null) {
      await page.mouse.click(p.x, p.y);
      return lot;
    }
  }
  throw new Error(`no tappable lot among ${picked.length} matches`);
}
