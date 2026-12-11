import type {
  NostrProfileMetadata,
  NostrRelayMap,
  NostrRelayPolicy,
} from '../keystore/migrations';
import { type SignedNostrEvent, verifyNostrEvent } from './crypto';

/**
 * Sidecar-aligned Nostr relay policy (measured Dec 2026 in dmnyc/sidecar).
 *
 * - Metadata indexers serve `kind:0` profile discovery across clients.
 * - NIP-65 indexers serve `kind:10002` relay-list discovery and retention.
 * - Bootstrap defaults avoid known unreliable hubs (e.g. `nos.lol` timeouts,
 *   `relay.damus.io` 503s to non-browser clients).
 * - New identities receive a deterministic 3-relay starter set spread across
 *   reliable open relays rather than piling every user onto mega-hubs.
 */

export const INDEXER_RELAYS: readonly string[] = [
  'wss://purplepag.es',
  'wss://profiles.nostr1.com',
  'wss://user.kindpag.es',
];

export const NIP65_INDEXER_RELAYS: readonly string[] = [
  'wss://purplepag.es',
  'wss://indexer.coracle.social',
  'wss://profiles.nostr1.com',
  'wss://user.kindpag.es',
];

export const DEFAULT_BOOTSTRAP_RELAYS: NostrRelayMap = {
  'wss://relay.primal.net': { read: true, write: true },
  'wss://relay.ditto.pub': { read: true, write: true },
  'wss://relay.nostr.net': { read: true, write: true },
  'wss://nostr.data.haus': { read: true, write: true },
  'wss://relay.nos.social': { read: true, write: false },
};

export const STARTER_PRIMARY_RELAY = 'wss://relay.btcforplebs.com';

export const STARTER_REACH_RELAYS: readonly string[] = [
  'wss://nostr.data.haus',
  'wss://relay.snort.social',
  'wss://relay.nostr.net',
];

export const STARTER_LARGE_RELAYS: readonly string[] = [
  'wss://relay.primal.net',
  'wss://relay.ditto.pub',
  'wss://relay.damus.io',
];

export const STARTER_OPEN_RELAYS: readonly string[] = [
  'wss://nostr.bitcoiner.social',
  'wss://relay.coinos.io',
];

export const STARTER_RELAYS: readonly string[] = [
  STARTER_PRIMARY_RELAY,
  ...STARTER_REACH_RELAYS,
  ...STARTER_LARGE_RELAYS,
  ...STARTER_OPEN_RELAYS,
];

export type SuggestedRelayTier = 'starter' | 'reach' | 'open' | 'large' | 'read-only';

export interface SuggestedRelayInfo {
  url: string;
  tier: SuggestedRelayTier;
  tierLabel: string;
  description: string;
  policy: NostrRelayPolicy;
}

export const SUGGESTED_RELAYS: readonly SuggestedRelayInfo[] = [
  {
    url: 'wss://relay.btcforplebs.com',
    tier: 'starter',
    tierLabel: 'Starter',
    description: 'Open community relay picked first to spread new accounts off mega-hubs.',
    policy: { read: true, write: true },
  },
  {
    url: 'wss://nostr.data.haus',
    tier: 'reach',
    tierLabel: 'Reach',
    description: 'Reliable open general relay with strong profile and list retention.',
    policy: { read: true, write: true },
  },
  {
    url: 'wss://relay.nostr.net',
    tier: 'reach',
    tierLabel: 'Reach',
    description: 'Fast open relay with broad peering across Nostr clients.',
    policy: { read: true, write: true },
  },
  {
    url: 'wss://relay.snort.social',
    tier: 'reach',
    tierLabel: 'Reach',
    description: 'Widely mirrored open relay suitable for everyday publishing.',
    policy: { read: true, write: true },
  },
  {
    url: 'wss://nostr.bitcoiner.social',
    tier: 'open',
    tierLabel: 'Open',
    description: 'Open Bitcoin and Nostr community relay accepting new keys.',
    policy: { read: true, write: true },
  },
  {
    url: 'wss://relay.coinos.io',
    tier: 'open',
    tierLabel: 'Open',
    description: 'Open Lightning and Nostr relay with low latency.',
    policy: { read: true, write: true },
  },
  {
    url: 'wss://relay.nos.social',
    tier: 'read-only',
    tierLabel: 'Read-only',
    description: 'Strong list and profile retention for reading; leave write off.',
    policy: { read: true, write: false },
  },
  {
    url: 'wss://relay.ditto.pub',
    tier: 'large',
    tierLabel: 'Large hub',
    description: 'High-reach public hub; good optional addition alongside smaller relays.',
    policy: { read: true, write: true },
  },
  {
    url: 'wss://relay.primal.net',
    tier: 'large',
    tierLabel: 'Large hub',
    description: 'High-traffic public hub; opt in for broad discovery.',
    policy: { read: true, write: true },
  },
  {
    url: 'wss://relay.damus.io',
    tier: 'large',
    tierLabel: 'Large hub',
    description: 'Busy public hub; works in browsers but may rate-limit automated clients.',
    policy: { read: true, write: true },
  },
];

