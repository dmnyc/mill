import type { ScrupleNetwork } from '../keystore/migrations';
import {
  normalizeHash32Hex,
  ScrupleRpcError,
  type ScrupleChainInfo,
  type ScrupleRpcConfig,
  type ScrupleRpcHistoryEntry,
  type ScrupleRpcSubmitTxResult,
  type ScrupleRpcUtxo,
} from './scruple-rpc';

const DEFAULT_ELECTRUM_TIMEOUT_MS = 12_000;
/** Conservative JSON-RPC 2.0 batch chunk size (server default max_batch_size & burst = 100). */
export const ELECTRUM_MAX_BATCH_SIZE = 50;
const MAX_RATE_LIMIT_RETRIES = 2;

interface JsonRpcRequestItem {
  jsonrpc: '2.0';
  id: number;
  method: string;
  params: unknown[];
}

interface JsonRpcErrorBody {
  code?: number;
  message?: string;
}

interface JsonRpcResponseItem<T = unknown> {
  jsonrpc?: string;
  id?: number | string | null;
  result?: T;
  error?: JsonRpcErrorBody;
}

function stripTrailingSlashes(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function normalizeNetwork(raw: unknown): ScrupleNetwork {
  if (raw === 'testnet') return 'testnet';
  if (raw === 'devnet' || raw === 'regtest') return 'devnet';
  return 'mainnet';
}

interface ToGrainsOptions {
  allowNegative?: boolean;
  strict?: boolean;
  fieldLabel?: string;
}

function toGrainsString(raw: unknown, options: ToGrainsOptions = {}): string {
  const { allowNegative = false, strict = false, fieldLabel = 'grain amount' } = options;
  if (typeof raw === 'bigint') {
    if (!allowNegative && raw < 0n) {
      throw new ScrupleRpcError('RPC_ERROR', `Negative ${fieldLabel}: ${raw.toString()}`);
    }
    return raw.toString();
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && (!strict || Number.isInteger(raw))) {
    const rounded = Math.trunc(raw);
    if (!allowNegative && rounded < 0) {
      throw new ScrupleRpcError('RPC_ERROR', `Negative ${fieldLabel}: ${rounded}`);
    }
    return String(rounded);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const re = allowNegative ? /^-?\d+$/ : /^\d+$/;
    if (re.test(trimmed)) {
      return BigInt(trimmed).toString();
    }
  }
  if (strict) {
    throw new ScrupleRpcError('RPC_ERROR', `Malformed ${fieldLabel} from Electrum server`);
  }
  return '0';
}

function requireNonNegativeInt(raw: unknown, fieldLabel: string): number {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) return raw;
  throw new ScrupleRpcError('RPC_ERROR', `Malformed ${fieldLabel} from Electrum server`);
}

function normalizeDirection(
  coinbase: boolean,
  signedAmount: bigint,
): ScrupleRpcHistoryEntry['direction'] {
  // Coinbase outputs are shown as ordinary receipts.
  if (coinbase || signedAmount > 0n) return 'received';
  if (signedAmount < 0n) return 'sent';
  return 'self';
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(response: Response): number {
  const header = response.headers.get('Retry-After');
  if (header) {
    const secs = Number(header.trim());
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(3_000, Math.max(250, Math.round(secs * 1_000)));
    }
  }
  return 1_000;
}

