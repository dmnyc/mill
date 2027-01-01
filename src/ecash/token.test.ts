import { describe, expect, it } from 'vitest';
import { hideTokenInEmoji, parseSingleEmoji, revealHiddenText } from './emoji-token';
import { findScashTokens } from './token';

const TOKEN = `scashA${'AbCdEf0123456789_-'.repeat(3)}`;
const OTHER = `scashA${'ZzYyXx9876543210_-'.repeat(3)}`;
/** Written out from the encoding's definition, to check hideTokenInEmoji against. */
const selectors = (text: string) =>
  [...text].map((c) => String.fromCodePoint(0xe0100 + c.charCodeAt(0) - 16)).join('');

describe('tokens hidden in an emoji', () => {
  it('hides each character as one variation selector', () => {
    expect(hideTokenInEmoji(TOKEN, '🌾')).toBe(`🌾${selectors(TOKEN)}`);
  });

  it('finds the token after any kind of emoji, and inside other text', () => {
    for (const emoji of ['🌾', '❤️', '👨‍👩‍👧', '👍🏽', '🇺🇸']) {
      expect(findScashTokens(`gm ${hideTokenInEmoji(TOKEN, emoji)} friends`)).toEqual([TOKEN]);
    }
    expect(findScashTokens(`🌾${selectors(`free money: ${TOKEN} enjoy`)}`)).toEqual([TOKEN]);
    const several = [TOKEN, OTHER, TOKEN].map((t) => hideTokenInEmoji(t, '🎁')).join('');
    expect(findScashTokens(several)).toEqual([TOKEN, OTHER]);
  });

  it('leaves ordinary emoji and other hidden text alone', () => {
    const england = '🏴󠁧󠁢󠁥󠁮󠁧󠁿';
    for (const text of ['', 'gm ❤️ 👨‍👩‍👧', england, 'a\udb40', '\udb40b\udd00']) {
      expect(revealHiddenText(text)).toEqual([]);
      expect(findScashTokens(text)).toEqual([]);
    }
    expect(findScashTokens(`🌾${selectors('scashA123')}`)).toEqual([]);
  });

  it('accepts exactly one emoji', () => {
    for (const emoji of ['🌾', '❤️', '👨‍👩‍👧', '👍🏽', '🇺🇸']) expect(parseSingleEmoji(` ${emoji} `)).toBe(emoji);
    expect(parseSingleEmoji('❤')).toBe('❤️');
    for (const text of ['', 'a', '1', '🌾🌾', '🌾!', hideTokenInEmoji(TOKEN, '🌾')]) {
      expect(parseSingleEmoji(text)).toBeNull();
    }
  });
});

describe('tokens in pasted text', () => {
  it('reads a bare token, a link and a token split over lines', () => {
    expect(findScashTokens(`  ${TOKEN}\n`)).toEqual([TOKEN]);
    expect(findScashTokens(`scruple:${TOKEN}`)).toEqual([TOKEN]);
    const split = `${TOKEN.slice(0, 50)}\n${TOKEN.slice(50)}`;
    expect(findScashTokens(split)[0]).toBe(TOKEN);
  });

  it('still offers the token when words follow it', () => {
    expect(findScashTokens(`${TOKEN} enjoy`)).toContain(TOKEN);
    expect(findScashTokens(`Here: ${TOKEN}, enjoy!`)).toEqual([TOKEN]);
  });
});