/**
 * Normalize a Nostr relay URL (`wss://` or `ws://`), trimming whitespace and
 * stripping trailing slash on bare origins so duplicates collapse cleanly.
 */
export function normalizeRelayUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!/^wss?:\/\/.+/i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') return null;
    const host = parsed.host.toLowerCase();
    const pathname = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol}//${host}${pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

/**
 * Deterministic 3-relay starter selection matching `dmnyc/sidecar`'s `starterRelaysFor(pubkey)`.
 * Uses FNV-1a 32-bit hash + xorshift over `pubkeyHex`:
 *   1. Always includes `wss://relay.btcforplebs.com`
 *   2. Picks 1 of the 3 reach relays (`nostr.data.haus`, `relay.snort.social`, `relay.nostr.net`)
 *   3. Picks 1 additional non-large open relay
 */
export function starterRelaysFor(pubkeyHex: string): string[] {
  const key = pubkeyHex.trim().toLowerCase();
  let h = 2166136261 >>> 0;
  for (let i = 0; i < key.length; i += 1) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const nextRand = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return (h >>> 0) / 4294967296;
  };

  const chosen: string[] = [STARTER_PRIMARY_RELAY];
  const reachPick =
    STARTER_REACH_RELAYS[Math.floor(nextRand() * STARTER_REACH_RELAYS.length)] ??
    STARTER_REACH_RELAYS[0]!;
  chosen.push(reachPick);

  const largeSet = new Set(STARTER_LARGE_RELAYS);
  const chosenSet = new Set(chosen);
  const remainingOpen = STARTER_RELAYS.filter((u) => !largeSet.has(u) && !chosenSet.has(u));
  if (remainingOpen.length > 0) {
    const openPick = remainingOpen[Math.floor(nextRand() * remainingOpen.length)]!;
    chosen.push(openPick);
  }
  return chosen;
}

export function starterRelayMapFor(pubkeyHex: string): NostrRelayMap {
  const out: NostrRelayMap = {};
  for (const url of starterRelaysFor(pubkeyHex)) {
    out[url] = { read: true, write: true };
  }
  return out;
}

export function sanitizeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return undefined;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

/**
 * Longest bio kept from a fetched kind:0, and the editor's limit. Generous so real
 * bios are never cut (the editor would otherwise load a full box, and saving would
 * publish the shortened text); it only guards against oversized events.
 */
export const NOSTR_ABOUT_MAX_LENGTH = 5_000;

