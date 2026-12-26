import { N as NetworkId } from '../common-BiFH6-9l.js';
import { f as OutPoint, T as TxOutput, j as SignedRbfBumpResult, b as SignedTransactionResult, c as DecodedTransaction, e as DerivedHdKey, P as ParsedAddress } from '../onchain-CuQ4qsa8.js';
import { w as RecoveryHintEnvelope, F as FederationInfo, D as DecodedToken, k as LockDescriptor, l as MeltRequest, A as SwapRequest, r as MintOutputSpec, p as MerkleSubtreeResponse, o as MerkleRootResponse, M as MintQuote, u as MintResponse, B as SwapResponse } from '../ecash-tSrU8jOJ.js';

/* tslint:disable */
/* eslint-disable */

declare function address_hash_from_pubkey_hex(pubkey_hex: string): string;

declare function blake3_domain_hash_hex(domain: string, data_hex: string): string;

declare function blake3_hash_hex(data_hex: string): string;

declare function build_and_sign_rbf_bump(request_json: string): string;

declare function build_and_sign_tx(request_json: string): string;

declare function decode_tx(tx_hex: string): string;

declare function decode_tx_bump(bump_hex: string): string;

declare function decrypt_encrypted_wallet_envelope_js(envelope_json: string, passphrase: string, expected_storage_context?: string | null): string;

declare function derive_hd_key(master_seed_hex: string, index: number): string;

declare function derive_hd_keys_batch(master_seed_hex: string, indices_json: string): string;

declare function derive_multisig_hd_key(master_seed_hex: string, account: number, index: number): string;

declare function ecash_compute_context_secret_js(context_hash_hex: string, note_index: number, salt_hex: string): string;

declare function ecash_compute_federation_id_js(info_json: string): string;

declare function ecash_compute_htlc_digest_js(preimage_hex: string): string;

declare function ecash_compute_note_primitives(fed_id_hex: string, tree_id: number, amount_str: string, lock_hash_hex: string, secret_hex: string): string;

declare function ecash_decode_lock_descriptor(lock_desc_hex: string): string;

declare function ecash_decode_token(token_str: string): string;

declare function ecash_decrypt_recovery_hint(secret_hex: string, ciphertext_hex: string): string;

declare function ecash_derive_mint_claim_keypair(master_seed_hex: string, fed_id_hex: string, index: number): string;

declare function ecash_derive_note_secret(master_seed_hex: string, fed_id_hex: string, tree_id: number, counter: number): string;

declare function ecash_derive_user_lock_keypair(master_seed_hex: string): string;

declare function ecash_encode_lock_descriptor(lock_json: string): string;

declare function ecash_encode_token(token_json: string): string;

declare function ecash_encrypt_recovery_hint(secret_hex: string, amount_str: string, lock_hash_hex: string): string;

declare function ecash_epoch_attestation_digest_js(fed_id_hex: string, epoch_id: string, epoch_timestamp: string, tree_id: number, leaf_count: number, anchor_root_hex: string): string;

declare function ecash_mint_quote_attestation_digest_js(fed_id_hex: string, quote_id: string, address: string, amount_grains: string, expiry_unix: string, claim_pubkey_hex?: string | null): string;

declare function ecash_prepare_and_prove_melt(request_json: string): string;

declare function ecash_prepare_and_prove_swap(request_json: string): string;

declare function ecash_sign_mint_claim(secret_key_hex: string, fed_id_hex: string, quote_id: string, tree_id: number, credited_grains: string, outputs_json: string): string;

declare function ecash_verify_and_extract_subtree_path(info_json: string, subtree_json: string, attested_root_json: string, leaf_index: number, expected_cm_hex: string, min_epoch_id?: string | null, min_epoch_timestamp?: string | null): string;

declare function ecash_verify_federation_info(info_json: string): void;

declare function ecash_verify_merkle_path(siblings_json: string, cm_hex: string, leaf_index: number, anchor_root_hex: string): boolean;

declare function ecash_verify_merkle_root(info_json: string, root_json: string, min_epoch_id?: string | null, min_epoch_timestamp?: string | null): void;

declare function ecash_verify_mint_quote(info_json: string, quote_json: string): void;

declare function ecash_verify_mint_response(info_json: string, resp_json: string, expected_leaf_count: number, expected_quote_id?: string | null, expected_tree_id?: number | null, min_epoch_id?: string | null, min_epoch_timestamp?: string | null): void;

