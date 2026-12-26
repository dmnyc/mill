import { N as NetworkId } from './common-BiFH6-9l.js';

interface OutPoint {
    height: bigint;
    txIndex: number;
    outIndex: number;
}
interface TxOutput {
    addrVersion: number;
    addrHashHex: string;
    amount: bigint;
}
interface SpendableUtxo {
    outpoint: OutPoint;
    txid: string;
    addrVersion: number;
    addrHashHex: string;
    amount: bigint;
    isCoinbase: boolean;
    mature: boolean;
    spentInMempool?: boolean;
}
interface ParsedAddress {
    version: number;
    addrHashHex: string;
    network?: NetworkId;
    isBech32m: boolean;
    legacyAddress: string;
}
interface DerivedHdKey {
    index: number;
    pubkeyHex: string;
    secretKeyHex: string;
    addrHashHex: string;
    legacyAddress: string;
    mainnetAddress: string;
    testnetAddress: string;
    devnetAddress: string;
}
interface KeyRecord {
    /** Legacy `xsl1:<64-hex>` format for 100% compatibility with desktop/Android `wallet.json`. */
    address: string;
    addrHashHex: string;
    pubkeyHex: string;
    secretKeyHex: string;
    hdIndex?: number;
    isChange?: boolean;
    label?: string;
}
interface OnChainBalance {
    /** Total confirmed grains (mature + immature). */
    confirmed: bigint;
    /** Spendable confirmed grains (coinbase outputs past maturity). */
    confirmedMature: bigint;
    /** Confirmed coinbase grains not yet past maturity. */
    confirmedImmature: bigint;
    /** Net unconfirmed mempool delta (may be negative for outgoing unconfirmed txs). */
    unconfirmed: bigint;
    /** Spendable balance right now (mature UTXOs minus frozen and pending-spent). */
    spendable: bigint;
}
interface AddressHistoryEntry {
    txid: string;
    height?: number | null;
    timestamp?: number | null;
    netDelta: bigint;
    fee?: bigint | null;
    confirmed: boolean;
}
interface DecodedTxAuth {
    kind: 'single_sig' | 'multisig';
    addrVersion: number;
    addrHashHex: string;
    pubkeyHex?: string;
    threshold?: number;
    pubkeysHex?: string[];
}
interface DecodedTransaction {
    coinbaseHeight?: bigint;
    inputs: OutPoint[];
    outputs: TxOutput[];
    auth: DecodedTxAuth[];
    txid: string;
    wtxid: string;
    sizeBytes: number;
}
interface SignedTransactionResult {
    txHex: string;
    txid: string;
    wtxid: string;
    sizeBytes: number;
    feeGrains: bigint;
    inputs: OutPoint[];
    outputs: TxOutput[];
}
interface SignedRbfBumpResult {
    bumpHex: string;
    txHex: string;
    txid: string;
    wtxid: string;
    sizeBytes: number;
    feeGrains: bigint;
    shrinkProofCount: number;
}
interface PendingOutgoingTx {
    txid: string;
    txHex: string;
    createdAtUnix: number;
    feeGrains: bigint;
    sizeBytes: number;
    spentOutpoints: OutPoint[];
    spentUtxos: SpendableUtxo[];
    outputs: TxOutput[];
    changeAddrHashHex?: string;
    replacedByTxid?: string;
}
interface ChainTipInfo {
    network: NetworkId;
    height: number;
    bestBlockHash?: string;
    mempoolCount?: number;
    coinbaseMaturity: number;
    dustFloor: bigint;
    minRelayFeePerByte: bigint;
}
interface DoubleSpendProofSummary {
    outpoint: OutPoint;
    originalTxid: string;
    conflictingTxid?: string;
    rawHex?: string;
}
/**
 * Desktop / Android compatible `WalletFileEnvelope` v1 plaintext payload shape.
 * Matches `scruple/src/wallet.rs` (`Wallet`).
 */
interface ScrupleDesktopWalletJson {
    master_seed_hex?: string;
    mnemonic_entropy_hex?: string;
    next_index: number;
    next_receive_index: number;
    next_change_index: number;
    keys: Array<{
        address: string;
        pubkey_hex: string;
        secret_key_hex: string;
        hd_index?: number;
        label?: string;
    }>;
    frozen_outpoints?: string[];
    labels?: Record<string, string>;
}
interface SendOnChainRecipient {
    address: string;
    amount: bigint;
}
interface SendOnChainOptions {
    /** Fee rate in grains/byte (defaults to provider estimate or `MIN_RELAY_FEE_PER_BYTE`). */
    feeRatePerByte?: bigint;
    /** Optional explicit change address (defaults to next unused odd HD change address). */
    changeAddress?: string;
    /** Broadcast with fast fluff flag if supported by node/Electrum. */
    fastFluff?: boolean;
    /** Optional dry-run: build & sign without broadcasting or marking UTXOs pending. */
    dryRun?: boolean;
}
interface BumpFeeOptions {
    /** New target fee rate in grains/byte (must strictly exceed original fee & satisfy RBF delta). */
    newFeeRatePerByte?: bigint;
    /** Or explicit total new fee in grains. */
    newFeeGrains?: bigint;
    /** Dry-run without broadcasting. */
    dryRun?: boolean;
}

export type { AddressHistoryEntry as A, BumpFeeOptions as B, ChainTipInfo as C, DoubleSpendProofSummary as D, KeyRecord as K, OnChainBalance as O, ParsedAddress as P, SpendableUtxo as S, TxOutput as T, SendOnChainOptions as a, SignedTransactionResult as b, DecodedTransaction as c, DecodedTxAuth as d, DerivedHdKey as e, OutPoint as f, PendingOutgoingTx as g, ScrupleDesktopWalletJson as h, SendOnChainRecipient as i, SignedRbfBumpResult as j };
