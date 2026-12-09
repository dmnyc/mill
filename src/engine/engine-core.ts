import { KeystoreCryptoError, PBKDF2_ITERATIONS, randomBytes } from '../keystore/crypto';
import {
  KEYSTORE_SCHEMA_VERSION,
  toWalletSummary,
  type PublicMetadata,
  type VaultPayloadV1,
  type WalletSecretRecord,
} from '../keystore/migrations';
import { KeystoreStore } from '../keystore/store';
import { getExtensionTarget, type StorageAreaLike } from '../lib/ext';
import type {
  EngineEvent,
  EngineRequest,
  EngineResponseMap,
  EngineStatusSnapshot,
  MinerMode,
  MinerStatusSnapshot,
  NodeStatusSnapshot,
  SettingsPatch,
  VaultState,
} from './protocol';

/**
 * Clean-room placeholder recovery word lexicon for Phase 0 vault scaffold.
 * Phase 1 replaces this with deterministic `scruple-hd-v1` + `scruple-wasm` SQIsign derivation.
 */
const PHASE0_WORDLIST = [
  'amber', 'anvil', 'barley', 'basalt', 'birch', 'boulder', 'bramble', 'brass',
  'brook', 'cairn', 'cedar', 'chaff', 'chalk', 'cinder', 'clay', 'clover',
  'cobble', 'copper', 'crest', 'crumb', 'dusk', 'earth', 'elder', 'ember',
  'fallow', 'fennel', 'fern', 'field', 'flint', 'flour', 'forge', 'furrow',
  'garnet', 'glade', 'grain', 'granite', 'gravel', 'grist', 'grove', 'harvest',
  'hazel', 'hearth', 'heather', 'hill', 'hollow', 'husk', 'iron', 'jasper',
  'juniper', 'kernel', 'kiln', 'larch', 'ledge', 'lichen', 'limestone', 'loam',
  'lumber', 'malt', 'meadow', 'mill', 'mortar', 'moss', 'mulch', 'oak',
  'ochre', 'olive', 'orchard', 'ore', 'parchment', 'pasture', 'pebble', 'peat',
  'pine', 'plough', 'pollen', 'quarry', 'quartz', 'reed', 'ridge', 'river',
  'root', 'rye', 'sage', 'sand', 'scruple', 'seed', 'shale', 'sheaf',
  'silt', 'slate', 'soil', 'sorrel', 'spelt', 'spruce', 'stalk', 'stone',
  'straw', 'stubble', 'sump', 'tallow', 'thatch', 'thistle', 'thresh', 'timber',
  'tinder', 'topsoil', 'trail', 'trough', 'umber', 'vale', 'veldt', 'walnut',
  'water', 'weir', 'wheat', 'wheel', 'willow', 'wind', 'wood', 'yarrow',
] as const;

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

function generatePhase0Words(count = 24): string[] {
  const bytes = randomBytes(count * 2);
  const words: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const hi = bytes[i * 2] ?? 0;
    const lo = bytes[i * 2 + 1] ?? 0;
    const idx = ((hi << 8) | lo) % PHASE0_WORDLIST.length;
    words.push(PHASE0_WORDLIST[idx]!);
  }
  return words;
}

function generatePhase0PreviewAddress(network: 'mainnet' | 'testnet' | 'regtest'): string {
  const hrp = network === 'mainnet' ? 'xsl1q' : network === 'testnet' ? 'txsl1q' : 'rxsl1q';
  const bytes = randomBytes(38);
  let body = '';
  for (let i = 0; i < bytes.length; i += 1) {
    body += BECH32_CHARSET[(bytes[i] ?? 0) % BECH32_CHARSET.length]!;
  }
  return `${hrp}${body}`;
}

