import {
  buildNostrPaperBackupPdf,
  buildScruplePaperBackupPdf,
} from '../backup/paper-backup';
import {
  decryptVaultArchive,
  encryptVaultArchive,
} from '../backup/vault-archive';
import {
  buildAndSignScrupleTx,
  deriveScrupleAddress,
  formatScrupleBech32m,
  generateBip39Words,
  isValidBip39Mnemonic,
  mnemonicToMasterSeedHex,
  signScrupleSignedMessage,
  validateScrupleAddress,
} from '../crypto/scruple-wasm';
import {
  bytesToBase64,
  KeystoreCryptoError,
  PBKDF2_ITERATIONS,
  randomBytes,
} from '../keystore/crypto';
import {
  KEYSTORE_SCHEMA_VERSION,
  normalizeNostrProfile,
  normalizeNostrRelays,
  toNostrIdentitySummary,
  toWalletSummary,
  type DerivedAddressRecord,
  type NodeProfile,
  type NostrIdentitySecretRecord,
  type NostrProfileMetadata,
  type NostrRelayMap,
  type PublicMetadata,
  type ScrupleNetwork,
  type VaultPayloadV2,
  type WalletSecretRecord,
} from '../keystore/migrations';
import { KeystoreStore, type PendingSendRecord } from '../keystore/store';
import { getExtensionTarget, type StorageAreaLike } from '../lib/ext';
import {
  normalizeScrupleOrigin,
  ScruplePermissionsStore,
} from '../scruple/permissions';
import {
  clearNostrCryptoCaches,
  decodeNostrSecret,
  encodeNpub,
  encodeNsec,
  generateNostrKeypair,
  getPublicKeyHex,
  nip04Decrypt,
  nip04Encrypt,
  nip44Decrypt,
  nip44Encrypt,
  signNostrEvent,
} from '../nostr/crypto';
import { decodeBase64Bytes, uploadImageToBlossom } from '../nostr/blossom';
import { pickGrainName } from '../nostr/grain-names';
import { nip49DecryptOffThread, nip49EncryptOffThread } from '../nostr/nip49';
import { NostrPermissionsStore } from '../nostr/permissions';
import {
  classifyEventKind,
  evaluateNostrPolicy,
  normalizeOriginHost,
  summarizeNostrEvent,
  type NostrTrustLevel,
} from '../nostr/policy';
import { inspectDecryptedPlaintext } from '../nostr/threat-guard';
import {
  buildKind10002Tags,
  createDefaultNostrRelayClient,
  INDEXER_RELAYS,
  NIP65_INDEXER_RELAYS,
  serializeKind0Content,
  starterRelayMapFor,
  type NostrRelayNetworkClient,
} from '../nostr/relays';
import {
  electrumBroadcastTx,
  electrumGetAddressesHistory,
  electrumGetInfo,
  electrumGetUtxos,
  type ElectrumServerFeatures,
} from '../rpc/scruple-electrum';
import {
  rpcGetAddressHistory,
  rpcGetInfo,
  rpcGetUtxos,
  rpcSeenAddresses,
  rpcSubmitTx,
  ScrupleRpcError,
  type ScrupleChainInfo,
  type ScrupleRpcConfig,
  type ScrupleRpcHistoryEntry,
  type ScrupleRpcUtxo,
} from '../rpc/scruple-rpc';
import type {
  AddressValidationResult,
  EngineEvent,
  EngineRequest,
  EngineResponseMap,
  EngineStatusSnapshot,
  NostrIdentityResolutionSource,
  NostrProviderEvaluateResult,
  NodeStatusSnapshot,
  SendTxResult,
  SettingsPatch,
  SignedTxResult,
  VaultRestoreArchiveResult,
  VaultState,
  WalletHistoryExport,
  WalletSyncSnapshot,
  WalletUtxoRecord,
} from './protocol';
import { WALLET_NAME_MAX_LENGTH } from './protocol';

// Unused-address gap per chain (receive / change). A first sync or rescan uses the
// reference wallet's gap of 20 so a restored phrase finds funds at higher indexes;
// routine syncs look 10 ahead. Derived lookahead records are cached per session
// (see derivedAddressCache), so the wider window costs keygen once, not every sync.
const FULL_RESCAN_GAP_LIMIT = 20;
const INCREMENTAL_LOOKAHEAD = 10;
const MAX_DISCOVERY_PER_CHAIN = 250;
const DEFAULT_DUST_FLOOR_GRAINS = 5_000n;

function isVitestEnv(): boolean {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return Boolean(proc?.env?.VITEST);
}

/** Most history entries a CSV export will collect (node pagination stops here). */
const HISTORY_EXPORT_MAX_ENTRIES = 10_000;
const HISTORY_EXPORT_PAGE_SIZE = 500;
/** Reuse static `server.features` chain parameters across periodic polls. */
const ELECTRUM_FEATURES_CACHE_TTL_MS = 5 * 60_000;
/** Drop a pending send the server never reports after this long (dropped from mempool). */
const PENDING_SEND_UNSEEN_GRACE_MS = 30 * 60_000;
/** Stop showing change as pending after this long, even if still unconfirmed. */
const PENDING_SEND_MAX_AGE_MS = 24 * 60 * 60_000;

/**
 * Merge one per-address history entry into a txid-keyed map. A transaction touching
 * several wallet addresses appears once per address; net signed amounts are summed.
 */
function mergeHistoryEntry(
  byTxid: Map<string, ScrupleRpcHistoryEntry>,
  h: ScrupleRpcHistoryEntry,
): void {
  const existing = byTxid.get(h.txid);
  if (!existing) {
    byTxid.set(h.txid, h);
    return;
  }
  const combinedAmount = BigInt(existing.amountGrains) + BigInt(h.amountGrains);
  // Coinbase outputs are shown as ordinary receipts.
  const direction =
    existing.coinbase || h.coinbase || combinedAmount > 0n
      ? 'received'
      : combinedAmount < 0n
        ? 'sent'
        : 'self';
  byTxid.set(h.txid, {
    ...existing,
    direction,
    amountGrains: combinedAmount.toString(),
    feeGrains: BigInt(h.feeGrains) > BigInt(existing.feeGrains) ? h.feeGrains : existing.feeGrains,
  });
}

/** Pending (mempool) entries first, then by descending block height. */
function sortHistoryNewestFirst<T extends { blockHeight: number | null }>(entries: T[]): T[] {
  return entries.sort((a, b) => {
    const aPending = a.blockHeight === null;
    const bPending = b.blockHeight === null;
    if (aPending !== bPending) return aPending ? -1 : 1;
    return (b.blockHeight ?? 0) - (a.blockHeight ?? 0);
  });
}

const OFFLINE_NOSTR_RELAY_CLIENT: NostrRelayNetworkClient = {
  fetchProfileAndRelays: async () => ({
    profile: null,
    profileCreatedAt: null,
    relays: null,
    relaysCreatedAt: null,
    respondedRelays: [],
  }),
  publishEvent: async (_event, relayUrls) => ({
    okRelays: [],
    failedRelays: relayUrls.map((url) => ({ url, reason: 'Offline test environment' })),
  }),
};

