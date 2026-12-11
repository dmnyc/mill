import { describe, expect, it } from 'vitest';
import {
  assessResults,
  COIN_FLIPS_REQUIRED,
  DICE_ROLLS_REQUIRED,
  resultsToRecoveryWords,
} from './dice-entropy';

const digits = (s: string) => [...s].map(Number);

// Published SeedSigner dice-verification vector (docs/dice_verification.md).
const SEEDSIGNER_99 =
  '655152231316521321611331544441236164664431121534415633526456254462245546236542364246312613322234612';

describe('dice entropy', () => {
  it('matches the published SeedSigner 99-roll vector', () => {
    const words = resultsToRecoveryWords('dice', digits(SEEDSIGNER_99));
    expect(words).toHaveLength(24);
    expect(words.join(' ')).toBe(
      'eyebrow obvious such suggest poet seven breeze blame virtual frown dynamic donor harsh pigeon express broccoli easy apology scatter force recipe shadow claim radio',
    );
  });

  it('is deterministic and sensitive to every roll', () => {
    const rolls = digits(SEEDSIGNER_99);
    const changed = [...rolls];
    changed[98] = changed[98] === 1 ? 2 : 1;
    expect(resultsToRecoveryWords('dice', rolls)).toEqual(resultsToRecoveryWords('dice', rolls));
    expect(resultsToRecoveryWords('dice', changed)).not.toEqual(
      resultsToRecoveryWords('dice', rolls),
    );
  });

  it('requires the full count and only real faces', () => {
    expect(() => resultsToRecoveryWords('dice', digits(SEEDSIGNER_99.slice(1)))).toThrow(/99/);
    expect(() => resultsToRecoveryWords('coin', Array(255).fill(1))).toThrow(/256/);
    expect(() => resultsToRecoveryWords('dice', [...digits(SEEDSIGNER_99.slice(1)), 7])).toThrow(
      /Invalid die roll/,
    );
    expect(() => resultsToRecoveryWords('dice', [...digits(SEEDSIGNER_99.slice(1)), 0])).toThrow();
    expect(() => resultsToRecoveryWords('coin', [...Array(255).fill(1), 2])).toThrow(/coin flip/);
  });

  it('accepts extra results beyond the minimum', () => {
    expect(resultsToRecoveryWords('dice', digits(SEEDSIGNER_99 + '123'))).toHaveLength(24);
    expect(resultsToRecoveryWords('coin', Array(COIN_FLIPS_REQUIRED + 4).fill(1))).toHaveLength(24);
  });
});

describe('result sanity checks', () => {
  it('passes honest-looking results', () => {
    expect(assessResults('dice', digits(SEEDSIGNER_99))).toEqual([]);
    // Fixed pseudo-random flips (xorshift32) so the test is reproducible.
    let x = 0x9e3779b9;
    const flips = Array.from({ length: COIN_FLIPS_REQUIRED }, () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) & 1;
    });
    expect(assessResults('coin', flips)).toEqual([]);
  });

  it('flags a held-down key, a missing face and a loaded die', () => {
    expect(assessResults('dice', Array(DICE_ROLLS_REQUIRED).fill(4))).toEqual(
      expect.arrayContaining(['missing-face', 'long-run', 'lopsided']),
    );
    const noSixes = Array.from({ length: DICE_ROLLS_REQUIRED }, (_, i) => (i % 5) + 1);
    expect(assessResults('dice', noSixes)).toContain('missing-face');
    expect(assessResults('coin', Array(COIN_FLIPS_REQUIRED).fill(1))).toEqual(
      expect.arrayContaining(['long-run', 'lopsided']),
    );
  });

  it('says nothing until the count is reached', () => {
    expect(assessResults('dice', [4, 4, 4, 4, 4, 4, 4, 4, 4])).toEqual([]);
  });
});
