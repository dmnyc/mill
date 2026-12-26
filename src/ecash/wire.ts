/**
 * Transport for the eCash wallet host.
 *
 * STARK proving blocks the thread it runs on for seconds, so the eCash wallet lives
 * outside the background context (a Chrome offscreen document or a Firefox Worker)
 * and talks to the engine over this small bidirectional RPC channel. Chrome runtime
 * ports serialize messages as JSON, so values are encoded with a bigint-safe codec.
 *
 * This module is runtime-agnostic and must not import the SDK.
 */

const BIGINT_TAG = '$mill:bigint';

/** Encode a value into a JSON-safe structure, tagging bigints so they survive the trip. */
export function encodeWire(value: unknown): unknown {
  if (typeof value === 'bigint') return { [BIGINT_TAG]: value.toString() };
  if (Array.isArray(value)) return value.map(encodeWire);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      out[k] = encodeWire(v);
    }
    return out;
  }
  return value;
}

/** Reverse {@link encodeWire}. */
export function decodeWire(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decodeWire);
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.length === 1 && keys[0] === BIGINT_TAG && typeof obj[BIGINT_TAG] === 'string') {
      return BigInt(obj[BIGINT_TAG]);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) out[k] = decodeWire(v);
    return out;
  }
  return value;
}

export interface WireRequest {
  kind: 'req';
  id: number;
  op: string;
  params: unknown;
}

export interface WireResponse {
  kind: 'res';
  id: number;
  ok: boolean;
  result?: unknown;
  error?: { message: string; name?: string; code?: string };
}

export interface WireEvent {
  kind: 'event';
  name: string;
  payload: unknown;
}

export type WireMessage = WireRequest | WireResponse | WireEvent;

/** Minimal message transport: a Chrome runtime port, a Worker, or an in-memory pipe. */
export interface WireTransport {
  post(message: WireMessage): void;
  onMessage(listener: (message: WireMessage) => void): void;
  onClose?(listener: () => void): void;
}

export type WireHandler = (op: string, params: unknown) => Promise<unknown>;

export class WireClosedError extends Error {
  constructor() {
    super('eCash host connection closed');
    this.name = 'WireClosedError';
  }
}

/**
 * One end of a bidirectional RPC channel. Both ends can issue requests; each end
 * answers the other's requests with its handler.
 */
export class WireChannel {
  private nextId = 1;
  private closed = false;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void }
  >();
  private readonly eventListeners = new Set<(name: string, payload: unknown) => void>();

  constructor(
    private readonly transport: WireTransport,
    private readonly handler: WireHandler = async (op) => {
      throw new Error(`Unsupported eCash host operation: ${op}`);
    },
  ) {
    transport.onMessage((msg) => this.dispatch(msg));
    transport.onClose?.(() => this.close());
  }

  get isClosed(): boolean {
    return this.closed;
  }

  request<T = unknown>(op: string, params?: unknown): Promise<T> {
    if (this.closed) return Promise.reject(new WireClosedError());
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      try {
        this.transport.post({ kind: 'req', id, op, params: encodeWire(params) });
      } catch (err) {
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  emit(name: string, payload: unknown): void {
    if (this.closed) return;
    try {
      this.transport.post({ kind: 'event', name, payload: encodeWire(payload) });
    } catch {
      // The other end went away; nothing to deliver to.
    }
  }

  onEvent(listener: (name: string, payload: unknown) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const { reject } of this.pending.values()) reject(new WireClosedError());
    this.pending.clear();
  }

  private dispatch(msg: WireMessage): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.kind === 'res') {
      const waiter = this.pending.get(msg.id);
      if (!waiter) return;
      this.pending.delete(msg.id);
      if (msg.ok) {
        waiter.resolve(decodeWire(msg.result));
      } else {
        const err = new Error(msg.error?.message ?? 'eCash host error') as Error & { code?: string };
        if (msg.error?.name) err.name = msg.error.name;
        if (msg.error?.code) err.code = msg.error.code;
        waiter.reject(err);
      }
      return;
    }
    if (msg.kind === 'event') {
      const payload = decodeWire(msg.payload);
      for (const listener of this.eventListeners) {
        try {
          listener(msg.name, payload);
        } catch {
          // Listener errors must not break the channel.
        }
      }
      return;
    }
    if (msg.kind === 'req') {
      void this.answer(msg);
    }
  }

  private async answer(msg: WireRequest): Promise<void> {
    let response: WireResponse;
    try {
      const result = await this.handler(msg.op, decodeWire(msg.params));
      response = { kind: 'res', id: msg.id, ok: true, result: encodeWire(result) };
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      const code = (e as { code?: unknown }).code;
      response = {
        kind: 'res',
        id: msg.id,
        ok: false,
        error: { message: e.message, name: e.name, code: typeof code === 'string' ? code : undefined },
      };
    }
    if (this.closed) return;
    try {
      this.transport.post(response);
    } catch {
      // Requester is gone.
    }
  }
}

/** Two connected in-memory transports (used for the in-process host and tests). */
export function createMemoryTransportPair(): [WireTransport, WireTransport] {
  const listenersA = new Set<(m: WireMessage) => void>();
  const listenersB = new Set<(m: WireMessage) => void>();
  const deliver = (set: Set<(m: WireMessage) => void>, m: WireMessage) => {
    // Round-trip through JSON to match the runtime-port serialization exactly.
    const copy = JSON.parse(JSON.stringify(m)) as WireMessage;
    queueMicrotask(() => {
      for (const l of set) l(copy);
    });
  };
  return [
    { post: (m) => deliver(listenersB, m), onMessage: (l) => listenersA.add(l) },
    { post: (m) => deliver(listenersA, m), onMessage: (l) => listenersB.add(l) },
  ];
}
