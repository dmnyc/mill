import { MIN_RELAY_FEE_PER_BYTE, DUST_FLOOR_GRAINS, MAX_STANDARD_TX_OUTPUTS, MAX_TX_SIZE, TypedEventEmitter, AsyncMutex, DEFAULT_GAP_LIMIT, ADDR_VERSION_SQISIGN_L1 } from './chunk-IOPISVP7.js';
import { MemoryStorageAdapter } from './chunk-ATBSK4MB.js';
import { generateMnemonic, mnemonicToSeed, deriveHdKey, decryptWalletEnvelope, parsePlaintextWalletEnvelope, parseLegacyAddress, parseAddress, addressHashFromPubkey, entropyToMnemonic, encryptWalletEnvelope, formatAddressBech32m, buildAndSignTx, decodeTransaction, buildAndSignRbfBump } from './chunk-2R6XATUQ.js';
import { ScrupleError, InsufficientFundsError } from './chunk-XNGC5ALW.js';

// src/onchain/coin-selection.ts
var SINGLE_SIG_AUTH_BYTES = 260;
function varintLength(value) {
  let v = typeof value === "bigint" ? value : BigInt(value);
  if (v < 0n) throw new Error("varint value must be non-negative");
  let len = 1;
  while (v >= 0x80n) {
    v >>= 7n;
    len++;
  }
  return len;
}
function outpointWireLength(op) {
  return varintLength(op.height) + varintLength(op.txIndex) + varintLength(op.outIndex);
}
function outputWireLength(out) {
  return 1 + 32 + varintLength(out.amount);
}
function estimateSingleSigTxBytes(inputs, outputs) {
  const uniqueSigners = new Set(inputs.map((u) => `${u.addrVersion}:${u.addrHashHex.toLowerCase()}`));
  let bytes = 1;
  bytes += varintLength(inputs.length);
  for (const inp of inputs) {
    bytes += outpointWireLength(inp.outpoint);
  }
  bytes += varintLength(outputs.length);
  for (const out of outputs) {
    bytes += outputWireLength(out);
  }
  bytes += varintLength(uniqueSigners.size);
  bytes += uniqueSigners.size * SINGLE_SIG_AUTH_BYTES;
  return bytes;
}
function outpointKey(op) {
  return `${op.height.toString()}:${op.txIndex}:${op.outIndex}`;
}
function selectCoins(params) {
  const feeRate = params.feeRatePerByte !== void 0 && params.feeRatePerByte >= MIN_RELAY_FEE_PER_BYTE ? params.feeRatePerByte : MIN_RELAY_FEE_PER_BYTE;
  const dustFloor = params.dustFloor ?? DUST_FLOOR_GRAINS;
  if (params.recipients.length === 0) {
    throw new ScrupleError("INVALID_TX", "Transaction requires at least one recipient output");
  }
  if (params.recipients.length > MAX_STANDARD_TX_OUTPUTS) {
    throw new ScrupleError(
      "INVALID_TX",
      `Recipient count ${params.recipients.length} exceeds MAX_STANDARD_TX_OUTPUTS (${MAX_STANDARD_TX_OUTPUTS})`
    );
  }
  let targetOut = 0n;
  for (const r of params.recipients) {
    if (r.amount < dustFloor) {
      throw new ScrupleError(
        "DUST_OUTPUT",
        `Recipient amount ${r.amount} grains is below dust floor (${dustFloor} grains)`
      );
    }
    targetOut += r.amount;
  }
  const eligible = params.utxos.filter((u) => u.mature && !u.spentInMempool && u.addrVersion === 1).sort((a, b) => {
    if (a.amount !== b.amount) return a.amount > b.amount ? -1 : 1;
    if (a.outpoint.height !== b.outpoint.height) {
      return a.outpoint.height < b.outpoint.height ? -1 : 1;
    }
    if (a.outpoint.txIndex !== b.outpoint.txIndex) return a.outpoint.txIndex - b.outpoint.txIndex;
    return a.outpoint.outIndex - b.outpoint.outIndex;
  });
  const totalAvailable = eligible.reduce((acc, u) => acc + u.amount, 0n);
  const selected = [];
  let totalIn = 0n;
  for (const utxo of eligible) {
    selected.push(utxo);
    totalIn += utxo.amount;
    const bytesNoChange = estimateSingleSigTxBytes(selected, params.recipients);
    if (bytesNoChange > MAX_TX_SIZE) {
      throw new ScrupleError(
        "TX_TOO_LARGE",
        `Selected transaction exceeds MAX_TX_SIZE (${MAX_TX_SIZE} bytes)`
      );
    }
    const feeNoChange = BigInt(bytesNoChange) * feeRate;
    if (totalIn < targetOut + feeNoChange) {
      continue;
    }
    const leftoverNoChange = totalIn - targetOut - feeNoChange;
    if (leftoverNoChange < dustFloor) {
      return {
        selected,
        totalInput: totalIn,
        totalOutput: targetOut,
        feeGrains: totalIn - targetOut,
        changeGrains: 0n,
        estimatedBytes: bytesNoChange
      };
    }
    const outputsWithChange = [...params.recipients, { amount: leftoverNoChange }];
    const bytesWithChange = estimateSingleSigTxBytes(selected, outputsWithChange);
    const feeWithChange = BigInt(bytesWithChange) * feeRate;
    const changeGrains = totalIn - targetOut - feeWithChange;
    if (changeGrains >= dustFloor) {
      const finalBytes = estimateSingleSigTxBytes(selected, [
        ...params.recipients,
        { amount: changeGrains }
      ]);
      const finalFee = BigInt(finalBytes) * feeRate;
      const finalChange = totalIn - targetOut - finalFee;
      if (finalChange >= dustFloor) {
        return {
          selected,
          totalInput: totalIn,
          totalOutput: targetOut,
          feeGrains: finalFee,
          changeGrains: finalChange,
          estimatedBytes: finalBytes
        };
      }
    }
    return {
      selected,
      totalInput: totalIn,
      totalOutput: targetOut,
      feeGrains: totalIn - targetOut,
      changeGrains: 0n,
      estimatedBytes: bytesNoChange
    };
  }
  const minEstimatedFee = BigInt(
    estimateSingleSigTxBytes(eligible.length > 0 ? eligible : [], params.recipients) + (eligible.length === 0 ? SINGLE_SIG_AUTH_BYTES + 4 : 0)
  ) * feeRate;
  throw new InsufficientFundsError(totalAvailable, targetOut + minEstimatedFee);
}