async function postElectrumPayload(
  config: ScrupleRpcConfig,
  payload: JsonRpcRequestItem | JsonRpcRequestItem[],
): Promise<unknown> {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new ScrupleRpcError('OFFLINE', 'Fetch API is unavailable in this runtime.');
  }

  const base = stripTrailingSlashes(config.url);
  const endpoint = `${base}/`;
  const timeoutMs = config.timeoutMs ?? DEFAULT_ELECTRUM_TIMEOUT_MS;

  for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ScrupleRpcError(
          'TIMEOUT',
          `Electrum server timed out after ${Math.round(timeoutMs / 1000)}s (${base})`,
        );
      }
      throw new ScrupleRpcError(
        'OFFLINE',
        `Unable to reach Scruple Electrum server at ${base}. Check your internet connection or switch nodes in Settings.`,
      );
    }

    if (response.status === 429) {
      clearTimeout(timer);
      if (attempt < MAX_RATE_LIMIT_RETRIES) {
        await sleep(parseRetryAfterMs(response));
        continue;
      }
      throw new ScrupleRpcError(
        'RPC_ERROR',
        'Electrum server rate limit exceeded. Try again shortly.',
        429,
      );
    }

    if (response.status === 401 || response.status === 403) {
      clearTimeout(timer);
      throw new ScrupleRpcError(
        'UNAUTHORIZED',
        `Electrum server rejected request (HTTP ${response.status})`,
        response.status,
      );
    }

    let bodyText: string;
    try {
      bodyText = await response.text();
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ScrupleRpcError(
          'TIMEOUT',
          `Electrum server timed out after ${Math.round(timeoutMs / 1000)}s (${base})`,
        );
      }
      throw new ScrupleRpcError(
        'HTTP_ERROR',
        `Failed to read Electrum response (HTTP ${response.status})`,
        response.status,
      );
    } finally {
      clearTimeout(timer);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      throw new ScrupleRpcError(
        'HTTP_ERROR',
        `Electrum server returned non-JSON response (HTTP ${response.status})`,
        response.status,
      );
    }

    if (!response.ok) {
      const rpcErr =
        parsed && typeof parsed === 'object' && !Array.isArray(parsed)
          ? (parsed as JsonRpcResponseItem).error
          : undefined;
      const errMsg =
        typeof rpcErr?.message === 'string' && rpcErr.message
          ? rpcErr.message
          : `Electrum request failed (HTTP ${response.status})`;
      throw new ScrupleRpcError('RPC_ERROR', errMsg, response.status);
    }

    return parsed;
  }

  throw new ScrupleRpcError('RPC_ERROR', 'Electrum server rate limit exceeded. Try again shortly.', 429);
}

export async function callElectrumRpc<T = unknown>(
  config: ScrupleRpcConfig,
  method: string,
  params: unknown[] = [],
): Promise<T> {
  const parsed = await postElectrumPayload(config, {
    jsonrpc: '2.0',
    id: 1,
    method,
    params,
  });

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ScrupleRpcError('RPC_ERROR', `Malformed JSON-RPC response for ${method}`);
  }

  const envelope = parsed as JsonRpcResponseItem<T>;
  if (envelope.error) {
    const code = envelope.error.code;
    const message = envelope.error.message || `Electrum ${method} failed`;
    throw new ScrupleRpcError(code === -32005 ? 'OFFLINE' : 'RPC_ERROR', message);
  }

  return envelope.result as T;
}

export async function callElectrumBatch<T = unknown>(
  config: ScrupleRpcConfig,
  calls: readonly { method: string; params: unknown[] }[],
  maxBatchSize = ELECTRUM_MAX_BATCH_SIZE,
): Promise<T[]> {
  if (calls.length === 0) return [];
  const results: T[] = [];

  for (const chunk of chunkArray(calls, Math.max(1, maxBatchSize))) {
    const payload: JsonRpcRequestItem[] = chunk.map((call, idx) => ({
      jsonrpc: '2.0',
      id: idx + 1,
      method: call.method,
      params: call.params,
    }));

    const parsed = await postElectrumPayload(config, payload);

    // Server may return a single JSON-RPC error object for batch-level rejections.
    if (!Array.isArray(parsed)) {
      if (parsed && typeof parsed === 'object' && 'error' in parsed) {
        const err = (parsed as JsonRpcResponseItem).error;
        throw new ScrupleRpcError(
          err?.code === -32005 ? 'OFFLINE' : 'RPC_ERROR',
          err?.message || 'Electrum batch request failed',
        );
      }
      throw new ScrupleRpcError('RPC_ERROR', 'Malformed JSON-RPC batch response from Electrum server');
    }

    const byId = new Map<number, JsonRpcResponseItem<T>>();
    for (const item of parsed) {
      if (item && typeof item === 'object' && typeof (item as JsonRpcResponseItem).id === 'number') {
        const resp = item as JsonRpcResponseItem<T>;
        byId.set(resp.id as number, resp);
      }
    }

    for (const req of payload) {
      const resp = byId.get(req.id);
      if (!resp) {
        throw new ScrupleRpcError('RPC_ERROR', `Missing response for Electrum batch call ${req.method}`);
      }
      if (resp.error) {
        const code = resp.error.code;
        throw new ScrupleRpcError(
          code === -32005 ? 'OFFLINE' : 'RPC_ERROR',
          resp.error.message || `Electrum ${req.method} failed`,
        );
      }
      results.push(resp.result as T);
    }
  }

  return results;
}

