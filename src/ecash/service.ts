/**
 * Engine-side eCash service.
 *
 * Owns the encrypted eCash state, the connection to the wallet host, and Mill's own
 * eCash bookkeeping that the SDK does not keep:
 *
 * - an outbox of sent tokens, so a token is never lost if the panel closes before it
 *   is shared (and can be reclaimed if nobody redeems it). The SDK saves each send before
 *   submitting it and holds the finished token until it is stored here;
 * - an inbox of received tokens that have not been swapped yet (SIP-0002 §3.6 requires
 *   an immediate swap; when the federation is unreachable the token is kept, encrypted,
 *   and retried by the background watcher);
 * - an append-only activity trail recorded before every network action, with token
 *   fingerprints instead of tokens.
 *
 * Status views (balances, federations, pending quotes) are computed from the decrypted
 * state directly, without starting the host. Refreshing starts the host but proves nothing.
 */
import type { FederationPreview } from './federation-preview';
import { previewFederation } from './federation-preview';
import { EcashHostClient, type EcashHostConnector, type EcashWalletEvent } from './host-client';
import type { EcashNetwork } from './host-core';
import { EcashStateStore, ecashWalletKey } from './state-store';
import { findScashTokens } from './token';
import { tokenFingerprint, type TrailEvent } from './trail';
import type { StorageAreaLike } from '../lib/ext';

const ACTIVITY_CAP = 200;
const INBOX_MAX_ATTEMPTS = 50;
const MEMO_MAX_BYTES = 256;
/** Sent tokens kept in the list after they've been claimed or taken back. */
const SETTLED_OUTBOX_CAP = 50;
/** Most merges one send may do when the balance is spread over many small notes. */
const MAX_MERGES_PER_SEND = 8;

export class EcashError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'EcashError';
  }
}

export interface EcashWalletRef {
  walletId: string;
  network: EcashNetwork;
  masterSeedHex: string;
}

// ---------- Public views (no secrets) ----------

export interface EcashFederationView {
  federationId: string;
  network: string;
  status: string;
  mode: string;
  threshold: number;
  guardiansTotal: number;
  gatewayUrls: string[];
  guardians: Array<{ name: string; url: string }>;
  activeTreeId: number;
  retiredTrees: Array<{ treeId: number; sunsetUnix: number }>;
  migrationTargetFederationId: string | null;
  migrationDeadlineUnix: number | null;
  swapFeeGrains: string;
  minMintGrains: string;
  maxMintGrains: string;
  minMeltGrains: string;
  maxMeltGrains: string;
  standardConfirmations: number;
  /** When the balance was last fully checked against the guardians (epoch ms). */
  refreshedAt: number | null;
  refreshing: boolean;
  /** Why the latest refresh failed, or null once one succeeds. */
  refreshError: string | null;
  unspentGrains: string;
  pendingSendGrains: string;
  pendingMeltGrains: string;
  retiredTreeGrains: string;
  unspentNoteCount: number;
}

export interface EcashPendingMintView {
  federationId: string;
  quoteId: string;
  address: string;
  amountGrains: string;
  state: string;
  expiryUnix: number;
  createdAtUnix: number;
}

export interface EcashPendingMeltView {
  federationId: string;
  quoteId: string;
  address: string;
  payoutGrains: string;
  feeReserveGrains: string;
  state: string;
  l1Txid: string | null;
  createdAtUnix: number;
}

/** A send the federation hasn't confirmed. Mill keeps trying until it can hand over the token. */
export interface EcashPendingSendView {
  id: string;
  federationId: string;
  amountGrains: string;
  memo: string;
  createdAtUnix: number;
}

export interface EcashOutboxEntry {
  id: string;
  federationId: string;
  amountGrains: string;
  feeGrains: string;
  memo: string;
  token: string;
  createdAt: number;
  /** `spent` when it's gone but a lost reply leaves it unclear who got it. */
  state: 'outstanding' | 'reclaimed' | 'claimed' | 'spent';
  /** How many times this wallet has tried to take it back. */
  takeBacks?: number;
}

/** What became of a sent token that turns out to be spent, `own` of the attempts being ours. */
function settleAsSpent(entry: EcashOutboxEntry, own: number): void {
  if (entry.state === 'outstanding') entry.state = own > 0 ? 'spent' : 'claimed';
}

function trimOutbox(outbox: EcashOutboxEntry[]): EcashOutboxEntry[] {
  const settled = outbox.filter((o) => o.state !== 'outstanding');
  const dropped = new Set(settled.slice(0, -SETTLED_OUTBOX_CAP));
  return outbox.filter((o) => !dropped.has(o));
}

export interface EcashInboxEntry {
  id: string;
  token: string;
  addedAt: number;
  attempts: number;
  lastError: string | null;
}

export interface EcashStatus {
  network: string;
  hasState: boolean;
  totalUnspentGrains: string;
  federations: EcashFederationView[];
  pendingMints: EcashPendingMintView[];
  pendingMelts: EcashPendingMeltView[];
  pendingSends: EcashPendingSendView[];
  outbox: EcashOutboxEntry[];
  inbox: Array<Omit<EcashInboxEntry, 'token'> & { tokenFingerprint: string }>;
  activity: TrailEvent[];
}

