import type { ScrupleNetwork } from '../keystore/migrations';

export const MAX_ADDR_HASH_FILTER = 1_000;
const DEFAULT_RPC_TIMEOUT_MS = 12_000;

export type ScrupleRpcErrorCode =
  | 'UNAUTHORIZED'
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'HTTP_ERROR'
  | 'RPC_ERROR'
  | 'NETWORK_MISMATCH';

export class ScrupleRpcError extends Error {
  readonly code: ScrupleRpcErrorCode;
  readonly status?: number;

  constructor(code: ScrupleRpcErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'ScrupleRpcError';
    this.code = code;
    this.status = status;
  }
}

export interface ScrupleRpcConfig {
  url: string;
  token?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

interface RawRpcEnvelope<T = unknown> {
  ok: boolean;
  result?: T;
  error?: string;
}

export interface ScrupleChainInfo {
  height: number;
  headerHeight: number;
  tipHash: string;
  genesisHash: string;
  mempoolLen: number;
  mempoolBytes: number;
  utxoCount: number;
  connectedPeers: number | null;
  network: ScrupleNetwork;
  coinbaseMaturity: number;
  blockRewardGrains: string;
  dustFloorGrains: string;
  txindex: boolean;
}

export interface ScrupleRpcUtxo {
  outpointKey: string;
  height: number;
  txIndex: number;
  outIndex: number;
  txidHex: string;
  addrVersion: number;
  addrHashHex: string;
  amountGrains: string;
  isCoinbase: boolean;
  mature: boolean;
}

export interface ScrupleRpcHistoryEntry {
  txid: string;
  direction: 'received' | 'sent' | 'self';
  amountGrains: string;
  feeGrains: string;
  blockHeight: number | null;
  timestamp: number | null;
  confirmations: number;
  coinbase: boolean;
}

export interface ScrupleRpcSubmitTxResult {
  txid: string;
  feeGrains: string;
  bytes: number;
  fastFluff: boolean;
}

export interface ScrupleRpcMempoolSummary {
  count: number;
  bytes: number;
  medianFeeRate: number;
}

/**
 * Normalize a Scruple `Hash32` serialized either as a 64-char hex string or a
 * 32-element byte array (`[u8; 32]`) into lowercase 64-char hex.
 */
export function normalizeHash32Hex(raw: unknown): string {
  if (typeof raw === 'string') {
    const clean = raw.trim().toLowerCase();
    if (/^[0-9a-f]{64}$/.test(clean)) {
      return clean;
    }
    throw new ScrupleRpcError('RPC_ERROR', `Invalid 32-byte hash string from node: ${raw}`);
  }
  if (Array.isArray(raw) && raw.length === 32) {
    let hex = '';
    for (const byte of raw) {
      if (typeof byte !== 'number' || !Number.isInteger(byte) || byte < 0 || byte > 255) {
        throw new ScrupleRpcError('RPC_ERROR', 'Invalid byte entry in Hash32 array from node');
      }
      hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
  }
  throw new ScrupleRpcError('RPC_ERROR', 'Malformed Hash32 value in RPC response');
}

function toGrainsString(raw: unknown, allowNegative = false): string {
  if (typeof raw === 'bigint') {
    if (!allowNegative && raw < 0n) {
      throw new ScrupleRpcError('RPC_ERROR', `Negative grain amount: ${raw.toString()}`);
    }
    return raw.toString();
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const rounded = Math.trunc(raw);
    if (!allowNegative && rounded < 0) {
      throw new ScrupleRpcError('RPC_ERROR', `Negative grain amount: ${rounded}`);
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
  return '0';
}

function normalizeNodeNetwork(raw: unknown): ScrupleNetwork {
  if (raw === 'testnet') return 'testnet';
  if (raw === 'devnet' || raw === 'regtest') return 'devnet';
  return 'mainnet';
}

function normalizeDirection(raw: unknown, coinbase: boolean, signedAmount: bigint): ScrupleRpcHistoryEntry['direction'] {
  // Coinbase outputs are shown as ordinary receipts. Any other label from the node
  // falls through to the sign of the amount.
  if (coinbase) return 'received';
  if (raw === 'received' || raw === 'sent' || raw === 'self') {
    return raw;
  }
  if (signedAmount > 0n) return 'received';
  if (signedAmount < 0n) return 'sent';
  return 'self';
}

export async function callScrupleRpc<T = unknown>(
  config: ScrupleRpcConfig,
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new ScrupleRpcError('OFFLINE', 'Fetch API is unavailable in this runtime.');
  }

  const controller = new AbortController();
  const timeoutMs = config.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const trimmedToken = config.token?.trim();
  if (trimmedToken) {
    headers['X-Scruple-Cookie'] = trimmedToken;
  }

  let response: Response;
  try {
    response = await fetchFn(config.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ method, params }),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ScrupleRpcError('TIMEOUT', `Node timed out after ${Math.round(timeoutMs / 1000)}s (${config.url})`);
    }
    throw new ScrupleRpcError(
      'OFFLINE',
      `Unable to reach Scruple node at ${config.url}. Check that your node is running and reachable.`,
    );
  }

  if (response.status === 401 || response.status === 403) {
    clearTimeout(timer);
    throw new ScrupleRpcError(
      'UNAUTHORIZED',
      'RPC authentication required. Paste or load your Scruple node .cookie token in Settings.',
      response.status,
    );
  }

  let bodyText: string;
  try {
    bodyText = await response.text();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ScrupleRpcError('TIMEOUT', `Node timed out after ${Math.round(timeoutMs / 1000)}s (${config.url})`);
    }
    throw new ScrupleRpcError('HTTP_ERROR', `Failed to read RPC response (HTTP ${response.status})`, response.status);
  } finally {
    clearTimeout(timer);
  }

