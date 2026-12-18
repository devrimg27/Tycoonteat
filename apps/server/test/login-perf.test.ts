/**
 * Login under 5 seconds with 5,000 units: over real HTTP (gzip), from the password check to a
 * restored game state on the client side.
 */
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import {
  buyPlot,
  decodeBigints,
  newGame,
  passTime,
  rentUnit,
  restoreGame,
  saveGame,
  sellUnit,
  startProject,
  type GameState,
  type Plot,
  type SubcontractorTier,
} from '@tycoon/game-core';
import { auth, guest, useHarness } from './harness';

const h = useHarness();

/** Eight 625-unit projects: some finished and rented or listed, the rest still being built. */
function largeCompany(): GameState {
  let s: GameState = { ...newGame({ seed: 42, companyName: 'Büyük Holding' }), cash: 10n ** 15n };
  const template = Object.values(s.plots)[0]!;
  const tiers: SubcontractorTier[] = ['premium', 'standard', 'cheap', 'standard'];
  for (let i = 0; i < 8; i++) {
    const id = `big${i}`;
    const plot: Plot = {
      ...template,
      id,
      spec: {
        areaM2: 20_000,
        emsalBp: 25_000,
        floorLimit: 20,
        metroDistanceM: 300,
        isCorner: false,
      },
    };
    s = buyPlot({ ...s, plots: { ...s.plots, [id]: plot } }, id);
    s = startProject(s, {
      plotId: id,
      mix: { '1+1': 625, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: tiers[i % 4]!,
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
  }
  const premium = Object.values(s.projects).filter((p) => p.subcontractor === 'premium');
  s = passTime(s, Math.max(...premium.map((p) => p.finishAtMs)) - s.nowMs);
  for (const p of premium) {
    if (s.projects[p.id]!.status !== 'completed') continue;
    p.unitIds.forEach((unitId, k) => {
      s = k % 2 === 0 ? rentUnit(s, unitId) : sellUnit(s, unitId);
    });
  }
  return s;
}

describe('login with 5,000 units', () => {
  it('takes under 5 seconds from password to a loaded game', async () => {
    const company = largeCompany();
    expect(Object.keys(company.units)).toHaveLength(5_000);
    const token = await guest(h);
    const imported = await h.app.inject({
      method: 'POST',
      url: '/api/game/import',
      headers: { ...auth(token), 'idempotency-key': randomUUID() },
      payload: { save: saveGame(company), savedAtRealMs: h.clock.now },
    });
    expect(imported.statusCode).toBe(200);
    await h.app.inject({
      method: 'POST',
      url: '/api/auth/email/link',
      headers: auth(token),
      payload: { email: 'holding@example.com', password: 'gizli-sifre-1' },
    });
    // A day of real time has passed since the last visit: the server advances the game.
    h.clock.now += 86_400_000;
    await h.app.listen({ port: 0, host: '127.0.0.1' });
    const base = `http://127.0.0.1:${(h.app.server.address() as AddressInfo).port}`;

    const started = performance.now();
    const login = await fetch(`${base}/api/auth/email/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'holding@example.com', password: 'gizli-sifre-1' }),
    });
    const { token: second } = (await login.json()) as { token: string };
    const res = await fetch(`${base}/api/game`, { headers: auth(second) });
    const body = await res.text();
    const parsed = JSON.parse(body, decodeBigints) as { state: unknown };
    const state = restoreGame(parsed.state);
    const elapsed = performance.now() - started;

    expect(res.headers.get('content-encoding')).toBe('gzip');
    expect(Object.keys(state.units)).toHaveLength(5_000);
    expect(state.nowMs - company.nowMs).toBe(86_400_000);
    console.log(
      `login with 5,000 units: ${elapsed.toFixed(0)} ms, response ${(body.length / 1e6).toFixed(2)} MB of JSON`,
    );
    expect(elapsed).toBeLessThan(5_000);
  });
});