declare function ecash_verify_stark_proof(public_inputs_json: string, stark_proof_b64: string): boolean;

declare function ecash_verify_swap_response(info_json: string, resp_json: string, expected_leaf_count: number, expected_request_id: string, expected_out_tree_id: number, min_epoch_id?: string | null, min_epoch_timestamp?: string | null): void;

declare function encrypt_wallet_envelope_js(wallet_json: string, passphrase: string, storage_context?: string | null): string;

declare function entropy_to_mnemonic(entropy_hex: string): string;

declare function format_address_bech32m_js(network: string, version: number, addr_hash_hex: string): string;

declare function format_address_legacy_js(version: number, addr_hash_hex: string): string;

declare function generate_mnemonic(): string;

declare function mldsa65_keygen_js(): string;

declare function mldsa65_sign_bft_js(secret_key_hex: string, digest_hex: string): string;

declare function mldsa65_verify_bft_js(pubkey_hex: string, digest_hex: string, sig_hex: string): boolean;

declare function mnemonic_to_seed(phrase: string): string;

declare function multisig_address_hash_hex(threshold: number, pubkeys_json: string): string;

declare function parse_address_js(address: string, expected_network?: string | null): string;

declare function parse_legacy_address_js(address: string): string;

declare function parse_plaintext_wallet_envelope_js(envelope_json: string): string;

declare function sqisign_sign_hex(secret_key_hex: string, message_hex: string): string;

declare function sqisign_verify_hex(pubkey_hex: string, message_hex: string, sig_hex: string): boolean;

declare function validate_mnemonic(phrase: string): boolean;

declare function verify_tx_signatures(tx_hex: string, spent_utxos_json: string): boolean;

type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly address_hash_from_pubkey_hex: (a: number, b: number) => [number, number, number, number];
    readonly blake3_domain_hash_hex: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly blake3_hash_hex: (a: number, b: number) => [number, number, number, number];
    readonly build_and_sign_rbf_bump: (a: number, b: number) => [number, number, number, number];
    readonly build_and_sign_tx: (a: number, b: number) => [number, number, number, number];
    readonly decode_tx: (a: number, b: number) => [number, number, number, number];
    readonly decode_tx_bump: (a: number, b: number) => [number, number, number, number];
    readonly decrypt_encrypted_wallet_envelope_js: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly derive_hd_key: (a: number, b: number, c: number) => [number, number, number, number];
    readonly derive_hd_keys_batch: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly derive_multisig_hd_key: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly ecash_compute_context_secret_js: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly ecash_compute_federation_id_js: (a: number, b: number) => [number, number, number, number];
    readonly ecash_compute_htlc_digest_js: (a: number, b: number) => [number, number, number, number];
    readonly ecash_compute_note_primitives: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => [number, number, number, number];
    readonly ecash_decode_lock_descriptor: (a: number, b: number) => [number, number, number, number];
    readonly ecash_decode_token: (a: number, b: number) => [number, number, number, number];
    readonly ecash_decrypt_recovery_hint: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly ecash_derive_mint_claim_keypair: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly ecash_derive_note_secret: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly ecash_derive_user_lock_keypair: (a: number, b: number) => [number, number, number, number];
    readonly ecash_encode_lock_descriptor: (a: number, b: number) => [number, number, number, number];
    readonly ecash_encode_token: (a: number, b: number) => [number, number, number, number];
    readonly ecash_encrypt_recovery_hint: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly ecash_epoch_attestation_digest_js: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => [number, number, number, number];
    readonly ecash_mint_quote_attestation_digest_js: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number) => [number, number, number, number];
    readonly ecash_prepare_and_prove_melt: (a: number, b: number) => [number, number, number, number];
    readonly ecash_prepare_and_prove_swap: (a: number, b: number) => [number, number, number, number];
    readonly ecash_sign_mint_claim: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number) => [number, number, number, number];
    readonly ecash_verify_and_extract_subtree_path: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number) => [number, number, number, number];
    readonly ecash_verify_federation_info: (a: number, b: number) => [number, number];
    readonly ecash_verify_merkle_path: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number];
    readonly ecash_verify_merkle_root: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => [number, number];
    readonly ecash_verify_mint_quote: (a: number, b: number, c: number, d: number) => [number, number];
    readonly ecash_verify_mint_response: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number) => [number, number];
    readonly ecash_verify_stark_proof: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly ecash_verify_swap_response: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number) => [number, number];
    readonly encrypt_wallet_envelope_js: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number, number];
    readonly entropy_to_mnemonic: (a: number, b: number) => [number, number, number, number];
    readonly format_address_bech32m_js: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly format_address_legacy_js: (a: number, b: number, c: number) => [number, number, number, number];
    readonly generate_mnemonic: () => [number, number, number, number];
    readonly mldsa65_keygen_js: () => [number, number, number, number];
    readonly mldsa65_sign_bft_js: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly mldsa65_verify_bft_js: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly mnemonic_to_seed: (a: number, b: number) => [number, number, number, number];
    readonly multisig_address_hash_hex: (a: number, b: number, c: number) => [number, number, number, number];
    readonly parse_address_js: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly parse_legacy_address_js: (a: number, b: number) => [number, number, number, number];
    readonly parse_plaintext_wallet_envelope_js: (a: number, b: number) => [number, number, number, number];
    readonly sqisign_sign_hex: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly sqisign_verify_hex: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly validate_mnemonic: (a: number, b: number) => number;
    readonly verify_tx_signatures: (a: number, b: number, c: number, d: number) => [number, number, number];
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
declare function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
declare function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