  let envelope: RawRpcEnvelope<T>;
  try {
    envelope = JSON.parse(bodyText) as RawRpcEnvelope<T>;
  } catch {
    throw new ScrupleRpcError(
      'HTTP_ERROR',
      `Node returned non-JSON response (HTTP ${response.status})`,
      response.status,
    );
  }

  if (!response.ok || !envelope.ok) {
    const errMsg = envelope.error ?? `RPC ${method} failed (HTTP ${response.status})`;
    if (/unauthorized|cookie/i.test(errMsg)) {
      throw new ScrupleRpcError(
        'UNAUTHORIZED',
        'RPC authentication failed. Check your Scruple node .cookie or static RPC token in Settings.',
        response.status,
      );
    }
    throw new ScrupleRpcError('RPC_ERROR', errMsg, response.status);
  }

  return envelope.result as T;
}

export async function rpcGetInfo(config: ScrupleRpcConfig): Promise<ScrupleChainInfo> {
  const raw = await callScrupleRpc<Record<string, unknown>>(config, 'info', {});
  return {
    height: typeof raw.height === 'number' ? raw.height : 0,
    headerHeight: typeof raw.header_height === 'number' ? raw.header_height : 0,
    tipHash: typeof raw.tip_hash === 'string' ? raw.tip_hash : '',
    genesisHash: typeof raw.genesis_hash === 'string' ? raw.genesis_hash : '',
    mempoolLen: typeof raw.mempool_len === 'number' ? raw.mempool_len : 0,
    mempoolBytes: typeof raw.mempool_bytes === 'number' ? raw.mempool_bytes : 0,
    utxoCount: typeof raw.utxo_count === 'number' ? raw.utxo_count : 0,
    connectedPeers: typeof raw.connected_peers === 'number' ? raw.connected_peers : 0,
    network: normalizeNodeNetwork(raw.network),
    coinbaseMaturity: typeof raw.coinbase_maturity === 'number' ? raw.coinbase_maturity : 100,
    blockRewardGrains: toGrainsString(raw.block_reward),
    dustFloorGrains: toGrainsString(raw.dust_floor || 5_000),
    txindex: Boolean(raw.txindex),
  };
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export async function rpcSeenAddresses(
  config: ScrupleRpcConfig,
  addrHashes: readonly string[],
): Promise<Set<string>> {
  const seen = new Set<string>();
  if (addrHashes.length === 0) return seen;

  for (const batch of chunkArray(addrHashes, MAX_ADDR_HASH_FILTER)) {
    const res = await callScrupleRpc<unknown[]>(config, 'seen_addresses', {
      addr_hashes: batch,
    });
    if (Array.isArray(res)) {
      for (const item of res) {
        seen.add(normalizeHash32Hex(item));
      }
    }
  }
  return seen;
}

export async function rpcGetUtxos(
  config: ScrupleRpcConfig,
  addrHashes: readonly string[],
): Promise<ScrupleRpcUtxo[]> {
  if (addrHashes.length === 0) return [];
  const results: ScrupleRpcUtxo[] = [];

  for (const batch of chunkArray(addrHashes, MAX_ADDR_HASH_FILTER)) {
    const rawList = await callScrupleRpc<unknown[]>(config, 'utxos', {
      addr_hashes: batch,
    });
    if (!Array.isArray(rawList)) continue;
    for (const item of rawList) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const outpoint = (entry.outpoint ?? {}) as Record<string, unknown>;
      const utxo = (entry.utxo ?? {}) as Record<string, unknown>;
      const output = (utxo.output ?? {}) as Record<string, unknown>;

      const height = typeof outpoint.height === 'number' ? outpoint.height : 0;
      const txIndex = typeof outpoint.tx_index === 'number' ? outpoint.tx_index : 0;
      const outIndex = typeof outpoint.out_index === 'number' ? outpoint.out_index : 0;

      results.push({
        outpointKey: `${height}:${txIndex}:${outIndex}`,
        height,
        txIndex,
        outIndex,
        txidHex: normalizeHash32Hex(utxo.txid),
        addrVersion: typeof output.addr_version === 'number' ? output.addr_version : 1,
        addrHashHex: normalizeHash32Hex(output.addr_hash),
        amountGrains: toGrainsString(output.amount),
        isCoinbase: Boolean(utxo.is_coinbase),
        mature: Boolean(entry.mature),
      });
    }
  }

  return results;
}

