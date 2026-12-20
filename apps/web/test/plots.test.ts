import { describe, expect, it } from 'vitest';
import { NEGOTIATION, OWNER_TRAITS, applyBp } from '@tycoon/economy';
import { buyPlot, makeOffer, newGame, startProject, type GameState } from '@tycoon/game-core';
import { shareBps } from '../src/components/Donut';
import { errorText } from '../src/components/ErrorNotice';
import { moodFor, nameHash } from '../src/components/OwnerAvatar';
import { districtColor } from '../src/game/districts';
import {
  OFFER_ROUNDING,
  districtMonthlyDemand,
  mapDistricts,
  offerForBp,
  refusalDaysLeft,
  sellerNow,
} from '../src/game/plots';
import { dialogue, pickLine, traitHint, traitName } from '../src/i18n/dialogue.tr';
import { firstSteps } from '../src/screens/CityScreen';
import { barPercent } from '../src/screens/MarketScreen';
import { initials, myEntry, nextRival } from '../src/screens/RichListScreen';
import type { RichEntry, RichList } from '../src/game/api';
import { assetCounts } from '../src/screens/CompanyScreen';

const DAY = 60_000;

function rich(): GameState {
  const s = newGame({ seed: 5, companyName: 'Test' });
  return { ...s, cash: 10n ** 14n };
}

describe('plots view helpers', () => {
  it('counts owned and market plots and active sites per district', () => {
    let s = rich();
    const plot = Object.values(s.plots).find((p) => p.districtId === 'istanbul-kadikoy')!;
    s = buyPlot(s, plot.id);
    s = startProject(s, {
      plotId: plot.id,
      mix: { '1+1': 2, '2+1': 0, '3+1': 0, luxury: 0 },
      quality: 'standard',
      subcontractor: 'standard',
      amenities: [],
      targetBuyer: 'family',
      saleMode: 'hold',
    });
    const kadikoy = mapDistricts(s).find((d) => d.id === 'istanbul-kadikoy')!;
    const listed = Object.values(rich().plots).filter((p) => p.districtId === 'istanbul-kadikoy');
    expect(kadikoy).toMatchObject({
      ownedPlots: 1,
      marketPlots: listed.length - 1,
      activeSites: 1,
    });
    expect(mapDistricts(s).reduce((n, d) => n + d.ownedPlots + d.marketPlots, 0)).toBe(
      Object.keys(s.plots).length,
    );
  });

  it('sums district demand over unit types', () => {
    const s = rich();
    const d = s.districts['istanbul-esenyurt']!;
    const sum = Object.values(d.demand).reduce((n, x) => n + x.monthlyDemand, 0);
    expect(districtMonthlyDemand(s, 'istanbul-esenyurt')).toBe(sum);
    expect(districtMonthlyDemand(s, 'nowhere')).toBe(0);
  });

  it('shows the seller as of now and the days left in a refusal', () => {
    let s = rich();
    const plot = Object.values(s.plots).find((p) => p.owner === 'market')!;
    expect(sellerNow(s, plot)).toBe(plot.seller);
    while (s.plots[plot.id]!.seller!.refusesUntilMs === null) {
      s = makeOffer(s, plot.id, applyBp(plot.askingPrice, 5_000));
    }
    const angry = s.plots[plot.id]!;
    expect(refusalDaysLeft(s, angry.seller!)).toBe(NEGOTIATION.refusalDays);
    const later = { ...s, nowMs: s.nowMs + DAY + 1 };
    expect(refusalDaysLeft(later, angry.seller!)).toBe(NEGOTIATION.refusalDays - 1);
    const over = { ...s, nowMs: s.nowMs + NEGOTIATION.refusalDays * DAY };
    expect(refusalDaysLeft(over, sellerNow(over, angry)!)).toBe(0);
    expect(sellerNow(over, angry)!.negotiator.patience).toBe(angry.seller!.negotiator.maxPatience);
    const owned = buyPlot(rich(), plot.id).plots[plot.id]!;
    expect(sellerNow(s, owned)).toBeNull();
  });

  it('offers a share of the ask rounded down to ₺1.000, the full ask exactly', () => {
    expect(offerForBp(123_456_789n, 10_000)).toBe(123_456_789n);
    expect(offerForBp(123_456_789n, 9_000)).toBe(111_100_000n);
    expect(offerForBp(123_456_789n, 9_000) % OFFER_ROUNDING).toBe(0n);
  });
});