type wasmModule_InitInput = InitInput;
type wasmModule_InitOutput = InitOutput;
type wasmModule_SyncInitInput = SyncInitInput;
declare const wasmModule_address_hash_from_pubkey_hex: typeof address_hash_from_pubkey_hex;
declare const wasmModule_blake3_domain_hash_hex: typeof blake3_domain_hash_hex;
declare const wasmModule_blake3_hash_hex: typeof blake3_hash_hex;
declare const wasmModule_build_and_sign_rbf_bump: typeof build_and_sign_rbf_bump;
declare const wasmModule_build_and_sign_tx: typeof build_and_sign_tx;
declare const wasmModule_decode_tx: typeof decode_tx;
declare const wasmModule_decode_tx_bump: typeof decode_tx_bump;
declare const wasmModule_decrypt_encrypted_wallet_envelope_js: typeof decrypt_encrypted_wallet_envelope_js;
declare const wasmModule_derive_hd_key: typeof derive_hd_key;
declare const wasmModule_derive_hd_keys_batch: typeof derive_hd_keys_batch;
declare const wasmModule_derive_multisig_hd_key: typeof derive_multisig_hd_key;
declare const wasmModule_ecash_compute_context_secret_js: typeof ecash_compute_context_secret_js;
declare const wasmModule_ecash_compute_federation_id_js: typeof ecash_compute_federation_id_js;
declare const wasmModule_ecash_compute_htlc_digest_js: typeof ecash_compute_htlc_digest_js;
declare const wasmModule_ecash_compute_note_primitives: typeof ecash_compute_note_primitives;
declare const wasmModule_ecash_decode_lock_descriptor: typeof ecash_decode_lock_descriptor;
declare const wasmModule_ecash_decode_token: typeof ecash_decode_token;
declare const wasmModule_ecash_decrypt_recovery_hint: typeof ecash_decrypt_recovery_hint;
declare const wasmModule_ecash_derive_mint_claim_keypair: typeof ecash_derive_mint_claim_keypair;
declare const wasmModule_ecash_derive_note_secret: typeof ecash_derive_note_secret;
declare const wasmModule_ecash_derive_user_lock_keypair: typeof ecash_derive_user_lock_keypair;
declare const wasmModule_ecash_encode_lock_descriptor: typeof ecash_encode_lock_descriptor;
declare const wasmModule_ecash_encode_token: typeof ecash_encode_token;
declare const wasmModule_ecash_encrypt_recovery_hint: typeof ecash_encrypt_recovery_hint;
declare const wasmModule_ecash_epoch_attestation_digest_js: typeof ecash_epoch_attestation_digest_js;
declare const wasmModule_ecash_mint_quote_attestation_digest_js: typeof ecash_mint_quote_attestation_digest_js;
declare const wasmModule_ecash_prepare_and_prove_melt: typeof ecash_prepare_and_prove_melt;
declare const wasmModule_ecash_prepare_and_prove_swap: typeof ecash_prepare_and_prove_swap;
declare const wasmModule_ecash_sign_mint_claim: typeof ecash_sign_mint_claim;
declare const wasmModule_ecash_verify_and_extract_subtree_path: typeof ecash_verify_and_extract_subtree_path;
declare const wasmModule_ecash_verify_federation_info: typeof ecash_verify_federation_info;
declare const wasmModule_ecash_verify_merkle_path: typeof ecash_verify_merkle_path;
declare const wasmModule_ecash_verify_merkle_root: typeof ecash_verify_merkle_root;
declare const wasmModule_ecash_verify_mint_quote: typeof ecash_verify_mint_quote;
declare const wasmModule_ecash_verify_mint_response: typeof ecash_verify_mint_response;
declare const wasmModule_ecash_verify_stark_proof: typeof ecash_verify_stark_proof;
declare const wasmModule_ecash_verify_swap_response: typeof ecash_verify_swap_response;
declare const wasmModule_encrypt_wallet_envelope_js: typeof encrypt_wallet_envelope_js;
declare const wasmModule_entropy_to_mnemonic: typeof entropy_to_mnemonic;
declare const wasmModule_format_address_bech32m_js: typeof format_address_bech32m_js;
declare const wasmModule_format_address_legacy_js: typeof format_address_legacy_js;
declare const wasmModule_generate_mnemonic: typeof generate_mnemonic;
declare const wasmModule_initSync: typeof initSync;
declare const wasmModule_mldsa65_keygen_js: typeof mldsa65_keygen_js;
declare const wasmModule_mldsa65_sign_bft_js: typeof mldsa65_sign_bft_js;
declare const wasmModule_mldsa65_verify_bft_js: typeof mldsa65_verify_bft_js;
declare const wasmModule_mnemonic_to_seed: typeof mnemonic_to_seed;
declare const wasmModule_multisig_address_hash_hex: typeof multisig_address_hash_hex;
declare const wasmModule_parse_address_js: typeof parse_address_js;
declare const wasmModule_parse_legacy_address_js: typeof parse_legacy_address_js;
declare const wasmModule_parse_plaintext_wallet_envelope_js: typeof parse_plaintext_wallet_envelope_js;
declare const wasmModule_sqisign_sign_hex: typeof sqisign_sign_hex;
declare const wasmModule_sqisign_verify_hex: typeof sqisign_verify_hex;
declare const wasmModule_validate_mnemonic: typeof validate_mnemonic;
declare const wasmModule_verify_tx_signatures: typeof verify_tx_signatures;
declare namespace wasmModule {
  export { type wasmModule_InitInput as InitInput, type wasmModule_InitOutput as InitOutput, type wasmModule_SyncInitInput as SyncInitInput, wasmModule_address_hash_from_pubkey_hex as address_hash_from_pubkey_hex, wasmModule_blake3_domain_hash_hex as blake3_domain_hash_hex, wasmModule_blake3_hash_hex as blake3_hash_hex, wasmModule_build_and_sign_rbf_bump as build_and_sign_rbf_bump, wasmModule_build_and_sign_tx as build_and_sign_tx, wasmModule_decode_tx as decode_tx, wasmModule_decode_tx_bump as decode_tx_bump, wasmModule_decrypt_encrypted_wallet_envelope_js as decrypt_encrypted_wallet_envelope_js, __wbg_init as default, wasmModule_derive_hd_key as derive_hd_key, wasmModule_derive_hd_keys_batch as derive_hd_keys_batch, wasmModule_derive_multisig_hd_key as derive_multisig_hd_key, wasmModule_ecash_compute_context_secret_js as ecash_compute_context_secret_js, wasmModule_ecash_compute_federation_id_js as ecash_compute_federation_id_js, wasmModule_ecash_compute_htlc_digest_js as ecash_compute_htlc_digest_js, wasmModule_ecash_compute_note_primitives as ecash_compute_note_primitives, wasmModule_ecash_decode_lock_descriptor as ecash_decode_lock_descriptor, wasmModule_ecash_decode_token as ecash_decode_token, wasmModule_ecash_decrypt_recovery_hint as ecash_decrypt_recovery_hint, wasmModule_ecash_derive_mint_claim_keypair as ecash_derive_mint_claim_keypair, wasmModule_ecash_derive_note_secret as ecash_derive_note_secret, wasmModule_ecash_derive_user_lock_keypair as ecash_derive_user_lock_keypair, wasmModule_ecash_encode_lock_descriptor as ecash_encode_lock_descriptor, wasmModule_ecash_encode_token as ecash_encode_token, wasmModule_ecash_encrypt_recovery_hint as ecash_encrypt_recovery_hint, wasmModule_ecash_epoch_attestation_digest_js as ecash_epoch_attestation_digest_js, wasmModule_ecash_mint_quote_attestation_digest_js as ecash_mint_quote_attestation_digest_js, wasmModule_ecash_prepare_and_prove_melt as ecash_prepare_and_prove_melt, wasmModule_ecash_prepare_and_prove_swap as ecash_prepare_and_prove_swap, wasmModule_ecash_sign_mint_claim as ecash_sign_mint_claim, wasmModule_ecash_verify_and_extract_subtree_path as ecash_verify_and_extract_subtree_path, wasmModule_ecash_verify_federation_info as ecash_verify_federation_info, wasmModule_ecash_verify_merkle_path as ecash_verify_merkle_path, wasmModule_ecash_verify_merkle_root as ecash_verify_merkle_root, wasmModule_ecash_verify_mint_quote as ecash_verify_mint_quote, wasmModule_ecash_verify_mint_response as ecash_verify_mint_response, wasmModule_ecash_verify_stark_proof as ecash_verify_stark_proof, wasmModule_ecash_verify_swap_response as ecash_verify_swap_response, wasmModule_encrypt_wallet_envelope_js as encrypt_wallet_envelope_js, wasmModule_entropy_to_mnemonic as entropy_to_mnemonic, wasmModule_format_address_bech32m_js as format_address_bech32m_js, wasmModule_format_address_legacy_js as format_address_legacy_js, wasmModule_generate_mnemonic as generate_mnemonic, wasmModule_initSync as initSync, wasmModule_mldsa65_keygen_js as mldsa65_keygen_js, wasmModule_mldsa65_sign_bft_js as mldsa65_sign_bft_js, wasmModule_mldsa65_verify_bft_js as mldsa65_verify_bft_js, wasmModule_mnemonic_to_seed as mnemonic_to_seed, wasmModule_multisig_address_hash_hex as multisig_address_hash_hex, wasmModule_parse_address_js as parse_address_js, wasmModule_parse_legacy_address_js as parse_legacy_address_js, wasmModule_parse_plaintext_wallet_envelope_js as parse_plaintext_wallet_envelope_js, wasmModule_sqisign_sign_hex as sqisign_sign_hex, wasmModule_sqisign_verify_hex as sqisign_verify_hex, wasmModule_validate_mnemonic as validate_mnemonic, wasmModule_verify_tx_signatures as verify_tx_signatures };
}

