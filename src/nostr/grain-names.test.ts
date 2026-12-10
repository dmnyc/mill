import { describe, expect, it } from 'vitest';
import { GRAIN_FIRST_NAMES, GRAIN_LAST_NAMES, pickGrainName } from './grain-names';

describe('grain names', () => {
  it('returns a first + last grain name', () => {
    for (let i = 0; i < 50; i++) {
      const [first, last, ...rest] = pickGrainName().split(' ');
      expect(rest).toHaveLength(0);
      expect(GRAIN_FIRST_NAMES).toContain(first);
      expect(GRAIN_LAST_NAMES).toContain(last);
      expect(first).not.toBe(last);
    }
  });

  it('never repeats a name already in use (case-insensitive)', () => {
    const taken: string[] = [];
    const total = GRAIN_FIRST_NAMES.length * GRAIN_LAST_NAMES.length - 1; // minus Graham Graham
    for (let i = 0; i < total; i++) {
      const name = pickGrainName(i % 2 ? taken : taken.map((n) => n.toUpperCase()));
      expect(taken).not.toContain(name);
      taken.push(name);
    }
    expect(pickGrainName(taken)).toBe(`Identity ${taken.length + 1}`);
  });

  it('is deterministic with an injected random source', () => {
    expect(pickGrainName([], () => 0)).toBe(`${GRAIN_FIRST_NAMES[0]} ${GRAIN_LAST_NAMES[0]}`);
  });
});
