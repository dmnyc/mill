/**
 * Encrypted persistence for eCash wallet state.
 *
 * The SDK keeps one JSON state blob per wallet (federations, notes, HD counters,
 * pending quotes, and the master seed). Mill stores it in `storage.local`, encrypted
 * under the vault DEK with AES-GCM and bound to its key by AAD, exactly like vault items.
 * Writes are serialized per key so the counter watermark only ever moves forward.
 */
import {
  decryptJsonItemWithDek,
  encryptJsonItemWithDek,
  type EncryptedField,
} from '../keystore/crypto';
import type { StorageAreaLike } from '../lib/ext';

export const ECASH_STATE_KEY_PREFIX = 'mill:ecash:';
export const ECASH_STATE_FORMAT = 'mill-ecash-state-v1' as const;

interface StoredEcashState {
  format: typeof ECASH_STATE_FORMAT;
  updatedAt: number;
  field: EncryptedField;
}

export function ecashWalletKey(walletId: string, network: string): string {
  return `${walletId}:${network}`;
}

function storageKeyFor(walletKey: string): string {
  return `${ECASH_STATE_KEY_PREFIX}${walletKey}`;
}

export class EcashStateStore {
  private readonly queues = new Map<string, Promise<void>>();

  constructor(
    private readonly area: StorageAreaLike,
    private readonly getDek: () => CryptoKey | null,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private requireDek(): CryptoKey {
    const dek = this.getDek();
    if (!dek) throw new Error('Unlock Mill to use eCash');
    return dek;
  }

  async load(walletKey: string): Promise<string | null> {
    await this.queues.get(walletKey);
    const key = storageKeyFor(walletKey);
    const stored = (await this.area.get(key))[key] as StoredEcashState | undefined;
    if (!stored) return null;
    if (stored.format !== ECASH_STATE_FORMAT || !stored.field) {
      throw new Error('Unrecognized eCash state format');
    }
    const { json } = await decryptJsonItemWithDek<{ json: string }>(
      'ecash',
      walletKey,
      stored.field,
      this.requireDek(),
    );
    return json;
  }

  /** Persist (or with `null`, delete) a wallet's state. Resolves once durably written. */
  save(walletKey: string, json: string | null): Promise<void> {
    const prev = this.queues.get(walletKey) ?? Promise.resolve();
    const run = prev.then(async () => {
      const key = storageKeyFor(walletKey);
      if (json === null) {
        await this.area.remove(key);
        return;
      }
      const field = await encryptJsonItemWithDek('ecash', walletKey, { json }, this.requireDek());
      const record: StoredEcashState = { format: ECASH_STATE_FORMAT, updatedAt: this.now(), field };
      await this.area.set({ [key]: record });
    });
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    this.queues.set(walletKey, settled);
    void settled.then(() => {
      if (this.queues.get(walletKey) === settled) this.queues.delete(walletKey);
    });
    return run;
  }

  async listWalletKeys(): Promise<string[]> {
    const all = await this.area.get(null);
    return Object.keys(all)
      .filter((k) => k.startsWith(ECASH_STATE_KEY_PREFIX))
      .map((k) => k.slice(ECASH_STATE_KEY_PREFIX.length));
  }

  /** Remove every eCash state blob (vault reset, or a vault re-created under a new DEK). */
  async wipeAll(): Promise<void> {
    const keys = await this.listWalletKeys();
    if (keys.length > 0) await this.area.remove(keys.map(storageKeyFor));
  }

  /** Remove all eCash state for one wallet across networks. */
  async wipeWallet(walletId: string): Promise<void> {
    const keys = (await this.listWalletKeys()).filter((k) => k.startsWith(`${walletId}:`));
    if (keys.length > 0) await this.area.remove(keys.map(storageKeyFor));
  }
}
