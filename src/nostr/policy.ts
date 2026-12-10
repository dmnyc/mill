import type { UnsignedNostrEvent } from './crypto';
import {
  inspectEncryptPlaintext,
  inspectUnsignedEvent,
  type NostrSecurityAlert,
  type NostrSecurityAlertCode,
  type NostrSecurityAlertSeverity,
} from './threat-guard';

export type { NostrSecurityAlert, NostrSecurityAlertCode, NostrSecurityAlertSeverity };

export type NostrTrustLevel = 'blocked' | 'ask' | 'readonly' | 'trusted';

export type NostrProviderMethod =
  | 'getPublicKey'
  | 'getRelays'
  | 'signEvent'
  | 'nip44.encrypt'
  | 'nip44.decrypt'
  | 'nip04.encrypt'
  | 'nip04.decrypt';

export type NostrRiskCategory =
  | 'standard'
  | 'replaceable'
  | 'destructive'
  | 'payment'
  | 'control'
  | 'relay_auth';

export interface EventKindClassification {
  kind: number;
  label: string;
  category: NostrRiskCategory;
  /** High-risk kinds NEVER auto-relax, NEVER receive standing per-kind grants, and NEVER batch-approve. */
  highRisk: boolean;
  /** Optional explicit human-readable security warning shown in the signing prompt. */
  warning: string | null;
}

export interface HostPermissionEntry {
  level: NostrTrustLevel;
  updatedAt: number;
  /** Non-high-risk event kinds explicitly granted standing approval for this (pubkey, host). */
  allowedKinds: number[];
}

export interface EphemeralRelaxWindow {
  pubkey: string;
  host: string;
  createdAt: number;
  expiresAt: number;
}

export const MAX_RELAX_MINUTES = 30;
export const MAX_RELAX_MS = MAX_RELAX_MINUTES * 60_000;
const NIP42_MAX_CLOCK_SKEW_SECONDS = 600;

