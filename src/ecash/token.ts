import { revealHiddenText } from './emoji-token';

/** SIP-0002 §4 bearer token prefix. */
export const SCASH_TOKEN_PREFIX = 'scashA';

/** A whole string that looks like a `scashA...` token (base64url, no padding). */
export const SCASH_TOKEN_EXACT_RE = /^scashA[A-Za-z0-9_-]{40,}$/;

/** Finds `scashA...` tokens embedded in free text (Nostr notes, pasted messages). */
export const SCASH_TOKEN_SEARCH_RE = /(?:^|[^A-Za-z0-9_-])(scashA[A-Za-z0-9_-]{40,})/;

/** Normalize pasted input: trim whitespace and drop an optional `scruple:` URI prefix. */
export function normalizeTokenInput(raw: string): string {
  let s = raw.trim();
  const uri = /^(?:scruple|web\+scruple):(?:\/\/)?/i;
  if (uri.test(s)) s = s.replace(uri, '');
  return s.replace(/\s+/g, '');
}

export function containsScashToken(text: string): boolean {
  return SCASH_TOKEN_SEARCH_RE.test(text);
}

/** The most tokens to try from one piece of text. */
const MAX_TOKENS_IN_TEXT = 8;

/**
 * Everything in `text` that could be a token, likeliest first: the text itself, tokens hidden in
 * an emoji, then tokens inside other text. Only decoding one tells whether it's valid.
 */
export function findScashTokens(text: string): string[] {
  const found = new Set<string>();
  const addFrom = (source: string) => {
    for (const match of source.matchAll(new RegExp(SCASH_TOKEN_SEARCH_RE, 'g'))) found.add(match[1]!);
  };
  // A token broken over several lines. Text after a token looks the same, so others follow it.
  const whole = normalizeTokenInput(text);
  if (SCASH_TOKEN_EXACT_RE.test(whole)) found.add(whole);
  revealHiddenText(text).forEach(addFrom);
  addFrom(text);
  return [...found].slice(0, MAX_TOKENS_IN_TEXT);
}
