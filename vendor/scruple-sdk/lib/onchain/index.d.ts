import { C as ChainProvider } from '../chain-provider-DC6LXVNP.js';
import { StorageAdapter } from '../storage/index.js';
import { T as TypedEventEmitter, N as NetworkId } from '../common-BiFH6-9l.js';
import { O as OnChainBalance, b as SignedTransactionResult, j as SignedRbfBumpResult, K as KeyRecord, S as SpendableUtxo, A as AddressHistoryEntry, g as PendingOutgoingTx, i as SendOnChainRecipient, a as SendOnChainOptions, B as BumpFeeOptions, T as TxOutput, f as OutPoint } from '../onchain-CuQ4qsa8.js';

/**
 * High-level Scruple L1 Post-Quantum HD Wallet (`OnChainWallet`).
 *
 * Security-hardened per audit findings H2, M2, M6:
 * - Strict schema, version, network, and key-consistency validation on load/import
 * - Anti-downgrade encrypted `WalletFileEnvelope` v1 import (`fromEnvelope` requires passphrase;
 *   plaintext import requires explicit `fromPlaintextEnvelope`)
 * - Provider network verification & configurable `maxFeeRatePerByte` cap before signing
 * - Write-ahead durability: HD index allocation & pending tx state persisted BEFORE broadcast
 * - Height-aware pending tx reconciliation (never prematurely drops pending txs on stale providers)
 * - Ownership-Proven FSS-RBF (`bumpFee`) verifies decoded original tx outputs & signer ownership
 */

declare const DEFAULT_MAX_ONCHAIN_FEE_RATE = 10000n;
interface OnChainWalletOptions {
    network: NetworkId;
    provider?: ChainProvider;
    storage?: StorageAdapter;
    storageKey?: string;
    gapLimit?: number;
    /** Upper safety ceiling on fee rate in grains/byte (default: 10,000). */
    maxFeeRatePerByte?: bigint;
}
interface OnChainWalletEvents extends Record<string, unknown> {
    sync: {
        height: number;
        balance: OnChainBalance;
        utxoCount: number;
    };
    'tx:sent': SignedTransactionResult;
    'tx:bumped': {
        oldTxid: string;
        bump: SignedRbfBumpResult;
    };
}
declare class OnChainWallet extends TypedEventEmitter<OnChainWalletEvents> {
    readonly network: NetworkId;
    private provider?;
    private readonly storage;
    private readonly storageKey;
    private readonly gapLimit;
    private readonly maxFeeRatePerByte;
    private readonly mutex;
    private masterSeedHex;
    private mnemonicEntropyHex?;
    private nextReceiveIndex;
    private nextChangeIndex;
    private keys;
    private keysByHash;
    private keysByIndex;
    private frozenOutpoints;
    private labels;
    private pendingTxs;
    private cachedUtxos;
    private cachedHeight;
    private constructor();
    /** Create a brand-new HD wallet with a fresh 24-word BIP-39 mnemonic. */
    static create(options: OnChainWalletOptions): Promise<{
        wallet: OnChainWallet;
        mnemonic: string;
    }>;
    /** Create or restore an HD wallet from a 24-word BIP-39 mnemonic. */
    static fromMnemonic(mnemonic: string, options: OnChainWalletOptions): Promise<OnChainWallet>;
    /** Load an existing `OnChainWallet` from its `StorageAdapter` (strictly validates schema & network). */
    static load(options: OnChainWalletOptions): Promise<OnChainWallet | null>;
    /**
     * Import an ENCRYPTED `scruple` desktop or Android `WalletFileEnvelope` v1 JSON.
     * Strictly rejects plaintext (`encrypted: false`) envelopes (H2); use `fromPlaintextEnvelope()`
     * explicitly when migrating an unencrypted desktop `wallet.json`.
     */
    static fromEnvelope(envelopeJson: string, passphrase: string, options: OnChainWalletOptions): Promise<OnChainWallet>;
    /** Explicitly import an unencrypted (`encrypted: false`) desktop `WalletFileEnvelope` v1 JSON. */
    static fromPlaintextEnvelope(envelopeJson: string, options: OnChainWalletOptions): Promise<OnChainWallet>;
    private static buildFromDesktopJson;
    /** Attach or swap the `ChainProvider` at runtime. */
    setProvider(provider: ChainProvider): void;
    private requireProvider;
    /** M6: Verify that the attached provider serves this wallet's exact network. */
    private verifyProviderNetwork;
    private assertSafeFeeRate;
    getMasterSeedHex(): string;
    getMnemonic(): Promise<string | null>;
    exportEnvelope(passphrase?: string): Promise<string>;
    listKeys(): KeyRecord[];
    getPrimaryAddress(): Promise<string>;
    getNewReceiveAddress(label?: string): Promise<{
        address: string;
        hdIndex: number;
        addrHashHex: string;
    }>;
    private allocateChangeKey;
    private ensureKeyAtIndex;
    discoverAddresses(gapLimit?: number): Promise<number>;
    sync(options?: {
        discover?: boolean;
    }): Promise<{
        height: number;
        balance: OnChainBalance;
        utxos: SpendableUtxo[];
    }>;
    listUtxos(): SpendableUtxo[];
    setUtxoFrozen(op: {
        height: bigint;
        txIndex: number;
        outIndex: number;
    }, frozen: boolean): Promise<void>;
    getBalance(): OnChainBalance;
    private computeBalance;
    private getPendingSpentOutpoints;
    getHistory(options?: {
        limit?: number;
        offset?: number;
    }): Promise<AddressHistoryEntry[]>;
    listPendingTransactions(): PendingOutgoingTx[];
    send(recipientOrList: SendOnChainRecipient | SendOnChainRecipient[], options?: SendOnChainOptions): Promise<SignedTransactionResult>;
    sendMax(toAddress: string, options?: Omit<SendOnChainOptions, 'changeAddress'>): Promise<SignedTransactionResult>;
    bumpFee(txid: string, options: BumpFeeOptions): Promise<SignedRbfBumpResult>;
    private mapUtxosToSignInputs;
    private save;
}

