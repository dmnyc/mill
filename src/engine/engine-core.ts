import { createMinerFeature } from '@mill/miner-feature';
import {
  buildAndSignScrupleTx,
  deriveScrupleAddress,
  formatScrupleBech32m,
  generateBip39Words,
  isValidBip39Mnemonic,
  mnemonicToMasterSeedHex,
  validateScrupleAddress,
} from '../crypto/scruple-wasm';
import { KeystoreCryptoError, PBKDF2_ITERATIONS, randomBytes } from '../keystore/crypto';
import {
  KEYSTORE_SCHEMA_VERSION,
  toWalletSummary,
  type DerivedAddressRecord,
  type NodeProfile,
  type PublicMetadata,
  type ScrupleNetwork,
  type VaultPayloadV1,
  type WalletSecretRecord,
} from '../keystore/migrations';
import { KeystoreStore } from '../keystore/store';
import { getExtensionTarget, type StorageAreaLike } from '../lib/ext';
import {
  rpcGetAddressHistory,
  rpcGetInfo,
  rpcGetUtxos,
  rpcSeenAddresses,
  rpcSubmitTx,
  ScrupleRpcError,
  type ScrupleChainInfo,
  type ScrupleRpcConfig,
} from '../rpc/scruple-rpc';
import type { MinerFeatureController } from './miner-feature.full';
import type {
  AddressValidationResult,
  EngineEvent,
  EngineRequest,
  EngineResponseMap,
  EngineStatusSnapshot,
  NodeStatusSnapshot,
  SendTxResult,
  SettingsPatch,
  SignedTxResult,
  VaultState,
  WalletSyncSnapshot,
  WalletUtxoRecord,
} from './protocol';

const FULL_RESCAN_GAP_LIMIT = 10;
const INCREMENTAL_LOOKAHEAD = 4;
const MAX_DISCOVERY_PER_CHAIN = 250;
const DEFAULT_DUST_FLOOR_GRAINS = 5_000n;

