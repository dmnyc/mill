import { entropyToMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { sha256 } from '@noble/hashes/sha2.js';

/**
 * Turn physical dice rolls or coin flips into a 24-word BIP-39 recovery phrase, so the
 * randomness behind a wallet comes from the user's own hands rather than the device.
 *
 * Method (the same one SeedSigner uses for dice, so the result can be checked there or by
 * hand): write the results as a string of digits, take SHA-256 of its UTF-8 bytes, and
 * use all 32 bytes of the digest as BIP-39 entropy. 24 words carry 256 bits; nothing is
 * truncated and nothing else is mixed in, so the same rolls always give the same phrase.
 *
 *   dice:  each roll is the digit on the die, 1-6 (a six stays "6")
 *   coins: heads is "1", tails is "0"
 *
 * Check a dice phrase independently: `echo -n 6551522313… | shasum -a 256` gives the
 * entropy; any BIP-39 tool turns that hex into the 24 words.
 *
 * Hashing cannot add randomness: the phrase is exactly as unpredictable as the rolls.
 * Hence the minimums below, each enough for the full 256 bits.
 */

export type EntropySource = 'dice' | 'coin';

/** log2(6) ≈ 2.585 bits per roll; 99 rolls ≈ 255.9 bits, the conventional count for 24 words. */
export const DICE_ROLLS_REQUIRED = 99;
/** One bit per flip. */
export const COIN_FLIPS_REQUIRED = 256;

export function requiredCount(source: EntropySource): number {
  return source === 'dice' ? DICE_ROLLS_REQUIRED : COIN_FLIPS_REQUIRED;
}

/** Encode results as the digit string that gets hashed. Throws on an impossible value. */
export function encodeResults(source: EntropySource, results: readonly number[]): string {
  const [min, max] = source === 'dice' ? [1, 6] : [0, 1];
  for (const value of results) {
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new Error(`Invalid ${source === 'dice' ? 'die roll' : 'coin flip'}: ${value}`);
    }
  }
  return results.join('');
}

/**
 * The 24 words for these results. Requires at least the full count; extra results are
 * allowed and simply become part of the hashed string.
 */
export function resultsToRecoveryWords(
  source: EntropySource,
  results: readonly number[],
): string[] {
  const needed = requiredCount(source);
  if (results.length < needed) {
    throw new Error(
      `Need at least ${needed} ${source === 'dice' ? 'rolls' : 'flips'} for a 24-word phrase (have ${results.length}).`,
    );
  }
  const entropy = sha256(new TextEncoder().encode(encodeResults(source, results)));
  try {
    return entropyToMnemonic(entropy, wordlist).split(' ');
  } finally {
    entropy.fill(0);
  }
}

export type EntropyWarning = 'missing-face' | 'long-run' | 'lopsided';

/**
 * Cheap checks for a die that isn't fair or results that weren't really rolled (holding
 * one key down, typing a pattern). Each fires with well under a 0.1% chance on honest
 * results, so a warning is worth reading, but none of them can prove the rolls are good.
 * They warn; they never block.
 */
export function assessResults(source: EntropySource, results: readonly number[]): EntropyWarning[] {
  const warnings: EntropyWarning[] = [];
  if (results.length < requiredCount(source)) return warnings;

  let longest = 1;
  let run = 1;
  for (let i = 1; i < results.length; i += 1) {
    run = results[i] === results[i - 1] ? run + 1 : 1;
    longest = Math.max(longest, run);
  }

  const faces = source === 'dice' ? [1, 2, 3, 4, 5, 6] : [0, 1];
  const counts = faces.map((face) => results.filter((r) => r === face).length);
  const expected = results.length / faces.length;

  if (source === 'dice') {
    // P(some face absent in 99 fair rolls) ≈ 6·(5/6)^99 ≈ 1e-7.
    if (counts.some((c) => c === 0)) warnings.push('missing-face');
    // P(a run of 7+ in 99 fair rolls) ≈ 93·(5/6)·(1/6)^6 ≈ 2e-3; 8+ ≈ 3e-4.
    if (longest >= 8) warnings.push('long-run');
    // Chi-square, 5 degrees of freedom: 20.5 is the 0.1% critical value.
    const chi = counts.reduce((sum, c) => sum + (c - expected) ** 2 / expected, 0);
    if (chi > 20.5) warnings.push('lopsided');
  } else {
    // P(a run of 20+ in 256 fair flips) ≈ 237/2^20 ≈ 2e-4.
    if (longest >= 20) warnings.push('long-run');
    // More than 5 standard deviations from an even split.
    const sd = Math.sqrt(results.length) / 2;
    if (Math.abs(counts[1]! - expected) > 5 * sd) warnings.push('lopsided');
  }
  return warnings;
}
