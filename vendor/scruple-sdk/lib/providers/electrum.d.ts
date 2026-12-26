import { C as ChainProvider } from '../chain-provider-DC6LXVNP.js';
import { N as NetworkId } from '../common-BiFH6-9l.js';
import { C as ChainTipInfo, S as SpendableUtxo, A as AddressHistoryEntry, D as DoubleSpendProofSummary } from '../onchain-CuQ4qsa8.js';

/**
 * Universal `scruple-electrum` JSON-RPC 2.0 client supporting both:
 * - Stateless HTTP (`POST /`) — works everywhere (`fetch`)
 * - Stateful WebSocket (`GET /ws`) — supports batching + push subscriptions
 *   (`blockchain.headers.subscribe`, `blockchain.address.subscribe`, `blockchain.dsproof.subscribe`)
 *
 * Hardened per audit findings M9, L1, L4:
 * - Streaming HTTP response byte-size cap & WebSocket inbound message size cap
 * - Schema-accurate `/health` parsing (`tip_hash`, timeout, status handling)
 * - Strict `features.network` validation (no undefined dereference or silent fallback)
 * - Public `subscribeDoubleSpendProofs()` subscription API
 * - Global history deduplication & pagination semantics + UTXO row validation
 */

declare const DEFAULT_MAX_ELECTRUM_RESPONSE_BYTES = 4194304;
declare const DEFAULT_MAX_ELECTRUM_WS_MESSAGE_BYTES = 2097152;
declare const DEFAULT_MAX_ELECTRUM_FEE_RATE = 10000n;
interface ElectrumClientOptions {
    /** Base HTTP(S) URL (e.g. `https://electrum.scruple.money`) or WebSocket URL (`wss://.../ws`). */
    url: string;
    /** Transport preference: `'auto'` (WS if `ws://`/`wss://`, else HTTP), `'http'`, or `'ws'`. */
    transport?: 'auto' | 'http' | 'ws';
    /** Optional expected network; mismatches fail `getChainInfo()` immediately. */
    expectedNetwork?: NetworkId;
    /** Request timeout in milliseconds (default: 15,000). */
    timeoutMs?: number;
    /** Max JSON-RPC batch size per request (default: 100, matching `scruple-electrum`). */
    maxBatchSize?: number;
    /** Max HTTP response size in bytes (default: 4 MiB). */
    maxResponseBytes?: number;
    /** Max inbound WebSocket frame size in bytes (default: 2 MiB). */
    maxWsMessageBytes?: number;
    /** Upper safety cap on estimated fee rate in grains/byte (default: 10,000). */
    maxFeeRatePerByte?: bigint;
    /** Keepalive ping interval for WebSocket connections in ms (default: 30,000). */
    pingIntervalMs?: number;
    /** Custom `fetch` implementation (defaults to `globalThis.fetch`). */
    fetch?: typeof globalThis.fetch;
    /** Optional WebSocket constructor override (e.g. `ws` package in older Node versions). */
    WebSocket?: WebSocketCtorLike;
    /** Optional extra HTTP headers (for HTTP transport). */
    headers?: Record<string, string>;
}
interface WebSocketLike {
    readonly readyState: number;
    send(data: string): void;
    close(code?: number, reason?: string): void;
    addEventListener(type: string, listener: (ev: {
        data?: unknown;
    }) => void): void;
    removeEventListener(type: string, listener: (ev: {
        data?: unknown;
    }) => void): void;
}
type WebSocketCtorLike = new (url: string) => WebSocketLike;
interface ElectrumServerFeatures {
    server_version: string;
    protocol_min: string;
    protocol_max: string;
    network: NetworkId;
    genesis_hash: string;
    hash_function: string;
    coinbase_maturity: number;
    block_reward: number;
    dust_floor: number;
    min_relay_fee_per_byte: number;
    max_tx_size: number;
    max_standard_tx_outputs: number;
    max_batch_size: number;
    max_subscriptions: number;
}
interface ElectrumHeaderSummary {
    height: number;
    hash: string;
    prev_hash: string;
    merkle_root: string;
    timestamp: number;
    target_bits: number;
    target_bits_hex: string;
    nonce: number;
    hex: string;
}
interface ElectrumAddressBalance {
    confirmed: bigint;
    confirmedMature: bigint;
    confirmedImmature: bigint;
    unconfirmed: bigint;
}
interface ElectrumMerkleProof {
    block_height: number;
    pos: number;
    tx_branch: string[];
    wt_root: string;
}
declare class ScrupleElectrumClient implements ChainProvider {
    readonly kind: "electrum";
    private readonly httpUrl;
    private readonly wsUrl;
    private readonly transportMode;
    private readonly expectedNetwork?;
    private readonly timeoutMs;
    private readonly maxBatchSize;
    private readonly maxResponseBytes;
    private readonly maxWsMessageBytes;
    private readonly maxFeeRatePerByte;
    private readonly pingIntervalMs;
    private readonly fetchImpl;
    private readonly wsCtorOverride?;
    private readonly extraHeaders;
    private nextId;
    private ws;
    private wsConnectPromise;
    private pingTimer;
    private pending;
    private addressListeners;
    private headerListeners;
    private dsproofListeners;
    constructor(options: ElectrumClientOptions);
    private resolveWebSocketCtor;
    private ensureWs;
    private startPingTimer;
    private stopPingTimer;
    private handleWsMessage;
    private handleNotification;
    /** Execute a single JSON-RPC 2.0 call. */
    call<T = unknown>(method: string, params?: unknown[]): Promise<T>;
    /** Execute a batched JSON-RPC 2.0 call (auto-chunked to `maxBatchSize`). */
    batch<T = unknown>(calls: Array<{
        method: string;
        params?: unknown[];
    }>): Promise<T[]>;
    private callWs;
    private callHttp;
    private batchHttp;
    private postHttpText;
    serverVersion(clientName?: string, protocolVersion?: string): Promise<[string, string]>;
    serverPing(): Promise<null>;
    serverFeatures(): Promise<ElectrumServerFeatures>;
    getBlockHeader(height: number): Promise<ElectrumHeaderSummary>;
    getBlockHeaders(startHeight: number, count: number): Promise<{
        count: number;
        max: number;
        hex: string;
        headers: ElectrumHeaderSummary[];
    }>;
    getAddressBalance(addressOrHash: string): Promise<ElectrumAddressBalance>;
    getTransactionMerkle(txHash: string): Promise<ElectrumMerkleProof>;
    getFeeHistogram(): Promise<Array<[number, number]>>;
    getChainInfo(): Promise<ChainTipInfo>;
    getUtxos(addrHashes: string[]): Promise<SpendableUtxo[]>;
    getSeenAddresses(addrHashes: string[]): Promise<string[]>;
    /**
     * Fetch paginated transaction history across multiple addresses with consistent global
     * deduplication, newest-first sorting, and global `offset`/`limit` slicing (L4).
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
    estimateFeeRate(targetBlocks?: number): Promise<bigint>;
    getDoubleSpendProofs(): Promise<DoubleSpendProofSummary[]>;
    /** Subscribe to live 0-conf double-spend fraud proofs over WebSocket (L4). */
    subscribeDoubleSpendProofs(onProof: (proof: DoubleSpendProofSummary) => void): Promise<() => Promise<void>>;
    subscribeAddress(addrHashHex: string, onChange: (statusHash: string | null) => void): Promise<() => Promise<void>>;
    subscribeHeaders(onHeader: (header: ElectrumHeaderSummary) => void): Promise<() => Promise<void>>;
    close(): Promise<void>;
}

export { DEFAULT_MAX_ELECTRUM_FEE_RATE, DEFAULT_MAX_ELECTRUM_RESPONSE_BYTES, DEFAULT_MAX_ELECTRUM_WS_MESSAGE_BYTES, type ElectrumAddressBalance, type ElectrumClientOptions, type ElectrumHeaderSummary, type ElectrumMerkleProof, type ElectrumServerFeatures, ScrupleElectrumClient };