function cleanShortString(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export function parseKind0Content(
  rawContent: string,
  createdAtSec?: number,
): NostrProfileMetadata | null {
  try {
    const parsed = JSON.parse(rawContent) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    const profile: NostrProfileMetadata = {};
    const name = cleanShortString(obj.name, 80);
    const displayName = cleanShortString(obj.display_name ?? obj.displayName, 80);
    const about = cleanShortString(obj.about, NOSTR_ABOUT_MAX_LENGTH);
    const picture = sanitizeHttpsUrl(obj.picture);
    const banner = sanitizeHttpsUrl(obj.banner);
    const nip05 = cleanShortString(obj.nip05, 160);
    const lud16 = cleanShortString(obj.lud16, 160);
    const website = sanitizeHttpsUrl(obj.website);

    if (name) profile.name = name;
    if (displayName) profile.displayName = displayName;
    if (about) profile.about = about;
    if (picture) profile.picture = picture;
    if (banner) profile.banner = banner;
    if (nip05) profile.nip05 = nip05;
    if (lud16) profile.lud16 = lud16;
    if (website) profile.website = website;
    if (typeof createdAtSec === 'number' && Number.isFinite(createdAtSec) && createdAtSec > 0) {
      profile.updatedAt = createdAtSec * 1000;
    }
    return Object.keys(profile).length > 0 ? profile : null;
  } catch {
    return null;
  }
}

export function serializeKind0Content(profile: NostrProfileMetadata): string {
  const out: Record<string, string> = {};
  if (profile.name?.trim()) out.name = profile.name.trim();
  if (profile.displayName?.trim()) out.display_name = profile.displayName.trim();
  if (profile.about?.trim()) out.about = profile.about.trim();
  const picture = sanitizeHttpsUrl(profile.picture);
  if (picture) out.picture = picture;
  const banner = sanitizeHttpsUrl(profile.banner);
  if (banner) out.banner = banner;
  if (profile.nip05?.trim()) out.nip05 = profile.nip05.trim();
  if (profile.lud16?.trim()) out.lud16 = profile.lud16.trim();
  const website = sanitizeHttpsUrl(profile.website);
  if (website) out.website = website;
  return JSON.stringify(out);
}

export function parseKind10002Tags(tags: string[][]): NostrRelayMap {
  const out: NostrRelayMap = {};
  if (!Array.isArray(tags)) return out;
  for (const tag of tags) {
    if (!Array.isArray(tag) || tag[0] !== 'r' || typeof tag[1] !== 'string') continue;
    const url = normalizeRelayUrl(tag[1]);
    if (!url) continue;
    const marker = typeof tag[2] === 'string' ? tag[2].trim().toLowerCase() : '';
    if (marker === 'read') {
      out[url] = { read: true, write: false };
    } else if (marker === 'write') {
      out[url] = { read: false, write: true };
    } else {
      out[url] = { read: true, write: true };
    }
  }
  return out;
}

export function buildKind10002Tags(relays: NostrRelayMap): string[][] {
  const tags: string[][] = [];
  for (const [rawUrl, policy] of Object.entries(relays)) {
    const url = normalizeRelayUrl(rawUrl);
    if (!url || (!policy.read && !policy.write)) continue;
    if (policy.read && policy.write) {
      tags.push(['r', url]);
    } else if (policy.read) {
      tags.push(['r', url, 'read']);
    } else {
      tags.push(['r', url, 'write']);
    }
  }
  return tags;
}

export interface FetchNostrProfileResult {
  profile: NostrProfileMetadata | null;
  profileCreatedAt: number | null;
  relays: NostrRelayMap | null;
  relaysCreatedAt: number | null;
  respondedRelays: string[];
}

export interface PublishNostrEventResult {
  okRelays: string[];
  failedRelays: Array<{ url: string; reason: string }>;
}

export interface NostrRelayNetworkClient {
  fetchProfileAndRelays: (
    pubkeyHex: string,
    extraRelays?: string[],
  ) => Promise<FetchNostrProfileResult>;
  publishEvent: (
    signedEvent: SignedNostrEvent,
    relayUrls: string[],
  ) => Promise<PublishNostrEventResult>;
  fetchProfilesByPubkeys?: (
    pubkeys: string[],
    extraRelays?: string[],
  ) => Promise<Record<string, NostrProfileMetadata>>;
}

type WebSocketCtor = new (url: string) => WebSocket;

function isSignedNostrEventShape(raw: unknown): raw is SignedNostrEvent {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const e = raw as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.pubkey === 'string' &&
    typeof e.created_at === 'number' &&
    typeof e.kind === 'number' &&
    Array.isArray(e.tags) &&
    typeof e.content === 'string' &&
    typeof e.sig === 'string'
  );
}

