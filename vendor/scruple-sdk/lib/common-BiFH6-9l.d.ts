/**
 * Common Scruple (XSL / ℈) network parameters, lossless `bigint` grain currency utilities,
 * and shared helper primitives.
 */
type NetworkId = 'mainnet' | 'testnet' | 'devnet';
/** 1 XSL (1 ℈) = 100,000,000 grains (8 decimal places). */
declare const GRAINS_PER_XSL = 100000000n;
/** Standard dust floor for L1 outputs and eCash mint/melt minimums (5,000 grains = 0.00005 XSL). */
declare const DUST_FLOOR_GRAINS = 5000n;
/** Minimum relay fee rate in grains per serialized transaction byte (1:1 byte weight). */
declare const MIN_RELAY_FEE_PER_BYTE = 1n;
/** Consensus maximum transaction size in bytes. */
declare const MAX_TX_SIZE = 100000;
/** Consensus maximum inputs or outputs per transaction. */
declare const MAX_TX_IO = 1024;
/** Mempool standard maximum outputs per transaction. */
declare const MAX_STANDARD_TX_OUTPUTS = 64;
/** Maximum M-of-N multisig keys. */
declare const MAX_MULTISIG_KEYS = 15;
/** Single-sig address version (SQIsign Round-3 Level 1). */
declare const ADDR_VERSION_SQISIGN_L1 = 1;
/** Multisig address version (native M-of-N SQIsign Round-3 Level 1). */
declare const ADDR_VERSION_MULTISIG_SQISIGN_L1 = 2;
/** Default HD gap limit for receive and change chains. */
declare const DEFAULT_GAP_LIMIT = 20;
/** SQIsign Round-3 Level 1 public key size in bytes. */
declare const SQISIGN_PK_LEN = 83;
/** SQIsign Round-3 Level 1 compressed signature size in bytes. */
declare const SQISIGN_SIG_LEN = 176;
/** Currency symbol for Scruple. */
declare const SCRUPLE_SYMBOL = "\u2108";
declare const SCRUPLE_TICKER = "XSL";
interface NetworkConfig {
    readonly id: NetworkId;
    readonly hrp: 'xsl' | 'txsl' | 'dxsl';
    readonly rpcPort: number;
    readonly p2pPort: number;
    readonly coinbaseMaturity: number;
    readonly defaultMintUrl?: string;
}
declare const NETWORK_CONFIGS: Record<NetworkId, NetworkConfig>;
declare function getNetworkConfig(network: NetworkId): NetworkConfig;
/**
 * Format an exact `bigint` amount in grains as a human-readable XSL decimal string.
 * Examples:
 * - `formatXsl(100_000_000n)` -> `"1"`
 * - `formatXsl(150_000_000n, { fixedDecimals: 8 })` -> `"1.50000000"`
 * - `formatXsl(5_000n, { symbol: true })` -> `"0.00005 XSL"`
 */
declare function formatXsl(grains: bigint, options?: {
    fixedDecimals?: number;
    symbol?: boolean;
    unicodeSymbol?: boolean;
}): string;
/**
 * Parse a decimal XSL string (e.g. `"1.25"`, `"0.00005"`, `"℈10.5"`, `"2 XSL"`) into exact `bigint` grains.
 * Rejects more than 8 decimal places or invalid syntax to prevent silent precision loss.
 */
declare function parseXsl(input: string): bigint;
/** Convert a `bigint | number | string` into `bigint` safely. */
declare function toBigInt(value: bigint | number | string, label?: string): bigint;
/** Generate cryptographically secure random bytes across browser and Node.js. */
declare function randomBytes(length: number): Uint8Array;
declare function bytesToHex(bytes: Uint8Array): string;
declare function hexToBytes(hex: string): Uint8Array;
declare function randomHex(byteLength: number): string;
/** Simple async mutex to serialize mutating wallet operations cleanly. */
declare class AsyncMutex {
    private tail;
    run<T>(fn: () => Promise<T>): Promise<T>;
}
/** Minimal typed event emitter with zero external dependencies (universal browser + Node). */
declare class TypedEventEmitter<Events extends Record<string, unknown>> {
    private listeners;
    on<K extends keyof Events>(event: K, listener: (payload: Events[K]) => void): () => void;
    off<K extends keyof Events>(event: K, listener: (payload: Events[K]) => void): void;
    protected emit<K extends keyof Events>(event: K, payload: Events[K]): void;
}

export { ADDR_VERSION_MULTISIG_SQISIGN_L1 as A, DEFAULT_GAP_LIMIT as D, GRAINS_PER_XSL as G, MAX_MULTISIG_KEYS as M, type NetworkId as N, SCRUPLE_SYMBOL as S, TypedEventEmitter as T, ADDR_VERSION_SQISIGN_L1 as a, AsyncMutex as b, DUST_FLOOR_GRAINS as c, MAX_STANDARD_TX_OUTPUTS as d, MAX_TX_IO as e, MAX_TX_SIZE as f, MIN_RELAY_FEE_PER_BYTE as g, NETWORK_CONFIGS as h, type NetworkConfig as i, SCRUPLE_TICKER as j, SQISIGN_PK_LEN as k, SQISIGN_SIG_LEN as l, bytesToHex as m, formatXsl as n, getNetworkConfig as o, hexToBytes as p, parseXsl as q, randomBytes as r, randomHex as s, toBigInt as t };
