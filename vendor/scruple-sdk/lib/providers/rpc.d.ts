import { C as ChainProvider } from '../chain-provider-DC6LXVNP.js';
import { N as NetworkId } from '../common-BiFH6-9l.js';
import { C as ChainTipInfo, S as SpendableUtxo, A as AddressHistoryEntry, D as DoubleSpendProofSummary } from '../onchain-CuQ4qsa8.js';

/**
 * `scrupled` Full Node HTTP/1.1 JSON-RPC client.
 *
 * Strictly enforces `scrupled` protocol & security invariants:
 * - Custom envelope: `{"method": "...", "params": {...}}` -> `{"ok": bool, "result": ..., "error": ...}`
 * - Fixed `Content-Length` (never chunked transfer encoding)
 * - Authentication via `X-Scruple-Cookie` and HTTP Basic `__cookie__:<token>`
 * - Request AND response body size cap (`MAX_RPC_BODY_BYTES = 2,065,536` B) (L1)
 * - Automatic 1,000-address batching for `utxos`, `seen_addresses`, AND `address_history` (M9)
 * - Schema-accurate parsing of `scrupled` `ChainInfo` (`mempool_len`, `tip_hash`) and `dsproofs`
 *   string outpoints `"height:tx_index:out_index"` (M9)
 * - Strict network validation (never silently defaults unknown networks to mainnet) (L2)
 */

declare const MAX_RPC_BODY_BYTES = 2065536;
declare const MAX_RPC_ADDR_BATCH = 1000;
declare const DEFAULT_MAX_FEE_RATE_PER_BYTE = 10000n;
interface ScrupleRpcClientOptions {
    /** Node RPC URL (e.g. `http://127.0.0.1:18332`). */
    url: string;
    /** RPC cookie token from `<data_dir>/.cookie` or `--rpc-token`. */
    cookieToken: string;
    /** Optional expected network; mismatches throw immediately on `getChainInfo()`. */
    expectedNetwork?: NetworkId;
    /** Request timeout in ms (default: 20,000). */
    timeoutMs?: number;
    /** Maximum accepted response body size in bytes (default: `MAX_RPC_BODY_BYTES`). */
    maxResponseBytes?: number;
    /** Maximum fee rate returned by `estimateFeeRate()` in grains/byte (default: 10,000). */
    maxFeeRatePerByte?: bigint;
    /** Custom `fetch` implementation (defaults to `globalThis.fetch`). */
    fetch?: typeof globalThis.fetch;
}
declare class ScrupleRpcClient implements ChainProvider {
    readonly kind: "rpc";
    private readonly url;
    private readonly cookieToken;
    private readonly expectedNetwork?;
    private readonly timeoutMs;
    private readonly maxResponseBytes;
    private readonly maxFeeRatePerByte;
    private readonly fetchImpl;
    constructor(options: ScrupleRpcClientOptions);
    /** Execute any of `scrupled`'s JSON-RPC methods with fixed Content-Length and cookie auth. */
    call<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
    getInfo(): Promise<Record<string, unknown>>;
    waitTip(knownHeight: number, timeoutSecs?: number): Promise<Record<string, unknown>>;
    getMempool(): Promise<unknown>;
    getBlock(hashOrHeight: string | number): Promise<unknown>;
    getHeaders(startHeight: number, count?: number): Promise<unknown>;
    getPeers(): Promise<unknown>;
    addPeer(addr: string): Promise<unknown>;
    getBanList(): Promise<unknown>;
    mine(address: string, blocks?: number): Promise<unknown>;
    getChainInfo(): Promise<ChainTipInfo>;
    getUtxos(addrHashes: string[]): Promise<SpendableUtxo[]>;
    getSeenAddresses(addrHashes: string[]): Promise<string[]>;
    /**
     * Fetch address history across arbitrarily many addresses (auto-batched in 1,000-address chunks,
     * deduplicated by `txid`, sorted newest-first, and globally sliced by `offset`/`limit`) (M9).
     */
    getAddressHistory(addrHashes: string[], options?: {
        limit?: number;
        offset?: number;
    }): Promise<AddressHistoryEntry[]>;
    getRawTransaction(txid: string): Promise<string | null>;
    broadcastTransaction(txHex: string, options?: {
        fastFluff?: boolean;
    }): Promise<string>;
    bumpTransaction(bumpHex: string): Promise<string>;
    /**
     * Estimate fee rate in grains/byte. Inspects live mempool fee rates if available and clamps
     * to `[minRelayFeePerByte, maxFeeRatePerByte]`.
     */
    estimateFeeRate(): Promise<bigint>;
    getDoubleSpendProofs(): Promise<DoubleSpendProofSummary[]>;
}

export { DEFAULT_MAX_FEE_RATE_PER_BYTE, MAX_RPC_ADDR_BATCH, MAX_RPC_BODY_BYTES, ScrupleRpcClient, type ScrupleRpcClientOptions };
