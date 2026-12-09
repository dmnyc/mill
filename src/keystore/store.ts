import {
  getLocalStorageArea,
  getSessionStorageArea,
  storageLocalGet,
  storageLocalRemove,
  storageLocalSet,
  storageSessionGet,
  storageSessionRemove,
  storageSessionSet,
  type StorageAreaLike,
} from '../lib/ext';
import {
  decryptVaultPayload,
  decryptVaultWithKey,
  encryptVaultPayload,
  exportSessionKey,
  importSessionKey,
  reencryptVaultWithKey,
  type EncryptedVaultBlob,
} from './crypto';
import {
  createDefaultPublicMetadata,
  migrateEncryptedVault,
  migratePublicMetadata,
  migrateVaultPayload,
  toWalletSummary,
  type PublicMetadata,
  type VaultPayloadV1,
} from './migrations';

export const STORAGE_KEY_VAULT = 'mill:vault';
export const STORAGE_KEY_METADATA = 'mill:meta';
export const STORAGE_KEY_SESSION = 'mill:session';

export interface EphemeralSessionRecord {
  keyB64: string;
  unlockedAt: number;
  lastActivityAt: number;
}

export class KeystoreStore {
  private readonly localArea: StorageAreaLike;
  private readonly sessionArea: StorageAreaLike;

  constructor(options?: { localArea?: StorageAreaLike; sessionArea?: StorageAreaLike }) {
    this.localArea = options?.localArea ?? getLocalStorageArea();
    this.sessionArea = options?.sessionArea ?? getSessionStorageArea();
  }

