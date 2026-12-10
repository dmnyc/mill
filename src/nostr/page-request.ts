import type { UnsignedNostrEvent } from './crypto';
import type { NostrProviderMethod } from './policy';

/**
 * Boundary validation for NIP-07 requests arriving from web pages.
 *
 * Everything a page sends is untrusted. Requests are checked and normalized here,
 * before policy evaluation, threat inspection, or prompting, so later code can rely on
 * a well-formed event and bounded sizes. Malformed input gets a clear error back to
 * the page instead of throwing deep inside the engine.
 */

/** Largest serialized event accepted from a page (matches common relay limits). */
export const MAX_PAGE_EVENT_BYTES = 128 * 1024;
/** Largest plaintext or ciphertext accepted for nip04/nip44 encrypt and decrypt. */
export const MAX_PAGE_TEXT_BYTES = 256 * 1024;

const PROVIDER_METHODS: ReadonlySet<string> = new Set<NostrProviderMethod>([
  'getPublicKey',
  'getRelays',
  'signEvent',
  'nip44.encrypt',
  'nip44.decrypt',
  'nip04.encrypt',
  'nip04.decrypt',
]);

const HEX_PUBKEY_RE = /^[0-9a-f]{64}$/i;

export interface RawPageRequest {
  method?: unknown;
  params?: unknown;
}

export interface ValidPageRequest {
  method: NostrProviderMethod;
  event?: UnsignedNostrEvent;
  peerPubkey?: string;
  text?: string;
}

export type PageRequestValidation =
  | { ok: true; request: ValidPageRequest }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

function fail(error: string): PageRequestValidation {
  return { ok: false, error };
}

function normalizeEvent(raw: unknown): UnsignedNostrEvent | string {
  if (!isRecord(raw)) return 'signEvent requires an event object';

  const { kind, content, tags, created_at: createdAt, pubkey } = raw;
  if (typeof kind !== 'number' || !Number.isInteger(kind) || kind < 0 || kind > 65535) {
    return 'Event kind must be an integer between 0 and 65535';
  }
  if (content !== undefined && typeof content !== 'string') {
    return 'Event content must be a string';
  }
  if (createdAt !== undefined && (typeof createdAt !== 'number' || !Number.isFinite(createdAt))) {
    return 'Event created_at must be a number';
  }
  if (pubkey !== undefined && (typeof pubkey !== 'string' || !HEX_PUBKEY_RE.test(pubkey))) {
    return 'Event pubkey must be 64 hex characters';
  }

  let normalizedTags: string[][] = [];
  if (tags !== undefined) {
    if (!Array.isArray(tags)) return 'Event tags must be an array';
    for (const tag of tags) {
      if (!Array.isArray(tag)) return 'Each event tag must be an array';
      if (!tag.every((v) => typeof v === 'string' || typeof v === 'number')) {
        return 'Event tag values must be strings';
      }
    }
    normalizedTags = tags.map((tag: Array<string | number>) => tag.map(String));
  }

  const event: UnsignedNostrEvent = {
    kind,
    created_at:
      typeof createdAt === 'number' ? Math.floor(createdAt) : Math.floor(Date.now() / 1000),
    tags: normalizedTags,
    content: typeof content === 'string' ? content : '',
  };
  if (typeof pubkey === 'string') event.pubkey = pubkey.toLowerCase();

  if (utf8Length(JSON.stringify(event)) > MAX_PAGE_EVENT_BYTES) {
    return `Event is larger than ${MAX_PAGE_EVENT_BYTES / 1024} KB`;
  }
  return event;
}

/** Validate and normalize a raw NIP-07 page request. Never throws. */
export function validatePageRequest(raw: RawPageRequest): PageRequestValidation {
  try {
    const method = raw.method;
    if (typeof method !== 'string' || !PROVIDER_METHODS.has(method)) {
      return fail('Unsupported Nostr method');
    }
    const params = isRecord(raw.params) ? raw.params : {};

    if (method === 'getPublicKey' || method === 'getRelays') {
      return { ok: true, request: { method: method as NostrProviderMethod } };
    }

    if (method === 'signEvent') {
      const event = normalizeEvent(params.event);
      if (typeof event === 'string') return fail(event);
      return { ok: true, request: { method, event } };
    }

    // nip04/nip44 encrypt and decrypt
    const { peerPubkey, text } = params;
    if (typeof peerPubkey !== 'string' || !HEX_PUBKEY_RE.test(peerPubkey)) {
      return fail('Peer pubkey must be 64 hex characters');
    }
    if (typeof text !== 'string') {
      return fail(method.endsWith('decrypt') ? 'Ciphertext must be a string' : 'Plaintext must be a string');
    }
    if (utf8Length(text) > MAX_PAGE_TEXT_BYTES) {
      return fail(`Text is larger than ${MAX_PAGE_TEXT_BYTES / 1024} KB`);
    }
    return {
      ok: true,
      request: { method: method as NostrProviderMethod, peerPubkey: peerPubkey.toLowerCase(), text },
    };
  } catch {
    return fail('Malformed Nostr request');
  }
}