/**
 * Exact canonical LEB128 size estimation & deterministic coin selection for Scruple L1.
 *
 * Takes advantage of Scruple's deduplicated `TxAuth` (1 x 260 B `TxAuth::SingleSig` per unique
 * input address hash, regardless of how many UTXOs share that address).
 */

/** Fixed wire size of a `TxAuth::SingleSig` entry: 1 B tag + 83 B pubkey + 176 B sig = 260 B. */
declare const SINGLE_SIG_AUTH_BYTES = 260;
/** Canonical unsigned LEB128 varint length in bytes. */
declare function varintLength(value: bigint | number): number;
declare function outpointWireLength(op: OutPoint): number;
declare function outputWireLength(out: Pick<TxOutput, 'amount'>): number;
/**
 * Exact serialized wire byte length of a single-sig Scruple L1 transaction.
 */
declare function estimateSingleSigTxBytes(inputs: SpendableUtxo[], outputs: Array<Pick<TxOutput, 'amount'>>): number;
interface CoinSelectionResult {
    selected: SpendableUtxo[];
    totalInput: bigint;
    totalOutput: bigint;
    feeGrains: bigint;
    changeGrains: bigint;
    estimatedBytes: number;
}
declare function outpointKey(op: OutPoint): string;
/**
 * Select confirmed, mature, unfrozen UTXOs to fund `recipients` at `feeRatePerByte`.
 *
 * Strategy:
 * 1. Sort UTXOs by largest amount first (minimizing input count & signature count),
 *    with deterministic tie-breaking by `OutPoint`.
 * 2. Accumulate inputs until `totalIn >= targetOut + fee(with change)` or exact/dust-absorbed fit.
 * 3. If leftover `< DUST_FLOOR_GRAINS`, absorb dust into the miner fee (no dust change output).
 */
declare function selectCoins(params: {
    utxos: SpendableUtxo[];
    recipients: Array<{
        amount: bigint;
    }>;
    feeRatePerByte?: bigint;
    dustFloor?: bigint;
}): CoinSelectionResult;

export { type CoinSelectionResult, DEFAULT_MAX_ONCHAIN_FEE_RATE, OnChainWallet, type OnChainWalletEvents, type OnChainWalletOptions, SINGLE_SIG_AUTH_BYTES, estimateSingleSigTxBytes, outpointKey, outpointWireLength, outputWireLength, selectCoins, varintLength };