interface EcashMeta {
  version: 1;
  outbox: EcashOutboxEntry[];
  inbox: EcashInboxEntry[];
  activity: TrailEvent[];
  /** Last successful refresh per federation ID (epoch ms). */
  refreshedAt: Record<string, number>;
}

const emptyMeta = (): EcashMeta => ({
  version: 1,
  outbox: [],
  inbox: [],
  activity: [],
  refreshedAt: {},
});

// ---------- Persisted SDK state (read-only parsing) ----------

interface ParsedState {
  federations: Record<
    string,
    { info: Record<string, any>; gatewayUrls: string[]; lastSyncedUnix: number }
  >;
  notes: Array<{ federationId: string; treeId: number; amount: string; state: string }>;
  pendingMintQuotes: Array<Record<string, any>>;
  pendingMelts: Array<Record<string, any>>;
  pendingSends: Array<Record<string, any>>;
}

function parseState(json: string | null): ParsedState | null {
  if (!json) return null;
  try {
    const raw = JSON.parse(json) as Partial<ParsedState>;
    return {
      federations: raw.federations ?? {},
      notes: raw.notes ?? [],
      pendingMintQuotes: raw.pendingMintQuotes ?? [],
      pendingMelts: raw.pendingMelts ?? [],
      pendingSends: raw.pendingSends ?? [],
    };
  } catch {
    return null;
  }
}

const OPEN_MINT_STATES = new Set(['UNPAID', 'SEEN_MEMPOOL', 'PAID']);
const OPEN_MELT_STATES = new Set(['UNPAID', 'PENDING', 'AWAITING_REFILL', 'BROADCAST']);

function federationViews(
  state: ParsedState,
): Array<Omit<EcashFederationView, 'refreshedAt' | 'refreshing' | 'refreshError'>> {
  return Object.entries(state.federations).map(([fedId, rec]) => {
    const info = rec.info ?? {};
    const custody = info.custody ?? {};
    const activeTreeId = Number(info.trees?.active_tree_id ?? 0);
    let unspent = 0n;
    let pendingSend = 0n;
    let pendingMelt = 0n;
    let retired = 0n;
    let unspentCount = 0;
    for (const n of state.notes) {
      if (n.federationId.toLowerCase() !== fedId.toLowerCase()) continue;
      const amount = BigInt(n.amount);
      if (n.state === 'UNSPENT') {
        unspent += amount;
        unspentCount += 1;
        if (n.treeId !== activeTreeId) retired += amount;
      } else if (n.state === 'PENDING_SEND') {
        pendingSend += amount;
      } else if (n.state === 'PENDING_MELT') {
        pendingMelt += amount;
      }
    }
    return {
      federationId: fedId,
      network: String(info.network ?? ''),
      status: String(info.status ?? 'ACTIVE'),
      mode: String(custody.mode ?? 'federated_xsl2_tiered'),
      threshold: Number(custody.threshold ?? 0),
      guardiansTotal: Number(custody.guardians_total ?? 0),
      gatewayUrls: [...rec.gatewayUrls],
      guardians: (Array.isArray(custody.guardians) ? custody.guardians : []).map(
        (g: Record<string, unknown>, i: number) => ({
          name: String(g.name || `Guardian ${i + 1}`).slice(0, 64),
          url: String(g.url ?? ''),
        }),
      ),
      activeTreeId,
      retiredTrees: (info.trees?.retired_trees ?? []).map((t: Record<string, unknown>) => ({
        treeId: Number(t.tree_id),
        sunsetUnix: Number(t.sunset_unix),
      })),
      migrationTargetFederationId: info.migration_target_fed_id ?? null,
      migrationDeadlineUnix: info.migration_deadline_unix ?? null,
      swapFeeGrains: String(info.fees?.swap_fee_grains ?? 0),
      minMintGrains: String(info.limits?.min_mint_grains ?? 0),
      maxMintGrains: String(info.limits?.max_mint_grains ?? 0),
      minMeltGrains: String(info.limits?.min_melt_grains ?? 0),
      maxMeltGrains: String(info.limits?.max_melt_grains ?? 0),
      standardConfirmations: Number(info.l1_policy?.standard_confirmations ?? 6),
      unspentGrains: unspent.toString(),
      pendingSendGrains: pendingSend.toString(),
      pendingMeltGrains: pendingMelt.toString(),
      retiredTreeGrains: retired.toString(),
      unspentNoteCount: unspentCount,
    };
  });
}

