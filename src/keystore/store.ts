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
  decryptVaultPayloadV1,
  decryptVaultV2WithDek,
  encryptVaultV2,
  exportSessionKey,
  importSessionKey,
  reencryptVaultV2ItemsWithDek,
  rotateVaultV2Password,
  unlockVaultV2WithPassword,
  unwrapDekFromPasswordSlot,
  verifyDekAgainstVault,
  zeroBytes,
  type EncryptedVaultBlobV1,
  type EncryptedVaultV2,
} from './crypto';
import {
  createDefaultPublicMetadata,
  isEncryptedVaultV1,
  isEncryptedVaultV2,
  migrateEncryptedVaultV1,
  migrateEncryptedVaultV2,
  migratePublicMetadata,
  migrateVaultPayload,
  toNostrIdentitySummary,
  toWalletSummary,
  type NostrIdentitySecretRecord,
  type PublicMetadata,
  type VaultPayloadV2,
  type WalletSecretRecord,
} from './migrations';

export const STORAGE_KEY_VAULT = 'mill:vault';
export const STORAGE_KEY_METADATA = 'mill:meta';
export const STORAGE_KEY_SESSION = 'mill:session';
export const STORAGE_KEY_V1_BACKUP = 'mill_keystore_v1_backup';
export const STORAGE_KEY_PENDING_SENDS = 'mill:pendingSends';

/**
 * A broadcast send that has not confirmed yet. Kept in RAM-only session storage so the
 * change it returns can be shown as pending until the transaction confirms.
 */
export interface PendingSendRecord {
  walletId: string;
  network: string;
  txid: string;
  changeGrains: string;
  /** Outpoint keys this send spent, so they are never counted or reselected while pending. */
  spentOutpoints: string[];
  createdAt: number;
}

export interface EphemeralSessionRecord {
  keyB64: string;
  unlockedAt: number;
  lastActivityAt: number;
}

export class KeystoreStore {
  private readonly localArea: StorageAreaLike;
  private readonly sessionArea: StorageAreaLike;
  private queue: Promise<void> = Promise.resolve();

  constructor(options?: { localArea?: StorageAreaLike; sessionArea?: StorageAreaLike }) {
    this.localArea = options?.localArea ?? getLocalStorageArea();
    this.sessionArea = options?.sessionArea ?? getSessionStorageArea();
  }