// src/onchain/wallet.ts
var DEFAULT_MAX_ONCHAIN_FEE_RATE = 10000n;
function validatePersistedState(raw, expectedNetwork) {
  if (!raw || typeof raw !== "object") {
    throw new ScrupleError("INVALID_WALLET_STATE", "Stored on-chain wallet state is not an object");
  }
  const s = raw;
  if (s.version !== 1) {
    throw new ScrupleError(
      "INVALID_WALLET_STATE",
      `Unsupported on-chain wallet state version: ${String(s.version)}`
    );
  }
  if (s.network !== expectedNetwork) {
    throw new ScrupleError(
      "NETWORK_MISMATCH",
      `Stored wallet network "${String(s.network)}" does not match expected "${expectedNetwork}"`
    );
  }
  if (typeof s.masterSeedHex !== "string" || !/^[0-9a-fA-F]{128}$/.test(s.masterSeedHex)) {
    throw new ScrupleError("INVALID_WALLET_STATE", "Invalid or missing masterSeedHex");
  }
  if (typeof s.nextReceiveIndex !== "number" || !Number.isInteger(s.nextReceiveIndex) || s.nextReceiveIndex < 0 || s.nextReceiveIndex % 2 !== 0) {
    throw new ScrupleError("INVALID_WALLET_STATE", "Invalid nextReceiveIndex (must be even >= 0)");
  }
  if (typeof s.nextChangeIndex !== "number" || !Number.isInteger(s.nextChangeIndex) || s.nextChangeIndex < 1 || s.nextChangeIndex % 2 !== 1) {
    throw new ScrupleError("INVALID_WALLET_STATE", "Invalid nextChangeIndex (must be odd >= 1)");
  }
  if (!Array.isArray(s.keys)) {
    throw new ScrupleError("INVALID_WALLET_STATE", "Missing keys array in stored wallet state");
  }
  return s;
}
var OnChainWallet = class _OnChainWallet extends TypedEventEmitter {
  network;
  provider;
  storage;
  storageKey;
  gapLimit;
  maxFeeRatePerByte;
  mutex = new AsyncMutex();
  masterSeedHex;
  mnemonicEntropyHex;
  nextReceiveIndex;
  nextChangeIndex;
  keys;
  keysByHash = /* @__PURE__ */ new Map();
  keysByIndex = /* @__PURE__ */ new Map();
  frozenOutpoints = /* @__PURE__ */ new Set();
  labels;
  pendingTxs = /* @__PURE__ */ new Map();
  cachedUtxos = [];
  cachedHeight = 0;
  constructor(state, options) {
    super();
    this.network = options.network;
    this.provider = options.provider;
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.storageKey = options.storageKey ?? `onchain:${options.network}`;
    this.gapLimit = options.gapLimit ?? DEFAULT_GAP_LIMIT;
    this.maxFeeRatePerByte = options.maxFeeRatePerByte ?? DEFAULT_MAX_ONCHAIN_FEE_RATE;
    this.masterSeedHex = state.masterSeedHex.toLowerCase();
    this.mnemonicEntropyHex = state.mnemonicEntropyHex?.toLowerCase();
    this.nextReceiveIndex = state.nextReceiveIndex;
    this.nextChangeIndex = state.nextChangeIndex;
    this.keys = state.keys;
    for (const k of this.keys) {
      this.keysByHash.set(k.addrHashHex.toLowerCase(), k);
      if (k.hdIndex !== void 0) this.keysByIndex.set(k.hdIndex, k);
    }
    this.frozenOutpoints = new Set(state.frozenOutpoints ?? []);
    this.labels = { ...state.labels ?? {} };
    for (const p of state.pendingTxs ?? []) {
      this.pendingTxs.set(p.txid.toLowerCase(), {
        txid: p.txid.toLowerCase(),
        txHex: p.txHex,
        createdAtUnix: p.createdAtUnix,
        broadcastHeight: p.broadcastHeight ?? 0,
        feeGrains: BigInt(p.feeGrains),
        sizeBytes: p.sizeBytes,
        spentOutpoints: p.spentOutpoints.map((op) => ({
          height: BigInt(op.height),
          txIndex: op.txIndex,
          outIndex: op.outIndex
        })),
        spentUtxos: p.spentUtxos.map((u) => ({
          outpoint: {
            height: BigInt(u.outpoint.height),
            txIndex: u.outpoint.txIndex,
            outIndex: u.outpoint.outIndex
          },
          txid: u.txid,
          addrVersion: u.addrVersion,
          addrHashHex: u.addrHashHex,
          amount: BigInt(u.amount),
          isCoinbase: u.isCoinbase,
          mature: u.mature
        })),
        outputs: p.outputs.map((o) => ({
          addrVersion: o.addrVersion,
          addrHashHex: o.addrHashHex,
          amount: BigInt(o.amount)
        })),
        changeAddrHashHex: p.changeAddrHashHex,
        replacedByTxid: p.replacedByTxid
      });
    }
  }
  /** Create a brand-new HD wallet with a fresh 24-word BIP-39 mnemonic. */
  static async create(options) {
    const mnemonic = await generateMnemonic();
    const wallet = await _OnChainWallet.fromMnemonic(mnemonic, options);
    return { wallet, mnemonic };
  }
  /** Create or restore an HD wallet from a 24-word BIP-39 mnemonic. */
  static async fromMnemonic(mnemonic, options) {
    const { masterSeedHex, entropyHex } = await mnemonicToSeed(mnemonic);
    const key0 = await deriveHdKey(masterSeedHex, 0);
    const state = {
      version: 1,
      network: options.network,
      masterSeedHex,
      mnemonicEntropyHex: entropyHex,
      nextReceiveIndex: 2,
      nextChangeIndex: 1,
      keys: [
        {
          address: key0.legacyAddress,
          addrHashHex: key0.addrHashHex,
          pubkeyHex: key0.pubkeyHex,
          secretKeyHex: key0.secretKeyHex,
          hdIndex: 0,
          isChange: false
        }
      ],
      frozenOutpoints: [],
      labels: {},
      pendingTxs: []
    };
    const wallet = new _OnChainWallet(state, options);
    await wallet.save();
    return wallet;
  }
  /** Load an existing `OnChainWallet` from its `StorageAdapter` (strictly validates schema & network). */
  static async load(options) {
    const storage = options.storage ?? new MemoryStorageAdapter();
    const storageKey = options.storageKey ?? `onchain:${options.network}`;
    const raw = await storage.get(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const state = validatePersistedState(parsed, options.network);
    return new _OnChainWallet(state, options);
  }
  /**
   * Import an ENCRYPTED `scruple` desktop or Android `WalletFileEnvelope` v1 JSON.
   * Strictly rejects plaintext (`encrypted: false`) envelopes (H2); use `fromPlaintextEnvelope()`
   * explicitly when migrating an unencrypted desktop `wallet.json`.
   */
  static async fromEnvelope(envelopeJson, passphrase, options) {
    const plainJson = await decryptWalletEnvelope(envelopeJson, passphrase);
    return _OnChainWallet.buildFromDesktopJson(plainJson, options);
  }
  /** Explicitly import an unencrypted (`encrypted: false`) desktop `WalletFileEnvelope` v1 JSON. */
  static async fromPlaintextEnvelope(envelopeJson, options) {
    const plainJson = await parsePlaintextWalletEnvelope(envelopeJson);
    return _OnChainWallet.buildFromDesktopJson(plainJson, options);
  }
  static async buildFromDesktopJson(plainJson, options) {
    const desktop = JSON.parse(plainJson);
    if (!desktop.master_seed_hex || !/^[0-9a-fA-F]{128}$/.test(desktop.master_seed_hex)) {
      throw new ScrupleError(
        "UNSUPPORTED_WALLET",
        "Imported wallet.json does not contain a valid 64-byte master_seed_hex"
      );
    }
    const keys = [];
    let maxReceive = 0;
    let maxChange = -1;
    for (const k of desktop.keys ?? []) {
      const parsed = k.address.includes(":") ? await parseLegacyAddress(k.address) : await parseAddress(k.address, options.network);
      const computedHash = await addressHashFromPubkey(k.pubkey_hex);
      if (computedHash.toLowerCase() !== parsed.addrHashHex.toLowerCase()) {
        throw new ScrupleError(
          "INVALID_WALLET_STATE",
          `Imported key pubkey hash (${computedHash}) does not match declared address (${k.address})`
        );
      }
      if (k.hd_index !== void 0) {
        if (k.hd_index % 2 === 0 && k.hd_index >= maxReceive) maxReceive = k.hd_index;
        if (k.hd_index % 2 === 1 && k.hd_index > maxChange) maxChange = k.hd_index;
      }
      keys.push({
        address: parsed.legacyAddress,
        addrHashHex: parsed.addrHashHex,
        pubkeyHex: k.pubkey_hex,
        secretKeyHex: k.secret_key_hex,
        hdIndex: k.hd_index,
        isChange: k.hd_index !== void 0 ? k.hd_index % 2 === 1 : void 0,
        label: k.label
      });
    }
    const nextReceive = Math.max(
      desktop.next_receive_index && desktop.next_receive_index % 2 === 0 ? desktop.next_receive_index : 2,
      maxReceive + 2
    );
    const nextChange = Math.max(
      desktop.next_change_index && desktop.next_change_index % 2 === 1 ? desktop.next_change_index : 1,
      maxChange >= 1 ? maxChange + 2 : 1
    );
    const state = {
      version: 1,
      network: options.network,
      masterSeedHex: desktop.master_seed_hex,
      mnemonicEntropyHex: desktop.mnemonic_entropy_hex,
      nextReceiveIndex: nextReceive,
      nextChangeIndex: nextChange,
      keys,
      frozenOutpoints: desktop.frozen_outpoints ?? [],
      labels: desktop.labels ?? {},
      pendingTxs: []
    };
    const wallet = new _OnChainWallet(state, options);
    await wallet.save();
    return wallet;
  }
  /** Attach or swap the `ChainProvider` at runtime. */
  setProvider(provider) {
    this.provider = provider;
  }
  requireProvider() {
    if (!this.provider) {
      throw new ScrupleError(
        "NO_PROVIDER",
        "OnChainWallet requires a ChainProvider (ScrupleElectrumClient or ScrupleRpcClient) for network operations"
      );
    }
    return this.provider;
  }
  /** M6: Verify that the attached provider serves this wallet's exact network. */
  async verifyProviderNetwork(provider) {
    const info = await provider.getChainInfo();
    if (info.network !== this.network) {
      throw new ScrupleError(
        "NETWORK_MISMATCH",
        `Provider network "${info.network}" does not match wallet network "${this.network}"`
      );
    }
    return info;
  }
  assertSafeFeeRate(feeRate) {
    if (feeRate < MIN_RELAY_FEE_PER_BYTE) {
      throw new ScrupleError(
        "INVALID_FEE_RATE",
        `Fee rate (${feeRate} grains/B) is below MIN_RELAY_FEE_PER_BYTE (${MIN_RELAY_FEE_PER_BYTE})`
      );
    }
    if (feeRate > this.maxFeeRatePerByte) {
      throw new ScrupleError(
        "FEE_RATE_EXCEEDS_CAP",
        `Fee rate (${feeRate} grains/B) exceeds wallet maxFeeRatePerByte safety cap (${this.maxFeeRatePerByte} grains/B)`
      );
    }
  }
  getMasterSeedHex() {
    return this.masterSeedHex;
  }
  async getMnemonic() {
    if (!this.mnemonicEntropyHex) return null;
    return entropyToMnemonic(this.mnemonicEntropyHex);
  }
  async exportEnvelope(passphrase) {
    const desktopPayload = {
      master_seed_hex: this.masterSeedHex,
      mnemonic_entropy_hex: this.mnemonicEntropyHex,
      next_index: Math.max(this.nextReceiveIndex, this.nextChangeIndex),
      next_receive_index: this.nextReceiveIndex,
      next_change_index: this.nextChangeIndex,
      keys: this.keys.map((k) => ({
        address: k.address,
        pubkey_hex: k.pubkeyHex,
        secret_key_hex: k.secretKeyHex,
        hd_index: k.hdIndex,
        label: k.label
      })),
      frozen_outpoints: [...this.frozenOutpoints],
      labels: { ...this.labels }
    };
    if (passphrase) {
      return encryptWalletEnvelope(desktopPayload, passphrase);
    }
    return JSON.stringify({ version: 1, encrypted: false, wallet: desktopPayload }, null, 2);
  }
  listKeys() {
    return [...this.keys];
  }
  async getPrimaryAddress() {
    const key = await this.ensureKeyAtIndex(0);
    return formatAddressBech32m(this.network, ADDR_VERSION_SQISIGN_L1, key.addrHashHex);
  }
  async getNewReceiveAddress(label) {
    return this.mutex.run(async () => {
      const idx = this.nextReceiveIndex;
      this.nextReceiveIndex += 2;
      const key = await this.ensureKeyAtIndex(idx);
      if (label) {
        key.label = label;
        this.labels[key.addrHashHex] = label;
      }
      await this.save();
      const address = await formatAddressBech32m(
        this.network,
        ADDR_VERSION_SQISIGN_L1,
        key.addrHashHex
      );
      return { address, hdIndex: idx, addrHashHex: key.addrHashHex };
    });
  }
  async allocateChangeKey() {
    const idx = this.nextChangeIndex;
    this.nextChangeIndex += 2;
    const key = await this.ensureKeyAtIndex(idx);
    await this.save();
    return key;
  }
  async ensureKeyAtIndex(index) {
    const existing = this.keysByIndex.get(index);
    if (existing) return existing;
    const derived = await deriveHdKey(this.masterSeedHex, index);
    const rec = {
      address: derived.legacyAddress,
      addrHashHex: derived.addrHashHex,
      pubkeyHex: derived.pubkeyHex,
      secretKeyHex: derived.secretKeyHex,
      hdIndex: index,
      isChange: index % 2 === 1
    };
    this.keys.push(rec);
    this.keysByHash.set(rec.addrHashHex.toLowerCase(), rec);
    this.keysByIndex.set(index, rec);
    return rec;
  }
  async discoverAddresses(gapLimit = this.gapLimit) {
    return this.mutex.run(async () => {
      const provider = this.requireProvider();
      await this.verifyProviderNetwork(provider);
      let discovered = 0;
      for (const parity of [0, 1]) {
        let consecutiveEmpty = 0;
        let idx = parity;
        while (consecutiveEmpty < gapLimit) {
          const batchIndices = [];
          const batchSize = Math.min(gapLimit - consecutiveEmpty, 8);
          for (let j = 0; j < batchSize; j++) {
            batchIndices.push(idx);
            idx += 2;
          }
          const batchKeys = [];
          for (const i of batchIndices) {
            batchKeys.push(await this.ensureKeyAtIndex(i));
          }
          const seenList = await provider.getSeenAddresses(batchKeys.map((k) => k.addrHashHex));
          const seenSet = new Set(seenList.map((h) => h.toLowerCase()));
          for (const key of batchKeys) {
            if (seenSet.has(key.addrHashHex.toLowerCase())) {
              consecutiveEmpty = 0;
              discovered++;
              if (parity === 0 && (key.hdIndex ?? 0) + 2 > this.nextReceiveIndex) {
                this.nextReceiveIndex = (key.hdIndex ?? 0) + 2;
              } else if (parity === 1 && (key.hdIndex ?? 1) + 2 > this.nextChangeIndex) {
                this.nextChangeIndex = (key.hdIndex ?? 1) + 2;
              }
            } else {
              consecutiveEmpty++;
            }
          }
        }
      }
      await this.save();
      return discovered;
    });
  }
  async sync(options) {
    if (options?.discover) {
      await this.discoverAddresses();
    }
    return this.mutex.run(async () => {
      const provider = this.requireProvider();
      const info = await this.verifyProviderNetwork(provider);
      const utxos = await provider.getUtxos(this.keys.map((k) => k.addrHashHex));
      this.cachedHeight = info.height;
      this.cachedUtxos = utxos;
      const liveOutpoints = new Set(utxos.map((u) => outpointKey(u.outpoint)));
      for (const [txid, pending] of [...this.pendingTxs.entries()]) {
        const stillLive = pending.spentOutpoints.some((op) => liveOutpoints.has(outpointKey(op)));
        if (!stillLive && info.height > pending.broadcastHeight) {
          this.pendingTxs.delete(txid);
        }
      }
      await this.save();
      const balance = this.computeBalance();
      this.emit("sync", { height: this.cachedHeight, balance, utxoCount: this.cachedUtxos.length });
      return { height: this.cachedHeight, balance, utxos: [...this.cachedUtxos] };
    });
  }
  listUtxos() {
    return [...this.cachedUtxos];
  }
  async setUtxoFrozen(op, frozen) {
    await this.mutex.run(async () => {
      const key = outpointKey(op);
      if (frozen) this.frozenOutpoints.add(key);
      else this.frozenOutpoints.delete(key);
      await this.save();
    });
  }
  getBalance() {
    return this.computeBalance();
  }
  computeBalance() {
    const pendingSpent = this.getPendingSpentOutpoints();
    let confirmedMature = 0n;
    let confirmedImmature = 0n;
    let spendable = 0n;
    let unconfirmed = 0n;
    for (const u of this.cachedUtxos) {
      if (u.mature) confirmedMature += u.amount;
      else confirmedImmature += u.amount;
      const key = outpointKey(u.outpoint);
      const isPendingLocal = pendingSpent.has(key);
      const isMempoolSpent = Boolean(u.spentInMempool);
      const isFrozen = this.frozenOutpoints.has(key);
      if (u.mature && !isPendingLocal && !isMempoolSpent && !isFrozen) {
        spendable += u.amount;
      }
      if (isPendingLocal || isMempoolSpent) {
        unconfirmed -= u.amount;
      }
    }
    for (const p of this.pendingTxs.values()) {
      if (p.replacedByTxid) continue;
      for (const out of p.outputs) {
        if (this.keysByHash.has(out.addrHashHex.toLowerCase())) {
          unconfirmed += out.amount;
        }
      }
    }
    return {
      confirmed: confirmedMature + confirmedImmature,
      confirmedMature,
      confirmedImmature,
      unconfirmed,
      spendable
    };
  }
  getPendingSpentOutpoints() {
    const set = /* @__PURE__ */ new Set();
    for (const p of this.pendingTxs.values()) {
      if (p.replacedByTxid) continue;
      for (const op of p.spentOutpoints) {
        set.add(outpointKey(op));
      }
    }
    return set;
  }
  async getHistory(options) {
    const provider = this.requireProvider();
    await this.verifyProviderNetwork(provider);
    return provider.getAddressHistory(
      this.keys.map((k) => k.addrHashHex),
      options
    );
  }
  listPendingTransactions() {
    return [...this.pendingTxs.values()].filter((p) => !p.replacedByTxid);
  }
  async send(recipientOrList, options) {
    const recipients = Array.isArray(recipientOrList) ? recipientOrList : [recipientOrList];
    return this.mutex.run(async () => {
      const provider = options?.dryRun ? this.provider : this.requireProvider();
      let tipHeight = this.cachedHeight;
      if (provider && !options?.dryRun) {
        const info = await this.verifyProviderNetwork(provider);
        tipHeight = info.height;
      }
      const parsedRecipients = [];
      for (const r of recipients) {
        const parsed = await parseAddress(r.address, this.network);
        parsedRecipients.push({
          addrVersion: parsed.version,
          addrHashHex: parsed.addrHashHex,
          amount: r.amount
        });
      }
      const feeRate = options?.feeRatePerByte ?? (provider ? await provider.estimateFeeRate(1) : MIN_RELAY_FEE_PER_BYTE);
      this.assertSafeFeeRate(feeRate);
      const pendingSpent = this.getPendingSpentOutpoints();
      const availableUtxos = this.cachedUtxos.filter(
        (u) => u.mature && !u.spentInMempool && !this.frozenOutpoints.has(outpointKey(u.outpoint)) && !pendingSpent.has(outpointKey(u.outpoint))
      );
      const selection = selectCoins({
        utxos: availableUtxos,
        recipients: parsedRecipients,
        feeRatePerByte: feeRate
      });
      const outputs = [...parsedRecipients];
      let changeAddrHashHex;
      if (selection.changeGrains >= DUST_FLOOR_GRAINS) {
        if (options?.changeAddress) {
          const parsedChange = await parseAddress(options.changeAddress, this.network);
          changeAddrHashHex = parsedChange.addrHashHex;
          outputs.push({
            addrVersion: parsedChange.version,
            addrHashHex: parsedChange.addrHashHex,
            amount: selection.changeGrains
          });
        } else {
          const changeKey = await this.allocateChangeKey();
          changeAddrHashHex = changeKey.addrHashHex;
          outputs.push({
            addrVersion: ADDR_VERSION_SQISIGN_L1,
            addrHashHex: changeKey.addrHashHex,
            amount: selection.changeGrains
          });
        }
      }
      const inputsToSign = this.mapUtxosToSignInputs(selection.selected);
      const signed = await buildAndSignTx(inputsToSign, outputs);
      if (!options?.dryRun && provider) {
        const pendingEntry = {
          txid: signed.txid,
          txHex: signed.txHex,
          createdAtUnix: Math.floor(Date.now() / 1e3),
          broadcastHeight: tipHeight,
          feeGrains: signed.feeGrains,
          sizeBytes: signed.sizeBytes,
          spentOutpoints: signed.inputs,
          spentUtxos: selection.selected,
          outputs: signed.outputs,
          changeAddrHashHex
        };
        this.pendingTxs.set(signed.txid, pendingEntry);
        await this.save();
        try {
          await provider.broadcastTransaction(signed.txHex, { fastFluff: options?.fastFluff });
        } catch (err) {
          this.pendingTxs.delete(signed.txid);
          await this.save();
          throw err;
        }
        this.emit("tx:sent", signed);
      }
      return signed;
    });
  }
  async sendMax(toAddress, options) {
    return this.mutex.run(async () => {
      const provider = options?.dryRun ? this.provider : this.requireProvider();
      let tipHeight = this.cachedHeight;
      if (provider && !options?.dryRun) {
        const info = await this.verifyProviderNetwork(provider);
        tipHeight = info.height;
      }
      const parsedDest = await parseAddress(toAddress, this.network);
      const feeRate = options?.feeRatePerByte ?? (provider ? await provider.estimateFeeRate(1) : MIN_RELAY_FEE_PER_BYTE);
      this.assertSafeFeeRate(feeRate);
      const pendingSpent = this.getPendingSpentOutpoints();
      const available = this.cachedUtxos.filter(
        (u) => u.mature && !u.spentInMempool && u.addrVersion === 1 && !this.frozenOutpoints.has(outpointKey(u.outpoint)) && !pendingSpent.has(outpointKey(u.outpoint))
      );
      if (available.length === 0) {
        throw new InsufficientFundsError(0n, DUST_FLOOR_GRAINS, "No spendable UTXOs available");
      }
      const totalIn = available.reduce((acc, u) => acc + u.amount, 0n);
      const estBytes = estimateSingleSigTxBytes(available, [{ amount: totalIn }]);
      const fee = BigInt(estBytes) * feeRate;
      const sendAmount = totalIn - fee;
      if (sendAmount < DUST_FLOOR_GRAINS) {
        throw new InsufficientFundsError(totalIn, DUST_FLOOR_GRAINS + fee);
      }
      const finalBytes = estimateSingleSigTxBytes(available, [{ amount: sendAmount }]);
      const finalFee = BigInt(finalBytes) * feeRate;
      const finalAmount = totalIn - finalFee;
      if (finalAmount < DUST_FLOOR_GRAINS) {
        throw new InsufficientFundsError(totalIn, DUST_FLOOR_GRAINS + finalFee);
      }
      const inputsToSign = this.mapUtxosToSignInputs(available);
      const signed = await buildAndSignTx(inputsToSign, [
        {
          addrVersion: parsedDest.version,
          addrHashHex: parsedDest.addrHashHex,
          amount: finalAmount
        }
      ]);
      if (!options?.dryRun && provider) {
        this.pendingTxs.set(signed.txid, {
          txid: signed.txid,
          txHex: signed.txHex,
          createdAtUnix: Math.floor(Date.now() / 1e3),
          broadcastHeight: tipHeight,
          feeGrains: signed.feeGrains,
          sizeBytes: signed.sizeBytes,
          spentOutpoints: signed.inputs,
          spentUtxos: available,
          outputs: signed.outputs
        });
        await this.save();
        try {
          await provider.broadcastTransaction(signed.txHex, { fastFluff: options?.fastFluff });
        } catch (err) {
          this.pendingTxs.delete(signed.txid);
          await this.save();
          throw err;
        }
        this.emit("tx:sent", signed);
      }
      return signed;
    });
  }
  async bumpFee(txid, options) {
    return this.mutex.run(async () => {
      const provider = options.dryRun ? this.provider : this.requireProvider();
      let tipHeight = this.cachedHeight;
      if (provider && !options.dryRun) {
        const info = await this.verifyProviderNetwork(provider);
        tipHeight = info.height;
      }
      const orig = this.pendingTxs.get(txid.toLowerCase());
      if (!orig) {
        throw new ScrupleError(
          "TX_NOT_FOUND",
          `Pending outgoing transaction ${txid} not found in wallet`
        );
      }
      if (orig.replacedByTxid) {
        throw new ScrupleError(
          "TX_ALREADY_REPLACED",
          `Transaction ${txid} was already replaced by ${orig.replacedByTxid}`
        );
      }
      if (options.newFeeRatePerByte !== void 0) {
        this.assertSafeFeeRate(options.newFeeRatePerByte);
      }
      const targetFee = options.newFeeGrains ?? (options.newFeeRatePerByte !== void 0 ? BigInt(orig.sizeBytes) * options.newFeeRatePerByte : orig.feeGrains + BigInt(orig.sizeBytes));
      if (targetFee <= orig.feeGrains) {
        throw new ScrupleError(
          "INVALID_RBF_FEE",
          `New fee (${targetFee} grains) must strictly exceed original fee (${orig.feeGrains} grains)`
        );
      }
      const impliedRate = targetFee / BigInt(Math.max(1, orig.sizeBytes));
      if (impliedRate > this.maxFeeRatePerByte) {
        throw new ScrupleError(
          "FEE_RATE_EXCEEDS_CAP",
          `RBF implied fee rate (${impliedRate} grains/B) exceeds safety cap (${this.maxFeeRatePerByte})`
        );
      }
      const decodedOrig = await decodeTransaction(orig.txHex);
      if (decodedOrig.txid.toLowerCase() !== orig.txid.toLowerCase()) {
        throw new ScrupleError("INVALID_WALLET_STATE", "Stored pending tx hex does not match txid");
      }
      const feeDelta = targetFee - orig.feeGrains;
      const newOutputs = orig.outputs.map((o) => ({ ...o }));
      const shrinkSigners = [];
      let remainingDelta = feeDelta;
      if (orig.changeAddrHashHex) {
        const changeHashLower = orig.changeAddrHashHex.toLowerCase();
        const changeIdx = newOutputs.findIndex(
          (o) => o.addrHashHex.toLowerCase() === changeHashLower
        );
        const origHasChangeOutput = decodedOrig.outputs.some(
          (o) => o.addrHashHex.toLowerCase() === changeHashLower && o.addrVersion === 1
        );
        if (changeIdx !== -1 && origHasChangeOutput) {
          const changeOut = newOutputs[changeIdx];
          const changeKey = this.keysByHash.get(changeHashLower);
          if (!changeKey) {
            throw new ScrupleError(
              "MISSING_KEY",
              `Cannot sign RBF shrink proof: missing key for change address ${orig.changeAddrHashHex}`
            );
          }
          const derivedHash = await addressHashFromPubkey(changeKey.pubkeyHex);
          if (derivedHash.toLowerCase() !== changeHashLower) {
            throw new ScrupleError(
              "INVALID_WALLET_STATE",
              "RBF shrink signer pubkey does not match original change output addrHashHex"
            );
          }
          if (changeOut.amount > remainingDelta + DUST_FLOOR_GRAINS) {
            changeOut.amount -= remainingDelta;
            remainingDelta = 0n;
          } else if (changeOut.amount >= remainingDelta) {
            newOutputs.splice(changeIdx, 1);
            remainingDelta = 0n;
          } else {
            remainingDelta -= changeOut.amount;
            newOutputs.splice(changeIdx, 1);
          }
          shrinkSigners.push({
            oldTxidHex: orig.txid,
            pubkeyHex: changeKey.pubkeyHex,
            secretKeyHex: changeKey.secretKeyHex
          });
        }
      }
      const selectedUtxos = [...orig.spentUtxos];
      let newChangeAddrHashHex = orig.changeAddrHashHex;
      if (remainingDelta > 0n) {
        const alreadyUsed = new Set(selectedUtxos.map((u) => outpointKey(u.outpoint)));
        const otherPending = this.getPendingSpentOutpoints();
        for (const op of orig.spentOutpoints) otherPending.delete(outpointKey(op));
        const extras = this.cachedUtxos.filter(
          (u) => u.mature && !u.spentInMempool && u.addrVersion === 1 && !alreadyUsed.has(outpointKey(u.outpoint)) && !otherPending.has(outpointKey(u.outpoint)) && !this.frozenOutpoints.has(outpointKey(u.outpoint))
        ).sort((a, b) => a.amount > b.amount ? -1 : 1);
        let added = 0n;
        for (const extra of extras) {
          selectedUtxos.push(extra);
          added += extra.amount;
          const newSize = estimateSingleSigTxBytes(selectedUtxos, newOutputs);
          const minRequiredFee = options.newFeeGrains ?? BigInt(newSize) * (options.newFeeRatePerByte ?? MIN_RELAY_FEE_PER_BYTE + 1n);
          const totalOut = newOutputs.reduce((acc, o) => acc + o.amount, 0n);
          const totalIn = selectedUtxos.reduce((acc, u) => acc + u.amount, 0n);
          if (totalIn >= totalOut + minRequiredFee) {
            const excess = totalIn - totalOut - minRequiredFee;
            if (excess >= DUST_FLOOR_GRAINS) {
              const changeKey = await this.allocateChangeKey();
              newChangeAddrHashHex = changeKey.addrHashHex;
              newOutputs.push({
                addrVersion: ADDR_VERSION_SQISIGN_L1,
                addrHashHex: changeKey.addrHashHex,
                amount: excess
              });
            }
            remainingDelta = 0n;
            break;
          }
        }
        if (remainingDelta > 0n) {
          throw new InsufficientFundsError(
            added,
            remainingDelta,
            "Insufficient funds to cover RBF fee bump"
          );
        }
      }
      const inputsToSign = this.mapUtxosToSignInputs(selectedUtxos);
      const bump = await buildAndSignRbfBump(inputsToSign, newOutputs, shrinkSigners);
      if (!options.dryRun && provider) {
        orig.replacedByTxid = bump.txid;
        this.pendingTxs.set(bump.txid, {
          txid: bump.txid,
          txHex: bump.txHex,
          createdAtUnix: Math.floor(Date.now() / 1e3),
          broadcastHeight: tipHeight,
          feeGrains: bump.feeGrains,
          sizeBytes: bump.sizeBytes,
          spentOutpoints: selectedUtxos.map((u) => u.outpoint),
          spentUtxos: selectedUtxos,
          outputs: newOutputs,
          changeAddrHashHex: newChangeAddrHashHex
        });
        await this.save();
        try {
          await provider.bumpTransaction(bump.bumpHex);
        } catch (err) {
          orig.replacedByTxid = void 0;
          this.pendingTxs.delete(bump.txid);
          await this.save();
          throw err;
        }
        this.emit("tx:bumped", { oldTxid: orig.txid, bump });
      }
      return bump;
    });
  }
  mapUtxosToSignInputs(utxos) {
    return utxos.map((u) => {
      const key = this.keysByHash.get(u.addrHashHex.toLowerCase());
      if (!key) {
        throw new ScrupleError(
          "MISSING_KEY",
          `Wallet does not hold private key for address hash ${u.addrHashHex}`
        );
      }
      return {
        outpoint: u.outpoint,
        txidHex: u.txid,
        amount: u.amount,
        addrVersion: u.addrVersion,
        addrHashHex: u.addrHashHex,
        isCoinbase: u.isCoinbase,
        pubkeyHex: key.pubkeyHex,
        secretKeyHex: key.secretKeyHex
      };
    });
  }
  async save() {
    const state = {
      version: 1,
      network: this.network,
      masterSeedHex: this.masterSeedHex,
      mnemonicEntropyHex: this.mnemonicEntropyHex,
      nextReceiveIndex: this.nextReceiveIndex,
      nextChangeIndex: this.nextChangeIndex,
      keys: this.keys,
      frozenOutpoints: [...this.frozenOutpoints],
      labels: this.labels,
      pendingTxs: [...this.pendingTxs.values()].map((p) => ({
        txid: p.txid,
        txHex: p.txHex,
        createdAtUnix: p.createdAtUnix,
        broadcastHeight: p.broadcastHeight,
        feeGrains: p.feeGrains.toString(),
        sizeBytes: p.sizeBytes,
        spentOutpoints: p.spentOutpoints.map((op) => ({
          height: op.height.toString(),
          txIndex: op.txIndex,
          outIndex: op.outIndex
        })),
        spentUtxos: p.spentUtxos.map((u) => ({
          outpoint: {
            height: u.outpoint.height.toString(),
            txIndex: u.outpoint.txIndex,
            outIndex: u.outpoint.outIndex
          },
          txid: u.txid,
          addrVersion: u.addrVersion,
          addrHashHex: u.addrHashHex,
          amount: u.amount.toString(),
          isCoinbase: u.isCoinbase,
          mature: u.mature
        })),
        outputs: p.outputs.map((o) => ({
          addrVersion: o.addrVersion,
          addrHashHex: o.addrHashHex,
          amount: o.amount.toString()
        })),
        changeAddrHashHex: p.changeAddrHashHex,
        replacedByTxid: p.replacedByTxid
      }))
    };
    await this.storage.set(this.storageKey, JSON.stringify(state));
  }
};

export { DEFAULT_MAX_ONCHAIN_FEE_RATE, OnChainWallet, SINGLE_SIG_AUTH_BYTES, estimateSingleSigTxBytes, outpointKey, outpointWireLength, outputWireLength, selectCoins, varintLength };
