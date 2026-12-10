import { describe, expect, it } from 'vitest';
import { MemoryStorageArea } from './ext';
import {
  claimScannedSecret,
  discardScannedSecret,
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
});
