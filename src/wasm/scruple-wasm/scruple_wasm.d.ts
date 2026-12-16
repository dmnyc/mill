/* tslint:disable */
/* eslint-disable */

/**
 * Build, canonically sort, and SQIsign-sign a Scruple v1 UTXO transaction.
 */
export function build_and_sign_tx(request_json: string): string;

/**
 * Decode a serialized Scruple transaction hex string and return structural summary + hashes.
 */
export function decode_tx(raw_tx_hex: string): string;

/**
 * Deterministically derive public key and Bech32m address at `scruple-hd-v1` index.
 * Immediately zeroizes the temporary SQIsign secret key.
 */
export function derive_address_info(master_seed_hex: string, index: number, network: string): string;

/**
 * Format an existing 32-byte address hash as a network-scoped Bech32m address.
 */
export function format_bech32m_address(network: string, version: number, addr_hash_hex: string): string;

/**
 * Generate a fresh 24-word English BIP-39 mnemonic phrase.
 */
export function generate_mnemonic(): string;

/**
 * Derive the 64-byte BIP-39 master seed (128 hex chars) from a 24-word mnemonic.
 */
export function mnemonic_to_seed_hex(phrase: string): string;

/**
 * Sign an arbitrary hex-encoded message using domain-separated BLAKE3 (`scruple-signed-message-v1`).
 *
 * The SQIsign signature is computed over `blake3("scruple-signed-message-v1" || msg)` so a
 * user-approved message signature can never be replayed as a 32-byte transaction `sighash`.
 * Page-supplied bytes are never signed directly; there is no raw-message signing export.
 */
export function sign_signed_message(master_seed_hex: string, index: number, msg_hex: string): string;

/**
 * Validate a Scruple Bech32m (`xsl1...`, `txsl1...`, `dxsl1...`) or legacy hex address.
 */
export function validate_address(address: string, expected_network?: string | null): string;

/**
 * Validate a 24-word English BIP-39 mnemonic phrase.
 */
export function validate_mnemonic(phrase: string): boolean;

/**
 * Verify a domain-separated `scruple-signed-message-v1` signature against an 83-byte pubkey
 * and the raw hex-encoded message bytes.
 */
export function verify_signed_message(pubkey_hex: string, msg_hex: string, sig_hex: string): boolean;

export function wasm_version(): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly build_and_sign_tx: (a: number, b: number) => [number, number, number, number];
    readonly decode_tx: (a: number, b: number) => [number, number, number, number];
    readonly derive_address_info: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly format_bech32m_address: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly generate_mnemonic: () => [number, number, number, number];
    readonly mnemonic_to_seed_hex: (a: number, b: number) => [number, number, number, number];
    readonly sign_signed_message: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly validate_address: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly validate_mnemonic: (a: number, b: number) => number;
    readonly verify_signed_message: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly wasm_version: () => [number, number];
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