describe('dialogue and portraits', () => {
  it('has Turkish lines for every trait and situation', () => {
    for (const trait of OWNER_TRAITS) {
      const d = dialogue[trait];
      expect(traitName[trait]).not.toBe('');
      expect(traitHint[trait]).not.toBe('');
      for (const lines of [d.greeting, d.counter, d.insulted, d.refused, d.accepted]) {
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) expect(line('₺5 Mn')).not.toContain('undefined');
      }
      for (const line of d.floorForLand) expect(line('%50')).toContain('%50');
      for (const line of d.refusing) expect(line('3 gün')).toContain('3 gün');
    }
    expect(pickLine(['a', 'b', 'c'], 4)).toBe('b');
    expect(pickLine(['a', 'b'], -3)).toBe('b');
  });

  it('derives mood from patience and a stable hash from names', () => {
    expect(moodFor(6, 6)).toBe('happy');
    expect(moodFor(4, 6)).toBe('neutral');
    expect(moodFor(2, 6)).toBe('annoyed');
    expect(moodFor(0, 6)).toBe('angry');
    expect(nameHash('Ayşe Yılmaz')).toBe(nameHash('Ayşe Yılmaz'));
    expect(nameHash('Ayşe Yılmaz')).not.toBe(nameHash('Ali Yılmaz'));
  });
});

describe('company and rich list helpers', () => {
  it('counts owned plots and the rival just above the player', () => {
    const s = rich();
    const plot = Object.values(s.plots).find((p) => p.districtId === 'istanbul-esenyurt')!;
    const counts = assetCounts(buyPlot(s, plot.id));
    expect(counts.map((c) => c.value)).toEqual([1, 0, 0, 0, 0, 0]);
    const entry = (rank: number, name: string, cents: bigint, you: boolean): RichEntry => ({
      rank,
      name,
      kind: you ? 'player' : 'rival',
      you,
      netWorth: cents * 40n,
      netWorthUsdCents: cents,
      boosted: false,
      frame: null,
      title: null,
      stars: 0,
    });
    const a = entry(1, 'A', 400n, false);
    const me = entry(2, 'Ben', 100n, true);
    const list = (entries: RichEntry[], you: RichEntry | null = null): RichList => ({
      entries,
      you,
      kurusPerUsd: 4_000n,
    });
    expect(nextRival(list([a, me]))).toEqual({ name: 'A', gap: 300n, progressBp: 2_500 });
    expect(nextRival(list([{ ...me, rank: 1 }]))).toBeNull();
    // Below the list: the last entry is the next target.
    expect(nextRival(list([a], { ...me, rank: 90 }))).toEqual({
      name: 'A',
      gap: 300n,
      progressBp: 2_500,
    });
    expect(myEntry(list([a], { ...me, rank: 90 }))?.rank).toBe(90);
    expect(nextRival(list([a]))).toBeNull();
  });
});

describe('screen helpers', () => {
  it('ticks the first steps from the real state', () => {
    const s = rich();
    expect(firstSteps(s).map((x) => x.done)).toEqual([false, false, false, false]);
    const plot = Object.values(s.plots).find((p) => p.districtId === 'istanbul-esenyurt')!;
    expect(firstSteps(buyPlot(s, plot.id))[0]!.done).toBe(true);
  });
  it('formats charts, initials, colours and error texts', () => {
    expect(barPercent(50n, 200n)).toBe(25);
    expect(barPercent(1n, 0n)).toBe(0);
    expect(initials('Boğaz Yapı A.Ş.')).toBe('BY');
    expect(initials('İstinye & Ortakları')).toBe('İO');
    expect(districtColor('istanbul-kadikoy')).toMatch(/^#[0-9a-f]{6}$/);
    expect(districtColor('istanbul-kadikoy')).toBe(districtColor('istanbul-kadikoy'));
    expect(new Set(['a', 'b', 'c', 'd', 'e', 'f'].map(districtColor)).size).toBeGreaterThan(1);
    expect(
      shareBps([
        { label: 'a', value: 3n, color: '' },
        { label: 'b', value: 1n, color: '' },
        { label: 'c', value: -5n, color: '' },
      ]),
    ).toEqual([7_500, 2_500, 0]);
    expect(shareBps([{ label: 'a', value: 0n, color: '' }])).toEqual([0]);
    expect(errorText('OWNER_REFUSES')).toBe('Arsa sahibi şu an seninle konuşmuyor.');
    expect(errorText('NOT_FOUND')).toBe('İşlem yapılamadı.');
  });
});