function querySingleRelay(
  url: string,
  pubkeyHex: string,
  timeoutMs: number,
  WsCtor: WebSocketCtor,
): Promise<{
  responded: boolean;
  kind0: SignedNostrEvent | null;
  kind10002: SignedNostrEvent | null;
}> {
  return new Promise((resolve) => {
    let settled = false;
    let responded = false;
    let kind0: SignedNostrEvent | null = null;
    let kind10002: SignedNostrEvent | null = null;
    let ws: WebSocket | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore close failures on already-closed sockets.
        }
      }
      resolve({ responded, kind0, kind10002 });
    };

    const timer = setTimeout(finish, timeoutMs);

    try {
      ws = new WsCtor(url);
    } catch {
      finish();
      return;
    }

    const subId = `mill-${Math.random().toString(36).slice(2, 10)}`;

    ws.onopen = () => {
      responded = true;
      try {
        ws?.send(
          JSON.stringify([
            'REQ',
            subId,
            { authors: [pubkeyHex], kinds: [0, 10002], limit: 4 },
          ]),
        );
      } catch {
        finish();
      }
    };

    ws.onmessage = (msg) => {
      responded = true;
      try {
        const payload = JSON.parse(String(msg.data)) as unknown;
        if (!Array.isArray(payload) || payload.length < 2) return;
        const [type, msgSubId, ev] = payload;
        if (type === 'EOSE' && msgSubId === subId) {
          try {
            ws?.send(JSON.stringify(['CLOSE', subId]));
          } catch {
            // Ignore close send error.
          }
          finish();
          return;
        }
        if (type === 'EVENT' && msgSubId === subId && isSignedNostrEventShape(ev)) {
          if (ev.pubkey.toLowerCase() !== pubkeyHex) return;
          if (!verifyNostrEvent(ev)) return;
          if (ev.kind === 0) {
            if (!kind0 || ev.created_at > kind0.created_at) {
              kind0 = ev;
            }
          } else if (ev.kind === 10002) {
            if (!kind10002 || ev.created_at > kind10002.created_at) {
              kind10002 = ev;
            }
          }
        }
      } catch {
        // Ignore malformed relay frames.
      }
    };

    ws.onerror = () => finish();
    ws.onclose = () => finish();
  });
}

export async function fetchNostrProfileAndRelays(
  pubkeyHex: string,
  options?: {
    extraRelays?: string[];
    timeoutMs?: number;
    WebSocketImpl?: WebSocketCtor;
  },
): Promise<FetchNostrProfileResult> {
  const WsCtor =
    options?.WebSocketImpl ??
    (typeof globalThis.WebSocket === 'function' ? globalThis.WebSocket : undefined);
  if (!WsCtor) {
    return {
      profile: null,
      profileCreatedAt: null,
      relays: null,
      relaysCreatedAt: null,
      respondedRelays: [],
    };
  }

  const normalizedPubkey = pubkeyHex.trim().toLowerCase();
  const timeoutMs = options?.timeoutMs ?? 4500;

  const urlSet = new Set<string>();
  for (const raw of [
    ...INDEXER_RELAYS,
    ...NIP65_INDEXER_RELAYS,
    ...Object.keys(DEFAULT_BOOTSTRAP_RELAYS),
    ...(options?.extraRelays ?? []),
  ]) {
    const u = normalizeRelayUrl(raw);
    if (u) urlSet.add(u);
  }

  const urls = Array.from(urlSet);
  const results = await Promise.all(
    urls.map(async (url) => ({
      url,
      res: await querySingleRelay(url, normalizedPubkey, timeoutMs, WsCtor),
    })),
  );

  let newestKind0: SignedNostrEvent | null = null;
  let newestKind10002: SignedNostrEvent | null = null;
  const respondedRelays: string[] = [];

  for (const { url, res } of results) {
    if (res.responded) respondedRelays.push(url);
    if (res.kind0 && (!newestKind0 || res.kind0.created_at > newestKind0.created_at)) {
      newestKind0 = res.kind0;
    }
    if (
      res.kind10002 &&
      (!newestKind10002 || res.kind10002.created_at > newestKind10002.created_at)
    ) {
      newestKind10002 = res.kind10002;
    }
  }

  const profile = newestKind0
    ? parseKind0Content(newestKind0.content, newestKind0.created_at)
    : null;
  const parsedRelays = newestKind10002 ? parseKind10002Tags(newestKind10002.tags) : null;
  const relays = parsedRelays && Object.keys(parsedRelays).length > 0 ? parsedRelays : null;

  return {
    profile,
    profileCreatedAt: newestKind0 ? newestKind0.created_at : null,
    relays,
    relaysCreatedAt: newestKind10002 ? newestKind10002.created_at : null,
    respondedRelays,
  };
}

