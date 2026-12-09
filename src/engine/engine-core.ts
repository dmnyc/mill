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
  type PublicMetadata,
  type ScrupleNetwork,
  type VaultPayloadV1,
  type WalletSecretRecord,
} from '../keystore/migrations';
import { KeystoreStore } from '../keystore/store';
import { getExtensionTarget, type StorageAreaLike } from '../lib/ext';
import type { MinerFeatureController } from './miner-feature.full';
import type {
  AddressValidationResult,
  EngineEvent,
  EngineRequest,
  EngineResponseMap,
  EngineStatusSnapshot,
  NodeStatusSnapshot,
  SettingsPatch,
  SignedTxResult,
  VaultState,
} from './protocol';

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
}

export type EngineEventListener = (event: EngineEvent) => void;

export class MillEngine {
  private readonly store: KeystoreStore;
  private readonly kdfIterations: number;
  private readonly now: () => number;
  private readonly miningEnabled: boolean;
  private readonly minerFeature: MinerFeatureController | null;
  private readonly listeners = new Set<EngineEventListener>();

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

    const base: EngineStatusSnapshot = {
      flavor: __MILL_MINING__ && this.miningEnabled ? 'full' : 'store',
      vaultState: this.getVaultState(),
      activeWallet,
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
      backedUpAt: isImported ? ts : null,
    };

    return { record, words };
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
    await this.store.clearSession();

    if (wasUnlocked) {
      this.emit({ type: 'AUTO_LOCKED', reason, at });
      this.emit({ type: 'STATE_CHANGED', snapshot: this.getStatusSnapshot() });
    }
  }
}
