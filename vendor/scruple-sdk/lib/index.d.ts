import { EcashWallet } from './ecash/index.js';
export { BEARER_LOCK_HASH_HEX, CHECKSTATE_PADDING_MULTIPLE, DEFAULT_RESTORE_GAP_LIMIT, EcashWalletEvents, EcashWalletOptions, MAX_MINT_RESPONSE_BYTES, MAX_REASONABLE_SWAP_FEE_GRAINS, MAX_SWAP_INPUTS, MAX_SWAP_OUTPUTS, MIN_HTLC_LOCKTIME_MARGIN_SECS, MintClientOptions, RESTORE_PADDING_MULTIPLE, RESTORE_SAFETY_MARGIN, SUBTREE_BUCKET_SIZE, ScrupleMintClient, verifyHtlcLocktimeMargin } from './ecash/index.js';
import { OnChainWallet } from './onchain/index.js';
export { CoinSelectionResult, DEFAULT_MAX_ONCHAIN_FEE_RATE, OnChainWalletEvents, OnChainWalletOptions, SINGLE_SIG_AUTH_BYTES, estimateSingleSigTxBytes, outpointKey, outpointWireLength, outputWireLength, selectCoins, varintLength } from './onchain/index.js';
import { C as ChainProvider } from './chain-provider-DC6LXVNP.js';
import { StorageAdapter } from './storage/index.js';
export { ChromeStorageAdapter, ChromeStorageAreaLike, EncryptedStorageAdapter, IndexedDbStorageAdapter, JsonFileStorageAdapter, MemoryStorageAdapter } from './storage/index.js';
import { N as NetworkId } from './common-BiFH6-9l.js';
export { A as ADDR_VERSION_MULTISIG_SQISIGN_L1, a as ADDR_VERSION_SQISIGN_L1, b as AsyncMutex, D as DEFAULT_GAP_LIMIT, c as DUST_FLOOR_GRAINS, G as GRAINS_PER_XSL, M as MAX_MULTISIG_KEYS, d as MAX_STANDARD_TX_OUTPUTS, e as MAX_TX_IO, f as MAX_TX_SIZE, g as MIN_RELAY_FEE_PER_BYTE, h as NETWORK_CONFIGS, i as NetworkConfig, S as SCRUPLE_SYMBOL, j as SCRUPLE_TICKER, k as SQISIGN_PK_LEN, l as SQISIGN_SIG_LEN, T as TypedEventEmitter, m as bytesToHex, n as formatXsl, o as getNetworkConfig, p as hexToBytes, q as parseXsl, r as randomBytes, s as randomHex, t as toBigInt } from './common-BiFH6-9l.js';
import { E as EcashFederationBalance, M as MintQuote, a as MeltSpeed, b as MeltQuote, c as MeltResponse } from './ecash-DRFhxJTe.js';
export { C as CheckStateResponse, d as CustodyConfig, e as CustodyMode, D as DecodedToken, f as EcashNote, F as FederationInfo, g as FederationStatus, h as FeePolicy, G as GuardianDescriptor, i as GuardianSignature, H as HtlcInvoice, j as HtlcSecretRecord, L as L1Policy, k as LockDescriptor, l as MeltRequest, m as MeltState, n as MerklePathResponse, o as MerkleRootResponse, p as MerkleSubtreeResponse, q as MintLimits, r as MintOutputSpec, s as MintQuoteState, t as MintRequest, u as MintResponse, N as NullifierState, P as PendingMeltRecord, v as PendingMintQuoteRecord, w as PendingSendRecord, R as ReceiveEcashResult, x as RecoveryHintEnvelope, y as RestoreHintEntry, z as RestoreResponse, A as RetiredTreeInfo, S as SendEcashResult, B as SwapRequest, I as SwapResponse, T as TokenNote, J as TreeState, K as TreesInfo, W as WalletNoteState } from './ecash-DRFhxJTe.js';
import { O as OnChainBalance, a as SendOnChainOptions, b as SignedTransactionResult } from './onchain-CuQ4qsa8.js';
export { A as AddressHistoryEntry, B as BumpFeeOptions, C as ChainTipInfo, c as DecodedTransaction, d as DecodedTxAuth, e as DerivedHdKey, D as DoubleSpendProofSummary, K as KeyRecord, f as OutPoint, P as ParsedAddress, g as PendingOutgoingTx, h as ScrupleDesktopWalletJson, i as SendOnChainRecipient, j as SignedRbfBumpResult, S as SpendableUtxo, T as TxOutput } from './onchain-CuQ4qsa8.js';
export { ElectrumAddressBalance, ElectrumClientOptions, ElectrumHeaderSummary, ElectrumMerkleProof, ElectrumServerFeatures, ScrupleElectrumClient } from './providers/electrum.js';
export { MAX_RPC_ADDR_BATCH, MAX_RPC_BODY_BYTES, ScrupleRpcClient, ScrupleRpcClientOptions } from './providers/rpc.js';
export { BuildSingleSigTxInput, EpochFreshnessOptions, InputLockAuthInput, ProveInputNote, ProveOutputNote, ShrinkProofSigner, WasmInitSource, addressHashFromPubkey, blake3DomainHash, blake3Hash, buildAndSignRbfBump, buildAndSignTx, computeContextSecret, computeEpochAttestationDigest, computeFederationId, computeHtlcDigest, computeMintQuoteAttestationDigest, computeNotePrimitives, decodeEcashToken, decodeLockDescriptor, decodeTransaction, decodeTxBump, decryptRecoveryHint, decryptWalletEnvelope, deriveEcashNoteSecret, deriveHdKey, deriveHdKeysBatch, deriveMintClaimKeypair, deriveMultisigHdKey, deriveUserLockKeypair, encodeEcashToken, encodeLockDescriptor, encryptRecoveryHint, encryptWalletEnvelope, entropyToMnemonic, formatAddressBech32m, formatAddressLegacy, generateMnemonic, initScrupleCrypto, isScrupleCryptoInitialized, mldsa65Keygen, mldsa65SignBft, mldsa65VerifyBft, mnemonicToSeed, multisigAddressHash, parseAddress, parseLegacyAddress, parsePlaintextWalletEnvelope, prepareAndProveMelt, prepareAndProveSwap, signMintClaim, sqisignSign, sqisignVerify, validateAddress, validateMnemonic, verifyAndExtractSubtreePath, verifyFederationInfo, verifyMerklePath, verifyMerkleRootAttestation, verifyMintQuoteAttestation, verifyMintResponseAttestation, verifyStarkProof, verifySwapResponseAttestation, verifyTransactionSignatures } from './crypto/index.js';