function generateWalletId(): string {
  const bytes = randomBytes(8);
  return `xsl-w-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function generateNostrId(): string {
  const bytes = randomBytes(8);
  return `nostr-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function slugFilenamePart(label: string, fallback: string): string {
  const clean = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || fallback;
}

function getVersionString(): string {
  return typeof __MILL_VERSION__ !== 'undefined' ? __MILL_VERSION__ : '0.1.0';
}

export interface MillEngineOptions {
  localArea?: StorageAreaLike;
  sessionArea?: StorageAreaLike;
  /** Allow tests to supply a lower-but-valid iteration count (>=100,000) or default 600,000. */
  kdfIterations?: number;
  /** Override NIP-49 scrypt log_n in tests (defaults to spec 16). */
  nip49LogN?: number;
  now?: () => number;
  /** Override fetch implementation for Scruple JSON-RPC tests. */
  fetchImpl?: typeof fetch;
  /** Override Nostr relay network client (for tests or custom transports). */
  nostrRelayClient?: NostrRelayNetworkClient;
}

export type EngineEventListener = (event: EngineEvent) => void;

export class MillEngine {
  private readonly store: KeystoreStore;
  private readonly nostrPermissions: NostrPermissionsStore;
  private readonly scruplePermissions: ScruplePermissionsStore;
  private readonly kdfIterations: number;
  private readonly nip49LogN?: number;
  private readonly now: () => number;
  private readonly fetchImpl?: typeof fetch;
  private readonly nostrRelayClient: NostrRelayNetworkClient;
  private readonly listeners = new Set<EngineEventListener>();
  private readonly walletSyncById = new Map<string, WalletSyncSnapshot>();
  private readonly activeSyncPromises = new Map<string, Promise<EngineStatusSnapshot>>();
  /** Session cache of derived (public) address records, keyed by wallet, network and index. */
  private readonly derivedAddressCache = new Map<string, DerivedAddressRecord>();
  /** Per-URL cache of static Electrum server.features metadata to halve polling traffic. */
  private readonly electrumFeaturesCache = new Map<
    string,
    { fetchedAt: number; features: ElectrumServerFeatures }
  >();

  /** Lazily loaded from session storage; see {@link PendingSendRecord}. */
  private pendingSends: PendingSendRecord[] | null = null;

  private initialized = false;
  private vaultExists = false;
  private unlockedPayload: VaultPayloadV2 | null = null;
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
    this.nostrPermissions = new NostrPermissionsStore({
      localArea: options?.localArea,
      sessionArea: options?.sessionArea,
    });
    this.scruplePermissions = new ScruplePermissionsStore({
      localArea: options?.localArea,
    });
    this.kdfIterations = options?.kdfIterations ?? PBKDF2_ITERATIONS;
    this.nip49LogN = options?.nip49LogN;
    this.now = options?.now ?? (() => Date.now());
    this.fetchImpl = options?.fetchImpl;
    this.nostrRelayClient =
      options?.nostrRelayClient ??
      (isVitestEnv() ? OFFLINE_NOSTR_RELAY_CLIENT : createDefaultNostrRelayClient());
  }

  private async getPendingSends(): Promise<PendingSendRecord[]> {
    if (!this.pendingSends) {
      this.pendingSends = await this.store.loadPendingSends();
    }
    return this.pendingSends;
  }

  private async setPendingSends(records: PendingSendRecord[]): Promise<void> {
    this.pendingSends = records;
    await this.store.savePendingSends(records);
  }

  /**
   * Drop pending sends that confirmed or left the mempool, and return the change
   * still waiting on the rest.
   */
  private async resolvePendingSends(
    walletId: string,
    network: string,
    walletPending: PendingSendRecord[],
    history: readonly ScrupleRpcHistoryEntry[],
    rawUtxos: readonly ScrupleRpcUtxo[],
    now: number,
  ): Promise<string> {
    if (walletPending.length === 0) return '0';
    const historyByTxid = new Map(history.map((h) => [h.txid.toLowerCase(), h]));
    const confirmedTxids = new Set(rawUtxos.map((u) => u.txidHex.toLowerCase()));
    const stillPending = walletPending.filter((p) => {
      const txid = p.txid.toLowerCase();
      if (confirmedTxids.has(txid)) return false;
      const entry = historyByTxid.get(txid);
      if (entry) return entry.blockHeight === null && now - p.createdAt < PENDING_SEND_MAX_AGE_MS;
      // Not in history: give the server time to index it, then assume it was dropped.
      return now - p.createdAt < PENDING_SEND_UNSEEN_GRACE_MS;
    });
    if (stillPending.length !== walletPending.length) {
      const keep = new Set(stillPending);
      const all = await this.getPendingSends();
      await this.setPendingSends(
        all.filter((p) => !(p.walletId === walletId && p.network === network) || keep.has(p)),
      );
    }
    return stillPending.reduce((sum, p) => sum + BigInt(p.changeGrains), 0n).toString();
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

  private isElectrumProfile(profile: NodeProfile): boolean {
    return profile.mode === 'electrum';
  }

  private getProfileMode(profile: NodeProfile): 'electrum' | 'rpc' {
    return profile.mode === 'electrum' ? 'electrum' : 'rpc';
  }

  private buildRpcConfig(profile: NodeProfile): ScrupleRpcConfig {
    return {
      url: profile.url,
      token: this.isElectrumProfile(profile) ? undefined : profile.rpcToken,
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
      mode: this.getProfileMode(profile),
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
        ? this.unlockedPayload.scrupleWallets.map(toWalletSummary)
        : this.metadata.wallets;
    const activeWallet =
      wallets.find((w) => w.id === this.metadata!.activeWalletId) ?? wallets[0] ?? null;
    const activeWalletSync =
      activeWallet && this.getVaultState() === 'unlocked'
        ? this.walletSyncById.get(activeWallet.id) ?? null
        : null;

    const nostrIdentities =
      this.unlockedPayload !== null
        ? this.unlockedPayload.nostrIdentities.map(toNostrIdentitySummary)
        : this.metadata.nostrIdentities;
    const activeNostrIdentity =
      nostrIdentities.find((n) => n.id === this.metadata!.activeNostrId) ??
      nostrIdentities[0] ??
      null;

    const snapshot: EngineStatusSnapshot = {
      vaultState: this.getVaultState(),
      activeWallet,
      activeWalletSync,
      wallets,
      activeNostrIdentity,
      nostrIdentities,
      metadata: this.metadata,
      node: this.nodeState ?? this.buildDefaultNodeStatus(this.metadata),
      version: getVersionString(),
      target: getExtensionTarget(),
      unlockedAt: this.unlockedAt,
      lastActivityAt: this.lastActivityAt,
    };

    return snapshot;
  }

  private resolveNostrIdentity(identityIdOrPubkey?: string): NostrIdentitySecretRecord | null {
    if (!this.unlockedPayload) return null;
    const list = this.unlockedPayload.nostrIdentities;
    if (list.length === 0) return null;
    if (identityIdOrPubkey) {
      const lower = identityIdOrPubkey.toLowerCase();
      return (
        list.find((n) => n.id === identityIdOrPubkey || n.pubkey.toLowerCase() === lower) ?? null
      );
    }
    const activeId = this.metadata?.activeNostrId;
    return list.find((n) => n.id === activeId) ?? list[0] ?? null;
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
    needsBackup = false,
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

    // A restored phrase is already written down somewhere; a new one (generated here,
    // or from the user's own dice rolls) still has to go through the backup check.
    const isImported = Boolean(suppliedWords && suppliedWords.length > 0) && !needsBackup;
    const record: WalletSecretRecord = {
      id: generateWalletId(),
      name: name.trim() || 'Primary Stash',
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
    const mode = this.getProfileMode(profile);
    const checkedAt = this.now();
    const expectedNetwork = this.metadata!.network;

    this.nodeState = {
      ...(this.nodeState ?? this.buildDefaultNodeStatus(this.metadata!)),
      state: 'connecting',
      profileId: profile.id,
      label: profile.label,
      url: profile.url,
      network: profile.network,
      mode,
      errorCode: null,
      errorMessage: null,
    };
    this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });

    const electrumCacheKey =
      mode === 'electrum' ? profile.url.trim().replace(/\/+$/, '') : null;

    try {
      const rpcConfig = this.buildRpcConfig(profile);
      const cachedEntry = electrumCacheKey
        ? this.electrumFeaturesCache.get(electrumCacheKey)
        : undefined;
      const cachedFeatures =
        cachedEntry && checkedAt - cachedEntry.fetchedAt < ELECTRUM_FEATURES_CACHE_TTL_MS
          ? cachedEntry.features
          : undefined;

      const info =
        mode === 'electrum'
          ? await electrumGetInfo(rpcConfig, cachedFeatures ? { cachedFeatures } : undefined)
          : await rpcGetInfo(rpcConfig);

      if (info.network !== expectedNetwork) {
        if (electrumCacheKey) this.electrumFeaturesCache.delete(electrumCacheKey);
        this.nodeState = {
          state: 'error',
          profileId: profile.id,
          label: profile.label,
          url: profile.url,
          network: info.network,
          mode,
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

      if (electrumCacheKey && !cachedFeatures) {
        this.electrumFeaturesCache.set(electrumCacheKey, {
          fetchedAt: checkedAt,
          features: {
            genesisHash: info.genesisHash,
            network: info.network,
            coinbaseMaturity: info.coinbaseMaturity,
            blockRewardGrains: info.blockRewardGrains,
            dustFloorGrains: info.dustFloorGrains,
          },
        });
      }

      this.nodeState = {
        state: 'connected',
        profileId: profile.id,
        label: profile.label,
        url: profile.url,
        network: info.network,
        mode,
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
      if (electrumCacheKey) this.electrumFeaturesCache.delete(electrumCacheKey);
      const rpcErr = err instanceof ScrupleRpcError ? err : null;
      this.nodeState = {
        state: rpcErr?.code === 'UNAUTHORIZED' ? 'error' : 'disconnected',
        profileId: profile.id,
        label: profile.label,
        url: profile.url,
        network: profile.network,
        mode,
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
   * the active Scruple Electrum server or full node.
   */
  private async syncWalletInternal(
    walletId?: string,
    rescan = false,
    background = false,
  ): Promise<EngineStatusSnapshot> {
    if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
      await this.probeNodeInternal();
      return this.getStatusSnapshot();
    }

    const targetId = walletId ?? this.metadata!.activeWalletId;
    const wallet =
      this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId) ??
      this.unlockedPayload.scrupleWallets[0];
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
      // Background polls refresh quietly: no syncing flag (spinner) and no cleared error
      // flicker. A wallet that has never synced still shows its first sync.
      if (!background || !prevSync?.syncedAt) {
        this.walletSyncById.set(wallet.id, {
          walletId: wallet.id,
          syncing: true,
          syncedHeight: prevSync?.syncedHeight ?? null,
          syncedAt: prevSync?.syncedAt ?? null,
          spendableGrains: wallet.balanceGrains,
          immatureGrains: wallet.immatureBalanceGrains,
          pendingChangeGrains: prevSync?.pendingChangeGrains ?? '0',
          utxos: prevSync?.utxos ?? [],
          history: prevSync?.history ?? [],
          discoveredAddresses: wallet.addresses.length,
          error: null,
        });
        this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
      }

      const { node, info } = await this.probeNodeInternal();
      if (!info) {
        this.walletSyncById.set(wallet.id, {
          walletId: wallet.id,
          syncing: false,
          syncedHeight: prevSync?.syncedHeight ?? null,
          syncedAt: prevSync?.syncedAt ?? null,
          spendableGrains: wallet.balanceGrains,
          immatureGrains: wallet.immatureBalanceGrains,
          pendingChangeGrains: prevSync?.pendingChangeGrains ?? '0',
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
      const activeProfile = this.getActiveNodeProfile();
      const isElectrum = this.isElectrumProfile(activeProfile);
      const rpcConfig = this.buildRpcConfig(activeProfile);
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
        let rawUtxos: ScrupleRpcUtxo[] = [];
        let history: ScrupleRpcHistoryEntry[] = prevSync?.history ?? [];

        if (isElectrum) {
          // Batched JSON-RPC 2.0 HD discovery + history fetch via Scruple Electrum.
          const historyByTxid = new Map<string, ScrupleRpcHistoryEntry>();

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

            const batchRecords: DerivedAddressRecord[] = [];
            for (const idx of batchIndices) {
              let rec = candidateByIndex.get(idx);
              if (!rec) {
                rec = await this.deriveLookaheadRecord(wallet.id, masterSeedHex, idx, network, ts);
                candidateByIndex.set(idx, rec);
              }
              checkedIndices.add(idx);
              batchRecords.push(rec);
            }

            const batchResults = await electrumGetAddressesHistory(
              rpcConfig,
              batchRecords.map((rec) => rec.addressHashHex.toLowerCase()),
              info.height,
              { limit: 50 },
            );

            let expanded = false;
            for (let i = 0; i < batchRecords.length; i += 1) {
              const rec = batchRecords[i]!;
              const detail = batchResults[i]!;
              if (detail.hasActivity) {
                seenHashes.add(rec.addressHashHex.toLowerCase());
                if (rec.kind === 'receive' && rec.index > highestSeenReceive) {
                  highestSeenReceive = rec.index;
                  expanded = true;
                } else if (rec.kind === 'change' && rec.index > highestSeenChange) {
                  highestSeenChange = rec.index;
                  expanded = true;
                }
              }
              for (const h of detail.entries) {
                mergeHistoryEntry(historyByTxid, h);
              }
            }

            if (!expanded) break;
          }

          // Query UTXOs in a single batch for all active / persisted addresses.
          const utxoHashes = new Set<string>();
          for (const rec of wallet.addresses) {
            utxoHashes.add(rec.addressHashHex.toLowerCase());
          }
          for (const rec of candidateByIndex.values()) {
            const hash = rec.addressHashHex.toLowerCase();
            if (
              rec.index === 0 ||
              seenHashes.has(hash) ||
              (rec.kind === 'receive' && rec.index <= highestSeenReceive) ||
              (rec.kind === 'change' && rec.index <= highestSeenChange)
            ) {
              utxoHashes.add(hash);
            }
          }

          rawUtxos = await electrumGetUtxos(rpcConfig, Array.from(utxoHashes));
          history = sortHistoryNewestFirst(Array.from(historyByTxid.values())).slice(0, 50);
        } else {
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
                rec = await this.deriveLookaheadRecord(wallet.id, masterSeedHex, idx, network, ts);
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
          const allCandidates = Array.from(candidateByIndex.values()).sort(
            (a, b) => a.index - b.index,
          );
          const allCandidateHashes = allCandidates.map((a) => a.addressHashHex.toLowerCase());
          rawUtxos = await rpcGetUtxos(rpcConfig, allCandidateHashes);
        }

        const allCandidates = Array.from(candidateByIndex.values()).sort(
          (a, b) => a.index - b.index,
        );
        const hashToCandidate = new Map<string, DerivedAddressRecord>(
          allCandidates.map((a) => [a.addressHashHex.toLowerCase(), a]),
        );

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

        // Never count or reselect coins spent by our own unconfirmed sends. Electrum already
        // drops them; a local node keeps listing them until the spend confirms.
        const walletPending = (await this.getPendingSends()).filter(
          (p) => p.walletId === wallet.id && p.network === network,
        );
        const pendingSpent = new Set(walletPending.flatMap((p) => p.spentOutpoints));

        let spendableTotal = 0n;
        let immatureTotal = 0n;
        const utxos: WalletUtxoRecord[] = [];

        for (const u of rawUtxos) {
          if (pendingSpent.has(u.outpointKey)) continue;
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

        if (!isElectrum) {
          const persistedHashes = persistedAddresses.map((a) => a.addressHashHex.toLowerCase());
          try {
            history = await rpcGetAddressHistory(rpcConfig, persistedHashes, {
              includeMempool: true,
              limit: 50,
            });
          } catch {
            // Keep existing history if address_history is unavailable or timed out.
          }
        }

        const pendingChangeGrains = await this.resolvePendingSends(
          wallet.id,
          network,
          walletPending,
          history,
          rawUtxos,
          ts,
        );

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
          pendingChangeGrains,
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
          pendingChangeGrains: prevSync?.pendingChangeGrains ?? '0',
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
      for (const wallet of this.unlockedPayload.scrupleWallets) {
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
    try {
      return await this.handleRequest(request);
    } catch (err) {
      // A request failed while the vault is locked (e.g. it auto-locked while the background
      // worker was asleep): broadcast the real state so an open panel leaves its stale view.
      if (this.vaultExists && this.metadata && this.getVaultState() === 'locked') {
        this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
      }
      throw err;
    }
  }

  private async handleRequest<R extends EngineRequest>(
    request: R,
  ): Promise<EngineResponseMap[R['type']]> {

    switch (request.type) {
      case 'WALLET_STATUS': {
        await this.checkAutoLock(this.now());
        return this.getStatusSnapshot() as EngineResponseMap[R['type']];
      }

      case 'VAULT_CREATE': {
        const { password, walletName, recoveryWords, needsBackup } = request.payload;
        if (password.length < 8) {
          throw new KeystoreCryptoError(
            'WEAK_PARAMETERS',
            'Vault password must be at least 8 characters long',
          );
        }

        const ts = this.now();
        const network = this.metadata!.network;
        const { record: wallet, words } = await this.createWalletRecord(
          walletName?.trim() || 'Primary Stash',
          network,
          ts,
          recoveryWords,
          needsBackup,
        );

        const payload: VaultPayloadV2 = {
          schemaVersion: KEYSTORE_SCHEMA_VERSION,
          scrupleWallets: [wallet],
          nostrIdentities: [],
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

      case 'VAULT_CHANGE_PASSWORD': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to change password');
        }
        await this.touchActivity();
        const ts = this.now();
        const { currentPassword, newPassword } = request.payload;
        if (!newPassword || newPassword.length < 8) {
          throw new KeystoreCryptoError(
            'WEAK_PARAMETERS',
            'New vault password must be at least 8 characters long',
          );
        }
        await this.store.changePassword(currentPassword, newPassword, {
          iterations: this.kdfIterations,
          now: ts,
        });
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'VAULT_EXPORT_ARCHIVE': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Vault must be unlocked to export an encrypted archive');
        }
        await this.touchActivity();
        const ts = this.now();
        const { exportPassword, includeScruple, includeNostr } = request.payload;
        const scrupleWallets = includeScruple
          ? this.unlockedPayload.scrupleWallets.map((w) => ({
              name: w.name,
              network: w.network,
              recoveryWords: [...w.recoveryWords],
              createdAt: w.createdAt,
            }))
          : [];
        const nostrIdentities = includeNostr
          ? this.unlockedPayload.nostrIdentities.map((n) => ({
              name: n.name,
              privkeyHex: n.privkeyHex,
              relays: structuredClone(n.relays),
              createdAt: n.createdAt,
            }))
          : [];

        const archive = await encryptVaultArchive(
          { scrupleWallets, nostrIdentities },
          exportPassword,
          { iterations: this.kdfIterations, now: ts },
        );
        const dateTag = new Date(ts).toISOString().slice(0, 10);
        return {
          filename: `mill-vault-backup-${dateTag}.mill-vault.json`,
          json: JSON.stringify(archive, null, 2),
          counts: archive.counts,
        } as EngineResponseMap[R['type']];
      }

      case 'VAULT_RESTORE_ARCHIVE': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to restore an encrypted archive');
        }
        await this.touchActivity();
        const ts = this.now();
        const backup = await decryptVaultArchive(
          request.payload.archiveJson,
          request.payload.exportPassword,
        );

        const existingSeedSet = new Set<string>();
        const existingPrimaryAddrSet = new Set<string>();
        for (const existing of this.unlockedPayload.scrupleWallets) {
          const seedHex = await this.ensureMasterSeedHex(existing);
          existingSeedSet.add(seedHex.toLowerCase());
          if (existing.primaryAddress) {
            existingPrimaryAddrSet.add(existing.primaryAddress.toLowerCase());
          }
        }

        const existingNostrPubs = new Set(
          this.unlockedPayload.nostrIdentities.map((n) => n.pubkey.toLowerCase()),
        );

        let importedScruple = 0;
        let skippedScruple = 0;
        for (const entry of backup.scrupleWallets) {
          const words = entry.recoveryWords.map((w) => w.trim().toLowerCase()).filter(Boolean);
          if (words.length !== 24 || !(await isValidBip39Mnemonic(words))) {
            skippedScruple += 1;
            continue;
          }
          const seedHex = (await mnemonicToMasterSeedHex(words)).toLowerCase();
          if (existingSeedSet.has(seedHex)) {
            skippedScruple += 1;
            continue;
          }
          const { record } = await this.createWalletRecord(
            entry.name || `Restored Wallet ${this.unlockedPayload.scrupleWallets.length + 1}`,
            this.metadata!.network,
            entry.createdAt ?? ts,
            words,
          );
          if (existingPrimaryAddrSet.has(record.primaryAddress.toLowerCase())) {
            skippedScruple += 1;
            continue;
          }
          existingSeedSet.add(seedHex);
          existingPrimaryAddrSet.add(record.primaryAddress.toLowerCase());
          this.unlockedPayload.scrupleWallets.push(record);
          importedScruple += 1;
        }

        let importedNostr = 0;
        let skippedNostr = 0;
        for (const entry of backup.nostrIdentities) {
          try {
            const decoded = decodeNostrSecret(entry.privkeyHex);
            const privkeyHex = decoded.privkeyHex.toLowerCase();
            const pubkey = decoded.pubkey.toLowerCase();
            if (existingNostrPubs.has(pubkey)) {
              skippedNostr += 1;
              continue;
            }
            const record: NostrIdentitySecretRecord = {
              id: generateNostrId(),
              name:
                entry.name?.trim() ||
                `Nostr Identity ${this.unlockedPayload.nostrIdentities.length + 1}`,
              pubkey,
              npub: decoded.npub,
              privkeyHex,
              relays: normalizeNostrRelays(entry.relays),
              createdAt: entry.createdAt ?? ts,
              backedUpAt: ts,
              order: this.unlockedPayload.nostrIdentities.length,
            };
            existingNostrPubs.add(pubkey);
            this.unlockedPayload.nostrIdentities.push(record);
            importedNostr += 1;
          } catch {
            skippedNostr += 1;
          }
        }

        if (importedScruple > 0 || importedNostr > 0) {
          this.metadata = await this.store.persistUnlockedPayload(
            this.unlockedPayload,
            this.sessionKey,
            ts,
          );
        }

        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        const result: VaultRestoreArchiveResult = {
          status,
          importedScruple,
          skippedScruple,
          importedNostr,
          skippedNostr,
        };
        return result as EngineResponseMap[R['type']];
      }

      case 'SCRUPLE_PAPER_BACKUP_PDF': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Vault must be unlocked to generate a Scruple paper backup');
        }
        await this.touchActivity();
        const ok = await this.store.verifyPassword(request.payload.password);
        if (!ok) {
          throw new KeystoreCryptoError(
            'INVALID_PASSWORD_OR_TAMPERED',
            'Incorrect vault password',
          );
        }
        const targetId = request.payload.walletId ?? this.metadata!.activeWalletId;
        const wallet =
          this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.scrupleWallets[0];
        if (!wallet) {
          throw new Error('No Scruple wallet available in vault');
        }
        const pdfBytes = buildScruplePaperBackupPdf({
          walletName: wallet.name,
          network: wallet.network,
          primaryAddress: wallet.primaryAddress,
          recoveryWords: wallet.recoveryWords,
          createdAt: this.now(),
        });
        const slug = slugFilenamePart(wallet.name, 'scruple-wallet');
        return {
          filename: `mill-scruple-backup-${slug}.pdf`,
          pdfBase64: bytesToBase64(pdfBytes),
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
        const defaultName = `Wallet ${this.unlockedPayload.scrupleWallets.length + 1}`;
        const { record, words } = await this.createWalletRecord(
          request.payload.walletName?.trim() || defaultName,
          network,
          ts,
          request.payload.recoveryWords,
          request.payload.needsBackup,
        );

        this.unlockedPayload.scrupleWallets.push(record);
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
          this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.scrupleWallets[0];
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
          this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.scrupleWallets[0];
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
          this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.scrupleWallets[0];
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

      case 'WALLET_EXPORT_HISTORY': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Vault must be unlocked to export transactions');
        }
        await this.touchActivity();
        const targetId = request.payload?.walletId ?? this.metadata!.activeWalletId;
        const wallet = this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId);
        if (!wallet) {
          throw new Error(`Wallet not found: ${targetId ?? '(none)'}`);
        }
        const profile = this.getActiveNodeProfile();
        const rpcConfig = this.buildRpcConfig(profile);
        let entries: ScrupleRpcHistoryEntry[] = [];
        let truncated = false;

        if (this.isElectrumProfile(profile)) {
          // Paginate Electrum per-address history in batches and merge across wallet addresses.
          const byTxid = new Map<string, ScrupleRpcHistoryEntry>();
          const hashes = wallet.addresses.map((a) => a.addressHashHex.toLowerCase());
          const tipHeight = this.nodeState?.blockHeight ?? null;
          const firstPages = await electrumGetAddressesHistory(rpcConfig, hashes, tipHeight, {
            offset: 0,
            limit: HISTORY_EXPORT_PAGE_SIZE,
          });
          for (const page of firstPages) {
            for (const h of page.entries) mergeHistoryEntry(byTxid, h);
            let offset = HISTORY_EXPORT_PAGE_SIZE;
            let hasMore = page.hasMore;
            while (hasMore && offset < HISTORY_EXPORT_MAX_ENTRIES) {
              const [nextPage] = await electrumGetAddressesHistory(
                rpcConfig,
                [page.addrHashHex],
                tipHeight,
                { offset, limit: HISTORY_EXPORT_PAGE_SIZE },
              );
              if (!nextPage || nextPage.entries.length === 0) break;
              for (const h of nextPage.entries) mergeHistoryEntry(byTxid, h);
              hasMore = nextPage.hasMore;
              offset += HISTORY_EXPORT_PAGE_SIZE;
            }
            if (hasMore) truncated = true;
          }
          entries = Array.from(byTxid.values());
        } else {
          const hashes = wallet.addresses.map((a) => a.addressHashHex.toLowerCase());
          for (let offset = 0; offset < HISTORY_EXPORT_MAX_ENTRIES; offset += HISTORY_EXPORT_PAGE_SIZE) {
            const page = await rpcGetAddressHistory(rpcConfig, hashes, {
              includeMempool: true,
              limit: HISTORY_EXPORT_PAGE_SIZE,
              offset,
            });
            entries.push(...page);
            if (page.length < HISTORY_EXPORT_PAGE_SIZE) break;
            if (offset + HISTORY_EXPORT_PAGE_SIZE >= HISTORY_EXPORT_MAX_ENTRIES) truncated = true;
          }
        }

        // Sort before truncating so the oldest entries are the ones dropped.
        entries = sortHistoryNewestFirst(entries);
        if (entries.length > HISTORY_EXPORT_MAX_ENTRIES) {
          entries = entries.slice(0, HISTORY_EXPORT_MAX_ENTRIES);
          truncated = true;
        }
        const res: WalletHistoryExport = {
          walletId: wallet.id,
          walletName: wallet.name,
          network: this.metadata!.network,
          exportedAt: this.now(),
          entries,
          truncated,
        };
        return res as EngineResponseMap[R['type']];
      }

      case 'WALLET_RENAME': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to rename a wallet');
        }
        await this.touchActivity();
        const ts = this.now();
        const wallet = this.unlockedPayload.scrupleWallets.find(
          (w) => w.id === request.payload.walletId,
        );
        if (!wallet) {
          throw new Error(`Wallet not found: ${request.payload.walletId}`);
        }
        const nextName = request.payload.name.trim();
        if (!nextName) {
          throw new Error('Wallet name cannot be empty');
        }
        if (nextName.length > WALLET_NAME_MAX_LENGTH) {
          throw new Error(`Wallet name must be ${WALLET_NAME_MAX_LENGTH} characters or fewer`);
        }
        wallet.name = nextName;
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'WALLET_REMOVE': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to remove a wallet');
        }
        if (request.payload.confirm !== 'DELETE') {
          throw new Error('Type DELETE to confirm removing this wallet');
        }
        await this.touchActivity();
        const walletId = request.payload.walletId;
        const wallets = this.unlockedPayload.scrupleWallets;
        if (!wallets.some((w) => w.id === walletId)) {
          throw new Error(`Wallet not found: ${walletId}`);
        }
        if (wallets.length <= 1) {
          throw new Error('You can’t remove your only wallet. Reset the vault instead.');
        }
        if (this.activeSyncPromises.has(walletId)) {
          throw new Error('This wallet is syncing. Try again in a moment.');
        }
        this.unlockedPayload.scrupleWallets = wallets.filter((w) => w.id !== walletId);
        // The store falls back to the first remaining wallet if this one was active.
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          this.now(),
        );
        this.walletSyncById.delete(walletId);
        for (const key of this.derivedAddressCache.keys()) {
          if (key.startsWith(`${walletId}|`)) this.derivedAddressCache.delete(key);
        }
        await this.scruplePermissions.purgeWallet(walletId);
        this.emit({ type: 'SCRUPLE_PERMISSIONS_CHANGED', walletId });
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
          isLegacy: res.isLegacy,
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
          } as unknown as EngineResponseMap[R['type']];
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
          this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.scrupleWallets[0];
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
        const background = Boolean(request.payload?.background) && !request.payload?.rescan;
        // Background polls must not keep the vault unlocked past its auto-lock timer.
        if (!background) await this.touchActivity();
        const status = await this.syncWalletInternal(
          request.payload?.walletId,
          Boolean(request.payload?.rescan),
          background,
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
          this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId) ??
          this.unlockedPayload.scrupleWallets[0];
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

        const activeProfile = this.getActiveNodeProfile();
        const rpcConfig = this.buildRpcConfig(activeProfile);
        const submitted = this.isElectrumProfile(activeProfile)
          ? await electrumBroadcastTx(
              rpcConfig,
              built.rawTxHex,
              Boolean(request.payload.fastFluff),
            )
          : await rpcSubmitTx(
              rpcConfig,
              built.rawTxHex,
              Boolean(request.payload.fastFluff),
            );

        // The transaction has been accepted by the node. Everything below is bookkeeping and must
        // never turn a successful broadcast into a reported failure (which a caller could retry).
        const hasChange = BigInt(built.changeGrains) > 0n;
        try {
          await this.setPendingSends([
            ...(await this.getPendingSends()),
            {
              walletId: wallet.id,
              network,
              txid: (submitted.txid || built.txid).toLowerCase(),
              changeGrains: built.changeGrains,
              spentOutpoints: chosen.map((u) => u.outpointKey),
              createdAt: ts,
            },
          ]);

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
        } catch {
          // Best effort: a later wallet sync re-discovers the change output from the node.
        }

        // Refresh UTXOs and activity immediately after broadcast (also best effort).
        let updatedStatus: EngineStatusSnapshot;
        try {
          updatedStatus = await this.syncWalletInternal(wallet.id, false);
        } catch {
          updatedStatus = this.getStatusSnapshot();
        }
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

      case 'NOSTR_CREATE': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to create a Nostr identity');
        }
        await this.touchActivity();
        const ts = this.now();
        const kp = generateNostrKeypair();
        const defaultName = pickGrainName(this.unlockedPayload.nostrIdentities.map((n) => n.name));
        const record: NostrIdentitySecretRecord = {
          id: generateNostrId(),
          name: request.payload?.name?.trim() || defaultName,
          pubkey: kp.pubkey,
          npub: kp.npub,
          privkeyHex: kp.privkeyHex,
          relays: starterRelayMapFor(kp.pubkey),
          createdAt: ts,
          backedUpAt: null,
          order: this.unlockedPayload.nostrIdentities.length,
        };
        this.unlockedPayload.nostrIdentities.push(record);
        const persistedMeta = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        this.metadata = await this.store.savePublicMetadata({
          ...persistedMeta,
          activeNostrId: record.id,
        });
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return {
          status,
          identity: toNostrIdentitySummary(record),
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PREVIEW_KEY': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Vault must be unlocked to preview a Nostr key');
        }
        await this.touchActivity();
        const rawSecret = request.payload.secret.trim();
        let privkeyHex: string;
        if (rawSecret.toLowerCase().startsWith('ncryptsec1')) {
          if (!request.payload.nip49Password) {
            throw new Error('Passphrase is required to decrypt a NIP-49 ncryptsec1 key');
          }
          const decrypted = await nip49DecryptOffThread(rawSecret, request.payload.nip49Password);
          privkeyHex = decrypted.privkeyHex;
        } else {
          privkeyHex = decodeNostrSecret(rawSecret).privkeyHex;
        }
        const pubkey = getPublicKeyHex(privkeyHex).toLowerCase();
        const npub = encodeNpub(pubkey);
        const alreadyImported = this.unlockedPayload.nostrIdentities.some(
          (n) => n.pubkey.toLowerCase() === pubkey,
        );

        let profile: NostrProfileMetadata | null = null;
        let relays: NostrRelayMap | null = null;
        let respondedRelays: string[] = [];
        try {
          const discovered = await this.nostrRelayClient.fetchProfileAndRelays(pubkey);
          respondedRelays = discovered.respondedRelays;
          if (discovered.profile) {
            profile = normalizeNostrProfile(discovered.profile) ?? null;
          }
          if (discovered.relays && Object.keys(discovered.relays).length > 0) {
            relays = normalizeNostrRelays(discovered.relays);
          }
        } catch {
          // Relay lookup is best-effort; still return derived npub so the user can import offline.
        }

        return {
          pubkey,
          npub,
          alreadyImported,
          profile,
          relays,
          respondedRelays,
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_IMPORT': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to import a Nostr identity');
        }
        await this.touchActivity();
        const ts = this.now();
        const rawSecret = request.payload.secret.trim();
        let privkeyHex: string;
        if (rawSecret.toLowerCase().startsWith('ncryptsec1')) {
          if (!request.payload.nip49Password) {
            throw new Error('Passphrase is required to decrypt a NIP-49 ncryptsec1 key');
          }
          const decrypted = await nip49DecryptOffThread(rawSecret, request.payload.nip49Password);
          privkeyHex = decrypted.privkeyHex;
        } else {
          privkeyHex = decodeNostrSecret(rawSecret).privkeyHex;
        }
        const pubkey = getPublicKeyHex(privkeyHex).toLowerCase();
        if (this.unlockedPayload.nostrIdentities.some((n) => n.pubkey.toLowerCase() === pubkey)) {
          throw new Error('This Nostr identity is already in your vault');
        }

        let fetchedProfile = request.payload.prefetchedProfile
          ? normalizeNostrProfile(request.payload.prefetchedProfile)
          : undefined;
        let fetchedRelays =
          request.payload.prefetchedRelays && Object.keys(request.payload.prefetchedRelays).length > 0
            ? normalizeNostrRelays(request.payload.prefetchedRelays)
            : null;
        if (!request.payload.skipProfileFetch && !fetchedProfile && !fetchedRelays) {
          try {
            const discovered = await this.nostrRelayClient.fetchProfileAndRelays(pubkey);
            if (discovered.profile) {
              fetchedProfile = normalizeNostrProfile(discovered.profile);
            }
            if (discovered.relays && Object.keys(discovered.relays).length > 0) {
              fetchedRelays = normalizeNostrRelays(discovered.relays);
            }
          } catch {
            // Relay discovery is best-effort; offline key import must always succeed.
          }
        }

        const defaultName = pickGrainName(this.unlockedPayload.nostrIdentities.map((n) => n.name));
        const discoveredName = fetchedProfile?.displayName || fetchedProfile?.name;
        const resolvedName = request.payload.name?.trim() || discoveredName || defaultName;

        const record: NostrIdentitySecretRecord = {
          id: generateNostrId(),
          name: resolvedName,
          pubkey,
          npub: encodeNpub(pubkey),
          privkeyHex: privkeyHex.toLowerCase(),
          relays: fetchedRelays ?? starterRelayMapFor(pubkey),
          createdAt: ts,
          backedUpAt: ts,
          order: this.unlockedPayload.nostrIdentities.length,
          ...(fetchedProfile ? { profile: fetchedProfile } : {}),
        };
        this.unlockedPayload.nostrIdentities.push(record);
        const persistedMeta = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        this.metadata = await this.store.savePublicMetadata({
          ...persistedMeta,
          activeNostrId: record.id,
        });
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return {
          status,
          identity: toNostrIdentitySummary(record),
          profileFound: Boolean(fetchedProfile),
          relaysFound: Boolean(fetchedRelays),
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_SELECT': {
        await this.touchActivity();
        const exists = this.metadata!.nostrIdentities.some(
          (n) => n.id === request.payload.identityId,
        );
        if (!exists) {
          throw new Error(`Nostr identity not found: ${request.payload.identityId}`);
        }
        this.metadata = await this.store.savePublicMetadata({
          ...this.metadata!,
          activeNostrId: request.payload.identityId,
        });
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'NOSTR_RENAME': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to rename a Nostr identity');
        }
        await this.touchActivity();
        const ts = this.now();
        const identity = this.resolveNostrIdentity(request.payload.identityId);
        if (!identity) {
          throw new Error(`Nostr identity not found: ${request.payload.identityId}`);
        }
        const nextName = request.payload.name.trim();
        if (!nextName) {
          throw new Error('Identity name cannot be empty');
        }
        identity.name = nextName;
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'NOSTR_REORDER': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to reorder Nostr identities');
        }
        await this.touchActivity();
        const ts = this.now();
        const byId = new Map(this.unlockedPayload.nostrIdentities.map((n) => [n.id, n]));
        const reordered: NostrIdentitySecretRecord[] = [];
        for (const id of request.payload.orderedIds) {
          const item = byId.get(id);
          if (item) {
            reordered.push(item);
            byId.delete(id);
          }
        }
        for (const remaining of byId.values()) {
          reordered.push(remaining);
        }
        reordered.forEach((item, idx) => {
          item.order = idx;
        });
        this.unlockedPayload.nostrIdentities = reordered;
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'NOSTR_UPDATE_RELAYS': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to update relays');
        }
        await this.touchActivity();
        const ts = this.now();
        const identity = this.resolveNostrIdentity(request.payload.identityId);
        if (!identity) {
          throw new Error(`Nostr identity not found: ${request.payload.identityId}`);
        }
        identity.relays = normalizeNostrRelays(request.payload.relays);
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'NOSTR_FETCH_PROFILE': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to refresh a Nostr profile');
        }
        await this.touchActivity();
        const ts = this.now();
        const identity = this.resolveNostrIdentity(request.payload?.identityId);
        if (!identity) {
          throw new Error('No Nostr identity available');
        }

        const fetched = await this.nostrRelayClient.fetchProfileAndRelays(
          identity.pubkey,
          Object.keys(identity.relays),
        );

        let changed = false;
        const foundProfile = Boolean(fetched.profile);
        if (fetched.profile) {
          const normalized = normalizeNostrProfile(fetched.profile);
          if (normalized) {
            identity.profile = normalized;
            changed = true;
            const autoName = request.payload?.autoName !== false;
            const discoveredLabel = normalized.displayName || normalized.name;
            if (
              autoName &&
              discoveredLabel &&
              /^(Nostr )?Identity \d+$/i.test(identity.name.trim())
            ) {
              identity.name = discoveredLabel;
            }
          }
        }

        const foundRelays = Boolean(fetched.relays && Object.keys(fetched.relays).length > 0);
        if (request.payload?.applyRelays && fetched.relays && Object.keys(fetched.relays).length > 0) {
          identity.relays = normalizeNostrRelays(fetched.relays);
          changed = true;
        }

        if (changed) {
          this.metadata = await this.store.persistUnlockedPayload(
            this.unlockedPayload,
            this.sessionKey,
            ts,
          );
        }

        const status = this.getStatusSnapshot();
        if (changed) {
          this.emit({ type: 'STATE_CHANGED', snapshot: status });
        }
        return {
          status,
          foundProfile,
          foundRelays,
          respondedRelays: fetched.respondedRelays,
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_LOOKUP_PROFILES': {
        const pubkeys = Array.isArray(request.payload.pubkeys) ? request.payload.pubkeys : [];
        const relayHints = Array.isArray(request.payload.relayHints)
          ? request.payload.relayHints
          : [];
        const profiles = this.nostrRelayClient.fetchProfilesByPubkeys
          ? await this.nostrRelayClient.fetchProfilesByPubkeys(pubkeys, relayHints)
          : {};
        return { profiles } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_UPDATE_PROFILE': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to update a Nostr profile');
        }
        await this.touchActivity();
        const ts = this.now();
        const identity = this.resolveNostrIdentity(request.payload.identityId);
        if (!identity) {
          throw new Error('No Nostr identity available');
        }

        const normalized = normalizeNostrProfile({
          ...request.payload.profile,
          updatedAt: ts,
        });
        identity.profile = normalized;
        if (request.payload.syncLabel !== false) {
          const label = normalized?.displayName || normalized?.name;
          if (label) {
            identity.name = label;
          }
        }

        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });

        if (request.payload.publish === false) {
          return {
            status,
            eventId: null,
            okRelays: [],
            failedRelays: [],
          } as unknown as EngineResponseMap[R['type']];
        }

        const signed = signNostrEvent(
          {
            created_at: Math.floor(ts / 1000),
            kind: 0,
            tags: [],
            content: serializeKind0Content(normalized ?? {}),
          },
          identity.privkeyHex,
        );
        const writeRelays = Object.entries(identity.relays)
          .filter(([, policy]) => policy.write)
          .map(([url]) => url);
        const targetRelays = Array.from(new Set([...writeRelays, ...INDEXER_RELAYS]));
        const pubRes = await this.nostrRelayClient.publishEvent(signed, targetRelays);

        return {
          status,
          eventId: signed.id,
          okRelays: pubRes.okRelays,
          failedRelays: pubRes.failedRelays,
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PUBLISH_RELAYS': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to publish a relay list');
        }
        await this.touchActivity();
        const ts = this.now();
        const identity = this.resolveNostrIdentity(request.payload?.identityId);
        if (!identity) {
          throw new Error('No Nostr identity available');
        }
        if (request.payload?.relays) {
          identity.relays = normalizeNostrRelays(request.payload.relays);
          this.metadata = await this.store.persistUnlockedPayload(
            this.unlockedPayload,
            this.sessionKey,
            ts,
          );
          this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
        }

        const tags = buildKind10002Tags(identity.relays);
        const signed = signNostrEvent(
          {
            created_at: Math.floor(ts / 1000),
            kind: 10002,
            tags,
            content: '',
          },
          identity.privkeyHex,
        );
        const targetRelays = Array.from(
          new Set([...Object.keys(identity.relays), ...NIP65_INDEXER_RELAYS]),
        );
        const pubRes = await this.nostrRelayClient.publishEvent(signed, targetRelays);
        const status = this.getStatusSnapshot();
        return {
          status,
          eventId: signed.id,
          okRelays: pubRes.okRelays,
          failedRelays: pubRes.failedRelays,
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_BLOSSOM_UPLOAD': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Vault must be unlocked to sign a Blossom upload');
        }
        if (request.payload.approved !== true) {
          throw new Error('Explicit user approval is required before uploading to Blossom');
        }
        await this.touchActivity();
        const ts = this.now();
        const identity = this.resolveNostrIdentity(request.payload.identityId);
        if (!identity) {
          throw new Error('No Nostr identity available');
        }
        const bytes = decodeBase64Bytes(request.payload.fileBase64);
        const uploaded = await uploadImageToBlossom({
          bytes,
          mimeType: request.payload.mimeType,
          privkeyHex: identity.privkeyHex,
          purpose: request.payload.purpose,
          nowSec: Math.floor(ts / 1000),
          fetchImpl: this.fetchImpl,
        });
        return uploaded as EngineResponseMap[R['type']];
      }

      case 'NOSTR_DELETE': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to delete a Nostr identity');
        }
        await this.touchActivity();
        const ts = this.now();
        const idx = this.unlockedPayload.nostrIdentities.findIndex(
          (n) => n.id === request.payload.identityId,
        );
        if (idx === -1) {
          throw new Error(`Nostr identity not found: ${request.payload.identityId}`);
        }
        const [removed] = this.unlockedPayload.nostrIdentities.splice(idx, 1);
        this.unlockedPayload.nostrIdentities.forEach((item, orderIdx) => {
          item.order = orderIdx;
        });
        if (removed) {
          await this.nostrPermissions.purgeIdentity(removed.pubkey);
          clearNostrCryptoCaches();
        }
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'NOSTR_EXPORT_NSEC': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Vault must be unlocked to export nsec');
        }
        await this.touchActivity();
        const ok = await this.store.verifyPassword(request.payload.password);
        if (!ok) {
          throw new KeystoreCryptoError(
            'INVALID_PASSWORD_OR_TAMPERED',
            'Incorrect vault password',
          );
        }
        const identity = this.resolveNostrIdentity(request.payload.identityId);
        if (!identity) {
          throw new Error('No Nostr identity available');
        }
        return {
          identityId: identity.id,
          npub: identity.npub,
          nsec: encodeNsec(identity.privkeyHex),
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_EXPORT_NIP49': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to export a NIP-49 backup');
        }
        await this.touchActivity();
        const ts = this.now();
        const identity = this.resolveNostrIdentity(request.payload.identityId);
        if (!identity) {
          throw new Error('No Nostr identity available');
        }
        if (!request.payload.nip49Password || request.payload.nip49Password.length < 8) {
          throw new Error('NIP-49 passphrase must be at least 8 characters');
        }
        const ncryptsec = await nip49EncryptOffThread(
          identity.privkeyHex,
          request.payload.nip49Password,
          { logN: this.nip49LogN },
        );
        identity.backedUpAt = ts;
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
        return {
          identityId: identity.id,
          npub: identity.npub,
          ncryptsec,
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PAPER_BACKUP_PDF': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload || !this.sessionKey) {
          throw new Error('Vault must be unlocked to generate a Nostr paper backup');
        }
        await this.touchActivity();
        const ts = this.now();
        const identity = this.resolveNostrIdentity(request.payload.identityId);
        if (!identity) {
          throw new Error('No Nostr identity available');
        }

        let secret: string;
        if (request.payload.mode === 'nsec') {
          if (!request.payload.vaultPassword) {
            throw new Error('Vault password is required to print a plaintext nsec backup');
          }
          const ok = await this.store.verifyPassword(request.payload.vaultPassword);
          if (!ok) {
            throw new KeystoreCryptoError(
              'INVALID_PASSWORD_OR_TAMPERED',
              'Incorrect vault password',
            );
          }
          secret = encodeNsec(identity.privkeyHex);
        } else {
          if (!request.payload.nip49Password || request.payload.nip49Password.length < 8) {
            throw new Error('NIP-49 passphrase must be at least 8 characters');
          }
          secret = await nip49EncryptOffThread(
            identity.privkeyHex,
            request.payload.nip49Password,
            { logN: this.nip49LogN },
          );
        }

        const pdfBytes = buildNostrPaperBackupPdf({
          identityName: identity.name,
          npub: identity.npub,
          secret,
          secretKind: request.payload.mode,
          createdAt: ts,
        });
        identity.backedUpAt = ts;
        this.metadata = await this.store.persistUnlockedPayload(
          this.unlockedPayload,
          this.sessionKey,
          ts,
        );
        this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });

        const slug = slugFilenamePart(identity.name, 'nostr-identity');
        const suffix = request.payload.mode === 'ncryptsec' ? 'nip49' : 'nsec';
        return {
          filename: `mill-nostr-${suffix}-${slug}.pdf`,
          pdfBase64: bytesToBase64(pdfBytes),
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PERMISSIONS_GET': {
        const snap = this.getStatusSnapshot();
        const pubkey = request.payload?.pubkey ?? snap.activeNostrIdentity?.pubkey;
        if (!pubkey) {
          return { pubkey: '', hosts: [] } as unknown as EngineResponseMap[R['type']];
        }
        const perms = await this.nostrPermissions.getSnapshotForIdentity(pubkey, this.now());
        return perms as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PERMISSION_SET_TRUST': {
        await this.touchActivity();
        await this.nostrPermissions.setHostTrustLevel(
          request.payload.pubkey,
          request.payload.host,
          request.payload.level,
          this.now(),
        );
        const perms = await this.nostrPermissions.getSnapshotForIdentity(
          request.payload.pubkey,
          this.now(),
        );
        this.emit({
          type: 'NOSTR_PERMISSIONS_CHANGED',
          pubkey: request.payload.pubkey,
          host: normalizeOriginHost(request.payload.host),
        });
        return perms as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PERMISSION_REVOKE_KIND': {
        await this.touchActivity();
        await this.nostrPermissions.revokeStandingKind(
          request.payload.pubkey,
          request.payload.host,
          request.payload.kind,
          this.now(),
        );
        const perms = await this.nostrPermissions.getSnapshotForIdentity(
          request.payload.pubkey,
          this.now(),
        );
        this.emit({
          type: 'NOSTR_PERMISSIONS_CHANGED',
          pubkey: request.payload.pubkey,
          host: normalizeOriginHost(request.payload.host),
        });
        return perms as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PERMISSION_REMOVE_HOST': {
        await this.touchActivity();
        await this.nostrPermissions.removeHostPermission(
          request.payload.pubkey,
          request.payload.host,
        );
        const perms = await this.nostrPermissions.getSnapshotForIdentity(
          request.payload.pubkey,
          this.now(),
        );
        this.emit({
          type: 'NOSTR_PERMISSIONS_CHANGED',
          pubkey: request.payload.pubkey,
          host: normalizeOriginHost(request.payload.host),
        });
        return perms as EngineResponseMap[R['type']];
      }

      case 'NOSTR_RELAX_START': {
        await this.touchActivity();
        await this.nostrPermissions.startRelaxWindow(
          request.payload.pubkey,
          request.payload.host,
          request.payload.durationMinutes,
          this.now(),
        );
        const perms = await this.nostrPermissions.getSnapshotForIdentity(
          request.payload.pubkey,
          this.now(),
        );
        this.emit({
          type: 'NOSTR_PERMISSIONS_CHANGED',
          pubkey: request.payload.pubkey,
          host: normalizeOriginHost(request.payload.host),
        });
        return perms as EngineResponseMap[R['type']];
      }

      case 'NOSTR_RELAX_CLEAR': {
        await this.touchActivity();
        await this.nostrPermissions.clearRelaxWindow(request.payload.pubkey, request.payload.host);
        const perms = await this.nostrPermissions.getSnapshotForIdentity(
          request.payload.pubkey,
          this.now(),
        );
        this.emit({
          type: 'NOSTR_PERMISSIONS_CHANGED',
          pubkey: request.payload.pubkey,
          host: normalizeOriginHost(request.payload.host),
        });
        return perms as EngineResponseMap[R['type']];
      }

      case 'NOSTR_RELAX_PRUNE': {
        const activeCount = await this.nostrPermissions.pruneExpiredRelaxWindows(
          request.payload?.now ?? this.now(),
        );
        return { activeCount } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PERMISSIONS_GET_ALL': {
        const apps = await this.nostrPermissions.getAllHostPermissions(this.now());
        return { apps } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_SITE_IDENTITY_SET': {
        await this.touchActivity();
        const host = normalizeOriginHost(request.payload.host);
        await this.nostrPermissions.setSiteIdentity(host, request.payload.pubkey);
        const apps = await this.nostrPermissions.getAllHostPermissions(this.now());
        this.emit({
          type: 'NOSTR_PERMISSIONS_CHANGED',
          pubkey: request.payload.pubkey,
          host,
        });
        return { apps } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_HISTORY_GET': {
        const entries = await this.nostrPermissions.getSigningHistory(request.payload);
        return { entries } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_HISTORY_CLEAR': {
        await this.touchActivity();
        await this.nostrPermissions.clearSigningHistory(request.payload);
        const entries = await this.nostrPermissions.getSigningHistory(request.payload);
        this.emit({
          type: 'NOSTR_HISTORY_CHANGED',
          pubkey: request.payload?.pubkey,
          host: request.payload?.host ? normalizeOriginHost(request.payload.host) : undefined,
        });
        return { entries } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_HISTORY_RECORD': {
        const entry = await this.nostrPermissions.recordSigningHistory({
          host: request.payload.host,
          pubkey: request.payload.pubkey,
          method: request.payload.method,
          outcome: request.payload.outcome,
          eventKind: request.payload.eventKind,
          eventId: request.payload.eventId,
          peerPubkey: request.payload.peerPubkey,
          summary: request.payload.summary,
          reason: request.payload.reason,
          timestamp: request.payload.timestamp ?? this.now(),
        });
        this.emit({
          type: 'NOSTR_HISTORY_CHANGED',
          pubkey: entry.pubkey ?? undefined,
          host: entry.host,
        });
        return entry as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PROVIDER_EVALUATE': {
        const ts = this.now();
        await this.checkAutoLock(ts);
        const host = normalizeOriginHost(request.payload.origin);
        const status = this.getStatusSnapshot();
        const availableIdentities = status.nostrIdentities;
        const activeIdentity = status.activeNostrIdentity;
        const activeIdentityPubkey = activeIdentity?.pubkey ?? null;

        if (availableIdentities.length === 0 || !activeIdentity) {
          const result: NostrProviderEvaluateResult = {
            decision: {
              outcome: 'deny',
              code: 'no_identity',
              reason: 'No Nostr identity configured in Mill',
              classification: null,
            },
            host,
            identity: null,
            identitySource: 'active_default',
            identityLocked: false,
            isMultiAccountHost: false,
            activeIdentityPubkey: null,
            availableIdentities: [],
            hostTrustByPubkey: {},
            summary: null,
            vaultState: status.vaultState,
          };
          return result as EngineResponseMap[R['type']];
        }

        const [allPerms, siteBoundPubkey] = await Promise.all([
          this.nostrPermissions.loadAll(),
          this.nostrPermissions.getSiteIdentity(host),
        ]);

        const hostTrustByPubkey: Record<string, NostrTrustLevel> = {};
        let hostRecordCount = 0;
        for (const hostMap of Object.values(allPerms)) {
          if (hostMap[host]) hostRecordCount += 1;
        }
        const isMultiAccountHost = hostRecordCount > 1;
        for (const idItem of availableIdentities) {
          const normPub = idItem.pubkey.toLowerCase();
          hostTrustByPubkey[normPub] = allPerms[normPub]?.[host]?.level ?? 'ask';
        }

        const summary =
          request.payload.method === 'signEvent' && request.payload.event
            ? summarizeNostrEvent(request.payload.event)
            : null;

        // Resolve target identity:
        // 1. Explicit `event.pubkey` on `signEvent` -> match against known vault identities (locked)
        // 2. User-selected override `payload.pubkey` from the approval dialog
        // 3. Remembered per-site identity binding for `host`
        // 4. Global active Nostr identity
        const rawExplicitAuthor =
          request.payload.method === 'signEvent' &&
          typeof request.payload.event?.pubkey === 'string' &&
          request.payload.event.pubkey.trim().length > 0
            ? request.payload.event.pubkey.trim().toLowerCase()
            : null;

        let targetIdentity = activeIdentity;
        let identitySource: NostrIdentityResolutionSource = 'active_default';
        let identityLocked = false;

        if (rawExplicitAuthor) {
          identityLocked = true;
          identitySource = 'explicit_author';
          const matchedAuthor = availableIdentities.find(
            (n) => n.pubkey.toLowerCase() === rawExplicitAuthor,
          );
          if (!matchedAuthor) {
            return {
              decision: {
                outcome: 'deny',
                code: 'author_mismatch',
                reason: 'Event author pubkey does not match any Nostr identity in Mill',
                classification:
                  request.payload.event && typeof request.payload.event.kind === 'number'
                    ? classifyEventKind(request.payload.event.kind)
                    : null,
              },
              host,
              identity: activeIdentity,
              identitySource,
              identityLocked,
              isMultiAccountHost,
              activeIdentityPubkey,
              availableIdentities,
              hostTrustByPubkey,
              summary,
              vaultState: status.vaultState,
            } as unknown as EngineResponseMap[R['type']];
          }
          targetIdentity = matchedAuthor;
        } else if (request.payload.pubkey) {
          const requestedPub = request.payload.pubkey.trim().toLowerCase();
          const matchedSelected = availableIdentities.find(
            (n) => n.pubkey.toLowerCase() === requestedPub,
          );
          if (matchedSelected) {
            targetIdentity = matchedSelected;
            identitySource = 'user_selected';
          }
        } else if (siteBoundPubkey) {
          const matchedBound = availableIdentities.find(
            (n) => n.pubkey.toLowerCase() === siteBoundPubkey.toLowerCase(),
          );
          if (matchedBound) {
            targetIdentity = matchedBound;
            identitySource = 'site_binding';
          }
        }

        const targetPubLower = targetIdentity.pubkey.toLowerCase();
        const permission = allPerms[targetPubLower]?.[host] ?? null;
        const activeRelaxWindow = await this.nostrPermissions.getActiveRelaxWindow(
          targetPubLower,
          host,
          ts,
        );

        const decision = evaluateNostrPolicy({
          method: request.payload.method,
          host,
          targetPubkey: targetPubLower,
          knownPubkeys: availableIdentities.map((n) => n.pubkey),
          permission,
          isMultiAccountHost,
          activeRelaxWindow,
          event: request.payload.event,
          peerPubkey: request.payload.peerPubkey,
          text: request.payload.text,
          nowMs: ts,
        });

        return {
          decision,
          host,
          identity: targetIdentity,
          identitySource,
          identityLocked,
          isMultiAccountHost,
          activeIdentityPubkey,
          availableIdentities,
          hostTrustByPubkey,
          summary,
          vaultState: status.vaultState,
        } as EngineResponseMap[R['type']];
      }

      case 'NOSTR_PROVIDER_EXECUTE': {
        const ts = this.now();
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Mill vault is locked. Unlock Mill to approve this Nostr request.');
        }
        await this.touchActivity();
        const host = normalizeOriginHost(request.payload.origin);
        const identity = this.resolveNostrIdentity(request.payload.pubkey);
        if (!identity) {
          throw new Error('No active Nostr identity in Mill');
        }

        let permissionsChanged = false;

        // Apply any grant selected by the user during approval.
        if (request.payload.grant) {
          if (request.payload.grant.trustLevel) {
            await this.nostrPermissions.setHostTrustLevel(
              identity.pubkey,
              host,
              request.payload.grant.trustLevel,
              ts,
            );
            permissionsChanged = true;
          }
          if (typeof request.payload.grant.standingKind === 'number') {
            await this.nostrPermissions.grantStandingKind(
              identity.pubkey,
              host,
              request.payload.grant.standingKind,
              ts,
            );
            permissionsChanged = true;
          }
          if (
            typeof request.payload.grant.relaxMinutes === 'number' &&
            request.payload.grant.relaxMinutes > 0
          ) {
            await this.nostrPermissions.startRelaxWindow(
              identity.pubkey,
              host,
              request.payload.grant.relaxMinutes,
              ts,
            );
            permissionsChanged = true;
          }
        }

        // Remember per-site identity binding on interactive approvals or initial auto-allow.
        const existingSiteIdentity = await this.nostrPermissions.getSiteIdentity(host);
        if (
          (request.payload.rememberSiteIdentity || !existingSiteIdentity) &&
          existingSiteIdentity !== identity.pubkey.toLowerCase()
        ) {
          await this.nostrPermissions.setSiteIdentity(host, identity.pubkey);
          permissionsChanged = true;
        }

        if (permissionsChanged) {
          this.emit({
            type: 'NOSTR_PERMISSIONS_CHANGED',
            pubkey: identity.pubkey,
            host,
          });
        }

        let result: unknown;
        let eventKind: number | undefined;
        let eventId: string | undefined;
        let summary: string | undefined;

        switch (request.payload.method) {
          case 'getPublicKey':
            result = identity.pubkey;
            summary = 'Shared public identity (npub)';
            break;
          case 'getRelays':
            result = structuredClone(identity.relays);
            summary = 'Shared relay preferences';
            break;
          case 'signEvent': {
            const event = request.payload.event;
            if (!event || typeof event.kind !== 'number' || typeof event.content !== 'string') {
              throw new Error('Invalid Nostr event payload');
            }
            if (event.pubkey && event.pubkey.toLowerCase() !== identity.pubkey.toLowerCase()) {
              throw new Error('Event pubkey does not match the selected Nostr identity');
            }
            const signed = signNostrEvent(event, identity.privkeyHex);
            result = signed;
            eventKind = signed.kind;
            eventId = signed.id;
            // Redact DM / gift-wrap content in persistent local history for privacy.
            summary =
              signed.kind === 4 || signed.kind === 14 || signed.kind === 1059
                ? classifyEventKind(signed.kind).label
                : summarizeNostrEvent(event);
            break;
          }
          case 'nip44.encrypt': {
            if (!request.payload.peerPubkey || typeof request.payload.text !== 'string') {
              throw new Error('Missing peer pubkey or plaintext for nip44.encrypt');
            }
            result = nip44Encrypt(
              request.payload.text,
              identity.privkeyHex,
              request.payload.peerPubkey,
            );
            summary = 'Encrypted NIP-44 message';
            break;
          }
          case 'nip44.decrypt': {
            if (!request.payload.peerPubkey || typeof request.payload.text !== 'string') {
              throw new Error('Missing peer pubkey or ciphertext for nip44.decrypt');
            }
            const plaintext = nip44Decrypt(
              request.payload.text,
              identity.privkeyHex,
              request.payload.peerPubkey,
            );
            if (request.payload.auditOutcome === 'auto_allowed') {
              const securityAlerts = inspectDecryptedPlaintext(plaintext);
              if (securityAlerts.length > 0) {
                return {
                  result: undefined,
                  blockedByGuard: true,
                  securityAlerts,
                } as unknown as EngineResponseMap[R['type']];
              }
            }
            result = plaintext;
            summary = 'Decrypted NIP-44 message';
            break;
          }
          case 'nip04.encrypt': {
            if (!request.payload.peerPubkey || typeof request.payload.text !== 'string') {
              throw new Error('Missing peer pubkey or plaintext for nip04.encrypt');
            }
            result = nip04Encrypt(
              request.payload.text,
              identity.privkeyHex,
              request.payload.peerPubkey,
            );
            summary = 'Encrypted NIP-04 message';
            break;
          }
          case 'nip04.decrypt': {
            if (!request.payload.peerPubkey || typeof request.payload.text !== 'string') {
              throw new Error('Missing peer pubkey or ciphertext for nip04.decrypt');
            }
            const plaintext = nip04Decrypt(
              request.payload.text,
              identity.privkeyHex,
              request.payload.peerPubkey,
            );
            if (request.payload.auditOutcome === 'auto_allowed') {
              const securityAlerts = inspectDecryptedPlaintext(plaintext);
              if (securityAlerts.length > 0) {
                return {
                  result: undefined,
                  blockedByGuard: true,
                  securityAlerts,
                } as unknown as EngineResponseMap[R['type']];
              }
            }
            result = plaintext;
            summary = 'Decrypted NIP-04 message';
            break;
          }
          default:
            throw new Error(`Unsupported Nostr provider method`);
        }

        await this.nostrPermissions.recordSigningHistory({
          timestamp: ts,
          host,
          pubkey: identity.pubkey,
          method: request.payload.method,
          outcome: request.payload.auditOutcome ?? 'approved',
          eventKind,
          eventId,
          peerPubkey: request.payload.peerPubkey,
          summary,
          reason: request.payload.auditReason,
        });
        this.emit({
          type: 'NOSTR_HISTORY_CHANGED',
          pubkey: identity.pubkey,
          host,
        });

        return { result } as EngineResponseMap[R['type']];
      }

      case 'SCRUPLE_PERMISSIONS_GET_ALL': {
        const apps = await this.scruplePermissions.listAuthorizedApps();
        return { apps } as EngineResponseMap[R['type']];
      }

      case 'SCRUPLE_PERMISSION_SET_TRUST': {
        const ts = this.now();
        const host = normalizeScrupleOrigin(request.payload.host);
        const prev = await this.scruplePermissions.getHostPermission(
          request.payload.walletId,
          host,
        );
        await this.scruplePermissions.setHostLevel(
          request.payload.walletId,
          host,
          request.payload.level,
          ts,
        );
        const disconnectedOrigins =
          prev?.level === 'connected' && request.payload.level !== 'connected' ? [host] : undefined;
        this.emit({
          type: 'SCRUPLE_PERMISSIONS_CHANGED',
          walletId: request.payload.walletId,
          host,
          disconnectedOrigins,
        });
        const apps = await this.scruplePermissions.listAuthorizedApps();
        return { apps } as EngineResponseMap[R['type']];
      }

      case 'SCRUPLE_PERMISSION_REMOVE_HOST': {
        const host = normalizeScrupleOrigin(request.payload.host);
        const prev = await this.scruplePermissions.getHostPermission(
          request.payload.walletId,
          host,
        );
        await this.scruplePermissions.removeHostPermission(request.payload.walletId, host);
        const disconnectedOrigins = prev?.level === 'connected' ? [host] : undefined;
        this.emit({
          type: 'SCRUPLE_PERMISSIONS_CHANGED',
          walletId: request.payload.walletId,
          host,
          disconnectedOrigins,
        });
        const apps = await this.scruplePermissions.listAuthorizedApps();
        return { apps } as EngineResponseMap[R['type']];
      }

      case 'SCRUPLE_PERMISSIONS_DISCONNECT_ALL': {
        const disconnectedOrigins = await this.scruplePermissions.disconnectAllConnected();
        this.emit({
          type: 'SCRUPLE_PERMISSIONS_CHANGED',
          disconnectedOrigins,
        });
        const apps = await this.scruplePermissions.listAuthorizedApps();
        return { apps } as EngineResponseMap[R['type']];
      }

      case 'SCRUPLE_SITE_WALLET_SET': {
        const host = normalizeScrupleOrigin(request.payload.host);
        await this.scruplePermissions.setSiteWallet(host, request.payload.walletId);
        this.emit({
          type: 'SCRUPLE_PERMISSIONS_CHANGED',
          walletId: request.payload.walletId,
          host,
        });
        const apps = await this.scruplePermissions.listAuthorizedApps();
        return { apps } as EngineResponseMap[R['type']];
      }

      case 'SCRUPLE_PROVIDER_EVALUATE': {
        const ts = this.now();
        await this.checkAutoLock(ts);
        const host = normalizeScrupleOrigin(request.payload.origin);
        const status = this.getStatusSnapshot();
        const availableWallets = status.wallets;
        const activeWallet = status.activeWallet;
        const activeWalletId = activeWallet?.id ?? null;

        if (!host) {
          return {
            decision: 'deny',
            denyCode: 'invalid_origin',
            denyReason: 'Invalid or unsupported site origin.',
            host: '',
            wallet: activeWallet,
            walletSource: 'active_default',
            activeWalletId,
            availableWallets,
            hostTrustByWalletId: {},
            vaultState: status.vaultState,
            network: status.metadata.network,
            theme: status.metadata.theme,
            hideBalances: status.metadata.hideBalances,
            node: status.node,
          } as unknown as EngineResponseMap[R['type']];
        }

        if (availableWallets.length === 0 || !activeWallet) {
          return {
            decision: 'deny',
            denyCode: 'no_wallet',
            denyReason: 'No Scruple wallet configured in Mill. Open Mill to create or restore a wallet.',
            host,
            wallet: null,
            walletSource: 'active_default',
            activeWalletId: null,
            availableWallets: [],
            hostTrustByWalletId: {},
            vaultState: status.vaultState,
            network: status.metadata.network,
            theme: status.metadata.theme,
            hideBalances: status.metadata.hideBalances,
            node: status.node,
          } as unknown as EngineResponseMap[R['type']];
        }

        const [allPerms, siteBoundWalletId] = await Promise.all([
          this.scruplePermissions.loadAll(),
          this.scruplePermissions.getSiteWallet(host),
        ]);

        const hostTrustByWalletId: Record<string, 'blocked' | 'ask' | 'connected'> = {};
        for (const w of availableWallets) {
          hostTrustByWalletId[w.id] = allPerms[w.id]?.[host]?.level ?? 'ask';
        }

        let targetWallet = activeWallet;
        let walletSource: 'user_selected' | 'site_binding' | 'active_default' = 'active_default';

        if (request.payload.walletId) {
          const matched = availableWallets.find((w) => w.id === request.payload.walletId);
          if (!matched) {
            return {
              decision: 'deny',
              denyCode: 'wallet_not_found',
              denyReason: 'Selected Scruple wallet is no longer available in Mill.',
              host,
              wallet: null,
              walletSource: 'user_selected',
              activeWalletId,
              availableWallets,
              hostTrustByWalletId,
              vaultState: status.vaultState,
              network: status.metadata.network,
              theme: status.metadata.theme,
              hideBalances: status.metadata.hideBalances,
              node: status.node,
            } as unknown as EngineResponseMap[R['type']];
          }
          targetWallet = matched;
          walletSource = 'user_selected';
        } else if (siteBoundWalletId) {
          const matched = availableWallets.find((w) => w.id === siteBoundWalletId);
          if (matched) {
            targetWallet = matched;
            walletSource = 'site_binding';
          }
        }

        const permission = allPerms[targetWallet.id]?.[host] ?? null;
        if (permission?.level === 'blocked') {
          return {
            decision: 'deny',
            denyCode: 'blocked',
            denyReason: `Site ${host} is blocked in Mill`,
            host,
            wallet: targetWallet,
            walletSource,
            activeWalletId,
            availableWallets,
            hostTrustByWalletId,
            vaultState: status.vaultState,
            network: status.metadata.network,
            theme: status.metadata.theme,
            hideBalances: status.metadata.hideBalances,
            node: status.node,
          } as unknown as EngineResponseMap[R['type']];
        }

        const method = request.payload.method;
        let decision: 'allow' | 'deny' | 'prompt' = 'prompt';
        let denyCode: 'no_wallet' | 'blocked' | 'not_connected' | 'wallet_not_found' | 'invalid_origin' | undefined;
        let denyReason: string | undefined;

        if (method === 'scruple_getNetwork' || method === 'scruple_getNodeInfo') {
          decision = 'allow';
        } else if (method === 'scruple_connect') {
          decision = permission?.level === 'connected' ? 'allow' : 'prompt';
        } else if (method === 'scruple_getAddress' || method === 'scruple_getPublicKey') {
          if (permission?.level === 'connected') {
            decision = 'allow';
          } else {
            decision = 'deny';
            denyCode = 'not_connected';
            denyReason = 'Origin not connected. Call window.scruple.connect() first.';
          }
        } else {
          // scruple_signMessage & scruple_sendTransaction require an active connection and always prompt.
          if (permission?.level === 'connected') {
            decision = 'prompt';
          } else {
            decision = 'deny';
            denyCode = 'not_connected';
            denyReason = 'Origin not connected. Call window.scruple.connect() first.';
          }
        }

        return {
          decision,
          denyCode,
          denyReason,
          host,
          wallet: targetWallet,
          walletSource,
          activeWalletId,
          availableWallets,
          hostTrustByWalletId,
          vaultState: status.vaultState,
          network: status.metadata.network,
          theme: status.metadata.theme,
          hideBalances: status.metadata.hideBalances,
          node: status.node,
        } as EngineResponseMap[R['type']];
      }

      case 'SCRUPLE_PROVIDER_EXECUTE': {
        const ts = this.now();
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Mill vault is locked. Unlock Mill to approve this Scruple request.');
        }
        if (request.payload.userApproved) {
          await this.touchActivity();
        }
        const host = normalizeScrupleOrigin(request.payload.origin);
        if (!host) {
          throw new Error('Invalid or unsupported site origin.');
        }
        const targetId = request.payload.walletId ?? this.metadata!.activeWalletId;
        const wallet = targetId
          ? this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId)
          : undefined;
        if (!wallet) {
          throw new Error(
            request.payload.walletId
              ? 'Selected Scruple wallet is no longer available in Mill.'
              : 'No active Scruple wallet in Mill',
          );
        }

        const network = this.metadata!.network;
        const method = request.payload.method;
        const addrKind = wallet.primaryAddress.toLowerCase().startsWith(
          `${network === 'mainnet' ? 'xsl' : network === 'testnet' ? 'txsl' : 'dxsl'}1z`,
        )
          ? 'multisig'
          : 'single-sig';

        if (
          method === 'scruple_getAddress' ||
          method === 'scruple_getPublicKey' ||
          method === 'scruple_signMessage' ||
          method === 'scruple_sendTransaction'
        ) {
          const perm = await this.scruplePermissions.getHostPermission(wallet.id, host);
          if (perm?.level !== 'connected') {
            throw new Error('Origin not connected. Call window.scruple.connect() first.');
          }
        }

        if (request.payload.rememberConnection) {
          await this.scruplePermissions.setHostLevel(wallet.id, host, 'connected', ts);
          await this.scruplePermissions.setSiteWallet(host, wallet.id);
          this.emit({ type: 'SCRUPLE_PERMISSIONS_CHANGED', walletId: wallet.id, host });
        }

        switch (method) {
          case 'scruple_getNetwork':
            return { result: { network } } as EngineResponseMap[R['type']];

          case 'scruple_getNodeInfo': {
            const node = this.nodeState ?? this.buildDefaultNodeStatus(this.metadata!);
            if (node.state !== 'connected') {
              throw new Error(node.errorMessage || 'Scruple node is not connected in Mill.');
            }
            return {
              result: {
                network: node.network,
                mode: node.mode,
                height: node.blockHeight,
                tipHash: node.tipHash,
                peerCount: node.peerCount,
                mempoolLen: node.mempoolLen,
                coinbaseMaturity: node.coinbaseMaturity,
                dustFloorGrains: node.dustFloorGrains,
              },
            } as unknown as EngineResponseMap[R['type']];
          }

          case 'scruple_connect':
          case 'scruple_getAddress':
            return {
              result: {
                address: wallet.primaryAddress,
                network,
                kind: addrKind,
              },
            } as unknown as EngineResponseMap[R['type']];

          case 'scruple_getPublicKey': {
            const addr0 = wallet.addresses.find((a) => a.index === 0) ?? wallet.addresses[0];
            if (!addr0?.pubkeyHex) {
              throw new Error('No SQIsign public key available in Mill.');
            }
            return {
              result: {
                publicKey: addr0.pubkeyHex,
                address: wallet.primaryAddress,
                network,
              },
            } as unknown as EngineResponseMap[R['type']];
          }

          case 'scruple_signMessage': {
            const msg = request.payload.message;
            if (typeof msg !== 'string' || !msg) {
              throw new Error('Message must be a non-empty string.');
            }
            const masterSeedHex = await this.ensureMasterSeedHex(wallet);
            const msgHex = Array.from(new TextEncoder().encode(msg), (b) =>
              b.toString(16).padStart(2, '0'),
            ).join('');
            const signed = await signScrupleSignedMessage(masterSeedHex, 0, msgHex);
            return {
              result: {
                address: wallet.primaryAddress,
                publicKey: signed.pubkeyHex,
                signature: signed.sigHex,
              },
            } as unknown as EngineResponseMap[R['type']];
          }

          case 'scruple_sendTransaction': {
            if (!request.payload.toAddress || !request.payload.amountGrains) {
              throw new Error('Missing recipient address or amount.');
            }
            const addrCheck = await validateScrupleAddress(request.payload.toAddress, network);
            if (!addrCheck.valid || !addrCheck.canonicalAddress) {
              throw new Error(addrCheck.error ?? `Invalid ${network} Scruple address`);
            }
            if (addrCheck.isLegacy) {
              throw new Error(
                `Legacy hex addresses are not supported in sendTransaction. Provide a ${network} Bech32m address.`,
              );
            }
            const sent = await this.handleRequest({
              type: 'TX_SEND',
              payload: {
                walletId: wallet.id,
                toAddress: addrCheck.canonicalAddress,
                amountGrains: request.payload.amountGrains,
                feeRateGrainsPerByte: request.payload.feeRateGrainsPerByte ?? 1,
                fastFluff: Boolean(request.payload.fastFluff),
              },
            });
            return {
              result: {
                txid: sent.txid,
                wtxid: sent.wtxid,
                amountGrains: request.payload.amountGrains,
                feeGrains: sent.feeGrains,
                changeGrains: sent.changeGrains,
                sizeBytes: sent.sizeBytes,
                fastFluff: sent.fastFluff,
                network: sent.status.metadata.network,
              },
            } as unknown as EngineResponseMap[R['type']];
          }
        }
      }

      case 'SCRUPLE_PROVIDER_ESTIMATE_TX': {
        if (this.getVaultState() !== 'unlocked' || !this.unlockedPayload) {
          throw new Error('Mill vault is locked.');
        }
        const network = this.metadata!.network;
        const targetId = request.payload.walletId ?? this.metadata!.activeWalletId;
        const wallet = targetId
          ? this.unlockedPayload.scrupleWallets.find((w) => w.id === targetId)
          : undefined;
        if (!wallet) {
          throw new Error('Selected Scruple wallet is no longer available in Mill.');
        }

        const addrCheck = await validateScrupleAddress(request.payload.toAddress, network);
        if (!addrCheck.valid || addrCheck.isLegacy) {
          return {
            spendableGrains: '0',
            estimatedFeeGrains: '0',
            estimatedTotalGrains: request.payload.amountGrains,
            estimatedBytes: 0,
            sufficientFunds: false,
            error: addrCheck.isLegacy
              ? `Legacy hex addresses are not supported; use a ${network} Bech32m address.`
              : (addrCheck.error ?? `Invalid ${network} Scruple address`),
          } as EngineResponseMap[R['type']];
        }

        let sync = this.walletSyncById.get(wallet.id);
        if ((!sync || sync.syncedAt === null) && this.nodeState?.state === 'connected') {
          try {
            await this.syncWalletInternal(wallet.id, false);
            sync = this.walletSyncById.get(wallet.id);
          } catch {
            // Fall through to cached sync state if available
          }
        }

        const matureUtxos = (sync?.utxos ?? [])
          .filter((u) => u.mature)
          .sort((a, b) => {
            const diff = BigInt(b.amountGrains) - BigInt(a.amountGrains);
            return diff > 0n ? 1 : diff < 0n ? -1 : 0;
          });
        const spendable = matureUtxos.reduce((acc, u) => acc + BigInt(u.amountGrains), 0n);
        const amountGrains = BigInt(request.payload.amountGrains);
        const feeRate = Math.max(1, Math.round(request.payload.feeRateGrainsPerByte ?? 1));

        let chosenCount = 0;
        let chosenSum = 0n;
        let estimatedBytes = 160 + 290 + 80;
        let estimatedFee = BigInt(estimatedBytes) * BigInt(feeRate);
        let sufficientFunds = false;

        for (const utxo of matureUtxos) {
          chosenCount += 1;
          chosenSum += BigInt(utxo.amountGrains);
          estimatedBytes = 160 + chosenCount * 290 + 80;
          estimatedFee = BigInt(estimatedBytes) * BigInt(feeRate);
          if (chosenSum >= amountGrains + estimatedFee) {
            sufficientFunds = true;
            break;
          }
        }

        return {
          spendableGrains: spendable.toString(),
          estimatedFeeGrains: estimatedFee.toString(),
          estimatedTotalGrains: (amountGrains + estimatedFee).toString(),
          estimatedBytes,
          sufficientFunds,
          error: !sync
            ? 'Wallet UTXOs not yet synced.'
            : !sufficientFunds
              ? 'Insufficient spendable balance for amount + estimated fee.'
              : undefined,
        } as EngineResponseMap[R['type']];
      }

      case 'SETTINGS_UPDATE': {
        await this.touchActivity();
        const ts = this.now();
        const prevNetwork = this.metadata!.network;
        const patch: SettingsPatch = { ...request.payload };

        const prevActiveNodeId = this.metadata!.activeNodeId;
        const profiles = patch.nodeProfiles ?? this.metadata!.nodeProfiles;
        const lastActiveNodeIds = { ...(this.metadata!.lastActiveNodeIds ?? {}) };
        if (profiles.some((n) => n.id === prevActiveNodeId && n.network === prevNetwork)) {
          lastActiveNodeIds[prevNetwork] = prevActiveNodeId;
        }

        // Auto-select a node profile when switching networks without explicit activeNodeId.
        // Restore the node last used on that network so a local-node user is never silently
        // moved onto a public server; fall back to the first matching profile.
        if (patch.network && !patch.activeNodeId) {
          const remembered = lastActiveNodeIds[patch.network];
          const matchingNode =
            (remembered
              ? profiles.find((n) => n.id === remembered && n.network === patch.network)
              : undefined) ?? profiles.find((n) => n.network === patch.network);
          if (matchingNode) {
            patch.activeNodeId = matchingNode.id;
          }
        }

        const nextNetwork = patch.network ?? prevNetwork;
        const nextActiveNodeId = patch.activeNodeId ?? prevActiveNodeId;
        if (profiles.some((n) => n.id === nextActiveNodeId && n.network === nextNetwork)) {
          lastActiveNodeIds[nextNetwork] = nextActiveNodeId;
        }

        this.metadata = await this.store.savePublicMetadata({
          ...this.metadata!,
          ...patch,
          lastActiveNodeIds,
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
        this.pendingSends = null;
        await this.nostrPermissions.purgeAll();
        await this.scruplePermissions.purgeAll();
        this.emit({ type: 'SCRUPLE_PERMISSIONS_CHANGED' });
        clearNostrCryptoCaches();
        this.vaultExists = false;
        this.unlockedPayload = null;
        this.sessionKey = null;
        this.unlockedAt = null;
        this.lastActivityAt = null;
        this.walletSyncById.clear();
        this.derivedAddressCache.clear();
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

  private async deriveLookaheadRecord(
    walletId: string,
    masterSeedHex: string,
    index: number,
    network: ScrupleNetwork,
    createdAt: number,
  ): Promise<DerivedAddressRecord> {
    const key = `${walletId}|${network}|${index}`;
    const cached = this.derivedAddressCache.get(key);
    if (cached) return { ...cached, createdAt };
    const derived = await deriveScrupleAddress(masterSeedHex, index, network);
    const rec: DerivedAddressRecord = {
      index,
      kind: index % 2 === 0 ? 'receive' : 'change',
      addressHashHex: derived.addrHashHex.toLowerCase(),
      pubkeyHex: derived.pubkeyHex,
      address: derived.address,
      createdAt,
    };
    this.derivedAddressCache.set(key, rec);
    return { ...rec };
  }

  private async lockInternal(reason: 'inactivity' | 'manual', at: number): Promise<void> {
    const wasUnlocked = this.getVaultState() === 'unlocked';
    this.unlockedPayload = null;
    this.sessionKey = null;
    this.unlockedAt = null;
    this.lastActivityAt = null;
    this.walletSyncById.clear();
    this.derivedAddressCache.clear();
    clearNostrCryptoCaches();
    await this.store.clearSession();

    if (wasUnlocked) {
      this.emit({ type: 'AUTO_LOCKED', reason, at });
      this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
    }
  }
}
