import {
  getAlarms,
  getSessionStorageArea,
  storageSessionGet,
  storageSessionRemove,
  storageSessionSet,
  type StorageAreaLike,
} from './ext';

/**
 * One-time handoff for secrets scanned in the camera tab (a recovery phrase, a Nostr
 * private key or an eCash token). The scanner tab can't talk to the side panel directly, so it parks the
 * value in `storage.session`, which only Mill's own extension pages can read (content
 * scripts cannot). Secrets use their own key, separate from scanned addresses, so code
 * that handles addresses never sees one.
 *
 * The side panel claims a value once: claiming removes it, and anything older than
 * SCANNED_SECRET_TTL_MS is discarded unread.
 */

export const STORAGE_KEY_SCANNED_SECRET = 'mill:scanned_secret';
export const SCANNED_SECRET_TTL_MS = 90_000;

/** Background alarm that removes a parked secret nobody claimed once it expires. */
export const SCANNED_SECRET_ALARM_NAME = 'mill:scanned-secret-expiry';

export type ScannedSecretPurpose = 'seed-phrase' | 'nostr-secret' | 'dice-phrase' | 'ecash-token';

/**
 * A dice phrase takes minutes of rolling to produce, so it waits longer for the side
 * panel than a scan (which can simply be repeated). The dice tab also keeps the rolls
 * until it is closed, so an expired handoff can be sent again.
 */
export const DICE_PHRASE_TTL_MS = 10 * 60_000;

function ttlFor(purpose: ScannedSecretPurpose): number {
  return purpose === 'dice-phrase' ? DICE_PHRASE_TTL_MS : SCANNED_SECRET_TTL_MS;
}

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
  scheduleExpiryCleanup(now + ttlFor(purpose));
}

/**
 * Ask the background worker to delete the record once it expires, so an unclaimed
 * secret doesn't sit in session memory until the browser closes. Best effort: the
 * claim path also refuses and removes expired records.
 */
function scheduleExpiryCleanup(expiresAt: number): void {
  try {
    // A small margin so the alarm never fires a moment before the record expires.
    getAlarms()?.create(SCANNED_SECRET_ALARM_NAME, { when: expiresAt + 1_000 });
  } catch {
    // No alarms API (tests, previews): nothing to schedule.
  }
}

function isFresh(record: ScannedSecretRecord, now: number): boolean {
  const age = now - record.detectedAt;
  return age >= 0 && age <= ttlFor(record.purpose);
}

/** Whether a fresh secret for `purpose` is waiting, without claiming it. */
export async function hasScannedSecret(
  purpose: ScannedSecretPurpose,
  now: number = Date.now(),
  area: StorageAreaLike = getSessionStorageArea(),
): Promise<boolean> {
  const record = await storageSessionGet<ScannedSecretRecord>(STORAGE_KEY_SCANNED_SECRET, area);
  return Boolean(
    record && typeof record.payload === 'string' && record.purpose === purpose && isFresh(record, now),
  );
}

/** Remove the parked secret if it has expired; a fresh one is left alone. */
export async function discardExpiredScannedSecret(
  now: number = Date.now(),
  area: StorageAreaLike = getSessionStorageArea(),
): Promise<void> {
  const record = await storageSessionGet<ScannedSecretRecord>(STORAGE_KEY_SCANNED_SECRET, area);
  if (!record) return;
  if (typeof record.payload !== 'string' || !isFresh(record, now)) {
    await storageSessionRemove(STORAGE_KEY_SCANNED_SECRET, area);
  }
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
  if (!isFresh(record, now)) {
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