export async function rpcGetAddressHistory(
  config: ScrupleRpcConfig,
  addrHashes: readonly string[],
  options?: {
    includeMempool?: boolean;
    limit?: number;
    offset?: number;
  },
): Promise<ScrupleRpcHistoryEntry[]> {
  if (addrHashes.length === 0) return [];
  // Scruple caps addr_hashes at MAX_ADDR_HASH_FILTER per call; slice to first 1,000 if ever exceeded.
  const limitedHashes = addrHashes.slice(0, MAX_ADDR_HASH_FILTER);
  const rawList = await callScrupleRpc<unknown[]>(config, 'address_history', {
    addr_hashes: limitedHashes,
    include_mempool: options?.includeMempool ?? true,
    limit: options?.limit ?? 50,
    offset: options?.offset ?? 0,
  });

  if (!Array.isArray(rawList)) return [];
  const entries: ScrupleRpcHistoryEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const coinbase = Boolean(rec.coinbase);
    const amountGrains = toGrainsString(rec.amount, true);
    const signedAmount = BigInt(amountGrains);
    entries.push({
      txid: typeof rec.txid === 'string' ? rec.txid : '',
      direction: normalizeDirection(rec.direction, coinbase, signedAmount),
      amountGrains,
      feeGrains: toGrainsString(rec.fee),
      blockHeight: typeof rec.block_height === 'number' ? rec.block_height : null,
      timestamp: typeof rec.timestamp === 'number' ? rec.timestamp : null,
      confirmations: typeof rec.confirmations === 'number' ? rec.confirmations : 0,
      coinbase,
    });
  }
  return entries;
}

export async function rpcGetMempool(config: ScrupleRpcConfig): Promise<ScrupleRpcMempoolSummary> {
  const raw = await callScrupleRpc<Record<string, unknown>>(config, 'mempool', {});
  const txs = Array.isArray(raw.txs) ? raw.txs : [];
  const rates: number[] = [];
  for (const item of txs) {
    if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).fee_per_byte === 'number') {
      const r = (item as Record<string, unknown>).fee_per_byte as number;
      if (Number.isFinite(r) && r > 0) rates.push(r);
    }
  }
  rates.sort((a, b) => a - b);
  const medianFeeRate =
    rates.length > 0 ? Math.max(1, Math.ceil(rates[Math.floor(rates.length / 2)]!)) : 1;

  return {
    count: typeof raw.count === 'number' ? raw.count : txs.length,
    bytes: typeof raw.bytes === 'number' ? raw.bytes : 0,
    medianFeeRate,
  };
}

export async function rpcSubmitTx(
  config: ScrupleRpcConfig,
  txHex: string,
  fastFluff = false,
): Promise<ScrupleRpcSubmitTxResult> {
  const raw = await callScrupleRpc<Record<string, unknown>>(config, 'submit_tx', {
    tx_hex: txHex,
    fast_fluff: fastFluff,
  });
  return {
    txid: typeof raw.txid === 'string' ? raw.txid : '',
    feeGrains: toGrainsString(raw.fee),
    bytes: typeof raw.bytes === 'number' ? raw.bytes : 0,
    fastFluff: Boolean(raw.fast_fluff),
  };
}