async function fetchElectrumHealth(config: ScrupleRpcConfig): Promise<Record<string, unknown>> {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new ScrupleRpcError('OFFLINE', 'Fetch API is unavailable in this runtime.');
  }

  const base = stripTrailingSlashes(config.url);
  const fullUrl = `${base}/health`;
  const timeoutMs = config.timeoutMs ?? DEFAULT_ELECTRUM_TIMEOUT_MS;

  for (let attempt = 0; attempt <= MAX_RATE_LIMIT_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    let response: Response;
    try {
      response = await fetchFn(fullUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ScrupleRpcError(
          'TIMEOUT',
          `Electrum server timed out after ${Math.round(timeoutMs / 1000)}s (${base})`,
        );
      }
      throw new ScrupleRpcError(
        'OFFLINE',
        `Unable to reach Scruple Electrum server at ${base}. Check your internet connection or switch nodes in Settings.`,
      );
    }

    if (response.status === 429) {
      clearTimeout(timer);
      if (attempt < MAX_RATE_LIMIT_RETRIES) {
        await sleep(parseRetryAfterMs(response));
        continue;
      }
      throw new ScrupleRpcError(
        'RPC_ERROR',
        'Electrum server rate limit exceeded. Try again shortly.',
        429,
      );
    }

    if (response.status === 401 || response.status === 403) {
      clearTimeout(timer);
      throw new ScrupleRpcError(
        'UNAUTHORIZED',
        `Electrum server rejected request (HTTP ${response.status})`,
        response.status,
      );
    }

    let bodyText: string;
    try {
      bodyText = await response.text();
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ScrupleRpcError(
          'TIMEOUT',
          `Electrum server timed out after ${Math.round(timeoutMs / 1000)}s (${base})`,
        );
      }
      throw new ScrupleRpcError(
        'HTTP_ERROR',
        `Failed to read Electrum health response (HTTP ${response.status})`,
        response.status,
      );
    } finally {
      clearTimeout(timer);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      throw new ScrupleRpcError(
        'HTTP_ERROR',
        `Electrum server returned non-JSON health response (HTTP ${response.status})`,
        response.status,
      );
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ScrupleRpcError('HTTP_ERROR', 'Malformed Electrum /health payload', response.status);
    }

    const record = parsed as Record<string, unknown>;
    const status = typeof record.status === 'string' ? record.status : undefined;
    const isSyncing = status === 'syncing' || record.synced === false;
    const isDegraded = !response.ok || isSyncing || (status !== undefined && status !== 'ok');

    if (isDegraded) {
      if (
        isSyncing &&
        typeof record.height === 'number' &&
        typeof record.node_height === 'number'
      ) {
        throw new ScrupleRpcError(
          'OFFLINE',
          `Electrum server is still syncing (#${record.height.toLocaleString()} / #${record.node_height.toLocaleString()}).`,
          response.status,
        );
      }
      if (isSyncing) {
        throw new ScrupleRpcError('OFFLINE', 'Electrum server is still syncing.', response.status);
      }
      throw new ScrupleRpcError(
        'OFFLINE',
        `Electrum server is currently ${status ?? 'unavailable'} (HTTP ${response.status}).`,
        response.status,
      );
    }

    return record;
  }

  throw new ScrupleRpcError('RPC_ERROR', 'Electrum server rate limit exceeded. Try again shortly.', 429);
}

const DEFAULT_DUST_FLOOR_GRAINS = '5000';

