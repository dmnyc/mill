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

export function looksLikeScashToken(raw: string): boolean {
  return SCASH_TOKEN_EXACT_RE.test(normalizeTokenInput(raw));
}

export function containsScashToken(text: string): boolean {
  return SCASH_TOKEN_SEARCH_RE.test(text);
}