/**
 * Universal WebAssembly loader for `@scruple/sdk`.
 *
 * Works seamlessly in:
 * - Node.js (auto-loads the bundled `.wasm` via `node:fs/promises`)
 * - Browsers / Vite / Webpack / Chrome MV3 extensions (fetches relative `.wasm` URL or accepts explicit `wasmSource`)
 * - Custom environments (pass a `Uint8Array`, `ArrayBuffer`, `Response`, `URL`, or `WebAssembly.Module`)
 */

type WasmInitSource = string | URL | Request | Response | BufferSource | WebAssembly.Module;
type RawWasmBindings = typeof wasmModule;
/**
 * Initialize the Scruple post-quantum WebAssembly module (idempotent).
 * Safe to call multiple times; concurrent callers share the same initialization promise.
 */
declare function initScrupleCrypto(source?: WasmInitSource): Promise<RawWasmBindings>;
/** Check whether the WASM engine has already been initialized. */
declare function isScrupleCryptoInitialized(): boolean;

/**
 * Ergonomic TypeScript wrapper around the Scruple post-quantum WebAssembly engine.
 *
 * Covers both:
 * - Scruple L1: BIP-39 mnemonics, SQIsign Round-3 Level 1 HD derivation (`scruple-hd-v1` /
 *   `scruple-ms-hd-v1`), BLAKE3-256, Bech32m & legacy addresses, canonical binary tx building &
 *   signing, FSS-RBF `TxBump` with shrink proofs, and `WalletFileEnvelope` v1 encryption.
 * - SIP-0002 eCash: ML-DSA-65 guardian quorum attestation verification, 1,024-leaf privacy
 *   subtree Merkle path reconstruction, HD note secrets & ChaCha20-Poly1305 recovery hints,
 *   P2PK & BLAKE3 HTLC locks, `scashA...` bearer tokens, and Winterfell FRI STARK proving/verifying.
 */