/** Parse a positive grain amount, falling back when it is missing, malformed, or zero. */
function positiveGrainsOr(raw: unknown, fallback: string): string {
  try {
    const parsed = toGrainsString(raw, { strict: true });
    return BigInt(parsed) > 0n ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export interface ElectrumServerFeatures {
  genesisHash: string;
  network: ScrupleNetwork;
  coinbaseMaturity: number;
  blockRewardGrains: string;
  dustFloorGrains: string;
}

/**
 * Fetch chain parameters and tip status from a Scruple Electrum server
 * (`server.features` + `GET /health`). Pass `cachedFeatures` to skip redundant
 * `server.features` calls during periodic polling.
 */
export async function electrumGetInfo(
  config: ScrupleRpcConfig,
  options?: { cachedFeatures?: ElectrumServerFeatures },
): Promise<ScrupleChainInfo> {
  let health: Record<string, unknown>;
  let resolvedFeatures: ElectrumServerFeatures;

  if (options?.cachedFeatures) {
    health = await fetchElectrumHealth(config);
    resolvedFeatures = options.cachedFeatures;
  } else {
    const [rawFeatures, healthRecord] = await Promise.all([
      callElectrumRpc<Record<string, unknown>>(config, 'server.features', []),
      fetchElectrumHealth(config),
    ]);
    health = healthRecord;
    const features =
      rawFeatures && typeof rawFeatures === 'object' && !Array.isArray(rawFeatures)
        ? rawFeatures
        : {};
    resolvedFeatures = {
      genesisHash: typeof features.genesis_hash === 'string' ? features.genesis_hash : '',
      network: normalizeNetwork(features.network ?? health.network),
      coinbaseMaturity:
        typeof features.coinbase_maturity === 'number' ? features.coinbase_maturity : 24,
      blockRewardGrains: toGrainsString(features.block_reward),
      dustFloorGrains: positiveGrainsOr(features.dust_floor, DEFAULT_DUST_FLOOR_GRAINS),
    };
  }

  const height = typeof health.height === 'number' ? health.height : 0;
  const headerHeight = typeof health.node_height === 'number' ? health.node_height : height;

  return {
    height,
    headerHeight,
    tipHash: typeof health.tip_hash === 'string' ? health.tip_hash : '',
    genesisHash: resolvedFeatures.genesisHash,
    mempoolLen: typeof health.mempool_txs === 'number' ? health.mempool_txs : 0,
    mempoolBytes: 0,
    utxoCount: 0,
    connectedPeers: null,
    network:
      typeof health.network === 'string' && health.network
        ? normalizeNetwork(health.network)
        : resolvedFeatures.network,
    coinbaseMaturity: resolvedFeatures.coinbaseMaturity,
    blockRewardGrains: resolvedFeatures.blockRewardGrains,
    dustFloorGrains: resolvedFeatures.dustFloorGrains,
    txindex: true,
  };
}

export interface ElectrumAddressHistoryResult {
  addrHashHex: string;
  total: number;
  hasMore: boolean;
  hasActivity: boolean;
  entries: ScrupleRpcHistoryEntry[];
}

function parseElectrumHistoryPage(
  addrHashHex: string,
  raw: unknown,
  tipHeight: number | null,
): ElectrumAddressHistoryResult {
  const page = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawItems = Array.isArray(page.items) ? page.items : [];
  const entries: ScrupleRpcHistoryEntry[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const txid =
      typeof rec.tx_hash === 'string'
        ? rec.tx_hash.trim().toLowerCase()
        : Array.isArray(rec.tx_hash)
          ? normalizeHash32Hex(rec.tx_hash)
          : '';
    if (!txid) continue;

    const rawHeight = typeof rec.height === 'number' ? rec.height : -1;
    const blockHeight = rawHeight >= 0 ? rawHeight : null;
    const confirmations =
      blockHeight === null
        ? 0
        : tipHeight !== null && tipHeight >= blockHeight
          ? tipHeight - blockHeight + 1
          : 1;
    const coinbase = Boolean(rec.is_coinbase);
    const amountGrains = toGrainsString(rec.net_delta, {
      allowNegative: true,
      strict: true,
      fieldLabel: 'history net_delta',
    });
    const signedAmount = BigInt(amountGrains);
    const feeGrains = toGrainsString(rec.fee ?? 0);
    const timestamp = typeof rec.timestamp === 'number' ? rec.timestamp : null;

    entries.push({
      txid,
      direction: normalizeDirection(coinbase, signedAmount),
      amountGrains,
      feeGrains,
      blockHeight,
      timestamp,
      confirmations,
      coinbase,
    });
  }

  const total = typeof page.total === 'number' ? page.total : entries.length;
  const hasMore = Boolean(page.has_more);
  const hasActivity = total > 0 || entries.length > 0;

  return {
    addrHashHex: addrHashHex.toLowerCase(),
    total,
    hasMore,
    hasActivity,
    entries,
  };
}

/**
 * Fetch paginated transaction history (mempool + confirmed, newest-first) for a batch of
 * 64-char hex address hashes via JSON-RPC 2.0 batched `blockchain.address.get_history`.
 */
export async function electrumGetAddressesHistory(
  config: ScrupleRpcConfig,
  addrHashes: readonly string[],
  tipHeight: number | null,
  options?: {
    offset?: number;
    limit?: number;
    maxBatchSize?: number;
  },
): Promise<ElectrumAddressHistoryResult[]> {
  if (addrHashes.length === 0) return [];
  const offset = options?.offset ?? 0;
  const limit = options?.limit ?? 50;
  const normalized = addrHashes.map((h) => h.toLowerCase());

  const rawPages = await callElectrumBatch<Record<string, unknown>>(
    config,
    normalized.map((hash) => ({
      method: 'blockchain.address.get_history',
      params: [hash, offset, limit],
    })),
    options?.maxBatchSize ?? ELECTRUM_MAX_BATCH_SIZE,
  );

  return normalized.map((hash, idx) => parseElectrumHistoryPage(hash, rawPages[idx], tipHeight));
}

/**
 * Fetch spendable confirmed UTXOs for a batch of 64-char hex address hashes via
 * JSON-RPC 2.0 batched `blockchain.address.listunspent`.
 * Outpoints already spent in the mempool (`spent_in_mempool: true`) are excluded
 * so balances and coin selection reflect pending spends immediately.
 */
export async function electrumGetUtxos(
  config: ScrupleRpcConfig,
  addrHashes: readonly string[],
  options?: { maxBatchSize?: number },
): Promise<ScrupleRpcUtxo[]> {
  if (addrHashes.length === 0) return [];
  const normalized = addrHashes.map((h) => h.toLowerCase());

  const rawLists = await callElectrumBatch<unknown[]>(
    config,
    normalized.map((hash) => ({
      method: 'blockchain.address.listunspent',
      params: [hash],
    })),
    options?.maxBatchSize ?? ELECTRUM_MAX_BATCH_SIZE,
  );

  const seenOutpoints = new Set<string>();
  const results: ScrupleRpcUtxo[] = [];

  for (let i = 0; i < normalized.length; i += 1) {
    const addrHashHex = normalized[i]!;
    const rawList = rawLists[i];
    if (!Array.isArray(rawList)) continue;

    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      if (Boolean(entry.spent_in_mempool)) continue;
      if (!entry.tx_hash) continue;

      // Only confirmed outputs are spendable; never select mempool outputs even if a
      // server reports them as mature.
      if (typeof entry.height === 'number' && entry.height <= 0) continue;
      const height = requireNonNegativeInt(entry.height, 'UTXO height');
      const txIndex = requireNonNegativeInt(entry.tx_index, 'UTXO tx_index');
      const outIndex = requireNonNegativeInt(entry.out_index, 'UTXO out_index');
      const outpointKey =
        typeof entry.outpoint === 'string' && entry.outpoint
          ? entry.outpoint
          : `${height}:${txIndex}:${outIndex}`;
      if (seenOutpoints.has(outpointKey)) continue;
      seenOutpoints.add(outpointKey);

      results.push({
        outpointKey,
        height,
        txIndex,
        outIndex,
        txidHex: normalizeHash32Hex(entry.tx_hash),
        addrVersion: typeof entry.addr_version === 'number' ? entry.addr_version : 1,
        addrHashHex,
        amountGrains: toGrainsString(entry.value, {
          strict: true,
          fieldLabel: 'UTXO value',
        }),
        isCoinbase: Boolean(entry.is_coinbase),
        mature: Boolean(entry.mature),
      });
    }
  }

  return results;
}

/**
 * Broadcast a locally signed raw Scruple transaction hex via `blockchain.transaction.broadcast`.
 */
export async function electrumBroadcastTx(
  config: ScrupleRpcConfig,
  txHex: string,
  fastFluff = false,
): Promise<ScrupleRpcSubmitTxResult> {
  const raw = await callElectrumRpc<unknown>(
    config,
    'blockchain.transaction.broadcast',
    [txHex, fastFluff],
  );
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ScrupleRpcError('RPC_ERROR', 'Malformed broadcast response from Electrum server');
  }
  const rec = raw as Record<string, unknown>;
  const txid = typeof rec.txid === 'string' ? rec.txid.trim() : '';
  if (!txid) {
    throw new ScrupleRpcError('RPC_ERROR', 'Electrum broadcast response missing txid');
  }
  return {
    txid,
    feeGrains:
      rec.fee === null || rec.fee === undefined
        ? ''
        : toGrainsString(rec.fee, { strict: true, fieldLabel: 'broadcast fee' }),
    bytes: typeof rec.bytes === 'number' ? rec.bytes : 0,
    fastFluff: Boolean(rec.fast_fluff),
  };
}
