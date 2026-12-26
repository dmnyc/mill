// Crumbs-style audit trail for Mill eCash: append-only, audit-before-network,
// SHA-256 token fingerprints (raw scashA... bearer notes NEVER enter logs).
// Browser-safe: WebCrypto instead of node:crypto. Schema shared with crumbs.

export interface TrailEvent {
  ts: string; // ISO-8601
  action: string; // e.g. 'ecash.pay'
  decision: 'ALLOW' | 'DENY';
  reason: string;
  federation_id?: string;
  amount_grains?: string; // decimal string (bigint-safe JSON)
  today_spent_grains?: string | null;
  token_hash?: string; // first 16 hex chars of SHA-256(token)
  token_length?: number;
  policy_version?: number;
  origin?: string; // dApp origin for provider-initiated events
}

/** First 16 hex chars of SHA-256 - fingerprint for logs, never the raw bearer note. */
export async function tokenFingerprint(token: string): Promise<string> {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hex.slice(0, 16);
}

export interface TrailSink {
  append(event: TrailEvent): Promise<void>;
}

/** In-memory ring sink (tests / short-lived contexts). */
export class MemoryTrailSink implements TrailSink {
  private readonly events: TrailEvent[] = [];
  constructor(private readonly capacity = 500) {}
  async append(event: TrailEvent): Promise<void> {
    this.events.push(event);
    if (this.events.length > this.capacity) this.events.shift();
  }
  all(): readonly TrailEvent[] {
    return this.events;
  }
}

/**
 * Trail writer: builds the event, fingerprints any token field, and hands it to the
 * sink. Callers MUST await record() BEFORE firing the network call (normative).
 */
export class Trail {
  constructor(private readonly sink: TrailSink) {}

  async record(event: Omit<TrailEvent, 'ts'> & { token?: string }): Promise<void> {
    const full: TrailEvent = {
      ts: new Date().toISOString(),
      ...event,
    };
    if (typeof event.token === 'string') {
      full.token_hash = await tokenFingerprint(event.token);
      full.token_length = event.token.length;
      delete (full as unknown as Record<string, unknown>).token;
    }
    if (full.amount_grains !== undefined && typeof full.amount_grains !== 'string') {
      (full as unknown as Record<string, unknown>).amount_grains = String(full.amount_grains);
    }
    await this.sink.append(full);
  }
}
