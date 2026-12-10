import { bytesToHex } from '@noble/hashes/utils.js';
import { bech32 } from '@scure/base';
import type { NostrProfileMetadata } from '../keystore/migrations';

export type NostrEntityKind = 'npub' | 'nprofile' | 'note' | 'nevent' | 'naddr';

export type BioToken =
  | { type: 'text'; value: string }
  | { type: 'url'; href: string; display: string }
  | {
      type: 'nostr';
      raw: string;
      entity: string;
      kind: NostrEntityKind;
      pubkeyHex: string | null;
      relayHints: string[];
      href: string;
      fallbackLabel: string;
    }
  | { type: 'hashtag'; tag: string; raw: string };

export interface DecodedNostrEntity {
  kind: NostrEntityKind;
  entity: string;
  pubkeyHex: string | null;
  relayHints: string[];
}

const VALID_ENTITY_KINDS = new Set<string>(['npub', 'nprofile', 'note', 'nevent', 'naddr']);
const textDecoder = new TextDecoder('utf-8', { fatal: false });

function parseTlvBytes(bytes: Uint8Array): { pubkeyHex: string | null; relayHints: string[] } {
  let pubkeyHex: string | null = null;
  const relayHints: string[] = [];
  let offset = 0;

  while (offset + 2 <= bytes.length) {
    const type = bytes[offset]!;
    const length = bytes[offset + 1]!;
    offset += 2;
    if (offset + length > bytes.length) break;
    const value = bytes.subarray(offset, offset + length);
    offset += length;

    if (type === 0 && length === 32 && !pubkeyHex) {
      pubkeyHex = bytesToHex(value).toLowerCase();
    } else if (type === 1 && length > 0) {
      const hint = textDecoder.decode(value).trim();
      if (/^wss?:\/\//i.test(hint)) {
        relayHints.push(hint);
      }
    }
  }

  return { pubkeyHex, relayHints };
}

/**
 * Decode a NIP-19 entity (`npub`, `nprofile`, `note`, `nevent`, `naddr`).
 * Returns `null` if the string is not valid Bech32 or has an invalid payload.
 */
export function decodeNostrEntity(rawEntity: string): DecodedNostrEntity | null {
  const normalized = rawEntity.trim().toLowerCase();
  if (!normalized.includes('1')) return null;

  try {
    const decoded = bech32.decode(normalized as `${string}1${string}`, 1500);
    if (!VALID_ENTITY_KINDS.has(decoded.prefix)) return null;
    const kind = decoded.prefix as NostrEntityKind;
    const bytes = new Uint8Array(bech32.fromWords(decoded.words));

    if (kind === 'npub') {
      if (bytes.length !== 32) return null;
      return {
        kind,
        entity: normalized,
        pubkeyHex: bytesToHex(bytes).toLowerCase(),
        relayHints: [],
      };
    }

    if (kind === 'note') {
      if (bytes.length !== 32) return null;
      return {
        kind,
        entity: normalized,
        pubkeyHex: null,
        relayHints: [],
      };
    }

    if (kind === 'nprofile') {
      const tlv = parseTlvBytes(bytes);
      if (!tlv.pubkeyHex) return null;
      return {
        kind,
        entity: normalized,
        pubkeyHex: tlv.pubkeyHex,
        relayHints: tlv.relayHints,
      };
    }

    // nevent / naddr: parse relay hints if present
    const tlv = parseTlvBytes(bytes);
    return {
      kind,
      entity: normalized,
      pubkeyHex: null,
      relayHints: tlv.relayHints,
    };
  } catch {
    return null;
  }
}

export function shortenNostrEntity(entity: string, kind: NostrEntityKind): string {
  const prefix = kind === 'npub' || kind === 'nprofile' ? '@' : '';
  if (entity.length <= 16) return `${prefix}${entity}`;
  return `${prefix}${entity.slice(0, 10)}\u2026${entity.slice(-4)}`;
}

export function formatDisplayUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.host.replace(/^www\./i, '');
    const path = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '');
    const suffix = `${path}${u.search}${u.hash}`;
    const combined = `${host}${suffix}`;
    return combined.length > 44 ? `${combined.slice(0, 41)}\u2026` : combined;
  } catch {
    return rawUrl;
  }
}