/**
 * Unified `ScrupleWallet` — a single 24-word BIP-39 mnemonic powers BOTH:
 * - Scruple L1 on-chain XSL (`wallet.onchain`)
 * - SIP-0002 post-quantum federated eCash (`wallet.ecash`)
 *
 * Also provides one-liner L1 <-> eCash bridge helpers (`depositToMint`, `withdrawFromMint`)
 * and unified balance/sync APIs.
 */

interface ScrupleWalletOptions {
    network: NetworkId;
    /** On-chain provider (`ScrupleElectrumClient` or `ScrupleRpcClient`). */
    provider?: ChainProvider;
    /** Shared storage adapter (defaults to `MemoryStorageAdapter`). */
    storage?: StorageAdapter;
    /** Optional prefix for storage keys (default: `'wallet'`). */
    storagePrefix?: string;
    /** Custom `fetch` implementation for eCash mint requests. */
    fetch?: typeof globalThis.fetch;
    /** HD gap limit for on-chain address discovery. */
    gapLimit?: number;
}
interface UnifiedBalanceSummary {
    onchain: OnChainBalance;
    ecashTotal: bigint;
    ecashByFederation: EcashFederationBalance[];
    totalSpendable: bigint;
}
declare class ScrupleWallet {
    readonly network: NetworkId;
    readonly onchain: OnChainWallet;
    readonly ecash: EcashWallet;
    private constructor();
    /** Create a brand-new unified Scruple wallet with a fresh 24-word BIP-39 mnemonic. */
    static create(options: ScrupleWalletOptions): Promise<{
        wallet: ScrupleWallet;
        mnemonic: string;
    }>;
    /** Restore or initialize a unified Scruple wallet from a single 24-word BIP-39 mnemonic. */
    static fromMnemonic(mnemonic: string, options: ScrupleWalletOptions): Promise<ScrupleWallet>;
    /** Load an existing unified wallet from its `StorageAdapter` (returns `null` if absent). */
    static load(options: ScrupleWalletOptions): Promise<ScrupleWallet | null>;
    /** Return the 24-word BIP-39 recovery phrase if stored. */
    getMnemonic(): Promise<string | null>;
    /** Combined on-chain + eCash balance summary. */
    getBalance(): UnifiedBalanceSummary;
    /** Sync both on-chain UTXOs and all joined eCash federations (plus pending melt reconciliation). */
    syncAll(options?: {
        discoverOnChain?: boolean;
    }): Promise<UnifiedBalanceSummary>;
    /**
     * Bridge on-chain XSL -> eCash in a single call:
     * 1. Requests an ML-DSA-65 verified mint quote from `federationId`.
     * 2. Sends the exact deposit amount from `wallet.onchain` to the quote's `xsl2:` vault address.
     *
     * Call `wallet.ecash.watchMintQuote(federationId, quote.quote_id)` afterwards to claim once confirmed.
     */
    depositToMint(federationId: string, amountGrains: bigint, options?: SendOnChainOptions): Promise<{
        quote: MintQuote;
        l1Tx: SignedTransactionResult;
    }>;
    /**
     * Bridge eCash -> on-chain XSL in a single call:
     * 1. Allocates a fresh on-chain receiving address (or uses `options.toAddress`).
     * 2. Requests a melt quote and submits the Winterfell FRI STARK melt request.
     */
    withdrawFromMint(federationId: string, amountGrains: bigint, options?: {
        toAddress?: string;
        speed?: MeltSpeed;
        refundMode?: 'pathA' | 'pathB';
    }): Promise<{
        address: string;
        quote: MeltQuote;
        melt: MeltResponse;
    }>;
}

