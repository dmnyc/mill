import { F as FederationInfo, o as MerkleRootResponse, p as MerkleSubtreeResponse, n as MerklePathResponse, M as MintQuote, t as MintRequest, u as MintResponse, B as SwapRequest, I as SwapResponse, a as MeltSpeed, b as MeltQuote, l as MeltRequest, c as MeltResponse, C as CheckStateResponse, z as RestoreResponse, S as SendEcashResult, R as ReceiveEcashResult, f as EcashNote, E as EcashFederationBalance, D as DecodedToken, H as HtlcInvoice } from '../ecash-DRFhxJTe.js';
import { StorageAdapter } from '../storage/index.js';
import { T as TypedEventEmitter, N as NetworkId } from '../common-BiFH6-9l.js';

/**
 * HTTP REST client for SIP-0002 v1.1 Scruple Federated eCash Mint gateways.
 *
 * Security-hardened per audit findings H1, C2, L1, L3:
 * - Multi-guardian quorum queries (`queryGuardians`, `queryQuorum`) in addition to failover
 * - Streaming response byte-size cap (`MAX_MINT_RESPONSE_BYTES = 1,048,576` B)
 * - Exact `bigint`-safe JSON serialization for `u64` grain amounts (no `Number` precision loss above 2^53)
 * - Automatic single retry on stale keep-alive socket reset after CPU-heavy WASM STARK proving
 */

declare const MAX_MINT_RESPONSE_BYTES = 1048576;
interface MintClientOptions {
    /** One or more guardian gateway URLs. */
    urls: string[];
    /** Per-request timeout in milliseconds (default: 20,000). */
    timeoutMs?: number;
    /** Maximum accepted HTTP response body size in bytes (default: 1 MiB). */
    maxResponseBytes?: number;
    /** Custom `fetch` implementation (defaults to `globalThis.fetch`). */
    fetch?: typeof globalThis.fetch;
    /** Extra headers to include on every request. */
    headers?: Record<string, string>;
}
declare class ScrupleMintClient {
    private readonly urls;
    private readonly timeoutMs;
    private readonly maxResponseBytes;
    private readonly fetchImpl;
    private readonly extraHeaders;
    constructor(options: MintClientOptions);
    getGatewayUrls(): string[];
    private requestUrl;
    private request;
    /**
     * Query up to all distinct guardian URLs in parallel and return all successful responses.
     * Used for multi-guardian BFT cross-checks (H1, C2, M7).
     */
    queryGuardians<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<Array<{
        url: string;
        data: T;
    }>>;
    /**
     * Query independent guardian URLs in parallel and require at least `requiredAgreement`
     * responses to agree on `canonicalKey(data)` (C2, H1).
     *
     * Note: When a federation advertises `k` distinct guardian URLs (`k < requiredAgreement`, e.g.
     * single-gateway deployments or devnet), `effectiveRequired = min(requiredAgreement, urls.length)`
     * unless `strictDistinctUrls: true` is passed.
     */
    queryQuorum<T>(method: 'GET' | 'POST', path: string, body: unknown, options: {
        requiredAgreement: number;
        canonicalKey: (data: T) => string;
        strictDistinctUrls?: boolean;
        label?: string;
    }): Promise<T>;
    getHealth(): Promise<{
        status: string;
    }>;
    getInfo(): Promise<FederationInfo>;
    getReserves(): Promise<Record<string, unknown>>;
    getMerkleRoot(treeId: number): Promise<MerkleRootResponse>;
    getMerkleSubtree(treeId: number, bucketIndex: number): Promise<MerkleSubtreeResponse>;
    getMerklePath(treeId: number, leafIndex: number): Promise<MerklePathResponse>;
    /** L3: Serialize `amount_grains` directly as an exact decimal JSON integer (lossless > 2^53). */
    createMintQuote(amountGrains: bigint, claimPubkeyHex: string): Promise<MintQuote>;
    getMintQuote(quoteId: string): Promise<MintQuote>;
    submitMint(req: MintRequest): Promise<MintResponse>;
    submitSwap(req: SwapRequest): Promise<SwapResponse>;
    /** L3: Serialize `amount_grains` directly as an exact decimal JSON integer (lossless > 2^53). */
    createMeltQuote(address: string, amountGrains: bigint, speed?: MeltSpeed): Promise<MeltQuote>;
    getMeltQuote(quoteId: string): Promise<MeltQuote>;
    getMeltQuoteQuorum(quoteId: string, requiredAgreement: number): Promise<MeltQuote>;
    submitMelt(req: MeltRequest): Promise<MeltResponse>;
    checkState(treeId: number, nullifiersHex: string[]): Promise<CheckStateResponse>;
    checkStateQuorum(treeId: number, nullifiersHex: string[], requiredAgreement: number): Promise<CheckStateResponse>;
    restoreHints(hintTagsHex: string[]): Promise<RestoreResponse>;
    /**
     * Query all distinct guardians for `/v1/restore` hints and return the deduplicated union
     * of all returned hint entries (each candidate is subsequently Merkle-inclusion verified
     * against an ML-DSA-65 quorum-attested root by `EcashWallet.restoreFromSeed`!).
     */
    restoreHintsMultiGuardian(hintTagsHex: string[], minResponders: number): Promise<RestoreResponse>;
}