  async hasVault(): Promise<boolean> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_VAULT, this.localArea);
    return raw !== undefined && raw !== null;
  }

  async loadEncryptedVault(): Promise<EncryptedVaultBlob | null> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_VAULT, this.localArea);
    if (raw === undefined || raw === null) return null;
    return migrateEncryptedVault(raw);
  }

  async loadPublicMetadata(): Promise<PublicMetadata> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_METADATA, this.localArea);
    if (raw === undefined || raw === null) {
      return createDefaultPublicMetadata();
    }
    return migratePublicMetadata(raw);
  }

  async savePublicMetadata(meta: PublicMetadata): Promise<PublicMetadata> {
    const normalized = migratePublicMetadata(meta);
    await storageLocalSet(STORAGE_KEY_METADATA, normalized, this.localArea);
    return normalized;
  }

  async loadSession(): Promise<EphemeralSessionRecord | null> {
    const raw = await storageSessionGet<EphemeralSessionRecord>(
      STORAGE_KEY_SESSION,
      this.sessionArea,
    );
    if (!raw || typeof raw.keyB64 !== 'string') return null;
    return raw;
  }

  async clearSession(): Promise<void> {
    await storageSessionRemove(STORAGE_KEY_SESSION, this.sessionArea);
  }

  async touchSession(now: number = Date.now()): Promise<void> {
    const current = await this.loadSession();
    if (!current) return;
    await storageSessionSet(
      STORAGE_KEY_SESSION,
      { ...current, lastActivityAt: now },
      this.sessionArea,
    );
  }

  async createVault(
    password: string,
    initialPayload: VaultPayloadV1,
    options?: { iterations?: number; now?: number },
  ): Promise<{ payload: VaultPayloadV1; metadata: PublicMetadata; sessionKey: CryptoKey }> {
    const now = options?.now ?? Date.now();
    const migratedPayload = migrateVaultPayload(initialPayload);
    const { blob, sessionKey } = await encryptVaultPayload(migratedPayload, password, {
      iterations: options?.iterations,
      now,
      createdAt: now,
    });

    const keyB64 = await exportSessionKey(sessionKey);
    const currentMeta = await this.loadPublicMetadata();
    const summaries = migratedPayload.wallets.map(toWalletSummary);
    const nextMeta: PublicMetadata = {
      ...currentMeta,
      wallets: summaries,
      activeWalletId: summaries[0]?.id ?? null,
    };

    await storageLocalSet(STORAGE_KEY_VAULT, blob, this.localArea);
    await this.savePublicMetadata(nextMeta);
    await storageSessionSet(
      STORAGE_KEY_SESSION,
      { keyB64, unlockedAt: now, lastActivityAt: now } satisfies EphemeralSessionRecord,
      this.sessionArea,
    );

    return { payload: migratedPayload, metadata: nextMeta, sessionKey };
  }

  async unlockVault(
    password: string,
    now: number = Date.now(),
  ): Promise<{ payload: VaultPayloadV1; metadata: PublicMetadata; sessionKey: CryptoKey }> {
    const blob = await this.loadEncryptedVault();
    if (!blob) {
      throw new Error('No vault exists to unlock');
    }
    const { payload: rawPayload, sessionKey } = await decryptVaultPayload<unknown>(blob, password);
    const payload = migrateVaultPayload(rawPayload);
    const keyB64 = await exportSessionKey(sessionKey);

    await storageSessionSet(
      STORAGE_KEY_SESSION,
      { keyB64, unlockedAt: now, lastActivityAt: now } satisfies EphemeralSessionRecord,
      this.sessionArea,
    );

    const currentMeta = await this.loadPublicMetadata();
    const summaries = payload.wallets.map(toWalletSummary);
    const activeWalletId =
      currentMeta.activeWalletId && summaries.some((w) => w.id === currentMeta.activeWalletId)
        ? currentMeta.activeWalletId
        : summaries[0]?.id ?? null;

    const metadata = await this.savePublicMetadata({
      ...currentMeta,
      wallets: summaries,
      activeWalletId,
    });

    return { payload, metadata, sessionKey };
  }

  /**
   * Attempt to restore an active unlocked session from RAM-only `storage.session`.
   * Automatically clears session if expired according to `autoLockMinutes`.
   */
  async restoreSession(
    now: number = Date.now(),
  ): Promise<{ payload: VaultPayloadV1; sessionKey: CryptoKey } | null> {
    const [blob, session, meta] = await Promise.all([
      this.loadEncryptedVault(),
      this.loadSession(),
      this.loadPublicMetadata(),
    ]);

    if (!blob || !session) return null;

    if (meta.autoLockMinutes > 0) {
      const elapsedMs = now - session.lastActivityAt;
      if (elapsedMs >= meta.autoLockMinutes * 60_000) {
        await this.clearSession();
        return null;
      }
    }

    try {
      const sessionKey = await importSessionKey(session.keyB64);
      const rawPayload = await decryptVaultWithKey<unknown>(blob, sessionKey);
      const payload = migrateVaultPayload(rawPayload);
      return { payload, sessionKey };
    } catch {
      await this.clearSession();
      return null;
    }
  }

  async persistUnlockedPayload(
    payload: VaultPayloadV1,
    sessionKey: CryptoKey,
    now: number = Date.now(),
  ): Promise<PublicMetadata> {
    const existing = await this.loadEncryptedVault();
    if (!existing) {
      throw new Error('Cannot update vault before creation');
    }
    const migratedPayload = migrateVaultPayload(payload);
    const updatedBlob = await reencryptVaultWithKey(migratedPayload, existing, sessionKey, now);
    await storageLocalSet(STORAGE_KEY_VAULT, updatedBlob, this.localArea);

    const currentMeta = await this.loadPublicMetadata();
    const summaries = migratedPayload.wallets.map(toWalletSummary);
    const activeWalletId =
      currentMeta.activeWalletId && summaries.some((w) => w.id === currentMeta.activeWalletId)
        ? currentMeta.activeWalletId
        : summaries[0]?.id ?? null;

    return this.savePublicMetadata({
      ...currentMeta,
      wallets: summaries,
      activeWalletId,
    });
  }

  async wipeVault(): Promise<void> {
    await this.clearSession();
    await storageLocalRemove(STORAGE_KEY_VAULT, this.localArea);
    await this.savePublicMetadata(createDefaultPublicMetadata());
  }
}