declare function generateMnemonic(): Promise<string>;
declare function validateMnemonic(phrase: string): Promise<boolean>;
declare function mnemonicToSeed(phrase: string): Promise<{
    masterSeedHex: string;
    entropyHex: string;
}>;
declare function entropyToMnemonic(entropyHex: string): Promise<string>;
declare function blake3Hash(dataHex: string): Promise<string>;
declare function blake3DomainHash(domain: string, dataHex: string): Promise<string>;
/** Derive a deterministic SQIsign Round-3 Level 1 HD key (`scruple-hd-v1`). Even=receive, odd=change. */
declare function deriveHdKey(masterSeedHex: string, index: number): Promise<DerivedHdKey>;
declare function deriveHdKeysBatch(masterSeedHex: string, indices: number[]): Promise<DerivedHdKey[]>;
declare function deriveMultisigHdKey(masterSeedHex: string, account: number, index: number): Promise<{
    pubkeyHex: string;
    secretKeyHex: string;
    addrHashHex: string;
}>;
declare function sqisignSign(secretKeyHex: string, messageHex: string): Promise<string>;
declare function sqisignVerify(pubkeyHex: string, messageHex: string, signatureHex: string): Promise<boolean>;
declare function addressHashFromPubkey(pubkeyHex: string): Promise<string>;
declare function multisigAddressHash(threshold: number, sortedPubkeysHex: string[]): Promise<string>;
declare function formatAddressBech32m(network: NetworkId, version: number, addrHashHex: string): Promise<string>;
declare function formatAddressLegacy(version: number, addrHashHex: string): Promise<string>;
declare function parseAddress(address: string, expectedNetwork?: NetworkId): Promise<ParsedAddress>;
/**
 * Explicitly parse a legacy unchecksummed, network-agnostic Scruple address (`xsl1:<64-hex>` / `xsl2:<64-hex>`).
 * Network-aware flows MUST prefer `parseAddress(addr, expectedNetwork)` which rejects legacy formats.
 */