function generateWalletId(): string {
  const bytes = randomBytes(8);
  return `xsl-w-${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function getVersionString(): string {
  return typeof __MILL_VERSION__ !== 'undefined' ? __MILL_VERSION__ : '0.1.0';
}

function getDefaultMaxThreads(): number {
  const hc = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4;
  return Math.max(1, Math.min(32, Number.isFinite(hc) && hc > 0 ? hc : 4));
}

function isSharedArrayBufferAvailable(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && Boolean(globalThis.crossOriginIsolated);
}

export interface MillEngineOptions {
  localArea?: StorageAreaLike;
  sessionArea?: StorageAreaLike;
  /** Allow tests to supply a lower-but-valid iteration count (>=100,000) or default 600,000. */
  kdfIterations?: number;
  now?: () => number;
}

export type EngineEventListener = (event: EngineEvent) => void;

export class MillEngine {
  private readonly store: KeystoreStore;
  private readonly kdfIterations: number;
  private readonly now: () => number;
  private readonly listeners = new Set<EngineEventListener>();

  private initialized = false;
  private vaultExists = false;
  private unlockedPayload: VaultPayloadV1 | null = null;
  private sessionKey: CryptoKey | null = null;
  private unlockedAt: number | null = null;
  private lastActivityAt: number | null = null;
  private metadata: PublicMetadata | null = null;

  private minerMode: MinerMode = 'pool';
  private minerThreads: number;
  private readonly maxThreads: number;
  private nodeState: NodeStatusSnapshot | null = null;

  constructor(options?: MillEngineOptions) {
    this.store = new KeystoreStore({
      localArea: options?.localArea,
      sessionArea: options?.sessionArea,
    });
    this.kdfIterations = options?.kdfIterations ?? PBKDF2_ITERATIONS;
    this.now = options?.now ?? (() => Date.now());
    this.maxThreads = getDefaultMaxThreads();
    this.minerThreads = Math.max(1, Math.floor(this.maxThreads / 2));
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
      lastCheckedAt: null,
      errorMessage: null,
    };
  }

  private getVaultState(): VaultState {
    if (!this.vaultExists) return 'uninitialized';
    return this.unlockedPayload && this.sessionKey ? 'unlocked' : 'locked';
  }

  private getMinerSnapshot(): MinerStatusSnapshot {
    const version = getVersionString();
    return {
      state: 'idle',
      mode: this.minerMode,
      threads: this.minerThreads,
      maxThreads: this.maxThreads,
      hashrateHps: 0,
      acceptedShares: 0,
      rejectedShares: 0,
      sharedArrayBufferAvailable: isSharedArrayBufferAvailable(),
      userAgent: `mill/${version}`,
      wasmReady: false,
    };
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

    return {
      vaultState: this.getVaultState(),
      activeWallet,
      wallets,
      metadata: this.metadata,
      node: this.nodeState ?? this.buildDefaultNodeStatus(this.metadata),
      miner: this.getMinerSnapshot(),
      version: getVersionString(),
      target: getExtensionTarget(),
      unlockedAt: this.unlockedAt,
      lastActivityAt: this.lastActivityAt,
    };
  }

  private async touchActivity(): Promise<void> {
    if (this.getVaultState() !== 'unlocked') return;
    const ts = this.now();
    this.lastActivityAt = ts;
    await this.store.touchSession(ts);
  }

  async handle<R extends EngineRequest>(
    request: R,
  ): Promise<EngineResponseMap[R['type']]> {
    await this.init();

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

        const words =
          recoveryWords && recoveryWords.length > 0
            ? recoveryWords.map((w) => w.trim().toLowerCase()).filter(Boolean)
            : generatePhase0Words(24);

        if (words.length !== 24) {
          throw new Error('Recovery phrase must contain exactly 24 words');
        }

        const ts = this.now();
        const network = this.metadata!.network;
        const wallet: WalletSecretRecord = {
          id: generateWalletId(),
          name: walletName?.trim() || 'Primary Harvest',
          createdAt: ts,
          network,
          derivationScheme: 'scruple-hd-v1',
          recoveryWords: words,
          primaryAddress: generatePhase0PreviewAddress(network),
          balanceGrains: '0',
        };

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

      case 'SETTINGS_UPDATE': {
        await this.touchActivity();
        const patch: SettingsPatch = request.payload;
        this.metadata = await this.store.savePublicMetadata({
          ...this.metadata!,
          ...patch,
        });
        if (patch.activeNodeId || patch.nodeProfiles || patch.network) {
          this.nodeState = this.buildDefaultNodeStatus(this.metadata);
        }
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }

      case 'MINER_STATUS': {
        return this.getMinerSnapshot() as EngineResponseMap[R['type']];
      }

      case 'MINER_CONFIGURE': {
        await this.touchActivity();
        if (request.payload.mode) {
          this.minerMode = request.payload.mode;
        }
        if (typeof request.payload.threads === 'number' && Number.isFinite(request.payload.threads)) {
          this.minerThreads = Math.max(
            1,
            Math.min(this.maxThreads, Math.round(request.payload.threads)),
          );
        }
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status.miner as EngineResponseMap[R['type']];
      }

      case 'NODE_PING': {
        const profile =
          this.metadata!.nodeProfiles.find(
            (n) => n.id === (request.payload?.nodeId ?? this.metadata!.activeNodeId),
          ) ?? this.metadata!.nodeProfiles[0]!;
        this.nodeState = {
          state: 'disconnected',
          profileId: profile.id,
          label: profile.label,
          url: profile.url,
          network: profile.network,
          blockHeight: null,
          peerCount: null,
          lastCheckedAt: this.now(),
          errorMessage: 'JSON-RPC client connects in Phase 2',
        };
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return this.nodeState as EngineResponseMap[R['type']];
      }

      case 'VAULT_RESET': {
        await this.store.wipeVault();
        this.vaultExists = false;
        this.unlockedPayload = null;
        this.sessionKey = null;
        this.unlockedAt = null;
        this.lastActivityAt = null;
        this.metadata = await this.store.loadPublicMetadata();
        this.nodeState = this.buildDefaultNodeStatus(this.metadata);
        const status = this.getStatusSnapshot();
        this.emit({ type: 'STATE_CHANGED', snapshot: status });
        return status as EngineResponseMap[R['type']];
      }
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
    await this.store.clearSession();

    if (wasUnlocked) {
      this.emit({ type: 'AUTO_LOCKED', reason, at });
      this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
    }
  }
}
