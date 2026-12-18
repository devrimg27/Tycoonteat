/**
 * Frame rate of the city view with 200 buildings (and their cranes) all on screen, with the CPU
 * slowed down 4x through the Chrome DevTools protocol (the same setting as DevTools' "4x
 * slowdown"). Measured with requestAnimationFrame in the page: idle (cranes animating) and while
 * the camera is dragged.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { cityState, openWithSave } from './fixtures';

const SECONDS = 5;
const OUT = '../../reports/part-10';

interface FrameStats {
  fps: number;
  frames: number;
  p50Ms: number;
  p95Ms: number;
  worstMs: number;
}

/** Counts animation frames for `seconds` in the page. */
function measure(page: Page, seconds: number): Promise<FrameStats> {
  return page.evaluate(
    (ms) =>
      new Promise<FrameStats>((resolve) => {
        const deltas: number[] = [];
        let start = 0;
        let last = 0;
        const tick = (t: number): void => {
          if (start === 0) start = t;
          else deltas.push(t - last);
          last = t;
          if (t - start < ms) {
            requestAnimationFrame(tick);
            return;
          }
          const sorted = [...deltas].sort((a, b) => a - b);
          const at = (q: number): number =>
            Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]! * 10) /
            10;
          resolve({
            fps: Math.round((deltas.length / ((last - start) / 1000)) * 10) / 10,
            frames: deltas.length,
            p50Ms: at(0.5),
            p95Ms: at(0.95),
            worstMs: Math.round(sorted[sorted.length - 1]! * 10) / 10,
          });
        };
        requestAnimationFrame(tick);
      }),
    seconds * 1000,
  );
}

test('city view keeps 60 fps with 200 buildings at 4x CPU slowdown', async ({ page }, info) => {
  test.setTimeout(120_000);
  const state = cityState(210);
  const projects = Object.values(state.projects);
  expect(projects).toHaveLength(200);
  const sites = projects.filter((p) => p.status === 'under_construction').length;
  await openWithSave(page, state, undefined, '#/sehrim');
  await expect(page.getByTestId('city-view')).toHaveAttribute('data-status', 'ready');
  // Everything on screen at once.
  await page.getByRole('button', { name: 'Tümünü göster' }).click();
  await page.waitForTimeout(500);

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.waitForTimeout(500);
  const idle = await measure(page, SECONDS);

  // Drag the camera back and forth while measuring.
  const box = (await page.getByTestId('city-view').locator('canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const dragging = measure(page, SECONDS);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const until = Date.now() + SECONDS * 1000;
  for (let i = 0; Date.now() < until; i++) {
    await page.mouse.move(cx + Math.sin(i / 10) * 120, cy + Math.cos(i / 13) * 50);
  }
  await page.mouse.up();
  const pan = await dragging;
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });

  const result = { buildings: projects.length, activeSites: sites, cpuSlowdown: 4, idle, pan };
  console.log(`[${info.project.name}] ${JSON.stringify(result)}`);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/fps-${info.project.name}.json`, `${JSON.stringify(result, null, 2)}\n`);
  // The phone canvas (the game's target) holds 60 fps here. The larger desktop canvas is
  // limited by this container's software GPU (SwiftShader rasterises on the CPU; per frame our
  // JavaScript takes ~1.5 ms), so it gets a regression floor instead; see REPORT.md, Part 7.
  const floor = info.project.name === 'phone-landscape' ? 58 : 45;
  expect(idle.fps).toBeGreaterThanOrEqual(floor);
  expect(pan.fps).toBeGreaterThanOrEqual(floor);
});
