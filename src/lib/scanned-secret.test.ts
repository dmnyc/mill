import { describe, expect, it } from 'vitest';
import { MemoryStorageArea } from './ext';
import {
  claimScannedSecret,
  DICE_PHRASE_TTL_MS,
  discardExpiredScannedSecret,
  discardScannedSecret,
  hasScannedSecret,
  parkScannedSecret,
  SCANNED_SECRET_TTL_MS,
  STORAGE_KEY_SCANNED_SECRET,
} from './scanned-secret';

describe('scanned secret handoff', () => {
  it('hands a fresh secret over exactly once', async () => {
    const area = new MemoryStorageArea();
    await parkScannedSecret('seed-phrase', 'words', 1_000, area);
    expect(await claimScannedSecret('seed-phrase', 2_000, area)).toBe('words');
    expect(await claimScannedSecret('seed-phrase', 2_001, area)).toBeNull();
    expect((await area.get(STORAGE_KEY_SCANNED_SECRET))[STORAGE_KEY_SCANNED_SECRET]).toBeUndefined();
  });

  it('leaves a secret parked for another purpose in place', async () => {
    const area = new MemoryStorageArea();
    await parkScannedSecret('nostr-secret', 'nsec1example', 1_000, area);
    expect(await claimScannedSecret('seed-phrase', 2_000, area)).toBeNull();
    expect(await claimScannedSecret('nostr-secret', 2_000, area)).toBe('nsec1example');
  });

  it('gives a dice phrase longer to be picked up than a scan', async () => {
    const area = new MemoryStorageArea();
    await parkScannedSecret('dice-phrase', 'words', 1_000, area);
    expect(await claimScannedSecret('dice-phrase', 1_000 + SCANNED_SECRET_TTL_MS + 1, area)).toBe(
      'words',
    );
    await parkScannedSecret('dice-phrase', 'words', 1_000, area);
    expect(await claimScannedSecret('dice-phrase', 1_000 + DICE_PHRASE_TTL_MS + 1, area)).toBeNull();
  });

  it('discards an expired secret unread', async () => {
    const area = new MemoryStorageArea();
    await parkScannedSecret('seed-phrase', 'words', 1_000, area);
    const late = 1_000 + SCANNED_SECRET_TTL_MS + 1;
    expect(await claimScannedSecret('seed-phrase', late, area)).toBeNull();
    expect((await area.get(STORAGE_KEY_SCANNED_SECRET))[STORAGE_KEY_SCANNED_SECRET]).toBeUndefined();
  });

  it('treats a record from the future as expired', async () => {
    const area = new MemoryStorageArea();
    await parkScannedSecret('seed-phrase', 'words', 10_000, area);
    expect(await claimScannedSecret('seed-phrase', 5_000, area)).toBeNull();
  });

  it('can be discarded explicitly', async () => {
    const area = new MemoryStorageArea();
    await parkScannedSecret('seed-phrase', 'words', 1_000, area);
    await discardScannedSecret(area);
    expect(await claimScannedSecret('seed-phrase', 1_500, area)).toBeNull();
  });

  it('peeks at a waiting dice phrase without claiming it', async () => {
    const area = new MemoryStorageArea();
    expect(await hasScannedSecret('dice-phrase', 1_000, area)).toBe(false);
    await parkScannedSecret('dice-phrase', 'words', 1_000, area);
    expect(await hasScannedSecret('seed-phrase', 2_000, area)).toBe(false);
    expect(await hasScannedSecret('dice-phrase', 2_000, area)).toBe(true);
    // Peeking left it in place for the screen that claims it.
    expect(await claimScannedSecret('dice-phrase', 3_000, area)).toBe('words');
    expect(await hasScannedSecret('dice-phrase', 3_001, area)).toBe(false);
  });

  it('does not report an expired dice phrase as waiting', async () => {
    const area = new MemoryStorageArea();
    await parkScannedSecret('dice-phrase', 'words', 1_000, area);
    expect(await hasScannedSecret('dice-phrase', 1_000 + DICE_PHRASE_TTL_MS + 1, area)).toBe(false);
  });

  it('cleanup removes only an expired secret', async () => {
    const area = new MemoryStorageArea();
    await parkScannedSecret('dice-phrase', 'words', 1_000, area);
    await discardExpiredScannedSecret(1_000 + DICE_PHRASE_TTL_MS - 1, area);
    expect(await hasScannedSecret('dice-phrase', 1_000 + DICE_PHRASE_TTL_MS - 1, area)).toBe(true);
    await discardExpiredScannedSecret(1_000 + DICE_PHRASE_TTL_MS + 1, area);
    expect((await area.get(STORAGE_KEY_SCANNED_SECRET))[STORAGE_KEY_SCANNED_SECRET]).toBeUndefined();
  });
});
