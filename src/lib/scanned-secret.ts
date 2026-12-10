import {
  getSessionStorageArea,
  storageSessionGet,
  storageSessionRemove,
  storageSessionSet,
  type StorageAreaLike,
} from './ext';

/**
 * One-time handoff for secrets scanned in the camera tab (a recovery phrase or a Nostr
 * private key). The scanner tab can't talk to the side panel directly, so it parks the
 * value in `storage.session`, which only Mill's own extension pages can read (content
 * scripts cannot). Secrets use their own key, separate from scanned addresses, so code
 * that handles addresses never sees one.
 *
 * The side panel claims a value once: claiming removes it, and anything older than
 * SCANNED_SECRET_TTL_MS is discarded unread.
 */

export const STORAGE_KEY_SCANNED_SECRET = 'mill:scanned_secret';
export const SCANNED_SECRET_TTL_MS = 90_000;

export type ScannedSecretPurpose = 'seed-phrase' | 'nostr-secret';

export interface ScannedSecretRecord {
  purpose: ScannedSecretPurpose;
  payload: string;
  detectedAt: number;
}

export async function parkScannedSecret(
  purpose: ScannedSecretPurpose,
  payload: string,
  now: number = Date.now(),
  area: StorageAreaLike = getSessionStorageArea(),
): Promise<void> {
  const record: ScannedSecretRecord = { purpose, payload, detectedAt: now };
  await storageSessionSet(STORAGE_KEY_SCANNED_SECRET, record, area);
}

/**
 * Take the parked secret for `purpose`, if there is a fresh one. A record for a
 * different purpose is left alone (another screen may be waiting for it) unless it
 * has expired, in which case it is removed.
 */
export async function claimScannedSecret(
  purpose: ScannedSecretPurpose,
  now: number = Date.now(),
  area: StorageAreaLike = getSessionStorageArea(),
): Promise<string | null> {
  const record = await storageSessionGet<ScannedSecretRecord>(STORAGE_KEY_SCANNED_SECRET, area);
  if (!record || typeof record.payload !== 'string') return null;
  const expired = !(now - record.detectedAt >= 0 && now - record.detectedAt <= SCANNED_SECRET_TTL_MS);
  if (expired) {
    await storageSessionRemove(STORAGE_KEY_SCANNED_SECRET, area);
    return null;
  }
  if (record.purpose !== purpose) return null;
  await storageSessionRemove(STORAGE_KEY_SCANNED_SECRET, area);
  return record.payload;
}

/** Drop any parked secret, e.g. when the screen waiting for it closes. */
export async function discardScannedSecret(
  area: StorageAreaLike = getSessionStorageArea(),
): Promise<void> {
  await storageSessionRemove(STORAGE_KEY_SCANNED_SECRET, area);
}