export function normalizeOriginHost(originOrUrl: string): string {
  const trimmed = originOrUrl.trim();
  try {
    const parsed = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    return parsed.host.toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

export function isHighRiskKind(kind: number): boolean {
  if (!Number.isInteger(kind) || kind < 0) return true;
  // Account / remote wallet control: NIP-46 (24133), NWC (13194 / 23194 / 23195)
  if (kind === 13194 || kind === 24133 || kind === 23194 || kind === 23195) return true;
  // Replaceable state overwrites (no merge/undo): Profile (0), Follow List (3), 10000-19999
  if (kind === 0 || kind === 3 || (kind >= 10_000 && kind <= 19_999)) return true;
  // Destructive actions: NIP-09 deletion (5), NIP-62 request to vanish (62)
  if (kind === 5 || kind === 62) return true;
  // Payment commitments: NIP-57 zap request (9734)
  if (kind === 9734) return true;
  // Relay authentication: NIP-42 (22242) - special auto-allow rule only when structurally valid + authorized host
  if (kind === 22242) return true;
  return false;
}

export function classifyEventKind(kind: number): EventKindClassification {
  switch (kind) {
    case 0:
      return {
        kind,
        label: 'Profile Metadata (Kind 0)',
        category: 'replaceable',
        highRisk: true,
        warning:
          'This replaces your entire Nostr profile metadata. Missing fields cannot be undone automatically.',
      };
    case 1:
      return {
        kind,
        label: 'Short Text Note (Kind 1)',
        category: 'standard',
        highRisk: false,
        warning: null,
      };
    case 3:
      return {
        kind,
        label: 'Follow List (Kind 3)',
        category: 'replaceable',
        highRisk: true,
        warning:
          'This overwrites your entire Nostr follow list. Verify the client is not wiping your existing follows.',
      };
    case 4:
      return {
        kind,
        label: 'Legacy Encrypted DM (Kind 4)',
        category: 'standard',
        highRisk: false,
        warning: null,
      };
    case 5:
      return {
        kind,
        label: 'Event Deletion Request (Kind 5)',
        category: 'destructive',
        highRisk: true,
        warning: 'This permanently requests relays to delete referenced Nostr events.',
      };
    case 6:
      return {
        kind,
        label: 'Repost (Kind 6)',
        category: 'standard',
        highRisk: false,
        warning: null,
      };
    case 7:
      return {
        kind,
        label: 'Reaction (Kind 7)',
        category: 'standard',
        highRisk: false,
        warning: null,
      };
    case 14:
      return {
        kind,
        label: 'Direct Message (Kind 14)',
        category: 'standard',
        highRisk: false,
        warning: null,
      };
    case 62:
      return {
        kind,
        label: 'Request to Vanish (Kind 62)',
        category: 'destructive',
        highRisk: true,
        warning:
          'Destructive NIP-62 request: asks relays to erase all events published by this identity.',
      };
    case 9734:
      return {
        kind,
        label: 'Lightning Zap Request (Kind 9734)',
        category: 'payment',
        highRisk: true,
        warning: 'Payment commitment (NIP-57 zap request). Confirm recipient and amount tags carefully.',
      };
    case 10000:
      return {
        kind,
        label: 'Mute List (Kind 10000)',
        category: 'replaceable',
        highRisk: true,
        warning: 'This overwrites your replaceable mute list.',
      };
    case 10002:
      return {
        kind,
        label: 'Relay List Metadata (Kind 10002)',
        category: 'replaceable',
        highRisk: true,
        warning: 'This overwrites your NIP-65 read/write relay list.',
      };
    case 10003:
      return {
        kind,
        label: 'Bookmarks List (Kind 10003)',
        category: 'replaceable',
        highRisk: true,
        warning: 'This overwrites your replaceable bookmarks list.',
      };
    case 10050:
      return {
        kind,
        label: 'DM Relay List (Kind 10050)',
        category: 'replaceable',
        highRisk: true,
        warning: 'This overwrites your NIP-17 DM inbox relay list.',
      };
    case 13194:
      return {
        kind,
        label: 'Nostr Wallet Connect Info (Kind 13194)',
        category: 'control',
        highRisk: true,
        warning: 'Wallet control event (NWC info). Always verify NWC declarations manually.',
      };
    case 22242:
      return {
        kind,
        label: 'Relay Authentication (Kind 22242)',
        category: 'relay_auth',
        highRisk: true,
        warning:
          'Authenticates your identity to a Nostr relay (NIP-42). Valid relay auth auto-approves once a site has Read-Only or Trusted access.',
      };
    case 23194:
    case 23195:
      return {
        kind,
        label: `Nostr Wallet Connect (Kind ${kind})`,
        category: 'control',
        highRisk: true,
        warning: 'Wallet control event (NWC). Always verify every NWC authorization manually.',
      };
    case 24133:
      return {
        kind,
        label: 'Nostr Connect / Remote Signer (Kind 24133)',
        category: 'control',
        highRisk: true,
        warning: 'Account control event (NIP-46). Never approve unless you initiated a remote signer action.',
      };
    case 30023:
      return {
        kind,
        label: 'Long-Form Article (Kind 30023)',
        category: 'standard',
        highRisk: false,
        warning: null,
      };
    case 30078:
      return {
        kind,
        label: 'App-Specific Data (Kind 30078)',
        category: 'standard',
        highRisk: false,
        warning: null,
      };
    default: {
      if (kind >= 10_000 && kind <= 19_999) {
        return {
          kind,
          label: `Replaceable List (Kind ${kind})`,
          category: 'replaceable',
          highRisk: true,
          warning:
            'Replaceable event (kind 10000-19999): overwrites previous state with no automatic undo.',
        };
      }
      if (kind >= 30_000 && kind <= 39_999) {
        return {
          kind,
          label: `Addressable Event (Kind ${kind})`,
          category: 'standard',
          highRisk: false,
          warning: null,
        };
      }
      return {
        kind,
        label: `Nostr Event (Kind ${kind})`,
        category: 'standard',
        highRisk: false,
        warning: null,
      };
    }
  }
}

/**
 * Validate structural integrity of a NIP-42 Relay Authentication event (kind 22242):
 * must contain both `relay` (ws:// or wss://) and non-empty `challenge` tags, empty content,
 * and a `created_at` within ±10 minutes of `nowSeconds` (when provided; omitted `created_at`
 * is filled in with `nowSeconds` by `signNostrEvent`).
 */
export function isValidNip42AuthEvent(
  event: UnsignedNostrEvent,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  if (event.kind !== 22242) return false;
  if (!Array.isArray(event.tags)) return false;
  if (typeof event.content === 'string' && event.content.length > 0) return false;

  const rawCreatedAt = (event as { created_at?: unknown }).created_at;
  if (rawCreatedAt !== undefined && rawCreatedAt !== null) {
    if (typeof rawCreatedAt !== 'number' || !Number.isFinite(rawCreatedAt)) {
      return false;
    }
    if (Math.abs(nowSeconds - rawCreatedAt) > NIP42_MAX_CLOCK_SKEW_SECONDS) {
      return false;
    }
  }

  const relayTag = event.tags.find((t) => Array.isArray(t) && t[0] === 'relay' && typeof t[1] === 'string');
  const challengeTag = event.tags.find(
    (t) => Array.isArray(t) && t[0] === 'challenge' && typeof t[1] === 'string' && t[1].trim().length > 0,
  );
  if (!relayTag || !challengeTag) return false;
  return /^wss?:\/\/.+/i.test(relayTag[1]!.trim());
}

export function summarizeNostrEvent(event: UnsignedNostrEvent): string {
  const trimmed = (event.content ?? '').trim();
  if (event.kind === 22242) {
    const relay = event.tags.find((t) => t[0] === 'relay')?.[1] ?? 'unknown relay';
    return `Authenticate to relay ${relay}`;
  }
  if (event.kind === 9734) {
    const amountTag = event.tags.find((t) => t[0] === 'amount')?.[1];
    const recipient = event.tags.find((t) => t[0] === 'p')?.[1];
    const sats = amountTag && /^\d+$/.test(amountTag) ? `${Number(amountTag) / 1000} sats` : 'unspecified amount';
    return `Zap ${sats}${recipient ? ` to ${recipient.slice(0, 10)}…` : ''}${trimmed ? `: "${trimmed.slice(0, 80)}"` : ''}`;
  }
  if (event.kind === 3) {
    const count = event.tags.filter((t) => t[0] === 'p').length;
    return `Replace follow list with ${count} ${count === 1 ? 'contact' : 'contacts'}`;
  }
  if (event.kind === 5) {
    const count = event.tags.filter((t) => t[0] === 'e' || t[0] === 'a').length;
    return `Delete ${count} referenced ${count === 1 ? 'event' : 'events'}${trimmed ? ` (${trimmed.slice(0, 80)})` : ''}`;
  }
  if (event.kind === 30078) {
    const dTag = event.tags.find((t) => t[0] === 'd');
    const scope = dTag ? dTag.slice(1).filter(Boolean).join(' / ') : '';
    const base = scope ? `App data (${scope})` : 'App-specific data';
    if (!trimmed) return base;
    const preview = trimmed.length > 100 ? `${trimmed.slice(0, 97)}…` : trimmed;
    return `${base}: ${preview}`;
  }
  if (!trimmed) {
    return event.tags.length > 0
      ? `Empty content · ${event.tags.length} ${event.tags.length === 1 ? 'tag' : 'tags'}`
      : 'Empty content';
  }
  return trimmed.length > 160 ? `${trimmed.slice(0, 157)}…` : trimmed;
}

export interface PolicyEvaluationInput {
  method: NostrProviderMethod;
  host: string;
  targetPubkey: string;
  /** All known pubkeys in the keystore (for fail-closed author validation). */
  knownPubkeys: string[];
  /** Permission entry specifically for `(targetPubkey, host)`. */
  permission: HostPermissionEntry | null;
  /** Whether `> 1` distinct identity has any permission record on `host`. */
  isMultiAccountHost: boolean;
  /** Active non-expired relax window specifically for `(targetPubkey, host)`. */
  activeRelaxWindow: EphemeralRelaxWindow | null;
  /** Unsigned event (required when `method === 'signEvent'`). */
  event?: UnsignedNostrEvent;
  /** Peer pubkey for nip04/nip44 encrypt/decrypt requests (used in-memory for threat checks). */
  peerPubkey?: string;
  /** Plaintext/ciphertext payload for nip04/nip44 requests (used in-memory for threat checks, never logged). */
  text?: string;
  nowMs?: number;
}

export type PolicyDenyCode =
  | 'no_identity'
  | 'unknown_identity'
  | 'malformed_event'
  | 'author_mismatch'
  | 'blocked';

export type PolicyDecision =
  | {
      outcome: 'allow';
      reason: string;
      classification: EventKindClassification | null;
    }
  | {
      outcome: 'deny';
      code?: PolicyDenyCode;
      reason: string;
      classification: EventKindClassification | null;
    }
  | {
      outcome: 'prompt';
      reason: string;
      classification: EventKindClassification | null;
      /** Whether UI may offer "Allow this kind" or timed relax for this request. */
      allowStandingKindGrant: boolean;
      allowTimedRelax: boolean;
      /** Whether UI may offer upgrading the host to Read-Only (e.g. getPublicKey/getRelays or valid NIP-42). */
      allowReadOnlyUpgrade?: boolean;
      /** Security alerts that escalated this request (overriding standing trust/grants). */
      securityAlerts?: NostrSecurityAlert[];
    };

/**
 * Canonical Nostr Signing & Provider Policy evaluator.
 */
export function evaluateNostrPolicy(input: PolicyEvaluationInput): PolicyDecision {
  const nowMs = input.nowMs ?? Date.now();
  const targetPubkey = input.targetPubkey.toLowerCase();
  const level: NostrTrustLevel = input.permission?.level ?? 'ask';

  // 1. Fail closed if the target pubkey is unknown.
  if (!input.knownPubkeys.map((p) => p.toLowerCase()).includes(targetPubkey)) {
    return {
      outcome: 'deny',
      code: 'unknown_identity',
      reason: 'Target Nostr identity does not exist in keystore',
      classification: input.event ? classifyEventKind(input.event.kind) : null,
    };
  }

  // 2. Fail closed if event.pubkey specifies an author not matching the target/known identity.
  if (input.method === 'signEvent') {
    if (!input.event || typeof input.event.kind !== 'number' || !Number.isInteger(input.event.kind)) {
      return {
        outcome: 'deny',
        code: 'malformed_event',
        reason: 'Malformed Nostr event payload',
        classification: null,
      };
    }
    if (input.event.pubkey) {
      const requestedAuthor = input.event.pubkey.trim().toLowerCase();
      if (requestedAuthor !== targetPubkey) {
        return {
          outcome: 'deny',
          code: 'author_mismatch',
          reason: 'Event author pubkey does not match the authorized Nostr identity',
          classification: classifyEventKind(input.event.kind),
        };
      }
    }
  }

  // 3. Explicit per-identity block denies every method immediately.
  if (level === 'blocked') {
    return {
      outcome: 'deny',
      code: 'blocked',
      reason: `Host "${input.host}" is blocked for this identity`,
      classification: input.event ? classifyEventKind(input.event.kind) : null,
    };
  }

  // 4. Read-only queries (`getPublicKey`, `getRelays`).
  if (input.method === 'getPublicKey' || input.method === 'getRelays') {
    if (level === 'readonly' || level === 'trusted') {
      return {
        outcome: 'allow',
        reason: `Host authorized (${level}) for public identity reads`,
        classification: null,
      };
    }
    return {
      outcome: 'prompt',
      reason: 'Site requests your Nostr public key / relay list',
      classification: null,
      allowStandingKindGrant: false,
      allowTimedRelax: false,
      allowReadOnlyUpgrade: true,
    };
  }

  // 5. Encryption / Decryption methods (`nip44.*`, `nip04.*`).
  if (
    input.method === 'nip44.encrypt' ||
    input.method === 'nip44.decrypt' ||
    input.method === 'nip04.encrypt' ||
    input.method === 'nip04.decrypt'
  ) {
    if (input.method === 'nip44.encrypt' || input.method === 'nip04.encrypt') {
      const securityAlerts = inspectEncryptPlaintext({
        plaintext: input.text,
        peerPubkey: input.peerPubkey,
        targetPubkey,
      });
      if (securityAlerts.length > 0) {
        return {
          outcome: 'prompt',
          reason: securityAlerts[0]!.detail,
          classification: null,
          allowStandingKindGrant: false,
          allowTimedRelax: false,
          securityAlerts,
        };
      }
    }

    if (level === 'trusted') {
      return {
        outcome: 'allow',
        reason: 'Host is trusted for this identity',
        classification: null,
      };
    }
    if (input.activeRelaxWindow && input.activeRelaxWindow.expiresAt > nowMs) {
      return {
        outcome: 'allow',
        reason: 'Active timed relax window for this host and identity',
        classification: null,
      };
    }
    return {
      outcome: 'prompt',
      reason: `Site requests ${input.method}`,
      classification: null,
      allowStandingKindGrant: false,
      allowTimedRelax: true,
    };
  }

  // 6. `signEvent`: classify kind via the single canonical Signing Policy.
  const event = input.event!;
  const classification = classifyEventKind(event.kind);

  // Content & payload threat inspection overrides Trusted, standing kind grants, NIP-42, and timed relax.
  const securityAlerts = inspectUnsignedEvent(event);
  if (securityAlerts.length > 0) {
    return {
      outcome: 'prompt',
      reason: securityAlerts[0]!.detail,
      classification,
      allowStandingKindGrant: false,
      allowTimedRelax: false,
      allowReadOnlyUpgrade: false,
      securityAlerts,
    };
  }

  // NIP-42 Relay Authentication (22242): auto-allowed ONLY when structurally valid AND host is authorized (`readonly` or `trusted`).
  if (event.kind === 22242) {
    const hostAuthorized = level === 'readonly' || level === 'trusted';
    const validNip42 = isValidNip42AuthEvent(event, Math.floor(nowMs / 1000));
    if (hostAuthorized && validNip42) {
      return {
        outcome: 'allow',
        reason: 'Valid NIP-42 relay authentication on authorized host',
        classification,
      };
    }
    return {
      outcome: 'prompt',
      reason: hostAuthorized
        ? 'NIP-42 relay authentication failed structural checks (missing relay/challenge tag, non-empty content, or clock skew). Review manually.'
        : validNip42
          ? 'Site is not yet authorized for Read-Only or relay auth. Approve once or allow Read-Only to auto-sign valid relay auth.'
          : 'NIP-42 relay authentication failed structural checks. Review manually.',
      classification,
      allowStandingKindGrant: false,
      allowTimedRelax: false,
      allowReadOnlyUpgrade: !hostAuthorized && validNip42,
    };
  }

  // All other high-risk kinds: NEVER auto-relax, NEVER receive standing per-kind grants, ALWAYS prompt!
  if (classification.highRisk) {
    return {
      outcome: 'prompt',
      reason: classification.warning ?? 'High-risk Nostr event always requires explicit confirmation',
      classification,
      allowStandingKindGrant: false,
      allowTimedRelax: false,
    };
  }

  // Standard (non-high-risk) kinds:
  if (level === 'trusted') {
    return {
      outcome: 'allow',
      reason: 'Host is trusted for standard events on this identity',
      classification,
    };
  }

  // Standing per-kind grant (suppressed on multi-account shared hosts)
  const hasStandingGrant =
    !input.isMultiAccountHost &&
    Boolean(input.permission?.allowedKinds.includes(event.kind));
  if (hasStandingGrant) {
    return {
      outcome: 'allow',
      reason: `Standing grant for kind ${event.kind} on this host`,
      classification,
    };
  }

  // Ephemeral timed relax window
  if (input.activeRelaxWindow && input.activeRelaxWindow.expiresAt > nowMs) {
    return {
      outcome: 'allow',
      reason: 'Active timed relax window for standard events',
      classification,
    };
  }

  return {
    outcome: 'prompt',
    reason: `Site requests signature for ${classification.label}`,
    classification,
    allowStandingKindGrant: !input.isMultiAccountHost,
    allowTimedRelax: true,
  };
}
