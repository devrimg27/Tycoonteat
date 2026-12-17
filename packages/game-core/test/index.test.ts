import { describe, expect, it } from 'vitest';
import * as entry from '../src/index';

describe('@tycoon/game-core entry', () => {
  it('loads and exposes no public symbols before its part is built', () => {
    expect(Object.keys(entry)).toEqual([]);
  });
});