function publishToSingleRelay(
  url: string,
  signedEvent: SignedNostrEvent,
  timeoutMs: number,
  WsCtor: WebSocketCtor,
): Promise<{ ok: boolean; reason: string }> {
  return new Promise((resolve) => {
    let settled = false;
    let ws: WebSocket | null = null;

    const finish = (ok: boolean, reason: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore close error.
        }
      }
      resolve({ ok, reason });
    };

    const timer = setTimeout(() => finish(false, 'Timed out waiting for relay OK'), timeoutMs);

    try {
      ws = new WsCtor(url);
    } catch {
      finish(false, 'Failed to open WebSocket connection');
      return;
    }

    ws.onopen = () => {
      try {
        ws?.send(JSON.stringify(['EVENT', signedEvent]));
      } catch {
        finish(false, 'Failed to send event');
      }
    };

    ws.onmessage = (msg) => {
      try {
        const payload = JSON.parse(String(msg.data)) as unknown;
        if (!Array.isArray(payload) || payload.length < 3) return;
        const [type, eventId, accepted, message] = payload;
        if (type === 'OK' && eventId === signedEvent.id) {
          finish(
            Boolean(accepted),
            typeof message === 'string' && message ? message : accepted ? 'ok' : 'Rejected by relay',
          );
        }
      } catch {
        // Ignore non-OK frames.
      }
    };

    ws.onerror = () => finish(false, 'Connection error');
    ws.onclose = () => finish(false, 'Connection closed before OK');
  });
}

export async function publishNostrEventToRelays(
  signedEvent: SignedNostrEvent,
  relayUrls: string[],
  options?: {
    timeoutMs?: number;
    WebSocketImpl?: WebSocketCtor;
  },
): Promise<PublishNostrEventResult> {
  const WsCtor =
    options?.WebSocketImpl ??
    (typeof globalThis.WebSocket === 'function' ? globalThis.WebSocket : undefined);

  const uniqueUrls: string[] = [];
  const seen = new Set<string>();
  for (const raw of relayUrls) {
    const u = normalizeRelayUrl(raw);
    if (u && !seen.has(u)) {
      seen.add(u);
      uniqueUrls.push(u);
    }
  }

  if (!WsCtor) {
    return {
      okRelays: [],
      failedRelays: uniqueUrls.map((url) => ({ url, reason: 'WebSocket unavailable' })),
    };
  }

  const timeoutMs = options?.timeoutMs ?? 5000;
  const results = await Promise.all(
    uniqueUrls.map(async (url) => ({
      url,
      res: await publishToSingleRelay(url, signedEvent, timeoutMs, WsCtor),
    })),
  );

  const okRelays: string[] = [];
  const failedRelays: Array<{ url: string; reason: string }> = [];
  for (const { url, res } of results) {
    if (res.ok) {
      okRelays.push(url);
    } else {
      failedRelays.push({ url, reason: res.reason });
    }
  }
  return { okRelays, failedRelays };
}