declare function parseLegacyAddress(address: string): Promise<ParsedAddress>;
declare function validateAddress(address: string, expectedNetwork?: NetworkId): Promise<boolean>;
interface BuildSingleSigTxInput {
    outpoint: OutPoint;
    txidHex: string;
    amount: bigint;
    addrVersion: number;
    addrHashHex: string;
    isCoinbase?: boolean;
    pubkeyHex: string;
    secretKeyHex: string;
}
interface ShrinkProofSigner {
    oldTxidHex: string;
    pubkeyHex: string;
    secretKeyHex: string;
}
declare function buildAndSignTx(inputs: BuildSingleSigTxInput[], outputs: TxOutput[]): Promise<SignedTransactionResult>;
declare function buildAndSignRbfBump(inputs: BuildSingleSigTxInput[], outputs: TxOutput[], shrinkSigners?: ShrinkProofSigner[]): Promise<SignedRbfBumpResult>;
declare function decodeTransaction(txHex: string): Promise<DecodedTransaction>;
declare function verifyTransactionSignatures(txHex: string, spentUtxos: Array<{
    txidHex: string;
    addrVersion: number;
    addrHashHex: string;
    amount: bigint;
    isCoinbase?: boolean;
}>): Promise<boolean>;
declare function decodeTxBump(bumpHex: string): Promise<{
    tx: DecodedTransaction;
    shrinkProofOldTxids: string[];
}>;
declare function encryptWalletEnvelope(walletJson: string | object, passphrase: string, storageContext?: string): Promise<string>;
/**
 * Strictly decrypt an Argon2id + ChaCha20-Poly1305 encrypted `WalletFileEnvelope` v1.
 * Always REJECTS plaintext (`encrypted: false`) envelopes (H2 anti-downgrade) and enforces
 * `storageContext` AEAD binding when provided.
 */
declare function decryptWalletEnvelope(envelopeJson: string, passphrase: string, expectedStorageContext?: string): Promise<string>;
/**
 * Explicitly parse a plaintext (`encrypted: false`) `WalletFileEnvelope` v1 for migration/import.
 * Rejects encrypted envelopes.
 */
