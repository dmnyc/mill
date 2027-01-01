/**
 * eCash tokens hidden in an emoji.
 *
 * Text can follow any character as a run of variation selectors, which draw nothing. Each one
 * stands for a byte: U+FE00 to U+FE0F for 0 to 15, and U+E0100 to U+E01EF for 16 to 255.
 */

const HIDDEN_RUN_RE = /[\u{FE00}-\u{FE0F}\u{E0100}-\u{E01EF}]+/gu;
/** Every character of a token is in the second range, so ordinary emoji never match. */
const HIDDEN_BYTE_RE = /[\u{E0100}-\u{E01EF}]/u;
const EMOJI_STYLE = '\u{FE0F}';

export const DEFAULT_TOKEN_EMOJI = '🌾';

/** `emoji` with `token` hidden after it. It looks like the emoji alone. */
export function hideTokenInEmoji(token: string, emoji: string): string {
  let out = emoji;
  for (const byte of new TextEncoder().encode(token)) {
    out += String.fromCodePoint(byte < 16 ? 0xfe00 + byte : 0xe0100 + byte - 16);
  }
  return out;
}

/** Each run of text hidden in `text`, in order. */
export function revealHiddenText(text: string): string[] {
  if (!HIDDEN_BYTE_RE.test(text)) return [];
  return (text.match(HIDDEN_RUN_RE) ?? []).map((run) =>
    Array.from(run, (char) => {
      const code = char.codePointAt(0)!;
      return String.fromCharCode(code <= 0xfe0f ? code - 0xfe00 : code - 0xe0100 + 16);
    }).join(''),
  );
}

// Built at run time because the `v` flag needs a newer compile target than Mill's.
let singleEmoji: RegExp | undefined;

/** The one emoji in `input`, or null if it holds anything else. */
export function parseSingleEmoji(input: string): string | null {
  singleEmoji ??= new RegExp('^\\p{RGI_Emoji}$', 'v');
  const text = input.trim();
  // Some keyboards leave out the selector that gives a symbol such as a heart its color.
  return [text, text + EMOJI_STYLE].find((t) => singleEmoji!.test(t)) ?? null;
}