function queryProfilesBatchSingleRelay(
  url: string,
  pubkeys: string[],
  timeoutMs: number,
  WsCtor: WebSocketCtor,
): Promise<Map<string, SignedNostrEvent>> {
  return new Promise((resolve) => {
    let settled = false;
    const found = new Map<string, SignedNostrEvent>();
    const wanted = new Set(pubkeys);
    let ws: WebSocket | null = null;

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (ws) {
        try {
          ws.close();
        } catch {
          // Ignore close error.
        }
      }
      resolve(found);
    };

    const timer = setTimeout(finish, timeoutMs);

    try {
      ws = new WsCtor(url);
    } catch {
      finish();
      return;
    }

    const subId = `mill-bio-${Math.random().toString(36).slice(2, 10)}`;

    ws.onopen = () => {
      try {
        ws?.send(
          JSON.stringify([
            'REQ',
            subId,
            { authors: pubkeys, kinds: [0], limit: Math.max(pubkeys.length * 3, 12) },
          ]),
        );
      } catch {
        finish();
      }
    };

    ws.onmessage = (msg) => {
      try {
        const payload = JSON.parse(String(msg.data)) as unknown;
        if (!Array.isArray(payload) || payload.length < 2) return;
        const [type, msgSubId, ev] = payload;
        if (type === 'EOSE' && msgSubId === subId) {
          try {
            ws?.send(JSON.stringify(['CLOSE', subId]));
          } catch {
            // Ignore close send error.
          }
          finish();
          return;
        }
        if (type === 'EVENT' && msgSubId === subId && isSignedNostrEventShape(ev)) {
          if (ev.kind !== 0) return;
          const pub = ev.pubkey.toLowerCase();
          if (!wanted.has(pub)) return;
          if (!verifyNostrEvent(ev)) return;
          const existing = found.get(pub);
          if (!existing || ev.created_at > existing.created_at) {
            found.set(pub, ev);
          }
        }
      } catch {
        // Ignore malformed relay frames.
      }
    };

    ws.onerror = () => finish();
    ws.onclose = () => finish();
  });
}

/**
 * Batch-resolve `kind:0` profile metadata for a list of 64-char hex pubkeys
 * (used to translate `nostr:npub1...` / `nostr:nprofile1...` mentions in bios).
 */
export async function fetchNostrProfilesByPubkeys(
  pubkeys: string[],
  options?: {
    extraRelays?: string[];
    timeoutMs?: number;
    WebSocketImpl?: WebSocketCtor;
  },
): Promise<Record<string, NostrProfileMetadata>> {
  const WsCtor =
    options?.WebSocketImpl ??
    (typeof globalThis.WebSocket === 'function' ? globalThis.WebSocket : undefined);
  if (!WsCtor) return {};

  const normalized = Array.from(
    new Set(
      pubkeys
        .map((p) => p.trim().toLowerCase())
        .filter((p) => /^[0-9a-f]{64}$/.test(p)),
    ),
  ).slice(0, 16);
  if (normalized.length === 0) return {};

  const timeoutMs = options?.timeoutMs ?? 3500;
  const urlSet = new Set<string>();
  for (const raw of [
    ...INDEXER_RELAYS,
    'wss://relay.primal.net',
    ...(options?.extraRelays ?? []),
  ]) {
    const u = normalizeRelayUrl(raw);
    if (u) urlSet.add(u);
  }

  const relayMaps = await Promise.all(
    Array.from(urlSet).map((url) =>
      queryProfilesBatchSingleRelay(url, normalized, timeoutMs, WsCtor),
    ),
  );

  const newestByPubkey = new Map<string, SignedNostrEvent>();
  for (const relayMap of relayMaps) {
    for (const [pub, ev] of relayMap) {
      const existing = newestByPubkey.get(pub);
      if (!existing || ev.created_at > existing.created_at) {
        newestByPubkey.set(pub, ev);
      }
    }
  }

  const profiles: Record<string, NostrProfileMetadata> = {};
  for (const [pub, ev] of newestByPubkey) {
    const parsed = parseKind0Content(ev.content, ev.created_at);
    if (parsed) {
      profiles[pub] = parsed;
    }
  }
  return profiles;
}


export function createDefaultNostrRelayClient(): NostrRelayNetworkClient {
  return {
    fetchProfileAndRelays: (pubkeyHex, extraRelays) =>
      fetchNostrProfileAndRelays(pubkeyHex, { extraRelays }),
    fetchProfilesByPubkeys: (pubkeys, extraRelays) =>
      fetchNostrProfilesByPubkeys(pubkeys, { extraRelays }),
    publishEvent: (signedEvent, relayUrls) => publishNostrEventToRelays(signedEvent, relayUrls),
  };
}