declare function parsePlaintextWalletEnvelope(envelopeJson: string): Promise<string>;
declare function mldsa65Keygen(): Promise<{
    pubkeyHex: string;
    secretKeyHex: string;
}>;
declare function mldsa65SignBft(secretKeyHex: string, digestHex: string): Promise<string>;
declare function mldsa65VerifyBft(pubkeyHex: string, digestHex: string, sigHex: string): Promise<boolean>;
declare function computeFederationId(info: FederationInfo): Promise<string>;
declare function computeEpochAttestationDigest(params: {
    federationId: string;
    epochId: bigint | number;
    epochTimestamp: bigint | number;
    treeId: number;
    leafCount: number;
    anchorRootHex: string;
}): Promise<string>;
declare function computeMintQuoteAttestationDigest(params: {
    federationId: string;
    quoteId: string;
    address: string;
    amountGrains: bigint | number;
    expiryUnix: bigint | number;
    claimPubkeyHex?: string;
}): Promise<string>;
declare function verifyFederationInfo(info: FederationInfo): Promise<void>;
declare function verifyMintQuoteAttestation(info: FederationInfo, quote: MintQuote): Promise<void>;
interface EpochFreshnessOptions {
    minEpochId?: bigint | number;
    minEpochTimestamp?: bigint | number;
}
declare function verifyMerkleRootAttestation(info: FederationInfo, root: MerkleRootResponse, freshness?: EpochFreshnessOptions): Promise<void>;
declare function verifyMintResponseAttestation(info: FederationInfo, resp: MintResponse, expectedLeafCount: number, options?: EpochFreshnessOptions & {
    expectedQuoteId?: string;
    expectedTreeId?: number;
}): Promise<void>;
declare function verifySwapResponseAttestation(info: FederationInfo, resp: SwapResponse, expectedLeafCount: number, expectedRequestId: string, expectedOutTreeId: number, freshness?: EpochFreshnessOptions): Promise<void>;
/**
 * Verify a 1,024-leaf privacy subtree against a MANDATORY ML-DSA-65 quorum-attested
 * `MerkleRootResponse` (H3) and extract the verified depth-28 Merkle inclusion path.
 */
