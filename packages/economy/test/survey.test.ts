import { describe, expect, it } from 'vitest';
import {
  runSurvey,
  soilFoundationAdjustment,
  surveyCost,
  surveyDurationDays,
  surveyErrorBp,
} from '../src/survey';
import { SOIL_TYPES, SURVEY } from '../src/economy.config';
import { createRng } from '../src/rng';
import { tl } from '../src/money';

describe('survey cost, duration and accuracy', () => {
  it('cheap is flat; detailed scales with area', () => {
    expect(surveyCost('cheap', 5_000)).toBe(SURVEY.cheapCost);
    expect(surveyCost('detailed', 1_000)).toBe(
      SURVEY.detailedFixedCost + SURVEY.detailedCostPerM2 * 1_000n,
    );
    expect(surveyCost('detailed', 1_000)).toBeGreaterThan(surveyCost('cheap', 1_000));
    expect(() => surveyCost('cheap', -1)).toThrow(RangeError);
  });
  it('detailed takes longer and is never wrong', () => {
    expect(surveyDurationDays('cheap')).toBe(SURVEY.cheapDays);
    expect(surveyDurationDays('detailed')).toBe(SURVEY.detailedDays);
    expect(surveyErrorBp('cheap')).toBe(SURVEY.cheapErrorBp);
    expect(surveyErrorBp('detailed')).toBe(0);
  });
});

describe('runSurvey', () => {
  it('a detailed survey always reports the true soil', () => {
    const rng = createRng(11);
    for (let i = 0; i < 500; i++) {
      for (const soil of SOIL_TYPES) {
        expect(runSurvey(rng, 'detailed', soil)).toEqual({ reported: soil, correct: true });
      }
    }
  });
  it('a cheap survey is wrong at about the configured rate, and wrong means a different soil', () => {
    const rng = createRng(12);
    let wrong = 0;
    for (let i = 0; i < 20_000; i++) {
      const result = runSurvey(rng, 'cheap', 'firm');
      if (!result.correct) {
        wrong++;
        expect(result.reported).not.toBe('firm');
      } else {
        expect(result.reported).toBe('firm');
      }
    }
    expect(Math.abs(wrong - 5_000)).toBeLessThan(300);
  });
  it('is deterministic for a seed', () => {
    const a = Array.from({ length: 50 }, (_, i) => runSurvey(createRng(i), 'cheap', 'rock'));
    const b = Array.from({ length: 50 }, (_, i) => runSurvey(createRng(i), 'cheap', 'rock'));
    expect(a).toEqual(b);
  });
});

describe('soilFoundationAdjustment', () => {
  it('is zero on firm soil and positive on harder ground', () => {
    expect(soilFoundationAdjustment(tl(100_000_000), 'firm')).toBe(0n);
    expect(soilFoundationAdjustment(tl(100_000_000), 'rock')).toBe(tl(6_000_000));
    expect(soilFoundationAdjustment(tl(100_000_000), 'fill')).toBe(tl(10_500_000));
    expect(() => soilFoundationAdjustment(-1n, 'rock')).toThrow(RangeError);
  });
});