/**
 * Multi-Federation SIP-0002 v1.1 Post-Quantum eCash Wallet (`EcashWallet`).
 *
 * Security-hardened per audit findings C1, C2, H1, H3, H4, M1–M8:
 * - C1: Mandatory depth-28 BLAKE3 Merkle inclusion verification against ML-DSA-65 quorum-attested
 *   roots for EVERY output leaf (mint, swap, receive, melt change/refund, and seed restore)
 * - C2: Multi-guardian `N - M + 1` quorum melt settlement, strict quote-field binding against
 *   `PendingMeltRecord`, strict Path A vs Path B state machine (zero fallthrough), and verified
 *   inclusion of change/refund leaves
 * - H1 / M7: Multi-guardian quorum reads on `/v1/checkstate`, `/v1/melt/quote`, and `/v1/restore`
 * - H4: Monotonic `attestedEpochId` & `attestedEpochTimestamp` tracking per federation
 * - M1: Melt fee parity (`MeltRequest.fee = 0`, selection = `payout + feeReserve`)
 * - M2: WAL persist-before-broadcast for HD counters, mint quotes, and pending melts
 * - M3: Lock-aware note selection (bearer notes only for bearer sends/melts/consolidations)
 * - M4: HTLC parity (root-attested timestamp, positive/non-overflow locktime, persisted preimages,
 *   `verifyIncomingHtlc` using `verifyHtlcLocktimeMargin`)
 * - M6: Strict schema/version/network validation on `load()` & multi-input root agreement enforcement
 * - M8: Federation pinning (`expectedFederationId`, immutable guardian key pinning on sync,
 *   and `autoJoinFederation` defaults to `false` on `receive()`)
 */