function stripTrailingUrlPunctuation(raw: string): { url: string; trailing: string } {
  let url = raw;
  let trailing = '';

  while (url.length > 0) {
    const last = url[url.length - 1]!;
    if (/[.,;:!?'"`]/.test(last)) {
      trailing = last + trailing;
      url = url.slice(0, -1);
      continue;
    }
    if (last === ')' || last === ']' || last === '}') {
      const open = last === ')' ? '(' : last === ']' ? '[' : '{';
      let opens = 0;
      let closes = 0;
      for (const ch of url) {
        if (ch === open) opens += 1;
        else if (ch === last) closes += 1;
      }
      if (closes > opens) {
        trailing = last + trailing;
        url = url.slice(0, -1);
        continue;
      }
    }
    break;
  }

  return { url, trailing };
}

// Match NIP-21 `nostr:<bech32>`, `https?://...` URLs, or standalone `#hashtags`.
const BIO_TOKEN_RE =
  /(nostr:(?:npub|nprofile|note|nevent|naddr)1[02-9ac-hj-np-z]+)|(https?:\/\/[^\s<>()]+(?:\([^\s<>()]*\)[^\s<>()]*)*)|((?:^|[\s([{"'])#[A-Za-z0-9_][A-Za-z0-9_-]{0,49})/gi;

/**
 * Parse a Nostr kind:0 bio (`about`) into structured tokens preserving newlines,
 * decoding NIP-21 `nostr:` entities, extracting safe HTTP(S) links, and tagging `#hashtags`.
 */
export function parseNostrBio(raw: string): BioToken[] {
  const normalized = raw.replace(/\r\n?/g, '\n');
  if (!normalized) return [];

  const tokens: BioToken[] = [];
  let lastIndex = 0;

  const pushText = (text: string) => {
    if (!text) return;
    const prev = tokens[tokens.length - 1];
    if (prev && prev.type === 'text') {
      prev.value += text;
    } else {
      tokens.push({ type: 'text', value: text });
    }
  };

  BIO_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = BIO_TOKEN_RE.exec(normalized)) !== null) {
    const matchStart = match.index;
    const fullMatch = match[0];

    if (matchStart > lastIndex) {
      pushText(normalized.slice(lastIndex, matchStart));
    }

    if (match[1]) {
      const rawUri = match[1];
      const entityStr = rawUri.slice('nostr:'.length);
      const decoded = decodeNostrEntity(entityStr);
      if (decoded) {
        tokens.push({
          type: 'nostr',
          raw: rawUri,
          entity: decoded.entity,
          kind: decoded.kind,
          pubkeyHex: decoded.pubkeyHex,
          relayHints: decoded.relayHints,
          href: `https://njump.me/${decoded.entity}`,
          fallbackLabel: shortenNostrEntity(decoded.entity, decoded.kind),
        });
      } else {
        pushText(rawUri);
      }
    } else if (match[2]) {
      const { url, trailing } = stripTrailingUrlPunctuation(match[2]);
      let validHref: string | null = null;
      try {
        const parsed = new URL(url);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          validHref = parsed.toString();
        }
      } catch {
        validHref = null;
      }

      if (validHref) {
        tokens.push({
          type: 'url',
          href: validHref,
          display: formatDisplayUrl(validHref),
        });
        if (trailing) pushText(trailing);
      } else {
        pushText(fullMatch);
      }
    } else if (match[3]) {
      const rawHashMatch = match[3];
      const hashIdx = rawHashMatch.indexOf('#');
      if (hashIdx > 0) {
        pushText(rawHashMatch.slice(0, hashIdx));
      }
      const hashtagRaw = rawHashMatch.slice(hashIdx);
      tokens.push({
        type: 'hashtag',
        tag: hashtagRaw.slice(1),
        raw: hashtagRaw,
      });
    } else {
      pushText(fullMatch);
    }

    lastIndex = matchStart + fullMatch.length;
  }

  if (lastIndex < normalized.length) {
    pushText(normalized.slice(lastIndex));
  }

  return tokens;
}

export function extractMentionedPubkeys(tokens: BioToken[]): {
  pubkeys: string[];
  relayHints: string[];
} {
  const pubkeys = new Set<string>();
  const relayHints = new Set<string>();

  for (const token of tokens) {
    if (token.type !== 'nostr') continue;
    if (token.pubkeyHex) {
      pubkeys.add(token.pubkeyHex);
    }
    for (const hint of token.relayHints) {
      relayHints.add(hint);
    }
  }

  return {
    pubkeys: Array.from(pubkeys),
    relayHints: Array.from(relayHints),
  };
}

export function formatProfileMentionLabel(
  profile: Pick<NostrProfileMetadata, 'displayName' | 'name' | 'nip05'> | null | undefined,
  fallbackLabel: string,
): string {
  const preferred = profile?.displayName?.trim() || profile?.name?.trim();
  if (preferred) {
    return preferred.startsWith('@') ? preferred : `@${preferred}`;
  }
  const nip05 = profile?.nip05?.trim();
  if (nip05) {
    const local = nip05.startsWith('_@') ? nip05.slice(2) : nip05.split('@')[0];
    if (local) return `@${local}`;
  }
  return fallbackLabel;
}