  /**
   * Execute all keystore lifecycle and read-modify-write operations through a single
   * serialized async promise queue, preventing lost updates and `restoreSession` vs `lock` races.
   */
  serialized<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async hasVault(): Promise<boolean> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_VAULT, this.localArea);
    return raw !== undefined && raw !== null;
  }

  async loadRawEncryptedVault(): Promise<EncryptedVaultV2 | EncryptedVaultBlobV1 | null> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_VAULT, this.localArea);
    if (raw === undefined || raw === null) return null;
    if (isEncryptedVaultV2(raw)) {
      return migrateEncryptedVaultV2(raw);
    }
    if (isEncryptedVaultV1(raw)) {
      return migrateEncryptedVaultV1(raw);
    }
    return migrateEncryptedVaultV2(raw);
  }

  async loadPublicMetadata(): Promise<PublicMetadata> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_METADATA, this.localArea);
    if (raw === undefined || raw === null) {
      return createDefaultPublicMetadata();
    }
    return migratePublicMetadata(raw);
  }

  async savePublicMetadata(meta: PublicMetadata): Promise<PublicMetadata> {
    return this.serialized(async () => this.savePublicMetadataUnlocked(meta));
  }

  private async savePublicMetadataUnlocked(meta: PublicMetadata): Promise<PublicMetadata> {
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

  async loadPendingSends(): Promise<PendingSendRecord[]> {
    const raw = await storageSessionGet<unknown>(STORAGE_KEY_PENDING_SENDS, this.sessionArea);
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (r): r is PendingSendRecord =>
        !!r &&
        typeof r === 'object' &&
        typeof (r as PendingSendRecord).walletId === 'string' &&
        typeof (r as PendingSendRecord).txid === 'string' &&
        typeof (r as PendingSendRecord).changeGrains === 'string' &&
        Array.isArray((r as PendingSendRecord).spentOutpoints),
    );
  }

  async savePendingSends(records: PendingSendRecord[]): Promise<void> {
    if (records.length === 0) {
      await storageSessionRemove(STORAGE_KEY_PENDING_SENDS, this.sessionArea);
      return;
    }
    await storageSessionSet(STORAGE_KEY_PENDING_SENDS, records, this.sessionArea);
  }

  async clearSession(): Promise<void> {
    return this.serialized(async () => {
      await storageSessionRemove(STORAGE_KEY_SESSION, this.sessionArea);
    });
  }

  async touchSession(now: number = Date.now()): Promise<void> {
    return this.serialized(async () => {
      const current = await this.loadSession();
      if (!current) return;
      await storageSessionSet(
        STORAGE_KEY_SESSION,
        { ...current, lastActivityAt: now },
        this.sessionArea,
      );
    });
  }

  private async syncMetadataFromPayload(payload: VaultPayloadV2): Promise<PublicMetadata> {
    const currentMeta = await this.loadPublicMetadata();
    const walletSummaries = payload.scrupleWallets.map(toWalletSummary);
    const nostrSummaries = payload.nostrIdentities.map(toNostrIdentitySummary);

    const activeWalletId =
      currentMeta.activeWalletId && walletSummaries.some((w) => w.id === currentMeta.activeWalletId)
        ? currentMeta.activeWalletId
        : walletSummaries[0]?.id ?? null;

    const activeNostrId =
      currentMeta.activeNostrId && nostrSummaries.some((n) => n.id === currentMeta.activeNostrId)
        ? currentMeta.activeNostrId
        : nostrSummaries[0]?.id ?? null;

    return this.savePublicMetadataUnlocked({
      ...currentMeta,
      wallets: walletSummaries,
      activeWalletId,
      nostrIdentities: nostrSummaries,
      activeNostrId,
    });
  }

  async createVault(
    password: string,
    initialPayload: VaultPayloadV2,
    options?: { iterations?: number; now?: number },
  ): Promise<{ payload: VaultPayloadV2; metadata: PublicMetadata; sessionKey: CryptoKey }> {
    return this.serialized(async () => {
      const now = options?.now ?? Date.now();
      const migratedPayload = migrateVaultPayload(initialPayload);
      const { vault, dek } = await encryptVaultV2(
        {
          scrupleWallets: migratedPayload.scrupleWallets,
          nostrIdentities: migratedPayload.nostrIdentities,
        },
        password,
        {
          iterations: options?.iterations,
          now,
          createdAt: now,
        },
      );

      const keyB64 = await exportSessionKey(dek);
      await storageLocalSet(STORAGE_KEY_VAULT, vault, this.localArea);
      await storageLocalRemove(STORAGE_KEY_V1_BACKUP, this.localArea);
      const metadata = await this.syncMetadataFromPayload(migratedPayload);
      await storageSessionSet(
        STORAGE_KEY_SESSION,
        { keyB64, unlockedAt: now, lastActivityAt: now } satisfies EphemeralSessionRecord,
        this.sessionArea,
      );

      return { payload: migratedPayload, metadata, sessionKey: dek };
    });
  }

  /**
   * Unlock a `mill-keystore-v2` vault (or automatically migrate a legacy `mill-keystore-v1` vault
   * while storing a one-cycle `mill_keystore_v1_backup` safety snapshot cleared on the next
   * successful `v2` unlock).
   */
  async unlockVault(
    password: string,
    now: number = Date.now(),
  ): Promise<{
    payload: VaultPayloadV2;
    metadata: PublicMetadata;
    sessionKey: CryptoKey;
    migratedFromV1: boolean;
  }> {
    return this.serialized(async () => {
      const rawVault = await this.loadRawEncryptedVault();
      if (!rawVault) {
        throw new Error('No vault exists to unlock');
      }

      if (rawVault.format === 'mill-keystore-v1') {
        const decryptedV1 = await decryptVaultPayloadV1<unknown>(rawVault, password);
        const payload = migrateVaultPayload(decryptedV1);

        // Preserve one-cycle safety snapshot before overwriting with mill-keystore-v2.
        await storageLocalSet(STORAGE_KEY_V1_BACKUP, rawVault, this.localArea);

        const { vault: v2Vault, dek } = await encryptVaultV2(
          {
            scrupleWallets: payload.scrupleWallets,
            nostrIdentities: payload.nostrIdentities,
          },
          password,
          {
            iterations: rawVault.iterations,
            createdAt: rawVault.createdAt,
            now,
          },
        );

        await storageLocalSet(STORAGE_KEY_VAULT, v2Vault, this.localArea);
        const keyB64 = await exportSessionKey(dek);
        await storageSessionSet(
          STORAGE_KEY_SESSION,
          { keyB64, unlockedAt: now, lastActivityAt: now } satisfies EphemeralSessionRecord,
          this.sessionArea,
        );
        const metadata = await this.syncMetadataFromPayload(payload);
        return { payload, metadata, sessionKey: dek, migratedFromV1: true };
      }

      // Standard v2 unlock: unwrap DEK, verify verifier ciphertext, decrypt items.
      const { scrupleWallets, nostrIdentities, dek } = await unlockVaultV2WithPassword<
        WalletSecretRecord,
        NostrIdentitySecretRecord
      >(rawVault, password);
      const payload = migrateVaultPayload({
        schemaVersion: 2,
        scrupleWallets,
        nostrIdentities,
      });

      // Clear any leftover one-cycle v1 migration backup now that a native v2 unlock succeeded.
      const existingBackup = await storageLocalGet<unknown>(STORAGE_KEY_V1_BACKUP, this.localArea);
      if (existingBackup !== undefined && existingBackup !== null) {
        await storageLocalRemove(STORAGE_KEY_V1_BACKUP, this.localArea);
      }

      const keyB64 = await exportSessionKey(dek);
      await storageSessionSet(
        STORAGE_KEY_SESSION,
        { keyB64, unlockedAt: now, lastActivityAt: now } satisfies EphemeralSessionRecord,
        this.sessionArea,
      );
      const metadata = await this.syncMetadataFromPayload(payload);

      return { payload, metadata, sessionKey: dek, migratedFromV1: false };
    });
  }

  /**
   * Verify the current vault password without altering vault state (used for password-gated secret reveals).
   */
  async verifyPassword(password: string): Promise<boolean> {
    const rawVault = await this.loadRawEncryptedVault();
    if (!rawVault) return false;

    if (rawVault.format === 'mill-keystore-v1') {
      try {
        await decryptVaultPayloadV1<unknown>(rawVault, password);
        return true;
      } catch {
        return false;
      }
    }

    const slots = rawVault.slots.filter((s) => s.type === 'password');
    for (const slot of slots) {
      let rawDek: Uint8Array<ArrayBuffer> | null = null;
      try {
        const unwrapped = await unwrapDekFromPasswordSlot(slot, password);
        rawDek = unwrapped.rawDek;
        await verifyDekAgainstVault(rawVault, unwrapped.dek);
        return true;
      } catch {
        // Try next slot if any.
      } finally {
        zeroBytes(rawDek);
      }
    }
    return false;
  }

  /**
   * Atomic password rotation: re-wraps only the 32-byte DEK in the password slot without touching
   * Scruple wallet or Nostr identity ciphertexts.
   */
  async changePassword(
    currentPassword: string,
    newPassword: string,
    options?: { iterations?: number; now?: number },
  ): Promise<{ sessionKey: CryptoKey }> {
    return this.serialized(async () => {
      const rawVault = await this.loadRawEncryptedVault();
      if (!rawVault || rawVault.format !== 'mill-keystore-v2') {
        throw new Error('Unlock your vault before rotating its password');
      }

      const now = options?.now ?? Date.now();
      const { vault: nextVault, dek } = await rotateVaultV2Password(
        rawVault,
        currentPassword,
        newPassword,
        { iterations: options?.iterations, now },
      );

      await storageLocalSet(STORAGE_KEY_VAULT, nextVault, this.localArea);

      // Keep active session in sync with the unchanged DEK.
      const existingSession = await this.loadSession();
      if (existingSession) {
        const keyB64 = await exportSessionKey(dek);
        await storageSessionSet(
          STORAGE_KEY_SESSION,
          { ...existingSession, keyB64, lastActivityAt: now } satisfies EphemeralSessionRecord,
          this.sessionArea,
        );
      }

      return { sessionKey: dek };
    });
  }

  /**
   * Attempt to restore an active unlocked session from RAM-only `storage.session`.
   * Validates the restored DEK against `vault.verifier` and automatically clears expired sessions.
   */
  async restoreSession(
    now: number = Date.now(),
  ): Promise<{ payload: VaultPayloadV2; sessionKey: CryptoKey } | null> {
    return this.serialized(async () => {
      const [rawVault, session, meta] = await Promise.all([
        this.loadRawEncryptedVault(),
        this.loadSession(),
        this.loadPublicMetadata(),
      ]);

      if (!rawVault || rawVault.format !== 'mill-keystore-v2' || !session) return null;

      if (meta.autoLockMinutes > 0) {
        const elapsedMs = now - session.lastActivityAt;
        if (elapsedMs >= meta.autoLockMinutes * 60_000) {
          await storageSessionRemove(STORAGE_KEY_SESSION, this.sessionArea);
          return null;
        }
      }

      try {
        const sessionKey = await importSessionKey(session.keyB64);
        const { scrupleWallets, nostrIdentities } = await decryptVaultV2WithDek<
          WalletSecretRecord,
          NostrIdentitySecretRecord
        >(rawVault, sessionKey);
        const payload = migrateVaultPayload({
          schemaVersion: 2,
          scrupleWallets,
          nostrIdentities,
        });
        return { payload, sessionKey };
      } catch {
        await storageSessionRemove(STORAGE_KEY_SESSION, this.sessionArea);
        return null;
      }
    });
  }

  async persistUnlockedPayload(
    payload: VaultPayloadV2,
    sessionKey: CryptoKey,
    now: number = Date.now(),
  ): Promise<PublicMetadata> {
    return this.serialized(async () => {
      const existing = await this.loadRawEncryptedVault();
      if (!existing || existing.format !== 'mill-keystore-v2') {
        throw new Error('Cannot update vault before v2 initialization');
      }
      const migratedPayload = migrateVaultPayload(payload);
      const updatedVault = await reencryptVaultV2ItemsWithDek(
        existing,
        {
          scrupleWallets: migratedPayload.scrupleWallets,
          nostrIdentities: migratedPayload.nostrIdentities,
        },
        sessionKey,
        now,
      );
      await storageLocalSet(STORAGE_KEY_VAULT, updatedVault, this.localArea);
      return this.syncMetadataFromPayload(migratedPayload);
    });
  }

  async wipeVault(): Promise<void> {
    return this.serialized(async () => {
      await storageSessionRemove(STORAGE_KEY_SESSION, this.sessionArea);
      await storageSessionRemove(STORAGE_KEY_PENDING_SENDS, this.sessionArea);
      await storageLocalRemove(STORAGE_KEY_VAULT, this.localArea);
      await storageLocalRemove(STORAGE_KEY_V1_BACKUP, this.localArea);
      await this.savePublicMetadataUnlocked(createDefaultPublicMetadata());
    });
  }
}
