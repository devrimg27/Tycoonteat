/**
 * Render time of every screen with a 5,000-unit company, measured in the real browser:
 * navigation start -> React commit ("commit") and -> next animation frame ("frame").
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { largeState, openWithSave } from './fixtures';

const ROUTES = [
  '#/arsalar',
  '#/projeler',
  '#/piyasa',
  '#/sirketim',
  '#/zenginler',
  '#/sehrim',
] as const;
const RUNS = 3;

test('no screen takes more than 100 ms to render with 5,000 units', async ({ page }, info) => {
  test.setTimeout(180_000);
  const state = largeState(5_000);
  expect(Object.keys(state.units)).toHaveLength(5_000);
  await openWithSave(page, state);
  // The detail of a 500-unit project renders every unit row.
  const detail = `#/projeler/${Object.keys(state.projects)[0]!}`;
  const results: Record<string, { commit: number; frame: number }> = {};
  for (let run = 0; run < RUNS; run++) {
    for (const hash of [...ROUTES.slice(0, 3), detail, ...ROUTES.slice(3)]) {
      await page.evaluate((h) => {
        performance.clearMeasures();
        window.location.hash = h;
      }, hash);
      const screen = await page.waitForFunction(() => {
        const frame = performance
          .getEntriesByType('measure')
          .find((m) => m.name.startsWith('frame:'));
        const commit = performance
          .getEntriesByType('measure')
          .find((m) => m.name.startsWith('commit:'));
        return frame && commit
          ? { name: frame.name.slice(6), frame: frame.duration, commit: commit.duration }
          : null;
      });
      const { name, frame, commit } = (await screen.jsonValue())!;
      const key = hash === detail ? `${name}-detail` : name;
      const prev = results[key];
      results[key] = {
        commit: Math.max(prev?.commit ?? 0, commit),
        frame: Math.max(prev?.frame ?? 0, frame),
      };
    }
  }
  const lines = Object.entries(results).map(
    ([name, r]) => `${name}: commit ${r.commit.toFixed(1)} ms, frame ${r.frame.toFixed(1)} ms`,
  );
  console.log(`[${info.project.name}] worst of ${RUNS} runs\n${lines.join('\n')}`);
  mkdirSync('../../reports/part-10', { recursive: true });
  writeFileSync(
    `../../reports/part-10/perf-${info.project.name}.json`,
    JSON.stringify(results, null, 2),
  );
  for (const r of Object.values(results)) {
    expect(r.frame).toBeLessThan(100);
  }
});
