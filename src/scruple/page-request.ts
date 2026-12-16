import type { ScrupleProviderMethod } from '../provider/scruple-protocol';

/**
 * Boundary validation for `window.scruple` requests arriving from web pages.
 *
 * Everything a page sends is untrusted. Requests are checked and normalized here,
 * before policy evaluation or prompting, so later code can rely on well-formed
 * inputs and bounded sizes. Never throws.
 */

export const MAX_SCRUPLE_MESSAGE_BYTES = 8 * 1024;
export const MAX_SCRUPLE_TX_PARAMS_BYTES = 8 * 1024;
export const MAX_SCRUPLE_TX_PARAMS_KEYS = 16;

const SCRUPLE_METHODS: ReadonlySet<string> = new Set<ScrupleProviderMethod>([
  'scruple_connect',
  'scruple_getAddress',
  'scruple_getPublicKey',
  'scruple_getNetwork',
  'scruple_getNodeInfo',
  'scruple_signMessage',
  'scruple_sendTransaction',
]);

export interface RawScruplePageRequest {
  method?: unknown;
  params?: unknown;
}

export interface ValidScruplePageRequest {
  method: ScrupleProviderMethod;
  message?: string;
  txParams?: Record<string, unknown>;
}

export type ScruplePageRequestValidation =
  | { ok: true; request: ValidScruplePageRequest }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length;
}

function fail(error: string): ScruplePageRequestValidation {
  return { ok: false, error };
}

/** Validate and normalize a raw `window.scruple` page request. Never throws. */
export function validateScruplePageRequest(
  raw: RawScruplePageRequest,
): ScruplePageRequestValidation {
  try {
    const method = raw.method;
    if (typeof method !== 'string' || !SCRUPLE_METHODS.has(method)) {
      return fail('Unsupported window.scruple method');
    }
    const params = isRecord(raw.params) ? raw.params : {};

    if (
      method === 'scruple_connect' ||
      method === 'scruple_getAddress' ||
      method === 'scruple_getPublicKey' ||
      method === 'scruple_getNetwork' ||
      method === 'scruple_getNodeInfo'
    ) {
      return { ok: true, request: { method: method as ScrupleProviderMethod } };
    }

    if (method === 'scruple_signMessage') {
      const msg = params.message;
      if (typeof msg !== 'string' || msg.length === 0) {
        return fail('Message must be a non-empty string');
      }
      if (utf8Length(msg) > MAX_SCRUPLE_MESSAGE_BYTES) {
        return fail(`Message exceeds maximum size (${MAX_SCRUPLE_MESSAGE_BYTES / 1024} KB)`);
      }
      return {
        ok: true,
        request: { method: 'scruple_signMessage', message: msg },
      };
    }

    // scruple_sendTransaction
    if (Object.keys(params).length > MAX_SCRUPLE_TX_PARAMS_KEYS) {
      return fail('Too many transaction parameters');
    }
    const serialized = JSON.stringify(params);
    if (typeof serialized !== 'string' || utf8Length(serialized) > MAX_SCRUPLE_TX_PARAMS_BYTES) {
      return fail(
        `Transaction parameters exceed maximum size (${MAX_SCRUPLE_TX_PARAMS_BYTES / 1024} KB)`,
      );
    }
    return {
      ok: true,
      request: { method: 'scruple_sendTransaction', txParams: params },
    };
  } catch {
    return fail('Malformed window.scruple request');
  }
}