function generateWalletId(): string {
  const bytes = randomBytes(8);
  return `xsl-w-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function getVersionString(): string {
  return typeof __MILL_VERSION__ !== 'undefined' ? __MILL_VERSION__ : '0.1.0';
}

export interface MillEngineOptions {
  localArea?: StorageAreaLike;
  sessionArea?: StorageAreaLike;
  /** Allow tests to supply a lower-but-valid iteration count (>=100,000) or default 600,000. */
  kdfIterations?: number;
  /** Override compile-time flavor in tests (`false` simulates `store`, `true` simulates `full`). */
  miningEnabled?: boolean;
  now?: () => number;
  /** Override fetch implementation for Scruple JSON-RPC tests. */
  fetchImpl?: typeof fetch;
}

export type EngineEventListener = (event: EngineEvent) => void;

export class MillEngine {
  private readonly store: KeystoreStore;
  private readonly kdfIterations: number;
  private readonly now: () => number;
  private readonly miningEnabled: boolean;
  private readonly minerFeature: MinerFeatureController | null;
  private readonly fetchImpl?: typeof fetch;
  private readonly listeners = new Set<EngineEventListener>();
  private readonly walletSyncById = new Map<string, WalletSyncSnapshot>();
  private readonly activeSyncPromises = new Map<string, Promise<EngineStatusSnapshot>>();

  private initialized = false;
  private vaultExists = false;
  private unlockedPayload: VaultPayloadV1 | null = null;
  private sessionKey: CryptoKey | null = null;
  private unlockedAt: number | null = null;
  private lastActivityAt: number | null = null;
  private metadata: PublicMetadata | null = null;
  private nodeState: NodeStatusSnapshot | null = null;

  constructor(options?: MillEngineOptions) {
    this.store = new KeystoreStore({
      localArea: options?.localArea,
      sessionArea: options?.sessionArea,
    });
    this.kdfIterations = options?.kdfIterations ?? PBKDF2_ITERATIONS;
    this.now = options?.now ?? (() => Date.now());
    this.fetchImpl = options?.fetchImpl;
    const compileTimeMining = typeof __MILL_MINING__ !== 'undefined' ? __MILL_MINING__ : false;
    this.miningEnabled = compileTimeMining && (options?.miningEnabled ?? true);
    this.minerFeature =
      __MILL_MINING__ && this.miningEnabled ? createMinerFeature(getVersionString()) : null;
  }

  subscribe(listener: EngineEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: EngineEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber errors from engine state transitions.
      }
    }
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.vaultExists = await this.store.hasVault();
    this.metadata = await this.store.loadPublicMetadata();

    if (this.vaultExists) {
      const restored = await this.store.restoreSession(this.now());
      if (restored) {
        const session = await this.store.loadSession();
        this.unlockedPayload = restored.payload;
        this.sessionKey = restored.sessionKey;
        this.unlockedAt = session?.unlockedAt ?? this.now();
        this.lastActivityAt = session?.lastActivityAt ?? this.now();
      }
    }

    this.nodeState = this.buildDefaultNodeStatus(this.metadata);
    this.initialized = true;
  }

  private getActiveNodeProfile(nodeId?: string): NodeProfile {
    const meta = this.metadata!;
    return (
      meta.nodeProfiles.find((n) => n.id === (nodeId ?? meta.activeNodeId)) ??
      meta.nodeProfiles[0]!
    );
  }

  private buildRpcConfig(profile: NodeProfile): ScrupleRpcConfig {
    return {
      url: profile.url,
      token: profile.rpcToken,
      fetchImpl: this.fetchImpl,
    };
  }

  private buildDefaultNodeStatus(meta: PublicMetadata): NodeStatusSnapshot {
    const profile =
      meta.nodeProfiles.find((n) => n.id === meta.activeNodeId) ?? meta.nodeProfiles[0]!;
    return {
      state: 'disconnected',
      profileId: profile.id,
      label: profile.label,
      url: profile.url,
      network: profile.network,
      blockHeight: null,
      peerCount: null,
      mempoolLen: null,
      coinbaseMaturity: null,
      dustFloorGrains: null,
      tipHash: null,
      lastCheckedAt: null,
      errorCode: null,
      errorMessage: null,
    };
  }

  private getVaultState(): VaultState {
    if (!this.vaultExists) return 'uninitialized';
    return this.unlockedPayload && this.sessionKey ? 'unlocked' : 'locked';
  }

  private getStatusSnapshot(): EngineStatusSnapshot {
    if (!this.metadata) {
      throw new Error('Engine not initialized');
    }
    const wallets =
      this.unlockedPayload !== null
        ? this.unlockedPayload.wallets.map(toWalletSummary)
        : this.metadata.wallets;
    const activeWallet =
      wallets.find((w) => w.id === this.metadata!.activeWalletId) ?? wallets[0] ?? null;
    const activeWalletSync =
      activeWallet && this.getVaultState() === 'unlocked'
        ? this.walletSyncById.get(activeWallet.id) ?? null
        : null;

    const base: EngineStatusSnapshot = {
      flavor: __MILL_MINING__ && this.miningEnabled ? 'full' : 'store',
      vaultState: this.getVaultState(),
      activeWallet,
      activeWalletSync,
      wallets,
      metadata: this.metadata,
      node: this.nodeState ?? this.buildDefaultNodeStatus(this.metadata),
      version: getVersionString(),
      target: getExtensionTarget(),
      unlockedAt: this.unlockedAt,
      lastActivityAt: this.lastActivityAt,
    };

    if (__MILL_MINING__ && this.minerFeature) {
      base.miner = this.minerFeature.getSnapshot();
    }

    return base;
  }

  private async touchActivity(): Promise<void> {
    if (this.getVaultState() !== 'unlocked') return;
    const ts = this.now();
    this.lastActivityAt = ts;
    await this.store.touchSession(ts);
  }

  private async createWalletRecord(
    name: string,
    network: ScrupleNetwork,
    ts: number,
    suppliedWords?: string[],
  ): Promise<{ record: WalletSecretRecord; words: string[] }> {
    let words: string[];
    if (suppliedWords && suppliedWords.length > 0) {
      words = suppliedWords.map((w) => w.trim().toLowerCase()).filter(Boolean);
      if (words.length !== 24) {
        throw new Error('Recovery phrase must contain exactly 24 BIP-39 words');
      }
      const valid = await isValidBip39Mnemonic(words);
      if (!valid) {
        throw new Error('Invalid 24-word BIP-39 recovery phrase (check spelling and checksum)');
      }
    } else {
      words = await generateBip39Words();
    }

    const masterSeedHex = await mnemonicToMasterSeedHex(words);
    const derived0 = await deriveScrupleAddress(masterSeedHex, 0, network);

    const addrRecord: DerivedAddressRecord = {
      index: 0,
      kind: 'receive',
      addressHashHex: derived0.addrHashHex,
      pubkeyHex: derived0.pubkeyHex,
      address: derived0.address,
      createdAt: ts,
    };

    const isImported = Boolean(suppliedWords && suppliedWords.length > 0);
    const record: WalletSecretRecord = {
      id: generateWalletId(),
      name: name.trim() || 'Primary Harvest',
      createdAt: ts,
      network,
      derivationScheme: 'scruple-hd-v1',
      recoveryWords: words,
      masterSeedHex,
      nextReceiveIndex: 2,
      nextChangeIndex: 1,
      addresses: [addrRecord],
      primaryAddress: derived0.address,
      balanceGrains: '0',
      immatureBalanceGrains: '0',
      backedUpAt: isImported ? ts : null,
    };

    return { record, words };
  }

  private async probeNodeInternal(nodeId?: string): Promise<{
    node: NodeStatusSnapshot;
    info: ScrupleChainInfo | null;
  }> {
    const profile = this.getActiveNodeProfile(nodeId);
    const checkedAt = this.now();
    const expectedNetwork = this.metadata!.network;

    this.nodeState = {
      ...(this.nodeState ?? this.buildDefaultNodeStatus(this.metadata!)),
      state: 'connecting',
      profileId: profile.id,
      label: profile.label,
      url: profile.url,
      network: profile.network,
      errorCode: null,
      errorMessage: null,
    };
    this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });

    try {
      const info = await rpcGetInfo(this.buildRpcConfig(profile));

      if (info.network !== expectedNetwork) {
        this.nodeState = {
          state: 'error',
          profileId: profile.id,
          label: profile.label,
          url: profile.url,
          network: info.network,
          blockHeight: info.height,
          peerCount: info.connectedPeers,
          mempoolLen: info.mempoolLen,
          coinbaseMaturity: info.coinbaseMaturity,
          dustFloorGrains: info.dustFloorGrains,
          tipHash: info.tipHash,
          lastCheckedAt: checkedAt,
          errorCode: 'NETWORK_MISMATCH',
          errorMessage: `Node is running ${info.network}, but Mill is set to ${expectedNetwork}. Switch network in Settings.`,
        };
        this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
        return { node: this.nodeState, info: null };
      }

      this.nodeState = {
        state: 'connected',
        profileId: profile.id,
        label: profile.label,
        url: profile.url,
        network: info.network,
        blockHeight: info.height,
        peerCount: info.connectedPeers,
        mempoolLen: info.mempoolLen,
        coinbaseMaturity: info.coinbaseMaturity,
        dustFloorGrains: info.dustFloorGrains,
        tipHash: info.tipHash,
        lastCheckedAt: checkedAt,
        errorCode: null,
        errorMessage: null,
      };
      this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
      return { node: this.nodeState, info };
    } catch (err) {
      const rpcErr = err instanceof ScrupleRpcError ? err : null;
      this.nodeState = {
        state: rpcErr?.code === 'UNAUTHORIZED' ? 'error' : 'disconnected',
        profileId: profile.id,
        label: profile.label,
        url: profile.url,
        network: profile.network,
        blockHeight: null,
        peerCount: null,
        mempoolLen: null,
        coinbaseMaturity: null,
        dustFloorGrains: null,
        tipHash: null,
        lastCheckedAt: checkedAt,
        errorCode: rpcErr?.code ?? 'OFFLINE',
        errorMessage: err instanceof Error ? err.message : 'Unable to reach Scruple node',
      };
      this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
      return { node: this.nodeState, info: null };
    }
  }

  /**
   * Synchronize a wallet's HD addresses (even receive + odd change gap-limit discovery),
   * live UTXOs (spendable vs immature coinbase), and recent transaction history against
   * the active Scruple node.
   */
  private async syncWalletInternal(
    walletId?: string,
    rescan = false,
  ): Promise<EngineStatusSnapshot> {
    if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
      await this.probeNodeInternal();
      return this.getStatusSnapshot();
    }

    const targetId = walletId ?? this.metadata!.activeWalletId;
    const wallet =
      this.unlockedPayload.wallets.find((w) => w.id === targetId) ??
      this.unlockedPayload.wallets[0];
    if (!wallet) {
      await this.probeNodeInternal();
      return this.getStatusSnapshot();
    }

    const existingPromise = this.activeSyncPromises.get(wallet.id);
    if (existingPromise && !rescan) {
      return existingPromise;
    }

    const run = (async (): Promise<EngineStatusSnapshot> => {
      const prevSync = this.walletSyncById.get(wallet.id);
      this.walletSyncById.set(wallet.id, {
        walletId: wallet.id,
        syncing: true,
        syncedHeight: prevSync?.syncedHeight ?? null,
        syncedAt: prevSync?.syncedAt ?? null,
        spendableGrains: wallet.balanceGrains,
        immatureGrains: wallet.immatureBalanceGrains,
        utxos: prevSync?.utxos ?? [],
        history: prevSync?.history ?? [],
        discoveredAddresses: wallet.addresses.length,
        error: null,
      });
      this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });

      const { node, info } = await this.probeNodeInternal();
      if (!info) {
        this.walletSyncById.set(wallet.id, {
          walletId: wallet.id,
          syncing: false,
          syncedHeight: prevSync?.syncedHeight ?? null,
          syncedAt: prevSync?.syncedAt ?? null,
          spendableGrains: wallet.balanceGrains,
          immatureGrains: wallet.immatureBalanceGrains,
          utxos: prevSync?.utxos ?? [],
          history: prevSync?.history ?? [],
          discoveredAddresses: wallet.addresses.length,
          error: node.errorMessage ?? 'Node is offline',
        });
        const snap = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: snap });
        return snap;
      }

      const ts = this.now();
      const network = this.metadata!.network;
      const rpcConfig = this.buildRpcConfig(this.getActiveNodeProfile());
      const masterSeedHex = await this.ensureMasterSeedHex(wallet);

      const candidateByIndex = new Map<number, DerivedAddressRecord>();
      for (const addr of wallet.addresses) {
        candidateByIndex.set(addr.index, addr);
      }

      const gapLimit =
        rescan || !prevSync?.syncedAt ? FULL_RESCAN_GAP_LIMIT : INCREMENTAL_LOOKAHEAD;

      let highestSeenReceive = wallet.addresses
        .filter((a) => a.kind === 'receive')
        .reduce((max, a) => Math.max(max, a.index), -2);
      let highestSeenChange = wallet.addresses
        .filter((a) => a.kind === 'change')
        .reduce((max, a) => Math.max(max, a.index), -1);

      const checkedIndices = new Set<number>();
      const seenHashes = new Set<string>();

      try {
        while (true) {
          const receiveTargetMax = Math.min(
            Math.max(highestSeenReceive + 2 * gapLimit, 2 * (gapLimit - 1)),
            2 * (MAX_DISCOVERY_PER_CHAIN - 1),
          );
          const changeTargetMax = Math.min(
            Math.max(highestSeenChange + 2 * gapLimit, 2 * gapLimit - 1),
            2 * MAX_DISCOVERY_PER_CHAIN - 1,
          );

          const batchIndices: number[] = [];
          for (let i = 0; i <= receiveTargetMax; i += 2) {
            if (!checkedIndices.has(i)) batchIndices.push(i);
          }
          for (let i = 1; i <= changeTargetMax; i += 2) {
            if (!checkedIndices.has(i)) batchIndices.push(i);
          }
          if (batchIndices.length === 0) break;

          const batchHashes: string[] = [];
          const hashToIndex = new Map<string, number>();

          for (const idx of batchIndices) {
            let rec = candidateByIndex.get(idx);
            if (!rec) {
              const derived = await deriveScrupleAddress(masterSeedHex, idx, network);
              rec = {
                index: idx,
                kind: idx % 2 === 0 ? 'receive' : 'change',
                addressHashHex: derived.addrHashHex.toLowerCase(),
                pubkeyHex: derived.pubkeyHex,
                address: derived.address,
                createdAt: ts,
              };
              candidateByIndex.set(idx, rec);
            }
            const h = rec.addressHashHex.toLowerCase();
            checkedIndices.add(idx);
            batchHashes.push(h);
            hashToIndex.set(h, idx);
          }

          let batchSeen: Set<string>;
          try {
            batchSeen = await rpcSeenAddresses(rpcConfig, batchHashes);
          } catch {
            // Fallback for older nodes without seen_addresses: check current UTXOs directly.
            const fallbackUtxos = await rpcGetUtxos(rpcConfig, batchHashes);
            batchSeen = new Set(fallbackUtxos.map((u) => u.addrHashHex));
          }

          let expanded = false;
          for (const h of batchSeen) {
            seenHashes.add(h);
            const idx = hashToIndex.get(h);
            if (idx === undefined) continue;
            if (idx % 2 === 0 && idx > highestSeenReceive) {
              highestSeenReceive = idx;
              expanded = true;
            } else if (idx % 2 === 1 && idx > highestSeenChange) {
              highestSeenChange = idx;
              expanded = true;
            }
          }

          if (!expanded) break;
        }

        // Query live UTXOs across all candidate hashes (including lookahead for 0-conf/newly funded outputs).
        const allCandidates = Array.from(candidateByIndex.values()).sort((a, b) => a.index - b.index);
        const allCandidateHashes = allCandidates.map((a) => a.addressHashHex.toLowerCase());
        const hashToCandidate = new Map<string, DerivedAddressRecord>(
          allCandidates.map((a) => [a.addressHashHex.toLowerCase(), a]),
        );

        const rawUtxos = await rpcGetUtxos(rpcConfig, allCandidateHashes);

        // Promote any address holding a live UTXO into the persisted wallet address set.
        for (const u of rawUtxos) {
          const rec = hashToCandidate.get(u.addrHashHex);
          if (!rec) continue;
          seenHashes.add(u.addrHashHex);
          if (rec.kind === 'receive' && rec.index > highestSeenReceive) {
            highestSeenReceive = rec.index;
          } else if (rec.kind === 'change' && rec.index > highestSeenChange) {
            highestSeenChange = rec.index;
          }
        }

        // Keep all previously persisted addresses plus every receive/change address up through the highest seen index.
        const existingIndexSet = new Set(wallet.addresses.map((a) => a.index));
        const persistedAddresses = allCandidates.filter((rec) => {
          if (rec.index === 0 || existingIndexSet.has(rec.index)) return true;
          if (rec.kind === 'receive' && rec.index <= highestSeenReceive) return true;
          if (rec.kind === 'change' && rec.index <= highestSeenChange) return true;
          return seenHashes.has(rec.addressHashHex.toLowerCase());
        });

        const nextReceiveIndex = Math.max(
          wallet.nextReceiveIndex,
          highestSeenReceive >= 0 ? highestSeenReceive + 2 : 2,
        );
        const nextChangeIndex = Math.max(
          wallet.nextChangeIndex,
          highestSeenChange >= 1 ? highestSeenChange + 2 : 1,
        );

        let spendableTotal = 0n;
        let immatureTotal = 0n;
        const utxos: WalletUtxoRecord[] = [];

        for (const u of rawUtxos) {
          const rec = hashToCandidate.get(u.addrHashHex);
          if (!rec) continue;
          const amt = BigInt(u.amountGrains);
          if (u.mature) {
            spendableTotal += amt;
          } else {
            immatureTotal += amt;
          }
          utxos.push({
            outpointKey: u.outpointKey,
            height: u.height,
            txIndex: u.txIndex,
            outIndex: u.outIndex,
            txidHex: u.txidHex,
            addrHashHex: u.addrHashHex,
            address: rec.address,
            hdIndex: rec.index,
            addressKind: rec.kind,
            amountGrains: u.amountGrains,
            isCoinbase: u.isCoinbase,
            mature: u.mature,
            confirmations: info.height >= u.height ? info.height - u.height + 1 : 0,
          });
        }

        // Sort UTXOs newest first, then largest amount.
        utxos.sort((a, b) => {
          if (b.height !== a.height) return b.height - a.height;
          const diff = BigInt(b.amountGrains) - BigInt(a.amountGrains);
          return diff > 0n ? 1 : diff < 0n ? -1 : 0;
        });

        const persistedHashes = persistedAddresses.map((a) => a.addressHashHex.toLowerCase());
        let history = prevSync?.history ?? [];
        try {
          history = await rpcGetAddressHistory(rpcConfig, persistedHashes, {
            includeMempool: true,
            limit: 50,
          });
        } catch {
          // Keep existing history if address_history is unavailable or timed out.
        }

        const newSpendableStr = spendableTotal.toString();
        const newImmatureStr = immatureTotal.toString();
        const addressesChanged =
          persistedAddresses.length !== wallet.addresses.length ||
          nextReceiveIndex !== wallet.nextReceiveIndex ||
          nextChangeIndex !== wallet.nextChangeIndex;
        const balancesChanged =
          wallet.balanceGrains !== newSpendableStr ||
          wallet.immatureBalanceGrains !== newImmatureStr;

        if (addressesChanged || balancesChanged) {
          wallet.addresses = persistedAddresses;
          wallet.nextReceiveIndex = nextReceiveIndex;
          wallet.nextChangeIndex = nextChangeIndex;
          wallet.balanceGrains = newSpendableStr;
          wallet.immatureBalanceGrains = newImmatureStr;
          if (persistedAddresses[0]) {
            wallet.primaryAddress = persistedAddresses[0].address;
          }
          if (this.unlockedPayload && this.sessionKey) {
            this.metadata = await this.store.persistUnlockedPayload(
              this.unlockedPayload,
              this.sessionKey,
              ts,
            );
          }
        }

        this.walletSyncById.set(wallet.id, {
          walletId: wallet.id,
          syncing: false,
          syncedHeight: info.height,
          syncedAt: ts,
          spendableGrains: newSpendableStr,
          immatureGrains: newImmatureStr,
          utxos,
          history,
          discoveredAddresses: persistedAddresses.length,
          error: null,
        });

        const snap = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: snap });
        return snap;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Wallet sync failed';
        this.walletSyncById.set(wallet.id, {
          walletId: wallet.id,
          syncing: false,
          syncedHeight: prevSync?.syncedHeight ?? null,
          syncedAt: prevSync?.syncedAt ?? null,
          spendableGrains: wallet.balanceGrains,
          immatureGrains: wallet.immatureBalanceGrains,
          utxos: prevSync?.utxos ?? [],
          history: prevSync?.history ?? [],
          discoveredAddresses: wallet.addresses.length,
          error: message,
        });
        const snap = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: snap });
        return snap;
      }
    })();

    this.activeSyncPromises.set(wallet.id, run);
    try {
      return await run;
    } finally {
      if (this.activeSyncPromises.get(wallet.id) === run) {
        this.activeSyncPromises.delete(wallet.id);
      }
    }
  }

  private async ensureMasterSeedHex(wallet: WalletSecretRecord): Promise<string> {
    if (wallet.masterSeedHex && /^[0-9a-f]{128}$/i.test(wallet.masterSeedHex)) {
      return wallet.masterSeedHex;
    }
    const seedHex = await mnemonicToMasterSeedHex(wallet.recoveryWords);
    wallet.masterSeedHex = seedHex;
    return seedHex;
  }

  private async reencodeAddressList(
    addresses: DerivedAddressRecord[],
    network: ScrupleNetwork,
  ): Promise<DerivedAddressRecord[]> {
    return Promise.all(
      addresses.map(async (rec) => {
        if (!rec.addressHashHex || !/^[0-9a-f]{64}$/i.test(rec.addressHashHex)) {
          return rec;
        }
        const address = await formatScrupleBech32m(network, 1, rec.addressHashHex);
        return { ...rec, address };
      }),
    );
  }

  private async reencodeWalletsForNetwork(network: ScrupleNetwork, ts: number): Promise<void> {
    if (!this.metadata) return;

    if (this.unlockedPayload && this.sessionKey) {
      for (const wallet of this.unlockedPayload.wallets) {
        wallet.network = network;
        wallet.addresses = await this.reencodeAddressList(wallet.addresses, network);
        if (wallet.addresses[0]) {
          wallet.primaryAddress = wallet.addresses[0].address;
        }
      }
      this.metadata = await this.store.persistUnlockedPayload(
        this.unlockedPayload,
        this.sessionKey,
        ts,
      );
      return;
    }

    const updatedSummaries = await Promise.all(
      this.metadata.wallets.map(async (wallet) => {
        const addresses = await this.reencodeAddressList(wallet.addresses, network);
        return {
          ...wallet,
          network,
          addresses,
          primaryAddress: addresses[0]?.address ?? wallet.primaryAddress,
        };
      }),
    );

    this.metadata = await this.store.savePublicMetadata({
      ...this.metadata,
      network,
      wallets: updatedSummaries,
    });
  }

  async handle<R extends EngineRequest>(
    request: R,
  ): Promise<EngineResponseMap[R['type']]> {
    await this.init();

    // Compile-time dead-code eliminated in `store` builds (zero miner handlers in output).
    if (__MILL_MINING__) {
      if (request.type === 'MINER_STATUS') {
        if (!this.minerFeature) {
          throw new Error('Unsupported request in wallet-only build');
        }
        return this.minerFeature.getSnapshot() as EngineResponseMap[R['type']];
      }

      if (request.type === 'MINER_CONFIGURE') {
        if (!this.minerFeature) {
          throw new Error('Unsupported request in wallet-only build');
        }
        await this.touchActivity();
        const miner = this.minerFeature.configure(request.payload);
        this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
        return miner as EngineResponseMap[R['type']];
      }
    }

    switch (request.type) {
      case 'WALLET_STATUS': {
        await this.checkAutoLock(this.now());
        return this.getStatusSnapshot() as EngineResponseMap[R['type']];
      }

      case 'VAULT_CREATE': {
        const { password, walletName, recoveryWords } = request.payload;
        if (password.length < 8) {
          throw new KeystoreCryptoError(
            'WEAK_PARAMETERS',
            'Vault password must be at least 8 characters long',
          );
        }

        const ts = this.now();
        const network = this.metadata!.network;
        const { record: wallet, words } = await this.createWalletRecord(
          walletName?.trim() || 'Primary Harvest',
          network,
          ts,
          recoveryWords,
        );

        const payload: VaultPayloadV1 = {
          schemaVersion: KEYSTORE_SCHEMA_VERSION,
          wallets: [wallet],
        };

        const created = await this.store.createVault(password, payload, {
          iterations: this.kdfIterations,
          now: ts,
        });

        this.vaultExists = true;
        this.unlockedPayload = created.payload;
        this.sessionKey = created.sessionKey;
        this.metadata = created.metadata;
        this.unlockedAt = ts;
        this.lastActivityAt = ts;
        this.nodeState = this.buildDefaultNodeStatus(this.metadata);

        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return { status, recoveryWords: words } as EngineResponseMap[R['type']];
      }

      case 'VAULT_UNLOCK': {
        const ts = this.now();
        const unlocked = await this.store.unlockVault(request.payload.password, ts);
        this.vaultExists = true;
        this.unlockedPayload = unlocked.payload;
        this.sessionKey = unlocked.sessionKey;
        this.metadata = unlocked.metadata;
        this.unlockedAt = ts;
        this.lastActivityAt = ts;

        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'VAULT_LOCK': {
        await this.lockInternal('manual', this.now());
        return this.getStatusSnapshot() as EngineResponseMap[R['type']];
      }

      case 'VAULT_AUTO_LOCK_CHECK': {
        const now = request.payload?.now ?? this.now();
        const locked = await this.checkAutoLock(now);
        return {
          locked,
          status: this.getStatusSnapshot(),
        } as EngineResponseMap[R['type']];
      }

      case 'WALLET_LIST': {
        await this.touchActivity();
        const status = this.getStatusSnapshot();
        return {
          wallets: status.wallets,
          activeWalletId: status.metadata.activeWalletId,
        } as EngineResponseMap[R['type']];
      }

      case 'WALLET_SELECT': {
        await this.touchActivity();
        const exists = this.metadata!.wallets.some((w) => w.id === request.payload.walletId);
        if (!exists) {
          throw new Error(`Wallet not found: ${request.payload.walletId}`);
        }
        this.metadata = await this.store.savePublicMetadata({
          ...this.metadata!,
          activeWalletId: request.payload.walletId,
        });
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'WALLET_ADD': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to add a wallet');
        }
        await this.touchActivity();
        const ts = this.now();
        const network = this.metadata!.network;
        const defaultName = `Wallet ${this.unlockedPayload.wallets.length + 1}`;
        const { record, words } = await this.createWalletRecord(
          request.payload.walletName?.trim() || defaultName,
          network,
          ts,
          request.payload.recoveryWords,
        );

        this.unlockedPayload.wallets.push(record);
        const persistedMeta = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        this.metadata = await this.store.savePublicMetadata({
          ...persistedMeta,
          activeWalletId: record.id,
        });

        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return {
          status,
          wallet: toWalletSummary(record),
          recoveryWords: words,
        } as EngineResponseMap[R['type']];
      }

      case 'WALLET_NEXT_ADDRESS': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to derive a new address');
        }
        await this.touchActivity();
        const ts = this.now();
        const targetId = request.payload?.walletId ?? this.metadata!.activeWalletId;
        const wallet =
          this.unlockedPayload.wallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.wallets[0];
        if (!wallet) {
          throw new Error('No wallet available in vault');
        }

        const kind = request.payload?.kind ?? 'receive';
        const index = kind === 'change' ? wallet.nextChangeIndex : wallet.nextReceiveIndex;
        const masterSeedHex = await this.ensureMasterSeedHex(wallet);
        const derived = await deriveScrupleAddress(masterSeedHex, index, this.metadata!.network);

        const record: DerivedAddressRecord = {
          index,
          kind,
          addressHashHex: derived.addrHashHex,
          pubkeyHex: derived.pubkeyHex,
          address: derived.address,
          createdAt: ts,
        };

        wallet.addresses.push(record);
        if (kind === 'change') {
          wallet.nextChangeIndex = index + 2;
        } else {
          wallet.nextReceiveIndex = index + 2;
          if (!wallet.primaryAddress) {
            wallet.primaryAddress = record.address;
          }
        }

        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );

        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return { status, address: record } as EngineResponseMap[R['type']];
      }

      case 'WALLET_EXPORT_WORDS': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Vault must be unlocked to view recovery words');
        }
        await this.touchActivity();
        const targetId = request.payload?.walletId ?? this.metadata!.activeWalletId;
        const wallet =
          this.unlockedPayload.wallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.wallets[0];
        if (!wallet) {
          throw new Error('No wallet available in vault');
        }
        return {
          walletId: wallet.id,
          words: [...wallet.recoveryWords],
        } as EngineResponseMap[R['type']];
      }

      case 'WALLET_MARK_BACKED_UP': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to update backup status');
        }
        await this.touchActivity();
        const ts = this.now();
        const targetId = request.payload?.walletId ?? this.metadata!.activeWalletId;
        const wallet =
          this.unlockedPayload.wallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.wallets[0];
        if (!wallet) {
          throw new Error('No wallet available in vault');
        }
        wallet.backedUpAt = ts;
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'ADDRESS_VALIDATE': {
        const res = await validateScrupleAddress(
          request.payload.address,
          request.payload.expectedNetwork,
        );
        const mapped: AddressValidationResult = {
          valid: res.valid,
          canonical: res.canonicalAddress ?? undefined,
          network: res.network ?? undefined,
          version: res.version ?? undefined,
          kind: res.version === 2 ? 'multisig' : res.valid ? 'single_sig' : undefined,
          addressHashHex: res.addrHashHex ?? undefined,
          error: res.error ?? undefined,
        };
        return mapped as EngineResponseMap[R['type']];
      }

      case 'MNEMONIC_VALIDATE': {
        const words = request.payload.words.map((w) => w.trim().toLowerCase()).filter(Boolean);
        if (words.length !== 24) {
          return {
            valid: false,
            wordCount: words.length,
            error: `Expected 24 BIP-39 words (received ${words.length})`,
          } as EngineResponseMap[R['type']];
        }
        const valid = await isValidBip39Mnemonic(words);
        return {
          valid,
          wordCount: words.length,
          error: valid ? undefined : 'Invalid BIP-39 word or checksum',
        } as EngineResponseMap[R['type']];
      }

      case 'TX_BUILD_AND_SIGN': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to sign transactions');
        }
        await this.touchActivity();
        const ts = this.now();
        const targetId = request.payload.walletId ?? this.metadata!.activeWalletId;
        const wallet =
          this.unlockedPayload.wallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.wallets[0];
        if (!wallet) {
          throw new Error('No wallet available in vault');
        }

        const network = this.metadata!.network;
        const masterSeedHex = await this.ensureMasterSeedHex(wallet);

        // Fill in missing addrHashHex for inputs from cached addresses or on-demand HD derivation.
        const resolvedInputs = await Promise.all(
          request.payload.inputs.map(async (inp) => {
            if (inp.addrHashHex && /^[0-9a-f]{64}$/i.test(inp.addrHashHex)) {
              return {
                height: inp.height,
                txIndex: inp.txIndex,
                outIndex: inp.outIndex,
                txidHex: inp.txidHex,
                amountGrains: inp.amountGrains,
                addrHashHex: inp.addrHashHex.toLowerCase(),
                hdIndex: inp.hdIndex,
                isCoinbase: inp.isCoinbase ?? false,
              };
            }
            const cached = wallet.addresses.find((a) => a.index === inp.hdIndex);
            const addrHashHex = cached?.addressHashHex
              ? cached.addressHashHex
              : (await deriveScrupleAddress(masterSeedHex, inp.hdIndex, network)).addrHashHex;
            return {
              height: inp.height,
              txIndex: inp.txIndex,
              outIndex: inp.outIndex,
              txidHex: inp.txidHex,
              amountGrains: inp.amountGrains,
              addrHashHex,
              hdIndex: inp.hdIndex,
              isCoinbase: inp.isCoinbase ?? false,
            };
          }),
        );

        const changeIndex = request.payload.changeAddressIndex ?? wallet.nextChangeIndex;
        const existingChange = wallet.addresses.find((a) => a.index === changeIndex);
        const changeDerived = existingChange
          ? null
          : await deriveScrupleAddress(masterSeedHex, changeIndex, network);
        const changeAddress = existingChange?.address ?? changeDerived!.address;

        const built = await buildAndSignScrupleTx({
          network,
          masterSeedHex,
          inputs: resolvedInputs,
          outputs: request.payload.outputs,
          changeAddress,
          feeRateGrainsPerByte: request.payload.feeRateGrainsPerByte,
          explicitFeeGrains: request.payload.explicitFeeGrains,
        });

        const hasChange = BigInt(built.changeGrains) > 0n;
        if (hasChange && changeDerived) {
          wallet.addresses.push({
            index: changeIndex,
            kind: changeIndex % 2 === 1 ? 'change' : 'receive',
            addressHashHex: changeDerived.addrHashHex,
            pubkeyHex: changeDerived.pubkeyHex,
            address: changeDerived.address,
            createdAt: ts,
          });
          if (changeIndex % 2 === 1 && changeIndex >= wallet.nextChangeIndex) {
            wallet.nextChangeIndex = changeIndex + 2;
          }
          this.metadata = await this.store.persistUnlockedPayload(
            this.unlockedPayload,
            this.sessionKey,
            ts,
          );
          this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
        }

        const result: SignedTxResult = {
          rawTxHex: built.rawTxHex,
          txid: built.txid,
          wtxid: built.wtxid,
          sighash: built.sighash,
          sizeBytes: built.sizeBytes,
          feeGrains: built.feeGrains,
          changeGrains: built.changeGrains,
          inputsCount: built.inputsCount,
          outputsCount: built.outputsCount,
          changeAddress: hasChange ? changeAddress : null,
          changeAddressIndex: hasChange ? changeIndex : null,
        };
        return result as EngineResponseMap[R['type']];
      }

      case 'WALLET_SYNC': {
        await this.touchActivity();
        const status = await this.syncWalletInternal(
          request.payload?.walletId,
          Boolean(request.payload?.rescan),
        );
        return status as EngineResponseMap[R['type']];
      }

      case 'TX_SEND': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to send transactions');
        }
        await this.touchActivity();
        const ts = this.now();
        const network = this.metadata!.network;
        const targetId = request.payload.walletId ?? this.metadata!.activeWalletId;
        const wallet =
          this.unlockedPayload.wallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.wallets[0];
        if (!wallet) {
          throw new Error('No wallet available in vault');
        }

        const addrCheck = await validateScrupleAddress(request.payload.toAddress, network);
        if (!addrCheck.valid || !addrCheck.canonicalAddress) {
          throw new Error(addrCheck.error ?? `Invalid ${network} Scruple address`);
        }

        const amountGrains = BigInt(request.payload.amountGrains);
        const dustFloor = this.nodeState?.dustFloorGrains
          ? BigInt(this.nodeState.dustFloorGrains)
          : DEFAULT_DUST_FLOOR_GRAINS;
        if (amountGrains < dustFloor) {
          throw new Error(`Amount must be at least dust floor (${dustFloor.toString()} grains)`);
        }

        // Ensure fresh UTXO view before selecting inputs.
        let sync = this.walletSyncById.get(wallet.id);
        if (!sync || sync.syncedAt === null) {
          await this.syncWalletInternal(wallet.id, false);
          sync = this.walletSyncById.get(wallet.id);
        }
        if (!sync || this.nodeState?.state !== 'connected') {
          throw new Error(
            this.nodeState?.errorMessage ?? 'Connect to a Scruple node before sending.',
          );
        }

        const selectedSet =
          request.payload.selectedOutpoints && request.payload.selectedOutpoints.length > 0
            ? new Set(request.payload.selectedOutpoints)
            : null;

        const candidates = sync.utxos
          .filter((u) => u.mature && (!selectedSet || selectedSet.has(u.outpointKey)))
          .sort((a, b) => {
            const diff = BigInt(b.amountGrains) - BigInt(a.amountGrains);
            return diff > 0n ? 1 : diff < 0n ? -1 : 0;
          });

        if (candidates.length === 0) {
          throw new Error('No spendable mature UTXOs available.');
        }

        const feeRate = Math.max(1, Math.round(request.payload.feeRateGrainsPerByte ?? 1));
        const masterSeedHex = await this.ensureMasterSeedHex(wallet);
        const changeIndex = wallet.nextChangeIndex;
        const existingChange = wallet.addresses.find((a) => a.index === changeIndex);
        const changeDerived = existingChange
          ? null
          : await deriveScrupleAddress(masterSeedHex, changeIndex, network);
        const changeAddress = existingChange?.address ?? changeDerived!.address;

        // Greedy largest-first coin selection with exact SQIsign fee verification via WASM.
        const chosen: WalletUtxoRecord[] = [];
        let chosenSum = 0n;
        let built: Awaited<ReturnType<typeof buildAndSignScrupleTx>> | null = null;
        let lastBuildError: unknown = null;

        for (const utxo of candidates) {
          chosen.push(utxo);
          chosenSum += BigInt(utxo.amountGrains);
          const estimatedBytes = BigInt(160 + chosen.length * 290 + 80);
          const estimatedFee = estimatedBytes * BigInt(feeRate);
          if (chosenSum < amountGrains + estimatedFee) {
            continue;
          }
          try {
            built = await buildAndSignScrupleTx({
              network,
              masterSeedHex,
              inputs: chosen.map((u) => ({
                height: u.height,
                txIndex: u.txIndex,
                outIndex: u.outIndex,
                txidHex: u.txidHex,
                amountGrains: u.amountGrains,
                addrHashHex: u.addrHashHex,
                hdIndex: u.hdIndex,
                isCoinbase: u.isCoinbase,
              })),
              outputs: [{ address: addrCheck.canonicalAddress, amountGrains: amountGrains.toString() }],
              changeAddress,
              feeRateGrainsPerByte: feeRate,
            });
            break;
          } catch (err) {
            lastBuildError = err;
            // Try adding another UTXO if fees pushed required input total slightly higher.
          }
        }

        if (!built) {
          const detail =
            lastBuildError instanceof Error ? lastBuildError.message : 'Insufficient spendable balance for amount + fee';
          throw new Error(detail);
        }

        const rpcConfig = this.buildRpcConfig(this.getActiveNodeProfile());
        const submitted = await rpcSubmitTx(
          rpcConfig,
          built.rawTxHex,
          Boolean(request.payload.fastFluff),
        );

        const hasChange = BigInt(built.changeGrains) > 0n;
        if (hasChange && changeDerived) {
          wallet.addresses.push({
            index: changeIndex,
            kind: 'change',
            addressHashHex: changeDerived.addrHashHex.toLowerCase(),
            pubkeyHex: changeDerived.pubkeyHex,
            address: changeDerived.address,
            createdAt: ts,
          });
          if (changeIndex >= wallet.nextChangeIndex) {
            wallet.nextChangeIndex = changeIndex + 2;
          }
          this.metadata = await this.store.persistUnlockedPayload(
            this.unlockedPayload,
            this.sessionKey,
            ts,
          );
        }

        // Refresh UTXOs and activity immediately after broadcast.
        const updatedStatus = await this.syncWalletInternal(wallet.id, false);
        const sendResult: SendTxResult = {
          txid: submitted.txid || built.txid,
          wtxid: built.wtxid,
          feeGrains: submitted.feeGrains || built.feeGrains,
          changeGrains: built.changeGrains,
          sizeBytes: submitted.bytes || built.sizeBytes,
          inputsCount: built.inputsCount,
          outputsCount: built.outputsCount,
          fastFluff: submitted.fastFluff,
          status: updatedStatus,
        };
        return sendResult as EngineResponseMap[R['type']];
      }

      case 'SETTINGS_UPDATE': {
        await this.touchActivity();
        const ts = this.now();
        const prevNetwork = this.metadata!.network;
        const patch: SettingsPatch = { ...request.payload };

        // Auto-select a matching node profile when switching networks without explicit activeNodeId.
        if (patch.network && !patch.activeNodeId) {
          const profiles = patch.nodeProfiles ?? this.metadata!.nodeProfiles;
          const matchingNode = profiles.find((n) => n.network === patch.network);
          if (matchingNode) {
            patch.activeNodeId = matchingNode.id;
          }
        }

        this.metadata = await this.store.savePublicMetadata({
          ...this.metadata!,
          ...patch,
        });

        if (patch.network && patch.network !== prevNetwork) {
          this.walletSyncById.clear();
          await this.reencodeWalletsForNetwork(patch.network, ts);
        }

        if (patch.activeNodeId || patch.nodeProfiles || patch.network) {
          this.nodeState = this.buildDefaultNodeStatus(this.metadata);
        }
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'NODE_PING': {
        const { node } = await this.probeNodeInternal(request.payload?.nodeId);
        return node as EngineResponseMap[R['type']];
      }

      case 'VAULT_RESET': {
        await this.store.wipeVault();
        this.vaultExists = false;
        this.unlockedPayload = null;
        this.sessionKey = null;
        this.unlockedAt = null;
        this.lastActivityAt = null;
        this.walletSyncById.clear();
        this.metadata = await this.store.loadPublicMetadata();
        this.nodeState = this.buildDefaultNodeStatus(this.metadata);
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      default:
        throw new Error('Unsupported request in wallet-only build');
    }
  }

  async checkAutoLock(now: number = this.now()): Promise<boolean> {
    if (this.getVaultState() !== 'unlocked' || !this.metadata) {
      return false;
    }
    const minutes = this.metadata.autoLockMinutes;
    if (minutes <= 0 || this.lastActivityAt === null) {
      return false;
    }
    const elapsedMs = now - this.lastActivityAt;
    if (elapsedMs >= minutes * 60_000) {
      await this.lockInternal('inactivity', now);
      return true;
    }
    return false;
  }

  private async lockInternal(reason: 'inactivity' | 'manual', at: number): Promise<void> {
    const wasUnlocked = this.getVaultState() === 'unlocked';
    this.unlockedPayload = null;
    this.sessionKey = null;
    this.unlockedAt = null;
    this.lastActivityAt = null;
    this.walletSyncById.clear();
    await this.store.clearSession();

    if (wasUnlocked) {
      this.emit({ type: 'AUTO_LOCKED', reason, at });
      this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
    }
  }
}
