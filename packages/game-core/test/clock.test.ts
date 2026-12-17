import { describe, expect, it } from 'vitest';
import {
  assertElapsed,
  daysToMs,
  daysUntil,
  gameDay,
  idNumber,
  allocateId,
  GameError,
  mustFind,
} from '../src/index';
import { richGame } from './helpers';

describe('clock', () => {
  it('derives game day and day conversions from msPerGameDay', () => {
    const s = { ...richGame(1, 1_000), nowMs: 2_500 };
    expect(gameDay(s)).toBe(2);
    expect(daysToMs(s, 3)).toBe(3_000);
    expect(daysUntil(s, 4_100)).toBe(2);
    expect(daysUntil(s, 1_000)).toBe(0);
  });
  it('rejects negative or fractional elapsed time', () => {
    expect(() => assertElapsed(-1)).toThrow(GameError);
    expect(() => assertElapsed(0.5)).toThrow(GameError);
    expect(() => assertElapsed(0)).not.toThrow();
  });
});

describe('ids and errors', () => {
  it('allocates sequential ids without mutating', () => {
    const s = richGame();
    const a = allocateId(s, 'x');
    expect(a.id).toBe(`x${s.nextId}`);
    expect(a.state.nextId).toBe(s.nextId + 1);
    expect(idNumber('pr42')).toBe(42);
  });
  it('mustFind returns or throws NOT_FOUND', () => {
    expect(mustFind({ a: 1 }, 'a', 'Thing')).toBe(1);
    try {
      mustFind({}, 'zz', 'Thing');
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(GameError);
      expect((e as GameError).code).toBe('NOT_FOUND');
      expect((e as GameError).name).toBe('GameError');
    }
  });
});
