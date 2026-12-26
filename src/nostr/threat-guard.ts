import type { UnsignedNostrEvent } from './crypto';

export type NostrSecurityAlertSeverity = 'danger' | 'warning';

export type NostrSecurityAlertCode =
  | 'script_injection_payload'
  | 'sensitive_secret_in_event'
  | 'sensitive_secret_in_plaintext'
  | 'sensitive_secret_in_decrypted_data'
  | 'wallet_app_data_access'
  | 'burst_anomaly';

export interface NostrSecurityAlert {
  code: NostrSecurityAlertCode;
  severity: NostrSecurityAlertSeverity;
  title: string;
  detail: string;
}

const NWC_URI_RE = /nostr\+walletconnect:\/\//i;
const NSEC_RE = /\bnsec1[02-9ac-hj-np-z]{50,70}\b/i;
const NCRYPTSEC_RE = /\bncryptsec1[02-9ac-hj-np-z]{60,}\b/i;
// Every variable-length run below is bounded. Unbounded `*` runs after a repeated
// literal (`javascript:`, `bunker://`) backtrack quadratically on crafted input, and a
// page can feed arbitrary content here through signEvent before any prompt is shown.
// SIP-0002 bearer eCash token: whoever reads it can spend it.
const SCASH_TOKEN_RE = /(?:^|[^A-Za-z0-9_-])scashA[A-Za-z0-9_-]{40,8192}/;
const BUNKER_SECRET_RE = /bunker:\/\/[0-9a-f]{64}[^\s"'<>]{0,512}?[?&]secret=[^\s"'<>&]+/i;

const JS_URI_EXEC_RE =
  /javascript:\s{0,32}(?:\/\*[\s\S]{0,256}?\*\/|\(?function\b|\([^)]{0,256}\)\s{0,32}=>|async\s*\(|void\s*\(|(?:eval|Function|fetch|import|atob|setTimeout|setInterval|XMLHttpRequest|WebSocket|alert|confirm|prompt)\s*\(|(?:window|document|globalThis|top|parent|self|localStorage|sessionStorage)\s*[.[])/i;
const JS_URI_URL_SMUGGLE_RE = /javascript:[^\s]{0,512}?\/\/https?:\/\//i;
// Parameters exclude `;` so each split is unambiguous (the old `[^,\s]+` could absorb
// `;` and backtracked exponentially on `data:text/html;;;;…`).
const DATA_HTML_URI_RE = /data:\s{0,16}text\/html(?:\s{0,8};[^,;\s]{1,128}){0,16}\s{0,8},/i;
const SCRIPT_TAG_RE = /<\s{0,16}script(?:\s[^>]{0,1024})?>/i;
const IFRAME_JS_SRC_RE =
  /<\s{0,16}iframe\b[^>]{0,1024}?\bsrc\s{0,16}=\s{0,16}['"]?\s{0,16}(?:javascript:|data:\s{0,16}text\/html)/i;
const INLINE_HANDLER_TAG_RE =
  /<\s{0,16}(?:svg|img|body|details|object|embed|math)\b[^>]{0,1024}?\bon(?:load|error|toggle|focus|mouseover|click)\s{0,16}=/i;

const SENSITIVE_APP_DATA_TERM_RE =
  /(?:^|[^a-z0-9])(user[-_]?nwc|nwc|walletconnect|wallet|subsettings|bunker|signer|privkey|nsec|mnemonic|seed|allowance|lightning|lnurl|cashu|ecash)(?:$|[^a-z0-9])/i;

function formatList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

/**
 * Inspect text for high-value wallet or Nostr key credentials without leaking
 * the secret value itself in the returned labels.
 */
export function detectSensitiveSecrets(text: string): string[] {
  if (!text) return [];
  const found: string[] = [];
  if (NWC_URI_RE.test(text)) {
    found.push('a Nostr Wallet Connect URI (nostr+walletconnect://)');
  }
  if (NSEC_RE.test(text)) {
    found.push('a Nostr private key (nsec)');
  }
  if (NCRYPTSEC_RE.test(text)) {
    found.push('an encrypted Nostr private key (ncryptsec)');
  }
  if (BUNKER_SECRET_RE.test(text)) {
    found.push('a NIP-46 remote signer secret (bunker://)');
  }
  return found;
}

/**
 * Detect raw `scashA...` bearer eCash tokens. Kept separate from
 * {@link detectSensitiveSecrets}: sending a token inside an encrypted DM is a normal way
 * to pay someone, but a token in a signed (public) event can be spent by anyone.
 */
export function detectBearerEcashToken(text: string): boolean {
  return !!text && SCASH_TOKEN_RE.test(text);
}

/**
 * Detect executable script / XSS worm payloads (e.g. javascript: embed smuggling,
 * data:text/html, inline <script>, or event-handler tags).
 */
export function detectScriptInjection(text: string): string | null {
  if (!text) return null;
  if (JS_URI_URL_SMUGGLE_RE.test(text)) {
    return 'a javascript: URI embedded with a URL';
  }
  if (JS_URI_EXEC_RE.test(text)) {
    return 'an executable javascript: URI';
  }
  if (IFRAME_JS_SRC_RE.test(text)) {
    return 'an executable iframe src payload';
  }
  if (SCRIPT_TAG_RE.test(text)) {
    return 'an inline <script> tag';
  }
  if (DATA_HTML_URI_RE.test(text)) {
    return 'a data:text/html payload';
  }
  if (INLINE_HANDLER_TAG_RE.test(text)) {
    return 'an inline HTML event handler';
  }
  return null;
}

/**
 * Detect NIP-78 (kind 30078) app-specific data events that access or modify
 * wallet, NWC, or sensitive account settings.
 */
export function detectSensitiveAppDataEvent(event: UnsignedNostrEvent): string | null {
  if (event.kind !== 30078) return null;

  const candidates: string[] = [];
  if (Array.isArray(event.tags)) {
    for (const tag of event.tags) {
      if (Array.isArray(tag) && tag[0] === 'd') {
        for (let i = 1; i < tag.length; i += 1) {
          if (typeof tag[i] === 'string') {
            candidates.push(tag[i]!);
          }
        }
      }
    }
  }
  if (typeof event.content === 'string' && event.content.length > 0) {
    candidates.push(event.content);
  }

  for (const candidate of candidates) {
    const match = SENSITIVE_APP_DATA_TERM_RE.exec(candidate);
    if (match?.[1]) {
      return match[1].toLowerCase();
    }
  }
  return null;
}

function collectEventTextFields(event: UnsignedNostrEvent): string[] {
  const fields: string[] = [];
  if (typeof event.content === 'string' && event.content.length > 0) {
    fields.push(event.content);
  }
  if (Array.isArray(event.tags)) {
    for (const tag of event.tags) {
      if (!Array.isArray(tag)) continue;
      for (const cell of tag) {
        if (typeof cell === 'string' && cell.length > 0) {
          fields.push(cell);
        }
      }
    }
  }
  return fields;
}

/**
 * Scan an unsigned Nostr event before signing. Any returned alert overrides
 * standing site trust, per-kind grants, and timed relax windows.
 */
export function inspectUnsignedEvent(event: UnsignedNostrEvent): NostrSecurityAlert[] {
  const alerts: NostrSecurityAlert[] = [];
  const fields = collectEventTextFields(event);

  let scriptReason: string | null = null;
  const secretLabels = new Set<string>();

  for (const field of fields) {
    if (!scriptReason) {
      scriptReason = detectScriptInjection(field);
    }
    for (const label of detectSensitiveSecrets(field)) {
      secretLabels.add(label);
    }
    if (detectBearerEcashToken(field)) {
      secretLabels.add('a bearer eCash token (scashA…) that anyone who sees it can spend');
    }
  }

  if (scriptReason) {
    alerts.push({
      code: 'script_injection_payload',
      severity: 'danger',
      title: 'Suspicious script payload detected',
      detail: `This event contains ${scriptReason}, a pattern used by XSS worms to spread across Nostr clients. Reject unless you intentionally wrote this exact text.`,
    });
  }

  if (secretLabels.size > 0) {
    alerts.push({
      code: 'sensitive_secret_in_event',
      severity: 'danger',
      title: 'Wallet or key secret found in event',
      detail: `This event contains ${formatList([...secretLabels])}. Signing and publishing it could expose funds or account control.`,
    });
  }

  const sensitiveAppDataTerm = detectSensitiveAppDataEvent(event);
  if (sensitiveAppDataTerm) {
    alerts.push({
      code: 'wallet_app_data_access',
      severity: 'danger',
      title: 'Sensitive app data request (Kind 30078)',
      detail: `This app-data event references "${sensitiveAppDataTerm}". Compromised scripts can use Kind 30078 to fetch or alter stored wallet connections.`,
    });
  }

  return alerts;
}

/**
 * Scan plaintext supplied to nip04.encrypt / nip44.encrypt to prevent silent
 * exfiltration of wallet URIs or private keys.
 */
export function inspectEncryptPlaintext(params: {
  plaintext?: string;
  peerPubkey?: string;
  targetPubkey: string;
}): NostrSecurityAlert[] {
  if (typeof params.plaintext !== 'string' || params.plaintext.length === 0) {
    return [];
  }
  const secretLabels = detectSensitiveSecrets(params.plaintext);
  if (secretLabels.length === 0) {
    return [];
  }

  const isSelfEncrypt =
    typeof params.peerPubkey === 'string' &&
    params.peerPubkey.trim().toLowerCase() === params.targetPubkey.trim().toLowerCase();

  return [
    {
      code: 'sensitive_secret_in_plaintext',
      severity: 'danger',
      title: isSelfEncrypt
        ? 'Encrypting a wallet or key secret'
        : 'Sending a wallet or key secret to another pubkey',
      detail: isSelfEncrypt
        ? `The message being encrypted contains ${formatList(secretLabels)}. Confirm you are intentionally saving or backing up this credential.`
        : `The message being encrypted contains ${formatList(secretLabels)} and is addressed to another pubkey. Malicious scripts exfiltrate wallet connections this way.`,
    },
  ];
}

/**
 * Post-decryption guard: scan plaintext produced by an auto-allowed decrypt
 * before returning it to the requesting web page. Never includes secret bytes.
 */
export function inspectDecryptedPlaintext(plaintext: string): NostrSecurityAlert[] {
  if (typeof plaintext !== 'string' || plaintext.length === 0) {
    return [];
  }
  const secretLabels = detectSensitiveSecrets(plaintext);
  if (secretLabels.length === 0) {
    return [];
  }

  return [
    {
      code: 'sensitive_secret_in_decrypted_data',
      severity: 'danger',
      title: 'Decrypted data contains a wallet or key secret',
      detail: `This site asked to decrypt data containing ${formatList(secretLabels)}. Even on trusted sites, Mill requires your explicit approval before exposing decrypted wallet credentials to a web page.`,
    },
  ];
}