function hasOpenWork(state: ParsedState | null, meta: EcashMeta | null): boolean {
  if (meta && meta.inbox.length > 0) return true;
  if (!state) return false;
  return (
    state.pendingSends.length > 0 ||
    state.pendingMintQuotes.some((q) => OPEN_MINT_STATES.has(String(q.state))) ||
    state.pendingMelts.some((m) => OPEN_MELT_STATES.has(String(m.state)))
  );
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function errorCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** Failures worth retrying later (network trouble), as opposed to a bad or spent token. */
function isTransient(err: unknown): boolean {
  const code = errorCode(err);
  // A failed refresh stops the action before the token is submitted, so it can be retried.
  if (code === 'NETWORK_ERROR' || code === 'TIMEOUT' || code === 'ECASH_REFRESH_FAILED') return true;
  if (err instanceof Error && err.name === 'WireClosedError') return true;
  return /fetch failed|network|timed? ?out|ECONNREFUSED|unreachable/i.test(errorMessage(err));
}

function parseGrains(value: string | bigint, field: string): bigint {
  try {
    const v = typeof value === 'bigint' ? value : BigInt(String(value).trim());
    if (v <= 0n || v >= 1n << 62n) throw new Error('range');
    return v;
  } catch {
    throw new EcashError('ECASH_BAD_AMOUNT', `Enter a valid ${field}`);
  }
}

function randomId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

interface SentToken {
  requestId: string;
  token: string;
  amountGrains: bigint;
  feeGrains: bigint;
  federationId: string;
}

export interface EcashServiceOptions {
  localArea: StorageAreaLike;
  getDek: () => CryptoKey | null;
  connector: EcashHostConnector;
  now?: () => number;
  fetchImpl?: typeof fetch;
  /** Whether the extension currently holds host permission for these origin patterns. */
  hasOriginPermissions?: (patterns: string[]) => Promise<boolean>;
  onChange?: (walletKey: string) => void;
}

export class EcashService {
  private readonly store: EcashStateStore;
  private readonly host: EcashHostClient;
  private readonly now: () => number;
  private readonly metaQueues = new Map<string, Promise<unknown>>();
  private readonly stateCache = new Map<string, ParsedState | null>();
  /** Running refreshes, keyed by wallet and federation, so callers share one. */
  private readonly refreshes = new Map<string, Promise<void>>();
  private readonly refreshErrors = new Map<string, string>();
  /** Bumped on lock, so work that outlives the session can't write anything afterwards. */
  private session = 0;
  /** Melt quotes fetched by the engine, keyed by wallet and quote ID (melts never trust UI copies). */
  private readonly meltQuotes = new Map<string, Record<string, unknown>>();

  constructor(private readonly options: EcashServiceOptions) {
    this.now = options.now ?? (() => Date.now());
    this.store = new EcashStateStore(options.localArea, options.getDek, this.now);
    this.host = new EcashHostClient({
      connector: options.connector,
      stateStore: this.store,
      onStatePersisted: (walletKey, json) => {
        this.stateCache.set(walletKey, parseState(json));
        options.onChange?.(walletKey);
      },
      onWalletEvent: (event: EcashWalletEvent) => options.onChange?.(event.walletKey),
    });
  }

  // ---------- Lifecycle ----------

  /** Vault locked: drop seeds and wallets from host memory and forget cached state. */
  async lock(): Promise<void> {
    this.session += 1;
    this.stateCache.clear();
    this.meltQuotes.clear();
    this.refreshes.clear();
    this.refreshErrors.clear();
    await this.host.shutdown();
  }

  /** Vault reset or re-created under a new DEK: old blobs can never be decrypted again. */
  async wipeAll(): Promise<void> {
    await this.lock();
    await this.store.wipeAll();
  }

  async wipeWallet(walletId: string): Promise<void> {
    await this.lock();
    await this.store.wipeWallet(walletId);
  }

  // ---------- Internals ----------

  private keyOf(ref: EcashWalletRef): string {
    return ecashWalletKey(ref.walletId, ref.network);
  }

  private metaKey(walletKey: string): string {
    return `${walletKey}#meta`;
  }

  private async loadState(walletKey: string): Promise<ParsedState | null> {
    if (this.stateCache.has(walletKey)) return this.stateCache.get(walletKey) ?? null;
    const session = this.session;
    const parsed = parseState(await this.store.load(walletKey));
    if (session === this.session) this.stateCache.set(walletKey, parsed);
    return parsed;
  }

  private async loadMeta(walletKey: string): Promise<EcashMeta> {
    const json = await this.store.load(this.metaKey(walletKey));
    if (!json) return emptyMeta();
    try {
      const parsed = JSON.parse(json) as EcashMeta;
      return {
        version: 1,
        outbox: parsed.outbox ?? [],
        inbox: parsed.inbox ?? [],
        activity: parsed.activity ?? [],
        refreshedAt: parsed.refreshedAt ?? {},
      };
    } catch {
      return emptyMeta();
    }
  }

  /** Serialized read-modify-write of the Mill-side meta record. */
  private updateMeta<T>(walletKey: string, fn: (meta: EcashMeta) => T | Promise<T>): Promise<T> {
    const prev = this.metaQueues.get(walletKey) ?? Promise.resolve();
    const run = prev.then(async () => {
      const meta = await this.loadMeta(walletKey);
      const result = await fn(meta);
      meta.activity = meta.activity.slice(-ACTIVITY_CAP);
      meta.outbox = trimOutbox(meta.outbox);
      await this.store.save(this.metaKey(walletKey), JSON.stringify(meta));
      return result;
    });
    this.metaQueues.set(
      walletKey,
      run.catch(() => undefined),
    );
    return run;
  }

  /** Audit-before-network: the event is durably recorded before the action runs. */
  private async record(
    walletKey: string,
    event: Omit<TrailEvent, 'ts'> & { token?: string },
  ): Promise<void> {
    const full: TrailEvent = { ts: new Date(this.now()).toISOString(), ...event };
    if (typeof event.token === 'string') {
      full.token_hash = await tokenFingerprint(event.token);
      full.token_length = event.token.length;
      delete (full as unknown as Record<string, unknown>).token;
    }
    await this.updateMeta(walletKey, (meta) => {
      meta.activity.push(full);
    });
  }

  private async open(ref: EcashWalletRef): Promise<string> {
    const walletKey = this.keyOf(ref);
    await this.host.open(walletKey, ref.network, ref.masterSeedHex);
    return walletKey;
  }

  private requireJoined(state: ParsedState | null, federationId: string): void {
    const id = federationId.toLowerCase();
    if (!state || !Object.keys(state.federations).some((k) => k.toLowerCase() === id)) {
      throw new EcashError('ECASH_NOT_JOINED', 'Join this federation first');
    }
  }

  // ---------- Read-only ----------

  async status(ref: EcashWalletRef): Promise<EcashStatus> {
    const walletKey = this.keyOf(ref);
    const [state, meta] = await Promise.all([this.loadState(walletKey), this.loadMeta(walletKey)]);
    const federations = (state ? federationViews(state) : []).map((f) => {
      const refreshKey = `${walletKey}|${f.federationId.toLowerCase()}`;
      return {
        ...f,
        refreshedAt: meta.refreshedAt[f.federationId.toLowerCase()] ?? null,
        refreshing: this.refreshes.has(refreshKey),
        refreshError: this.refreshErrors.get(refreshKey) ?? null,
      };
    });
    const total = federations.reduce((sum, f) => sum + BigInt(f.unspentGrains), 0n);
    const inbox = await Promise.all(
      meta.inbox.map(async ({ token, ...rest }) => ({
        ...rest,
        tokenFingerprint: await tokenFingerprint(token),
      })),
    );
    return {
      network: ref.network,
      hasState: !!state,
      totalUnspentGrains: total.toString(),
      federations,
      pendingMints: (state?.pendingMintQuotes ?? []).map((q) => ({
        federationId: String(q.federationId),
        quoteId: String(q.quoteId),
        address: String(q.address),
        amountGrains: String(q.amountGrains),
        state: String(q.state),
        expiryUnix: Number(q.expiryUnix ?? 0),
        createdAtUnix: Number(q.createdAtUnix ?? 0),
      })),
      pendingMelts: (state?.pendingMelts ?? []).map((m) => ({
        federationId: String(m.federationId),
        quoteId: String(m.quoteId),
        address: String(m.address),
        payoutGrains: String(m.payoutGrains),
        feeReserveGrains: String(m.feeReserveGrains),
        state: String(m.state),
        l1Txid: typeof m.l1Txid === 'string' ? m.l1Txid : null,
        createdAtUnix: Number(m.createdAtUnix ?? 0),
      })),
      pendingSends: (state?.pendingSends ?? [])
        .filter((s) => !s.completed)
        .map((s) => ({
          id: String(s.requestId),
          federationId: String(s.federationId),
          amountGrains: String(s.amountGrains),
          memo: String(s.memo ?? ''),
          createdAtUnix: Number(s.createdAtUnix ?? 0),
        })),
      outbox: meta.outbox,
      inbox,
      activity: meta.activity.slice(-50).reverse(),
    };
  }

  /** Fetch and screen a federation. Needs host access to `url` in a browser. */
  async previewFederation(
    url: string,
    network: EcashNetwork,
    expectedFederationId?: string,
  ): Promise<FederationPreview> {
    const preview = await previewFederation(url, network, this.options.fetchImpl ?? fetch);
    if (expectedFederationId && preview.federationId !== expectedFederationId.toLowerCase()) {
      throw new EcashError('ECASH_FEDERATION_MISMATCH', 'This URL serves a different federation');
    }
    return preview;
  }

  /** Public key other wallets lock tips to. The same recovery phrase gives the same key anywhere. */
  async tipKey(ref: EcashWalletRef): Promise<string> {
    const walletKey = await this.open(ref);
    return this.host.call<string>(walletKey, 'getLockPubkeyHex');
  }

  // ---------- Refresh ----------

  /**
   * Bring one federation up to date with everything that happened under this seed,
   * including in another app:
   *
   * 1. syncFederation: current trees and an attested root;
   * 2. recoverPending: finish sends, settle withdrawals and mark notes spent elsewhere;
   * 3. restoreFromSeed: add notes created elsewhere and move the note counter past them.
   *
   * All three have to succeed. Restore alone never marks a note as spent, and skipping it
   * leaves the counter behind, which could reuse a note secret and lose money.
   */
  private refreshFederation(ref: EcashWalletRef, federationId: string): Promise<void> {
    const walletKey = this.keyOf(ref);
    const id = federationId.toLowerCase();
    const refreshKey = `${walletKey}|${id}`;
    const running = this.refreshes.get(refreshKey);
    if (running) return running;

    const session = this.session;
    const run = (async () => {
      try {
        await this.open(ref);
        for (const method of ['syncFederation', 'recoverPending', 'restoreFromSeed'] as const) {
          await this.host.call(walletKey, method, id);
          if (method === 'recoverPending') await this.collectSends(walletKey);
        }
        if (session !== this.session) throw new Error('Vault was locked');
        await this.updateMeta(walletKey, (meta) => {
          meta.refreshedAt[id] = this.now();
        });
        this.refreshErrors.delete(refreshKey);
      } catch (err) {
        if (session === this.session) {
          this.refreshErrors.set(refreshKey, errorMessage(err).slice(0, 200));
        }
        throw err;
      } finally {
        if (session === this.session) {
          this.refreshes.delete(refreshKey);
          this.options.onChange?.(walletKey);
        }
      }
    })();
    this.refreshes.set(refreshKey, run);
    this.options.onChange?.(walletKey);
    return run;
  }

  /**
   * Refresh every joined federation of a wallet. Failures are reported per federation in
   * the returned status, so one unreachable federation doesn't hide the others.
   */
  async refresh(ref: EcashWalletRef): Promise<EcashStatus> {
    const state = await this.loadState(this.keyOf(ref));
    await Promise.allSettled(
      Object.keys(state?.federations ?? {}).map((id) => this.refreshFederation(ref, id)),
    );
    return this.status(ref);
  }

  /**
   * Run an action that creates notes: refresh first and stop if that fails, because a stale
   * counter can lose money. If the action itself fails, refresh again, because the federation
   * may have accepted it even though the reply was lost.
   */
  private async withRefresh<T>(
    ref: EcashWalletRef,
    federationId: string,
    action: () => Promise<T>,
  ): Promise<T> {
    try {
      await this.refreshFederation(ref, federationId);
    } catch (err) {
      throw new EcashError(
        'ECASH_REFRESH_FAILED',
        `Mill couldn’t check with the federation first, so it stopped. ${errorMessage(err)}`,
      );
    }
    try {
      return await action();
    } catch (err) {
      await this.refreshFederation(ref, federationId).catch(() => undefined);
      throw err;
    }
  }

  // ---------- Federations ----------

  async joinFederation(
    ref: EcashWalletRef,
    url: string,
    expectedFederationId?: string,
  ): Promise<{ preview: FederationPreview; status: EcashStatus }> {
    const preview = await this.previewFederation(url, ref.network, expectedFederationId);
    const permitted = (await this.options.hasOriginPermissions?.(preview.originPatterns)) ?? true;
    if (!permitted) {
      throw new EcashError(
        'ECASH_HOST_PERMISSION_REQUIRED',
        'Allow Mill to reach every guardian of this federation first',
      );
    }
    const walletKey = await this.open(ref);
    await this.record(walletKey, {
      action: 'ecash.join',
      decision: 'ALLOW',
      reason: 'user',
      federation_id: preview.federationId,
    });
    await this.host.call(walletKey, 'joinFederation', preview.gatewayUrl, {
      expectedFederationId: preview.federationId,
    });
    // Find notes this seed already owns. The join stands even if this fails; the status
    // carries the error.
    await this.refreshFederation(ref, preview.federationId).catch(() => undefined);
    return { preview, status: await this.status(ref) };
  }

  async syncFederation(ref: EcashWalletRef, federationId: string): Promise<EcashStatus> {
    const walletKey = await this.open(ref);
    this.requireJoined(await this.loadState(walletKey), federationId);
    await this.host.call(walletKey, 'syncFederation', federationId);
    return this.status(ref);
  }

  // ---------- Mint (L1 -> eCash) ----------

  async requestMintQuote(
    ref: EcashWalletRef,
    federationId: string,
    amountGrains: string,
  ): Promise<{ quote: EcashPendingMintView; status: EcashStatus }> {
    const amount = parseGrains(amountGrains, 'top-up amount');
    const walletKey = await this.open(ref);
    this.requireJoined(await this.loadState(walletKey), federationId);
    await this.record(walletKey, {
      action: 'ecash.deposit',
      decision: 'ALLOW',
      reason: 'user',
      federation_id: federationId,
      amount_grains: amount.toString(),
    });
    const quote = await this.host.call<Record<string, any>>(
      walletKey,
      'requestMintQuote',
      federationId,
      amount,
    );
    return {
      quote: {
        federationId,
        quoteId: String(quote.quote_id),
        address: String(quote.address),
        amountGrains: String(quote.amount_grains),
        state: String(quote.state),
        expiryUnix: Number(quote.expiry_unix),
        createdAtUnix: Math.floor(this.now() / 1000),
      },
      status: await this.status(ref),
    };
  }

  /** Poll a mint quote and claim the notes once the deposit is confirmed. */
  async claimMint(ref: EcashWalletRef, federationId: string, quoteId: string): Promise<EcashStatus> {
    const walletKey = await this.open(ref);
    const quote = await this.host.call<Record<string, any>>(walletKey, 'pollMintQuote', federationId, quoteId);
    if (quote.state === 'PAID') {
      await this.withRefresh(ref, federationId, () =>
        this.host.call(walletKey, 'claimMintQuote', federationId, quoteId),
      );
    }
    return this.status(ref);
  }

  // ---------- Send / receive ----------

  async send(
    ref: EcashWalletRef,
    federationId: string,
    amountGrains: string,
    memo?: string,
  ): Promise<{ entry: EcashOutboxEntry; status: EcashStatus }> {
    const amount = parseGrains(amountGrains, 'amount');
    const cleanMemo = (memo ?? '').trim();
    if (new TextEncoder().encode(cleanMemo).length > MEMO_MAX_BYTES) {
      throw new EcashError('ECASH_MEMO_TOO_LONG', 'Shorten the note');
    }
    const walletKey = await this.open(ref);
    this.requireJoined(await this.loadState(walletKey), federationId);
    await this.record(walletKey, {
      action: 'ecash.pay',
      decision: 'ALLOW',
      reason: 'user',
      federation_id: federationId,
      amount_grains: amount.toString(),
    });
    const requestId = `swap_${randomId()}`;
    let entry: EcashOutboxEntry | undefined;
    try {
      const sent = await this.withRefresh(ref, federationId, () =>
        this.sendMerging(walletKey, federationId, amount, { memo: cleanMemo, requestId }),
      );
      entry = await this.storeSentToken(walletKey, sent, cleanMemo);
    } catch (err) {
      // The federation may have accepted it even though the reply was lost. The refresh that
      // follows a failure finishes the send when it can.
      const [state, meta] = await Promise.all([
        this.loadState(walletKey),
        this.loadMeta(walletKey),
      ]);
      entry = meta.outbox.find((o) => o.id === requestId);
      if (!entry) {
        if (state?.pendingSends.some((s) => s.requestId === requestId)) {
          throw new EcashError(
            'ECASH_SEND_PENDING',
            'The federation hasn’t confirmed this payment yet. Mill will keep trying and put the token under Sent when it’s ready. Don’t send it again.',
          );
        }
        throw err;
      }
    }
    return { entry, status: await this.status(ref) };
  }

  /** Send, first merging small notes when no few of them cover the amount. */
  private async sendMerging(
    walletKey: string,
    federationId: string,
    amount: bigint,
    options: { memo: string; requestId: string },
  ): Promise<SentToken> {
    for (let merges = 0; ; merges++) {
      try {
        return await this.host.call<SentToken>(walletKey, 'send', federationId, amount, options);
      } catch (err) {
        if (errorCode(err) !== 'CONSOLIDATION_REQUIRED' || merges >= MAX_MERGES_PER_SEND) throw err;
        const merged = await this.host.call(walletKey, 'consolidateNotes', federationId);
        if (!merged) throw err;
      }
    }
  }

  /** Store a sent token here, then let the SDK forget it. Safe to repeat. */
  private async storeSentToken(
    walletKey: string,
    sent: SentToken,
    memo: string,
  ): Promise<EcashOutboxEntry> {
    const entry = await this.updateMeta(walletKey, (meta) => {
      const existing = meta.outbox.find((o) => o.id === sent.requestId);
      if (existing) return existing;
      const added: EcashOutboxEntry = {
        id: sent.requestId,
        federationId: sent.federationId,
        amountGrains: sent.amountGrains.toString(),
        feeGrains: sent.feeGrains.toString(),
        memo,
        token: sent.token,
        createdAt: this.now(),
        state: 'outstanding',
      };
      meta.outbox.push(added);
      return added;
    });
    await this.host.call(walletKey, 'confirmSend', sent.requestId);
    return entry;
  }

  /** Pick up tokens whose send finished without anyone waiting for it. */
  private async collectSends(walletKey: string): Promise<void> {
    const sends = await this.host.call<Array<SentToken & { memo: string }>>(
      walletKey,
      'listCompletedSends',
    );
    for (const sent of sends) await this.storeSentToken(walletKey, sent, sent.memo);
  }

  async dismissOutbox(ref: EcashWalletRef, id: string): Promise<EcashStatus> {
    const walletKey = this.keyOf(ref);
    await this.updateMeta(walletKey, (meta) => {
      meta.outbox = meta.outbox.filter((o) => o.id !== id);
    });
    return this.status(ref);
  }

  /**
   * Ask the guardians whether any sent tokens have been claimed. Returns how many were.
   * One that's being taken back is left alone, since the claim may be this wallet's.
   */
  async checkSent(ref: EcashWalletRef): Promise<number> {
    const walletKey = this.keyOf(ref);
    const { outbox } = await this.loadMeta(walletKey);
    const tokens = outbox.filter((o) => o.state === 'outstanding').map((o) => o.token);
    if (tokens.length === 0) return 0;
    await this.open(ref);
    const claimed = await this.host.call<Array<boolean | null>>(
      walletKey,
      'findClaimedTokens',
      tokens,
    );
    const gone = new Set(tokens.filter((_, i) => claimed[i]));
    if (gone.size === 0) return 0;
    const settled = await this.updateMeta(walletKey, (meta) => {
      const busy = new Set(meta.inbox.map((e) => e.token));
      const entries = meta.outbox.filter(
        (o) => o.state === 'outstanding' && gone.has(o.token) && !busy.has(o.token),
      );
      for (const o of entries) settleAsSpent(o, o.takeBacks ?? 0);
      return entries.length;
    });
    if (settled > 0) this.options.onChange?.(walletKey);
    return settled;
  }

  /** Whether a token has been claimed, or null if its federation isn't joined or can't say. */
  async isTokenClaimed(ref: EcashWalletRef, token: string): Promise<boolean | null> {
    const walletKey = await this.open(ref);
    const [claimed] = await this.host.call<Array<boolean | null>>(walletKey, 'findClaimedTokens', [
      token,
    ]);
    return claimed ?? null;
  }

  /** The first valid token in pasted text, which may hide it in an emoji. */
  private async decodeToken(walletKey: string, text: string) {
    let firstError: unknown;
    for (const token of findScashTokens(text)) {
      try {
        const decoded = await this.host.call<{
          federationId: string;
          gatewayUrl: string;
          memo: string;
          notes: Array<{ lock?: unknown }>;
          totalGrains: bigint;
        }>(walletKey, 'inspectToken', token);
        return { token, decoded };
      } catch (err) {
        firstError ??= err;
      }
    }
    throw firstError ?? new EcashError('ECASH_BAD_TOKEN', 'There’s no eCash token in this');
  }

  async inspectToken(ref: EcashWalletRef, text: string): Promise<{
    token: string;
    federationId: string;
    gatewayUrl: string;
    totalGrains: string;
    memo: string;
    noteCount: number;
    joined: boolean;
    locked: boolean;
  }> {
    const walletKey = await this.open(ref);
    const { token, decoded } = await this.decodeToken(walletKey, text);
    const state = await this.loadState(walletKey);
    const fedId = decoded.federationId.toLowerCase();
    return {
      token,
      federationId: fedId,
      gatewayUrl: decoded.gatewayUrl,
      totalGrains: decoded.totalGrains.toString(),
      memo: decoded.memo,
      noteCount: decoded.notes.length,
      joined: !!state && Object.keys(state.federations).some((k) => k.toLowerCase() === fedId),
      locked: decoded.notes.some((n) => !!n.lock),
    };
  }

  /**
   * Receive a token with SIP-0002's mandatory swap. The token is stored (encrypted) in
   * the inbox before any network call and removed only once the swap succeeds or the
   * federation definitively rejects it.
   */
  async receive(
    ref: EcashWalletRef,
    text: string,
  ): Promise<{ receivedGrains: string | null; feeGrains: string | null; queued: boolean; status: EcashStatus }> {
    const walletKey = await this.open(ref);
    const { token } = await this.decodeToken(walletKey, text);
    const entryId = await this.updateMeta(walletKey, (meta) => {
      const existing = meta.inbox.find((e) => e.token === token);
      if (existing) return existing.id;
      const id = randomId();
      meta.inbox.push({ id, token, addedAt: this.now(), attempts: 0, lastError: null });
      return id;
    });
    await this.record(walletKey, { action: 'ecash.receive', decision: 'ALLOW', reason: 'user', token });
    const outcome = await this.trySwapInbox(ref, entryId, token);
    if (outcome.kind === 'failed') throw outcome.error;
    return {
      receivedGrains: outcome.kind === 'ok' ? outcome.receivedGrains : null,
      feeGrains: outcome.kind === 'ok' ? outcome.feeGrains : null,
      queued: outcome.kind === 'queued',
      status: await this.status(ref),
    };
  }

  private async trySwapInbox(
    ref: EcashWalletRef,
    entryId: string,
    token: string,
  ): Promise<
    | { kind: 'ok'; receivedGrains: string; feeGrains: string }
    | { kind: 'queued'; error: unknown }
    | { kind: 'failed'; error: unknown }
  > {
    const walletKey = this.keyOf(ref);
    // Counted before the swap, so a lost reply can't make our own claim look like someone else's.
    const earlierTakeBacks = await this.updateMeta(walletKey, (meta) => {
      const own = meta.outbox.find((o) => o.token === token);
      const earlier = own?.takeBacks ?? 0;
      if (own) own.takeBacks = earlier + 1;
      return earlier;
    });
    try {
      const { federationId } = await this.host.call<{ federationId: string }>(
        walletKey,
        'inspectToken',
        token,
      );
      this.requireJoined(await this.loadState(walletKey), federationId);
      const result = await this.withRefresh(ref, federationId, () =>
        this.host.call<{ receivedGrains: bigint; feeGrains: bigint }>(walletKey, 'receive', token),
      );
      await this.updateMeta(walletKey, (meta) => {
        meta.inbox = meta.inbox.filter((e) => e.id !== entryId);
        for (const o of meta.outbox) if (o.token === token) o.state = 'reclaimed';
      });
      return {
        kind: 'ok',
        receivedGrains: result.receivedGrains.toString(),
        feeGrains: result.feeGrains.toString(),
      };
    } catch (cause) {
      // A claim whose reply was lost comes back as "spent" on retry. The refresh above has
      // already added those notes, so don't tell the user the money is gone.
      const error =
        !isTransient(cause) && /spent/i.test(errorMessage(cause))
          ? new EcashError(
              'ECASH_TOKEN_SPENT',
              'This token was already claimed. If you claimed it, it’s already in your balance.',
            )
          : cause;
      const transient = isTransient(error);
      let keep = transient;
      await this.updateMeta(walletKey, (meta) => {
        if (errorCode(error) === 'ECASH_TOKEN_SPENT') {
          for (const o of meta.outbox) if (o.token === token) settleAsSpent(o, earlierTakeBacks);
        }
        const entry = meta.inbox.find((e) => e.id === entryId);
        if (!entry) return;
        entry.attempts += 1;
        entry.lastError = errorMessage(error).slice(0, 200);
        if (!transient || entry.attempts >= INBOX_MAX_ATTEMPTS) {
          keep = false;
          meta.inbox = meta.inbox.filter((e) => e.id !== entryId);
        }
      });
      this.options.onChange?.(walletKey);
      return keep ? { kind: 'queued', error } : { kind: 'failed', error };
    }
  }

  // ---------- Melt (eCash -> L1) ----------

  async requestMeltQuote(
    ref: EcashWalletRef,
    federationId: string,
    address: string,
    amountGrains: string,
    speed: 'batched' | 'immediate' = 'batched',
  ): Promise<Record<string, unknown>> {
    const amount = parseGrains(amountGrains, 'amount');
    const walletKey = await this.open(ref);
    this.requireJoined(await this.loadState(walletKey), federationId);
    const quote = await this.host.call<Record<string, unknown>>(
      walletKey,
      'requestMeltQuote',
      federationId,
      address.trim(),
      amount,
      speed,
    );
    this.meltQuotes.set(`${walletKey}|${String(quote.quote_id)}`, { ...quote, federationId });
    return quote;
  }

  async melt(
    ref: EcashWalletRef,
    quoteId: string,
    refundMode: 'pathA' | 'pathB' = 'pathA',
  ): Promise<EcashStatus> {
    const walletKey = await this.open(ref);
    const cached = this.meltQuotes.get(`${walletKey}|${quoteId}`);
    if (!cached) throw new EcashError('ECASH_QUOTE_EXPIRED', 'Request a new withdrawal quote');
    const { federationId: cachedFed, ...quote } = cached;
    const federationId = String(cachedFed);
    this.requireJoined(await this.loadState(walletKey), federationId);
    await this.record(walletKey, {
      action: 'ecash.sweep',
      decision: 'ALLOW',
      reason: 'user',
      federation_id: federationId,
      amount_grains: String(quote.amount_grains ?? ''),
    });
    this.meltQuotes.delete(`${walletKey}|${quoteId}`);
    await this.withRefresh(ref, federationId, () =>
      this.host.call(walletKey, 'melt', federationId, quote, { refundMode }),
    );
    return this.status(ref);
  }

  // ---------- Recovery ----------

  async restore(ref: EcashWalletRef, federationId: string): Promise<{ recoveredGrains: string; status: EcashStatus }> {
    const walletKey = await this.open(ref);
    this.requireJoined(await this.loadState(walletKey), federationId);
    await this.record(walletKey, {
      action: 'ecash.restore',
      decision: 'ALLOW',
      reason: 'user',
      federation_id: federationId,
    });
    const result = await this.host.call<{ recoveredGrains: bigint }>(walletKey, 'restoreFromSeed', federationId);
    return { recoveredGrains: result.recoveredGrains.toString(), status: await this.status(ref) };
  }

  async migrateRetiredTrees(ref: EcashWalletRef, federationId: string): Promise<EcashStatus> {
    const walletKey = await this.open(ref);
    this.requireJoined(await this.loadState(walletKey), federationId);
    await this.withRefresh(ref, federationId, () =>
      this.host.call(walletKey, 'migrateRetiredTrees', federationId),
    );
    return this.status(ref);
  }

  // ---------- Background watcher ----------

  /** True when the wallet has quotes, melts, unfinished sends, or queued tokens that need polling. */
  async hasPendingWork(ref: EcashWalletRef): Promise<boolean> {
    const walletKey = this.keyOf(ref);
    const [state, meta] = await Promise.all([this.loadState(walletKey), this.loadMeta(walletKey)]);
    return hasOpenWork(state, meta);
  }

  /**
   * One watcher pass: poll open mint quotes (claiming paid ones), settle melts and sends, and
   * retry queued receives. Errors are swallowed per item so one bad quote can't stall
   * the rest. Returns whether work remains.
   */
  async tick(ref: EcashWalletRef): Promise<boolean> {
    const walletKey = this.keyOf(ref);
    const state = await this.loadState(walletKey);
    const meta = await this.loadMeta(walletKey);
    if (!hasOpenWork(state, meta)) return false;
    await this.open(ref);

    for (const q of state?.pendingMintQuotes ?? []) {
      if (!OPEN_MINT_STATES.has(String(q.state))) continue;
      try {
        const polled = await this.host.call<Record<string, any>>(
          walletKey,
          'pollMintQuote',
          String(q.federationId),
          String(q.quoteId),
        );
        if (polled.state === 'PAID') {
          await this.withRefresh(ref, String(q.federationId), () =>
            this.host.call(walletKey, 'claimMintQuote', String(q.federationId), String(q.quoteId)),
          );
        }
      } catch {
        // Retry next tick.
      }
    }

    const unsettledFeds = new Set(
      [
        ...(state?.pendingMelts ?? []).filter((m) => OPEN_MELT_STATES.has(String(m.state))),
        ...(state?.pendingSends ?? []),
      ].map((p) => String(p.federationId)),
    );
    for (const fedId of unsettledFeds) {
      try {
        await this.host.call(walletKey, 'recoverPending', fedId);
        await this.collectSends(walletKey);
      } catch {
        // Retry next tick.
      }
    }

    for (const entry of meta.inbox) {
      await this.trySwapInbox(ref, entry.id, entry.token);
    }

    return this.hasPendingWork(ref);
  }
}
