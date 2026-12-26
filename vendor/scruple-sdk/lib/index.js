import { OnChainWallet } from './chunk-G2MMY2VR.js';
export { DEFAULT_MAX_ONCHAIN_FEE_RATE, OnChainWallet, SINGLE_SIG_AUTH_BYTES, estimateSingleSigTxBytes, outpointKey, outpointWireLength, outputWireLength, selectCoins, varintLength } from './chunk-G2MMY2VR.js';
import { EcashWallet } from './chunk-XFCVFBXH.js';
export { BEARER_LOCK_HASH_HEX, CHECKSTATE_PADDING_MULTIPLE, DEFAULT_RESTORE_GAP_LIMIT, EcashWallet, MAX_MINT_RESPONSE_BYTES, MAX_REASONABLE_SWAP_FEE_GRAINS, MAX_SWAP_INPUTS, MAX_SWAP_OUTPUTS, MIN_HTLC_LOCKTIME_MARGIN_SECS, RESTORE_PADDING_MULTIPLE, RESTORE_SAFETY_MARGIN, SUBTREE_BUCKET_SIZE, ScrupleMintClient, verifyHtlcLocktimeMargin } from './chunk-XFCVFBXH.js';
export { ScrupleElectrumClient } from './chunk-BT5QA3B6.js';
export { MAX_RPC_ADDR_BATCH, MAX_RPC_BODY_BYTES, ScrupleRpcClient } from './chunk-QN6QKQBX.js';
import './chunk-6MGQ2RMP.js';
export { ADDR_VERSION_MULTISIG_SQISIGN_L1, ADDR_VERSION_SQISIGN_L1, AsyncMutex, DEFAULT_GAP_LIMIT, DUST_FLOOR_GRAINS, GRAINS_PER_XSL, MAX_MULTISIG_KEYS, MAX_STANDARD_TX_OUTPUTS, MAX_TX_IO, MAX_TX_SIZE, MIN_RELAY_FEE_PER_BYTE, NETWORK_CONFIGS, SCRUPLE_SYMBOL, SCRUPLE_TICKER, SQISIGN_PK_LEN, SQISIGN_SIG_LEN, TypedEventEmitter, bytesToHex, formatXsl, getNetworkConfig, hexToBytes, parseXsl, randomBytes, randomHex, toBigInt } from './chunk-IOPISVP7.js';
import { MemoryStorageAdapter } from './chunk-ATBSK4MB.js';
export { ChromeStorageAdapter, EncryptedStorageAdapter, IndexedDbStorageAdapter, JsonFileStorageAdapter, MemoryStorageAdapter } from './chunk-ATBSK4MB.js';
import { generateMnemonic } from './chunk-2R6XATUQ.js';
export { addressHashFromPubkey, blake3DomainHash, blake3Hash, buildAndSignRbfBump, buildAndSignTx, computeContextSecret, computeEpochAttestationDigest, computeFederationId, computeHtlcDigest, computeMintQuoteAttestationDigest, computeNotePrimitives, decodeEcashToken, decodeLockDescriptor, decodeTransaction, decodeTxBump, decryptRecoveryHint, decryptWalletEnvelope, deriveEcashNoteSecret, deriveHdKey, deriveHdKeysBatch, deriveMintClaimKeypair, deriveMultisigHdKey, deriveUserLockKeypair, encodeEcashToken, encodeLockDescriptor, encryptRecoveryHint, encryptWalletEnvelope, entropyToMnemonic, formatAddressBech32m, formatAddressLegacy, generateMnemonic, initScrupleCrypto, isScrupleCryptoInitialized, mldsa65Keygen, mldsa65SignBft, mldsa65VerifyBft, mnemonicToSeed, multisigAddressHash, parseAddress, parseLegacyAddress, parsePlaintextWalletEnvelope, prepareAndProveMelt, prepareAndProveSwap, signMintClaim, sqisignSign, sqisignVerify, validateAddress, validateMnemonic, verifyAndExtractSubtreePath, verifyFederationInfo, verifyMerklePath, verifyMerkleRootAttestation, verifyMintQuoteAttestation, verifyMintResponseAttestation, verifyStarkProof, verifySwapResponseAttestation, verifyTransactionSignatures } from './chunk-2R6XATUQ.js';
export { AttestationError, CryptoError, ElectrumError, InsufficientFundsError, InvalidAddressError, MintApiError, MintErrorCode, NetworkError, RpcError, ScrupleError, StorageError } from './chunk-XNGC5ALW.js';