declare const BEARER_LOCK_HASH_HEX: string;
declare const SUBTREE_BUCKET_SIZE = 1024;
declare const MAX_SWAP_INPUTS = 4;
declare const MAX_SWAP_OUTPUTS = 4;
declare const CHECKSTATE_PADDING_MULTIPLE = 32;
declare const RESTORE_PADDING_MULTIPLE = 64;
declare const RESTORE_SAFETY_MARGIN = 16;
declare const DEFAULT_RESTORE_GAP_LIMIT = 200;
declare const MAX_REASONABLE_SWAP_FEE_GRAINS = 100000n;
declare const MIN_HTLC_LOCKTIME_MARGIN_SECS = 300n;
interface EcashWalletOptions {
    network: NetworkId;
    storage?: StorageAdapter;
    storageKey?: string;
    fetch?: typeof globalThis.fetch;
    timeoutMs?: number;
}
interface EcashWalletEvents extends Record<string, unknown> {
    'federation:joined': FederationInfo;
    'mint:claimed': {
        federationId: string;
        quoteId: string;
        amountGrains: bigint;
    };
    'ecash:sent': SendEcashResult;
    'ecash:received': ReceiveEcashResult;
    'melt:submitted': {
        federationId: string;
        quoteId: string;
        response: MeltResponse;
    };
    'melt:settled': {
        federationId: string;
        quoteId: string;
        state: 'CONFIRMED' | 'REFUNDED';
    };
}
/** Verify SIP-0002 §7.1 cross-federation HTLC locktime safety margin. */
declare function verifyHtlcLocktimeMargin(aliceLocktime: bigint, fedAEpochTimestamp: bigint, fedBLocktimeSecs: bigint, minMarginSecs?: bigint): void;
declare class EcashWallet extends TypedEventEmitter<EcashWalletEvents> {
    readonly network: NetworkId;
    private readonly storage;
    private readonly storageKey;
    private readonly fetchImpl?;
    private readonly timeoutMs?;
    private readonly mutex;
    private readonly masterSeedHex;
    private federations;
    private noteCounters;
    private mintClaimCounters;
    private notes;
    private pendingMintQuotes;
    private pendingMelts;
    private htlcSecrets;
    private pendingSends;
    private cachedUserLockKeypair;
    private constructor();
    static create(options: EcashWalletOptions): Promise<{
        wallet: EcashWallet;
        mnemonic: string;
    }>;
    static fromMnemonic(mnemonic: string, options: EcashWalletOptions): Promise<EcashWallet>;
    static fromMasterSeed(masterSeedHex: string, options: EcashWalletOptions): Promise<EcashWallet>;
    static load(options: EcashWalletOptions): Promise<EcashWallet | null>;
    getLockPubkeyHex(): Promise<string>;
    private getUserLockKeypair;
    private makeClient;
    private requireFederation;
    private getClientForFederation;
    private advanceAttestedEpoch;
    /**
     * Join a SIP-0002 federation by gateway URL.
     *
     * Security guarantees:
     * - Verifies `3M > 2N` quorum safety, deterministic `federation_id`, network match, ML-DSA-65
     *   guardian keys, and swap fee ceiling.
     * - M8: Supports optional `expectedFederationId` pinning (recommended for production wallets).
     * - Fetches and cryptographically verifies the active Merkle root's ML-DSA-65 quorum attestation
     *   before accepting the federation (establishing a root-attested `attestedEpochTimestamp`).
     */
    joinFederation(gatewayUrl: string, options?: {
        expectedFederationId?: string;
    }): Promise<FederationInfo>;
    /** Refresh federation metadata and verify its active Merkle root ML-DSA-65 attestation. */
    syncFederation(federationId: string): Promise<FederationInfo>;
    private validateAndStoreFederation;
    listFederations(): FederationInfo[];
    listNotes(federationId?: string): EcashNote[];
    getBalances(): EcashFederationBalance[];
    getBalance(federationId?: string): bigint;
    private fetchVerifiedPath;
    /**
     * M6: Fetch verified Merkle paths for multiple inputs and guarantee ALL inputs share the
     * EXACT SAME ML-DSA-65 attested `anchorRootHex` before STARK proving!
     */
    private fetchConsistentInputPaths;
    /**
     * C1: Cryptographically verify that EVERY newly created output leaf is actually committed
     * in the federation's Merkle tree at its claimed `leafIndex` under an ML-DSA-65 quorum-attested
     * root before accepting or persisting the note!
     */
    private verifyOutputLeafInclusions;
    private allocateNoteCounter;
    private allocateMintClaimCounter;
    requestMintQuote(federationId: string, amountGrains: bigint): Promise<MintQuote>;
    pollMintQuote(federationId: string, quoteId: string): Promise<MintQuote>;
    claimMintQuote(federationId: string, quoteId: string): Promise<EcashNote[]>;
    watchMintQuote(federationId: string, quoteId: string, options?: {
        pollIntervalMs?: number;
        timeoutMs?: number;
        autoClaim?: boolean;
        onUpdate?: (quote: MintQuote) => void;
    }): Promise<{
        quote: MintQuote;
        notes?: EcashNote[];
    }>;
    /** M3: Strictly selects UNSPENT **bearer** notes (`lockHashHex === BEARER_LOCK_HASH_HEX`). */
    private selectUnspentBearerNotes;
    consolidateNotes(federationId: string, treeId?: number): Promise<EcashNote | null>;
    private executeInternalSwap;
    send(federationId: string, amountGrains: bigint, options?: {
        memo?: string;
        requestId?: string;
    }): Promise<SendEcashResult>;
    sendP2pk(federationId: string, amountGrains: bigint, receiverPkHex: string, options?: {
        locktime?: bigint;
        refundPkHex?: string;
        memo?: string;
        contextHashHex?: string;
        contextSaltHex?: string;
    }): Promise<SendEcashResult>;
    private sendLockedInternal;
    /**
     * Submit a saved send, or finish one whose reply was lost. The mint answers a repeated
     * `requestId` with its original response, so this is safe to call any number of times.
     *
     * Until a submission may have reached the mint, a failure cancels the send. Afterwards the
     * send only goes forward, because that submission may still settle. It is given up only
     * when it can't: something else spent its notes, or the mint refuses it long after the
     * last submission whose outcome is unknown. Call with the mutex held.
     */
    private finishSend;
    /**
     * Submit to one gateway after another. `refused` means every gateway that was tried
     * answered with a refusal, so none of them can have settled this submission.
     */
    private submitSend;
    private toSendResult;
    /**
     * Forget a send that can't settle. `RECHECK` leaves its notes as they are, for
     * `recoverPending` to look up one by one.
     */
    private dropSend;
    /**
     * Look for a send's outputs in its tree. Each bucket is checked against a quorum-attested
     * root, so one guardian can't hide them. Returns null only when they aren't there.
     */
    private findOutputLeaves;
    /** Settled sends whose token the caller hasn't confirmed storing yet. */
    listCompletedSends(federationId?: string): Array<SendEcashResult & {
        memo: string;
    }>;
    /** Call once the token is stored somewhere durable. The wallet then forgets it. */
    confirmSend(requestId: string): Promise<void>;
    inspectToken(tokenStr: string): Promise<DecodedToken>;
    /**
     * Receive a `scashA...` token via SIP-0002's mandatory swap-on-receipt into fresh HD-recoverable
     * notes, verifying Merkle inclusion of every received output leaf (C1).
     *
     * M8: `autoJoinFederation` defaults to **`false`** — unjoined federations are rejected unless
     * the caller explicitly opts in with `{ autoJoinFederation: true }` (which still pins
     * `expectedFederationId: decoded.federationId`).
     */
    receive(tokenStr: string, options?: {
        autoJoinFederation?: boolean;
        htlcPreimageHex?: string;
        refund?: boolean;
    }): Promise<ReceiveEcashResult>;
    requestMeltQuote(federationId: string, toAddress: string, amountGrains: bigint, speed?: MeltSpeed): Promise<MeltQuote>;
    /**
     * Submit a STARK-proven melt against `quote`.
     *
     * - M1: Charges ONLY `payout + fee_reserve` (`MeltRequest.fee = 0`, matching upstream `scruple-cash-wallet`)!
     * - M2: Durably persists HD counters, `PENDING_MELT` input state, and `PendingMeltRecord` WAL BEFORE broadcast!
     * - C1 & C2: Verifies quorum settlement and Merkle inclusion proofs for all change/refund outputs!
     */
    melt(federationId: string, quote: MeltQuote, options?: {
        refundMode?: 'pathA' | 'pathB';
    }): Promise<MeltResponse>;
    /**
     * Poll a melt quote across `N - M + 1` guardians (C2), verify quote binding against the local
     * `PendingMeltRecord`, and verify Merkle inclusion proofs for all change/refund leaves (C1).
     */
    pollMeltQuote(federationId: string, quoteId: string): Promise<MeltQuote>;
    watchMeltQuote(federationId: string, quoteId: string, options?: {
        pollIntervalMs?: number;
        timeoutMs?: number;
        onUpdate?: (quote: MeltQuote) => void;
    }): Promise<MeltQuote>;
    private verifyAndSettlePendingMelt;
    private addNoteIfMissing;
    /** Create an HTLC invoice and atomically persist the secret preimage keyed by `htlcDigestHex` (M4). */
    createHtlcInvoice(federationId: string, amountGrains: bigint): Promise<{
        invoice: HtlcInvoice;
        preimageHex: string;
    }>;
    /** Retrieve a previously persisted HTLC preimage by its `htlcDigestHex`. */
    getHtlcPreimage(htlcDigestHex: string): string | null;
    /**
     * Create an HTLC-locked note using a strictly ML-DSA-65 root-attested `epoch_timestamp` (M4).
     */
    createHtlcNote(federationId: string, amountGrains: bigint, htlcDigestHex: string, receiverPkHex: string, locktimeSecsFromNow: bigint, options?: {
        memo?: string;
    }): Promise<{
        send: SendEcashResult;
        locktime: bigint;
        lockHashHex: string;
    }>;
    /**
     * Verify an incoming HTLC token's lock terms, ML-DSA-65 attested locktime safety margin (M4),
     * Merkle inclusion proof, and quorum `UNSPENT` state before forwarding a cross-federation leg.
     */
    verifyIncomingHtlc(tokenStr: string, params: {
        expectedFederationId: string;
        expectedHtlcDigestHex: string;
        minAmountGrains: bigint;
        outgoingLocktimeSecs: bigint;
        minMarginSecs?: bigint;
    }): Promise<DecodedToken>;
    claimHtlc(tokenStr: string, preimageHex: string): Promise<ReceiveEcashResult>;
    refundHtlc(tokenStr: string): Promise<ReceiveEcashResult>;
    /**
     * Privacy-preserving BIP-39 deterministic seed recovery (`POST /v1/restore` + quorum `/v1/checkstate`
     * + MANDATORY Merkle inclusion verification against ML-DSA-65 attested roots) (C1, H1, M7).
     */
    restoreFromSeed(federationId: string, options?: {
        gapLimit?: number;
    }): Promise<{
        recoveredNotes: EcashNote[];
        recoveredGrains: bigint;
    }>;
    /** Reconcile pending melts & verify note nullifier states via multi-guardian quorum (H1). */
    recoverPending(federationId?: string): Promise<{
        settledMelts: number;
        reconciledNotes: number;
    }>;
    migrateRetiredTrees(federationId: string): Promise<EcashNote[]>;
    private save;
}

export { BEARER_LOCK_HASH_HEX, CHECKSTATE_PADDING_MULTIPLE, DEFAULT_RESTORE_GAP_LIMIT, EcashWallet, type EcashWalletEvents, type EcashWalletOptions, MAX_MINT_RESPONSE_BYTES, MAX_REASONABLE_SWAP_FEE_GRAINS, MAX_SWAP_INPUTS, MAX_SWAP_OUTPUTS, MIN_HTLC_LOCKTIME_MARGIN_SECS, type MintClientOptions, RESTORE_PADDING_MULTIPLE, RESTORE_SAFETY_MARGIN, SUBTREE_BUCKET_SIZE, ScrupleMintClient, verifyHtlcLocktimeMargin };