/**
 * Structured error hierarchy for `@scruple/sdk`.
 */
declare class ScrupleError extends Error {
    readonly code: string;
    readonly cause?: unknown;
    constructor(code: string, message: string, cause?: unknown);
}
declare class CryptoError extends ScrupleError {
    constructor(message: string, cause?: unknown);
}
declare class InvalidAddressError extends ScrupleError {
    constructor(message: string, cause?: unknown);
}
declare class InsufficientFundsError extends ScrupleError {
    readonly availableGrains: bigint;
    readonly requiredGrains: bigint;
    constructor(availableGrains: bigint, requiredGrains: bigint, detail?: string);
}
declare class NetworkError extends ScrupleError {
    readonly status?: number;
    constructor(message: string, options?: {
        status?: number;
        cause?: unknown;
    });
}
declare class RpcError extends ScrupleError {
    readonly method: string;
    readonly rpcCode?: number;
    constructor(method: string, message: string, rpcCode?: number, cause?: unknown);
}
declare class ElectrumError extends ScrupleError {
    readonly method: string;
    readonly rpcCode?: number;
    constructor(method: string, message: string, rpcCode?: number, cause?: unknown);
}
/** SIP-0002 Mint API error codes matching `scruple-mint-api/src/error.rs`. */
declare const MintErrorCode: {
    readonly INVALID_REQUEST: 1000;
    readonly STARK_VERIFICATION_FAILED: 1001;
    readonly PROOF_TOO_LARGE: 1002;
    readonly BODY_TOO_LARGE: 1003;
    readonly LOCK_VERIFICATION_FAILED: 1004;
    readonly QUOTE_EXPIRED: 1005;
    readonly INVALID_ANCHOR_ROOT: 1006;
    readonly MINT_AUTH_FAILED: 1007;
    readonly PAYMENT_REQUIRED: 2001;
    readonly NOT_FOUND: 3001;
    readonly CONFLICT: 4001;
    readonly NULLIFIER_ALREADY_SPENT: 4002;
    readonly NULLIFIER_PENDING: 4003;
    readonly TREE_PRUNED: 4010;
    readonly RATE_LIMITED: 4290;
    readonly INTERNAL_ERROR: 5000;
    readonly SERVICE_UNAVAILABLE: 5001;
    readonly FEDERATION_MIGRATING: 5002;
    readonly INSUFFICIENT_HOT_LIQUIDITY: 5003;
    readonly CIRCUIT_BREAKER_TRIPPED: 5004;
};
declare class MintApiError extends ScrupleError {
    readonly httpStatus: number;
    readonly apiCode: number;
    readonly detail: string;
    constructor(httpStatus: number, apiCode: number, detail: string);
}
declare class AttestationError extends ScrupleError {
    constructor(message: string, cause?: unknown);
}
declare class StorageError extends ScrupleError {
    constructor(message: string, cause?: unknown);
}

export { AttestationError, ChainProvider, CryptoError, EcashFederationBalance, EcashWallet, ElectrumError, InsufficientFundsError, InvalidAddressError, MeltQuote, MeltResponse, MeltSpeed, MintApiError, MintErrorCode, MintQuote, NetworkError, NetworkId, OnChainBalance, OnChainWallet, RpcError, ScrupleError, ScrupleWallet, type ScrupleWalletOptions, SendOnChainOptions, SignedTransactionResult, StorageAdapter, StorageError, type UnifiedBalanceSummary };