declare function verifyAndExtractSubtreePath(info: FederationInfo, subtree: MerkleSubtreeResponse, attestedRoot: MerkleRootResponse, leafIndex: number, expectedCommitmentHex: string, freshness?: EpochFreshnessOptions): Promise<string[]>;
declare function verifyMerklePath(siblingsHex: string[], commitmentHex: string, leafIndex: number, anchorRootHex: string): Promise<boolean>;
declare function deriveEcashNoteSecret(masterSeedHex: string, federationIdHex: string, treeId: number, counter: number): Promise<{
    secretHex: string;
    noteIdHex: string;
    hintTagHex: string;
}>;
declare function deriveMintClaimKeypair(masterSeedHex: string, federationIdHex: string, index: number): Promise<{
    pubkeyHex: string;
    secretKeyHex: string;
    addrHashHex: string;
}>;
declare function deriveUserLockKeypair(masterSeedHex: string): Promise<{
    pubkeyHex: string;
    secretKeyHex: string;
    addrHashHex: string;
}>;
declare function signMintClaim(params: {
    secretKeyHex: string;
    federationId: string;
    quoteId: string;
    treeId: number;
    creditedGrains: bigint;
    outputs: MintOutputSpec[];
}): Promise<string>;
declare function encryptRecoveryHint(secretHex: string, amountGrains: bigint, lockHashHex: string): Promise<RecoveryHintEnvelope>;
declare function decryptRecoveryHint(secretHex: string, ciphertextHex: string): Promise<{
    amountGrains: bigint;
    lockHashHex: string;
}>;
declare function computeNotePrimitives(params: {
    federationId: string;
    treeId: number;
    amountGrains: bigint;
    lockHashHex: string;
    secretHex: string;
}): Promise<{
    noteIdHex: string;
    commitmentHex: string;
    nullifierHex: string;
}>;
declare function computeHtlcDigest(preimageHex: string): Promise<string>;
declare function computeContextSecret(contextHashHex: string, noteIndex: number, saltHex: string): Promise<string>;
declare function encodeLockDescriptor(lock: LockDescriptor): Promise<{
    lockHashHex: string;
    lockDescHex: string;
}>;
declare function decodeLockDescriptor(lockDescHex: string): Promise<{
    lockHashHex: string;
    lock: LockDescriptor;
}>;
declare function encodeEcashToken(token: {
    federationId: string;
    gatewayUrl: string;
    memo?: string;
    suiteId?: number;
    notes: Array<{
        treeId: number;
        leafIndex: number;
        amount: bigint;
        secretHex: string;
        lockDescHex?: string;
        lock?: LockDescriptor;
    }>;
}): Promise<string>;
declare function decodeEcashToken(tokenStr: string): Promise<DecodedToken>;
type InputLockAuthInput = {
    mode: 'bearer';
} | {
    mode: 'p2pkclaim';
    lockDescHex: string;
    signerSecretKeyHex: string;
} | {
    mode: 'p2pkrefund';
    lockDescHex: string;
    signerSecretKeyHex: string;
} | {
    mode: 'htlcclaim';
    lockDescHex: string;
    preimageHex: string;
    signerSecretKeyHex: string;
} | {
    mode: 'htlcrefund';
    lockDescHex: string;
    signerSecretKeyHex: string;
};
interface ProveInputNote {
    amount: bigint;
    lockHashHex: string;
    secretHex: string;
    leafIndex: number;
    merkleSiblingsHex: string[];
    lockAuth?: InputLockAuthInput;
}
interface ProveOutputNote {
    amount: bigint;
    lockHashHex: string;
    noteIdHex: string;
    recoveryHint?: RecoveryHintEnvelope;
}
declare function prepareAndProveSwap(params: {
    federationId: string;
    requestId: string;
    inTreeId: number;
    outTreeId: number;
    anchorRootHex: string;
    feeGrains: bigint;
    inputs: ProveInputNote[];
    outputs: ProveOutputNote[];
}): Promise<SwapRequest>;
declare function prepareAndProveMelt(params: {
    federationId: string;
    requestId: string;
    quoteId: string;
    inTreeId: number;
    outTreeId: number;
    anchorRootHex: string;
    targetAddrVersion: number;
    targetAddrHashHex: string;
    payoutGrains: bigint;
    feeReserveGrains: bigint;
    feeGrains: bigint;
    inputs: ProveInputNote[];
    changeOutputs: ProveOutputNote[];
    refundNoteIdHex?: string;
    refundLockHashHex?: string;
    refundRecoveryHint?: RecoveryHintEnvelope;
}): Promise<MeltRequest>;
declare function verifyStarkProof(publicInputs: {
    federationId: string;
    inTreeId: number;
    outTreeId: number;
    anchorRootHex: string;
    nullifiersHex: string[];
    outCommitmentsHex: string[];
    inLockHashesHex: string[];
    meltAmountGrains: bigint;
    feeGrains: bigint;
    bindDigestHex: string;
}, starkProofB64: string): Promise<boolean>;

export { type BuildSingleSigTxInput, type EpochFreshnessOptions, type InputLockAuthInput, type ProveInputNote, type ProveOutputNote, type ShrinkProofSigner, type WasmInitSource, addressHashFromPubkey, blake3DomainHash, blake3Hash, buildAndSignRbfBump, buildAndSignTx, computeContextSecret, computeEpochAttestationDigest, computeFederationId, computeHtlcDigest, computeMintQuoteAttestationDigest, computeNotePrimitives, decodeEcashToken, decodeLockDescriptor, decodeTransaction, decodeTxBump, decryptRecoveryHint, decryptWalletEnvelope, deriveEcashNoteSecret, deriveHdKey, deriveHdKeysBatch, deriveMintClaimKeypair, deriveMultisigHdKey, deriveUserLockKeypair, encodeEcashToken, encodeLockDescriptor, encryptRecoveryHint, encryptWalletEnvelope, entropyToMnemonic, formatAddressBech32m, formatAddressLegacy, generateMnemonic, initScrupleCrypto, isScrupleCryptoInitialized, mldsa65Keygen, mldsa65SignBft, mldsa65VerifyBft, mnemonicToSeed, multisigAddressHash, parseAddress, parseLegacyAddress, parsePlaintextWalletEnvelope, prepareAndProveMelt, prepareAndProveSwap, signMintClaim, sqisignSign, sqisignVerify, validateAddress, validateMnemonic, verifyAndExtractSubtreePath, verifyFederationInfo, verifyMerklePath, verifyMerkleRootAttestation, verifyMintQuoteAttestation, verifyMintResponseAttestation, verifyStarkProof, verifySwapResponseAttestation, verifyTransactionSignatures };
