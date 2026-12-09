import type { ScrupleNetwork } from '../keystore/migrations';
import {
  normalizeHash32Hex,
  ScrupleRpcError,
  type ScrupleChainInfo,
  type ScrupleRpcConfig,
  type ScrupleRpcHistoryEntry,
  type ScrupleRpcUtxo,
} from './scruple-rpc';

const DEFAULT_EXPLORER_TIMEOUT_MS = 12_000;

function stripTrailingSlashes(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function normalizeNetwork(raw: unknown): ScrupleNetwork {
  if (raw === 'testnet') return 'testnet';
  if (raw === 'devnet' || raw === 'regtest') return 'devnet';
  return 'mainnet';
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

function normalizeDirection(
  raw: unknown,
  coinbase: boolean,
  signedAmount: bigint,
): ScrupleRpcHistoryEntry['direction'] {
  if (coinbase) return 'mined';
  if (raw === 'received' || raw === 'sent' || raw === 'mined' || raw === 'self') {
    return raw;
  }
  if (signedAmount > 0n) return 'received';
  if (signedAmount < 0n) return 'sent';
  return 'self';
}

async function fetchExplorerJson<T>(config: ScrupleRpcConfig, path: string): Promise<T> {
  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new ScrupleRpcError('OFFLINE', 'Fetch API is unavailable in this runtime.');
  }

  const base = stripTrailingSlashes(config.url);
  const fullUrl = `${base}${path}`;
  const controller = new AbortController();
  const timeoutMs = config.timeoutMs ?? DEFAULT_EXPLORER_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchFn(fullUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ScrupleRpcError(
        'TIMEOUT',
        `Explorer timed out after ${Math.round(timeoutMs / 1000)}s (${base})`,
      );
    }
    throw new ScrupleRpcError(
      'OFFLINE',
      `Unable to reach Scruple Explorer at ${base}. Check your internet connection or connect your own local Scruple node in Settings.`,
    );
  } finally {
    clearTimeout(timer);
  }

  let bodyText: string;
  try {
    bodyText = await response.text();
  } catch {
    throw new ScrupleRpcError(
      'HTTP_ERROR',
      `Failed to read Explorer response (HTTP ${response.status})`,
      response.status,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    throw new ScrupleRpcError(
      'HTTP_ERROR',
      `Explorer returned non-JSON response (HTTP ${response.status})`,
      response.status,
    );
  }

  if (!response.ok) {
    const errMsg =
      parsed && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>).error === 'string'
        ? String((parsed as Record<string, unknown>).error)
        : `Explorer request failed (HTTP ${response.status})`;
    throw new ScrupleRpcError('RPC_ERROR', errMsg, response.status);
  }

  return parsed as T;
}

/**
 * Fetch chain status from a Scruple Block Explorer (`GET /api/info`).
 */
export async function explorerGetInfo(config: ScrupleRpcConfig): Promise<ScrupleChainInfo> {
  const raw = await fetchExplorerJson<Record<string, unknown>>(config, '/api/info');
  return {
    height: typeof raw.height === 'number' ? raw.height : 0,
    headerHeight: typeof raw.header_height === 'number' ? raw.header_height : 0,
    tipHash: typeof raw.tip_hash === 'string' ? raw.tip_hash : '',
    genesisHash: typeof raw.genesis_hash === 'string' ? raw.genesis_hash : '',
    mempoolLen: typeof raw.mempool_len === 'number' ? raw.mempool_len : 0,
    mempoolBytes: typeof raw.mempool_bytes === 'number' ? raw.mempool_bytes : 0,
    utxoCount: typeof raw.utxo_count === 'number' ? raw.utxo_count : 0,
    connectedPeers: typeof raw.connected_peers === 'number' ? raw.connected_peers : 0,
    network: normalizeNetwork(raw.network),
    coinbaseMaturity: typeof raw.coinbase_maturity === 'number' ? raw.coinbase_maturity : 24,
    blockRewardGrains: toGrainsString(raw.block_reward),
    dustFloorGrains: toGrainsString(raw.dust_floor || 5_000),
    txindex: Boolean(raw.txindex),
  };
}

export interface ExplorerAddressDetail {
  utxos: ScrupleRpcUtxo[];
  history: ScrupleRpcHistoryEntry[];
  hasActivity: boolean;
}

/**
 * Fetch read-only UTXOs and normalized transaction history for a single Scruple
 * address via `GET /api/address/<address>`.
 */
export async function explorerGetAddressDetail(
  config: ScrupleRpcConfig,
  address: string,
): Promise<ExplorerAddressDetail> {
  const raw = await fetchExplorerJson<Record<string, unknown>>(
    config,
    `/api/address/${encodeURIComponent(address)}`,
  );

  const utxos: ScrupleRpcUtxo[] = [];
  if (Array.isArray(raw.utxos)) {
    for (const item of raw.utxos) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const outpoint = (entry.outpoint ?? {}) as Record<string, unknown>;
      const height = typeof outpoint.height === 'number' ? outpoint.height : 0;
      const txIndex = typeof outpoint.tx_index === 'number' ? outpoint.tx_index : 0;
      const outIndex = typeof outpoint.out_index === 'number' ? outpoint.out_index : 0;
      if (!entry.txid || !entry.addr_hash) continue;

      utxos.push({
        outpointKey: `${height}:${txIndex}:${outIndex}`,
        height,
        txIndex,
        outIndex,
        txidHex: normalizeHash32Hex(entry.txid),
        addrVersion: typeof entry.addr_version === 'number' ? entry.addr_version : 1,
        addrHashHex: normalizeHash32Hex(entry.addr_hash),
        amountGrains: toGrainsString(entry.amount),
        isCoinbase: Boolean(entry.coinbase ?? entry.is_coinbase),
        mature: Boolean(entry.mature),
      });
    }
  }

  const history: ScrupleRpcHistoryEntry[] = [];
  if (Array.isArray(raw.history)) {
    for (const item of raw.history) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as Record<string, unknown>;
      const coinbase = Boolean(entry.coinbase);
      const amountStr = toGrainsString(entry.amount, true);
      const amountBig = BigInt(amountStr);
      const feeStr = toGrainsString(entry.fee);
      const blockHeight = typeof entry.block_height === 'number' ? entry.block_height : null;
      const timestamp = typeof entry.timestamp === 'number' ? entry.timestamp : null;
      const confirmations =
        typeof entry.confirmations === 'number'
          ? entry.confirmations
          : blockHeight === null
            ? 0
            : 1;
      const txid =
        typeof entry.txid === 'string'
          ? entry.txid.toLowerCase()
          : Array.isArray(entry.txid)
            ? normalizeHash32Hex(entry.txid)
            : '';
      if (!txid) continue;

      history.push({
        txid,
        direction: normalizeDirection(entry.direction, coinbase, amountBig),
        amountGrains: amountStr,
        feeGrains: feeStr,
        blockHeight,
        timestamp,
        confirmations,
        coinbase,
      });
    }
  }

  const txCount = typeof raw.txCount === 'number' ? raw.txCount : history.length;
  const hasActivity = utxos.length > 0 || history.length > 0 || txCount > 0;

  return { utxos, history, hasActivity };
}