// src/wallet/scruple-wallet.ts
var ScrupleWallet = class _ScrupleWallet {
  network;
  onchain;
  ecash;
  constructor(network, onchain, ecash) {
    this.network = network;
    this.onchain = onchain;
    this.ecash = ecash;
  }
  /** Create a brand-new unified Scruple wallet with a fresh 24-word BIP-39 mnemonic. */
  static async create(options) {
    const mnemonic = await generateMnemonic();
    const wallet = await _ScrupleWallet.fromMnemonic(mnemonic, options);
    return { wallet, mnemonic };
  }
  /** Restore or initialize a unified Scruple wallet from a single 24-word BIP-39 mnemonic. */
  static async fromMnemonic(mnemonic, options) {
    const storage = options.storage ?? new MemoryStorageAdapter();
    const prefix = options.storagePrefix ?? "wallet";
    const onchain = await OnChainWallet.fromMnemonic(mnemonic, {
      network: options.network,
      provider: options.provider,
      storage,
      storageKey: `${prefix}:onchain:${options.network}`,
      gapLimit: options.gapLimit
    });
    const ecash = await EcashWallet.fromMasterSeed(onchain.getMasterSeedHex(), {
      network: options.network,
      storage,
      storageKey: `${prefix}:ecash:${options.network}`,
      fetch: options.fetch
    });
    return new _ScrupleWallet(options.network, onchain, ecash);
  }
  /** Load an existing unified wallet from its `StorageAdapter` (returns `null` if absent). */
  static async load(options) {
    const storage = options.storage ?? new MemoryStorageAdapter();
    const prefix = options.storagePrefix ?? "wallet";
    const onchain = await OnChainWallet.load({
      network: options.network,
      provider: options.provider,
      storage,
      storageKey: `${prefix}:onchain:${options.network}`,
      gapLimit: options.gapLimit
    });
    if (!onchain) return null;
    let ecash = await EcashWallet.load({
      network: options.network,
      storage,
      storageKey: `${prefix}:ecash:${options.network}`,
      fetch: options.fetch
    });
    if (!ecash) {
      ecash = await EcashWallet.fromMasterSeed(onchain.getMasterSeedHex(), {
        network: options.network,
        storage,
        storageKey: `${prefix}:ecash:${options.network}`,
        fetch: options.fetch
      });
    }
    return new _ScrupleWallet(options.network, onchain, ecash);
  }
  /** Return the 24-word BIP-39 recovery phrase if stored. */
  async getMnemonic() {
    return this.onchain.getMnemonic();
  }
  /** Combined on-chain + eCash balance summary. */
  getBalance() {
    const onchain = this.onchain.getBalance();
    const ecashByFederation = this.ecash.getBalances();
    const ecashTotal = ecashByFederation.reduce((acc, f) => acc + f.unspentGrains, 0n);
    return {
      onchain,
      ecashTotal,
      ecashByFederation,
      totalSpendable: onchain.spendable + ecashTotal
    };
  }
  /** Sync both on-chain UTXOs and all joined eCash federations (plus pending melt reconciliation). */
  async syncAll(options) {
    await this.onchain.sync({ discover: options?.discoverOnChain });
    for (const fed of this.ecash.listFederations()) {
      await this.ecash.syncFederation(fed.federation_id);
    }
    await this.ecash.recoverPending();
    return this.getBalance();
  }
  /**
   * Bridge on-chain XSL -> eCash in a single call:
   * 1. Requests an ML-DSA-65 verified mint quote from `federationId`.
   * 2. Sends the exact deposit amount from `wallet.onchain` to the quote's `xsl2:` vault address.
   *
   * Call `wallet.ecash.watchMintQuote(federationId, quote.quote_id)` afterwards to claim once confirmed.
   */
  async depositToMint(federationId, amountGrains, options) {
    const quote = await this.ecash.requestMintQuote(federationId, amountGrains);
    const l1Tx = await this.onchain.send(
      { address: quote.address, amount: amountGrains },
      options
    );
    return { quote, l1Tx };
  }
  /**
   * Bridge eCash -> on-chain XSL in a single call:
   * 1. Allocates a fresh on-chain receiving address (or uses `options.toAddress`).
   * 2. Requests a melt quote and submits the Winterfell FRI STARK melt request.
   */
  async withdrawFromMint(federationId, amountGrains, options) {
    const address = options?.toAddress ?? (await this.onchain.getNewReceiveAddress("eCash Melt")).address;
    const quote = await this.ecash.requestMeltQuote(
      federationId,
      address,
      amountGrains,
      options?.speed ?? "batched"
    );
    const melt = await this.ecash.melt(federationId, quote, {
      refundMode: options?.refundMode
    });
    return { address, quote, melt };
  }
};

export { ScrupleWallet };
