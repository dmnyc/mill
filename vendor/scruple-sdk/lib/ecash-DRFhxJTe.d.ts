import { N as NetworkId } from './common-BiFH6-9l.js';

type CustodyMode = 'federated_xsl2_tiered' | 'single_node_dev';
type FederationStatus = 'ACTIVE' | 'MIGRATING';
type TreeState = 'ACTIVE' | 'RETIRED' | 'PRUNED';
type MintQuoteState = 'UNPAID' | 'SEEN_MEMPOOL' | 'PAID' | 'ISSUED' | 'EXPIRED' | 'DOUBLE_SPEND_DETECTED';
type MeltSpeed = 'batched' | 'immediate';
type MeltState = 'UNPAID' | 'PENDING' | 'AWAITING_REFILL' | 'BROADCAST' | 'CONFIRMED' | 'REFUNDED' | 'EXPIRED';
type NullifierState = 'UNSPENT' | 'PENDING' | 'SPENT' | 'PRUNED';
interface GuardianDescriptor {
    guardian_id: number;
    name: string;
    url: string;
    mldsa65_pk: string;
    cold_master_pk: string;
    hot_master_pk: string;
}
interface GuardianSignature {
    guardian_id: number;
    signature: string;
}
interface CustodyConfig {
    mode: CustodyMode;
    threshold: number;
    guardians_total: number;
    guardians: GuardianDescriptor[];
    cold_vault_addrs: string[];
    hot_pool_addrs: string[];
    hot_pool_cap_grains: number;
    hot_hourly_rate_limit_grains: number;
    hot_daily_rate_limit_grains: number;
    hot_refill_threshold_grains: number;
}
interface RetiredTreeInfo {
    tree_id: number;
    final_root: string;
    leaf_count: number;
    retired_at_epoch: number;
    sunset_unix: number;
}
interface TreesInfo {
    active_tree_id: number;
    retired_trees: RetiredTreeInfo[];
}
interface FeePolicy {
    swap_fee_grains: number;
    min_melt_fee_reserve_grains: number;
}
interface MintLimits {
    min_mint_grains: number;
    max_mint_grains: number;
    min_melt_grains: number;
    max_melt_grains: number;
    max_stark_proof_bytes: number;
    max_total_deposits_grains?: number | null;
}
interface L1Policy {
    standard_confirmations: number;
    fast_confirmations?: number | null;
    fast_mint_max_grains: number;
    melt_batch_interval_secs: number;
    melt_timeout_secs: number;
    late_deposit_monitor_secs: number;
}
interface FederationInfo {
    federation_id: string;
    network: NetworkId;
    suite_id: number;
    status: FederationStatus;
    migration_target_fed_id?: string | null;
    migration_deadline_unix?: number | null;
    custody: CustodyConfig;
    trees: TreesInfo;
    fees: FeePolicy;
    limits: MintLimits;
    l1_policy: L1Policy;
    epoch_id: number;
    epoch_timestamp: number;
    bft_epoch_seq?: number | null;
}
interface MerkleRootResponse {
    tree_id: number;
    state: TreeState;
    leaf_count: number;
    anchor_root: string;
    epoch_id: number;
    epoch_timestamp: number;
    guardian_sigs: GuardianSignature[];
}
interface MerkleSubtreeResponse {
    tree_id: number;
    bucket_index: number;
    bucket_height: number;
    leaves: string[];
    upper_siblings: string[];
    anchor_root: string;
    epoch_id: number;
    epoch_timestamp: number;
    guardian_sigs: GuardianSignature[];
}
interface MerklePathResponse {
    tree_id: number;
    leaf_index: number;
    siblings: string[];
    anchor_root: string;
    epoch_id: number;
    epoch_timestamp: number;
    guardian_sigs: GuardianSignature[];
}
interface RecoveryHintEnvelope {
    tag: string;
    ciphertext: string;
}
interface MintQuote {
    quote_id: string;
    address: string;
    amount_grains: number;
    credited_grains: number;
    confirmations: number;
    required_confirmations: number;
    state: MintQuoteState;
    expiry_unix: number;
    monitor_until_unix: number;
    l1_txid?: string | null;
    claim_pubkey?: string | null;
    guardian_sigs: GuardianSignature[];
    additional_quote_ids?: string[];
}
interface MintOutputSpec {
    amount: number;
    lock_hash: string;
    note_id: string;
    recovery_hint?: RecoveryHintEnvelope | null;
}
interface MintRequest {
    quote_id: string;
    tree_id: number;
    outputs: MintOutputSpec[];
    claim_sig?: string | null;
}
interface MintResponse {
    quote_id: string;
    tree_id: number;
    leaf_indices: number[];
    new_root: string;
    epoch_id: number;
    epoch_timestamp: number;
    guardian_sigs: GuardianSignature[];
}
interface SwapRequest {
    request_id: string;
    in_tree_id: number;
    out_tree_id: number;
    anchor_root: string;
    nullifiers: string[];
    out_commitments: string[];
    in_lock_hashes: string[];
    fee: number;
    bind_digest: string;
    stark_proof_b64: string;
    lock_witnesses: unknown[];
    recovery_hints: RecoveryHintEnvelope[];
}
interface SwapResponse {
    request_id: string;
    out_tree_id: number;
    leaf_indices: number[];
    new_root: string;
    epoch_id: number;
    epoch_timestamp: number;
    guardian_sigs: GuardianSignature[];
}
interface MeltQuote {
    quote_id: string;
    address: string;
    amount_grains: number;
    fee_reserve_grains: number;
    speed: MeltSpeed;
    state: MeltState;
    expiry_unix: number;
    l1_txid?: string | null;
    confirmations: number;
    required_confirmations: number;
    change_leaf_indices: number[];
    refund_leaf_index?: number | null;
    guardian_sigs: GuardianSignature[];
}
interface MeltRequest {
    request_id: string;
    quote_id: string;
    in_tree_id: number;
    out_tree_id: number;
    anchor_root: string;
    nullifiers: string[];
    out_commitments: string[];
    in_lock_hashes: string[];
    fee: number;
    bind_digest: string;
    stark_proof_b64: string;
    lock_witnesses: unknown[];
    refund_note_id?: string | null;
    refund_lock_hash?: string | null;
    recovery_hints: RecoveryHintEnvelope[];
    refund_recovery_hint?: RecoveryHintEnvelope | null;
}
interface MeltResponse {
    request_id: string;
    quote_id: string;
    state: MeltState;
    l1_txid?: string | null;
    confirmations: number;
    required_confirmations: number;
    change_leaf_indices: number[];
    refund_leaf_index?: number | null;
    epoch_id: number;
    epoch_timestamp: number;
    guardian_sigs: GuardianSignature[];
}
interface CheckStateResponse {
    tree_id: number;
    states: NullifierState[];
}
interface RestoreHintEntry {
    tag: string;
    tree_id: number;
    leaf_index: number;
    ciphertext: string;
}
interface RestoreResponse {
    hints: RestoreHintEntry[];
}
type LockDescriptor = {
    kind: 'p2pk';
    receiverPkHex: string;
    locktime: bigint;
    refundPkHex: string;
} | {
    kind: 'htlc';
    htlcDigestHex: string;
    receiverPkHex: string;
    locktime: bigint;
    refundPkHex: string;
};
interface TokenNote {
    treeId: number;
    leafIndex: number;
    amount: bigint;
    secretHex: string;
    lockDescHex?: string;
    lock?: LockDescriptor;
    lockHashHex: string;
}
interface DecodedToken {
    version: number;
    suiteId: number;
    federationId: string;
    gatewayUrl: string;
    memo: string;
    notes: TokenNote[];
    totalGrains: bigint;
}
type WalletNoteState = 'UNSPENT' | 'PENDING_SEND' | 'PENDING_MELT' | 'SPENT';
interface EcashNote {
    federationId: string;
    treeId: number;
    leafIndex: number;
    amount: bigint;
    secretHex: string;
    noteIdHex: string;
    commitmentHex: string;
    nullifierHex: string;
    lockHashHex: string;
    lockDescHex?: string;
    state: WalletNoteState;
    hdCounter?: number;
}
interface PendingMintQuoteRecord {
    federationId: string;
    quoteId: string;
    address: string;
    amountGrains: bigint;
    claimKeyIndex: number;
    claimPubkeyHex: string;
    state: MintQuoteState;
    expiryUnix: number;
    createdAtUnix: number;
}
interface PendingMeltRecord {
    federationId: string;
    requestId: string;
    quoteId: string;
    address: string;
    payoutGrains: bigint;
    feeReserveGrains: bigint;
    feeGrains: bigint;
    refundMode: 'pathA' | 'pathB';
    inTreeId: number;
    outTreeId: number;
    inputNullifiers: string[];
    state: MeltState;
    changeNotes: Array<{
        amount: bigint;
        secretHex: string;
        noteIdHex: string;
        lockHashHex: string;
        hdCounter: number;
    }>;
    refundNote?: {
        amount: bigint;
        secretHex: string;
        noteIdHex: string;
        lockHashHex: string;
        hdCounter: number;
    };
    l1Txid?: string;
    createdAtUnix: number;
}
interface HtlcSecretRecord {
    federationId: string;
    htlcDigestHex: string;
    preimageHex: string;
    amountGrains: bigint;
    createdAtUnix: number;
}
interface EcashFederationBalance {
    federationId: string;
    network: NetworkId;
    gatewayUrls: string[];
    unspentGrains: bigint;
    pendingSendGrains: bigint;
    pendingMeltGrains: bigint;
    unspentNoteCount: number;
    retiredTreeGrains: bigint;
    retiredTreeNoteCount: number;
}
interface HtlcInvoice {
    federationId: string;
    amountGrains: bigint;
    htlcDigestHex: string;
    receiverPkHex: string;
}
interface SendEcashResult {
    /** Identifies this send in `listCompletedSends()` and `confirmSend()`. */
    requestId: string;
    token: string;
    amountGrains: bigint;
    feeGrains: bigint;
    federationId: string;
    notes: TokenNote[];
}
/** A send saved before it is submitted, so a lost reply can't lose the token. */
interface PendingSendRecord {
    requestId: string;
    federationId: string;
    inTreeId: number;
    outTreeId: number;
    /** Order matters: the mint matches a repeated request on it. */
    inputNullifiers: string[];
    amountGrains: bigint;
    feeGrains: bigint;
    lockHashHex: string;
    lockDescHex?: string;
    secretHex: string;
    noteIdHex: string;
    memo: string;
    change?: {
        amount: bigint;
        secretHex: string;
        noteIdHex: string;
        hdCounter: number;
        recoveryHint: RecoveryHintEnvelope;
    };
    /** Last submission that may have reached the mint. Saved before submitting. */
    lastSubmittedAtUnix?: number;
    /** No output of this send can sit below this leaf. */
    searchFromLeaf: number;
    createdAtUnix: number;
    /** Set once settled. Kept until the caller confirms it has stored the token. */
    completed?: {
        token: string;
        leafIndex: number;
    };
}
interface ReceiveEcashResult {
    federationId: string;
    receivedGrains: bigint;
    feeGrains: bigint;
    notes: EcashNote[];
}

export type { RetiredTreeInfo as A, SwapRequest as B, CheckStateResponse as C, DecodedToken as D, EcashFederationBalance as E, FederationInfo as F, GuardianDescriptor as G, HtlcInvoice as H, SwapResponse as I, TreeState as J, TreesInfo as K, L1Policy as L, MintQuote as M, NullifierState as N, PendingMeltRecord as P, ReceiveEcashResult as R, SendEcashResult as S, TokenNote as T, WalletNoteState as W, MeltSpeed as a, MeltQuote as b, MeltResponse as c, CustodyConfig as d, CustodyMode as e, EcashNote as f, FederationStatus as g, FeePolicy as h, GuardianSignature as i, HtlcSecretRecord as j, LockDescriptor as k, MeltRequest as l, MeltState as m, MerklePathResponse as n, MerkleRootResponse as o, MerkleSubtreeResponse as p, MintLimits as q, MintOutputSpec as r, MintQuoteState as s, MintRequest as t, MintResponse as u, PendingMintQuoteRecord as v, PendingSendRecord as w, RecoveryHintEnvelope as x, RestoreHintEntry as y, RestoreResponse as z };
