import { describe, expect, it } from 'vitest';
import { MemoryStorageArea } from '../lib/ext';
import {
  base64ToBytes,
  bytesToBase64,
  decryptVaultV2WithDek,
  encryptVaultPayloadV1,
  encryptVaultV2,
  IV_BYTES,
  KEYSTORE_FORMAT,
  KEYSTORE_FORMAT_V1,
  KeystoreCryptoError,
  PBKDF2_ITERATIONS,
  rotateVaultV2Password,
  SALT_BYTES,
  unlockVaultV2WithPassword,
  zeroBytes,
  type EncryptedVaultV2,
} from './crypto';
import {
  DEFAULT_NOSTR_RELAYS,
  KEYSTORE_SCHEMA_VERSION,
  migrateEncryptedVaultV1,
  migrateEncryptedVaultV2,
  migratePublicMetadata,
  migrateVaultPayload,
  type NostrIdentitySecretRecord,
  type VaultPayloadV1,
  type VaultPayloadV2,
  type WalletSecretRecord,
} from './migrations';
import {
  KeystoreStore,
  STORAGE_KEY_METADATA,
  STORAGE_KEY_SESSION,
  STORAGE_KEY_V1_BACKUP,
  STORAGE_KEY_VAULT,
} from './store';

function makeSampleScrupleWallet(): WalletSecretRecord {
  return {
    id: 'xsl-w-001',
    name: 'Primary Stash',
    createdAt: 1_700_000_000_000,
    network: 'mainnet',
    derivationScheme: 'scruple-hd-v1',
    recoveryWords: Array.from({ length: 24 }, (_, i) => `word${i + 1}`),
    masterSeedHex: 'aa'.repeat(64),
    nextReceiveIndex: 2,
    nextChangeIndex: 1,
    addresses: [
      {
        index: 0,
        kind: 'receive',
        addressHashHex: 'bb'.repeat(32),
        pubkeyHex: 'cc'.repeat(83),
        address: 'xsl1ptest0000000000000000000000000000000000',
        createdAt: 1_700_000_000_000,
      },
    ],
    primaryAddress: 'xsl1ptest0000000000000000000000000000000000',
    balanceGrains: '125000000',
    immatureBalanceGrains: '0',
    backedUpAt: null,
  };
}

function makeSampleNostrIdentity(): NostrIdentitySecretRecord {
  return {
    id: 'nostr-id-001',
    name: 'Personal Nostr',
    pubkey: '11'.repeat(32),
    npub: 'npub1zygsq2g4zygsq2g4zygsq2g4zygsq2g4zygsq2g4zygsq2g4zygs2f90p3',
    privkeyHex: '22'.repeat(32),
    createdAt: 1_700_000_000_100,
    order: 0,
    relays: structuredClone(DEFAULT_NOSTR_RELAYS),
    backedUpAt: null,
  };
}

function makeSamplePayloadV2(): VaultPayloadV2 {
  return {
    schemaVersion: KEYSTORE_SCHEMA_VERSION,
    scrupleWallets: [makeSampleScrupleWallet()],
    nostrIdentities: [makeSampleNostrIdentity()],
  };
}

describe('mill-keystore-v2 crypto (DEK + Key Slots + Verifier + Atomic Rotation)', () => {
  it('encrypts and decrypts round-trip with 600,000 PBKDF2 iterations, 16B salt, 12B IV, and verifier', async () => {
    const payload = makeSamplePayloadV2();
    const { vault, dek } = await encryptVaultV2(
      {
        scrupleWallets: payload.scrupleWallets,
        nostrIdentities: payload.nostrIdentities,
      },
      'scruple-passphrase-2',
    );

    expect(vault.format).toBe(KEYSTORE_FORMAT);
    expect(vault.version).toBe(2);
    expect(vault.cipher).toBe('AES-GCM-256');
    expect(vault.slots).toHaveLength(1);
    expect(vault.slots[0]!.kdf).toBe('PBKDF2-SHA256');
    expect(vault.slots[0]!.iterations).toBe(PBKDF2_ITERATIONS);
    expect(vault.slots[0]!.iterations).toBe(600_000);
    expect(base64ToBytes(vault.slots[0]!.salt).byteLength).toBe(SALT_BYTES);
    expect(base64ToBytes(vault.slots[0]!.iv).byteLength).toBe(IV_BYTES);
    expect(vault.scrupleWallets).toHaveLength(1);
    expect(vault.nostrIdentities).toHaveLength(1);

    const unlocked = await unlockVaultV2WithPassword<WalletSecretRecord, NostrIdentitySecretRecord>(
      vault,
      'scruple-passphrase-2',
    );
    expect(unlocked.scrupleWallets).toEqual(payload.scrupleWallets);
    expect(unlocked.nostrIdentities).toEqual(payload.nostrIdentities);

    // Direct DEK decryption validates verifier + items.
    const fromDek = await decryptVaultV2WithDek<WalletSecretRecord, NostrIdentitySecretRecord>(
      vault,
      dek,
    );
    expect(fromDek.scrupleWallets).toEqual(payload.scrupleWallets);
    expect(fromDek.nostrIdentities).toEqual(payload.nostrIdentities);
  }, 15_000);

  it('rotates password atomically without touching Scruple or Nostr item ciphertexts', async () => {
    const payload = makeSamplePayloadV2();
    const { vault } = await encryptVaultV2(
      {
        scrupleWallets: payload.scrupleWallets,
        nostrIdentities: payload.nostrIdentities,
      },
      'old-vault-pass',
      { iterations: 100_000 },
    );

    const { vault: rotated } = await rotateVaultV2Password(
      vault,
      'old-vault-pass',
      'new-vault-pass-99',
      { iterations: 100_000 },
    );

    // Slot was re-wrapped with fresh salt and IV.
    expect(rotated.slots[0]!.salt).not.toBe(vault.slots[0]!.salt);
    expect(rotated.slots[0]!.iv).not.toBe(vault.slots[0]!.iv);
    expect(rotated.slots[0]!.wrappedDek).not.toBe(vault.slots[0]!.wrappedDek);

    // Item ciphertexts and verifier are untouched (atomic DEK slot rotation).
    expect(rotated.verifier).toEqual(vault.verifier);
    expect(rotated.scrupleWallets).toEqual(vault.scrupleWallets);
    expect(rotated.nostrIdentities).toEqual(vault.nostrIdentities);

    // Old password fails; new password unlocks full payload.
    await expect(unlockVaultV2WithPassword(rotated, 'old-vault-pass')).rejects.toMatchObject({
      name: 'KeystoreCryptoError',
      code: 'INVALID_PASSWORD_OR_TAMPERED',
    });

    const unlocked = await unlockVaultV2WithPassword<WalletSecretRecord, NostrIdentitySecretRecord>(
      rotated,
      'new-vault-pass-99',
    );
    expect(unlocked.scrupleWallets).toEqual(payload.scrupleWallets);
    expect(unlocked.nostrIdentities).toEqual(payload.nostrIdentities);
  });

  it('rejects wrong password and tampered slot, verifier, or item ciphertexts', async () => {
    const payload = makeSamplePayloadV2();
    const { vault } = await encryptVaultV2(
      {
        scrupleWallets: payload.scrupleWallets,
        nostrIdentities: payload.nostrIdentities,
      },
      'tamper-pass-2',
      { iterations: 100_000 },
    );

    await expect(unlockVaultV2WithPassword(vault, 'wrong-password')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );

    // Tamper verifier
    const vBytes = base64ToBytes(vault.verifier.ciphertext);
    vBytes[0] = (vBytes[0] ?? 0) ^ 0x01;
    const tamperedVerifier: EncryptedVaultV2 = {
      ...vault,
      verifier: { ...vault.verifier, ciphertext: bytesToBase64(vBytes) },
    };
    await expect(unlockVaultV2WithPassword(tamperedVerifier, 'tamper-pass-2')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );

    // Tamper Scruple wallet item ciphertext
    const wBytes = base64ToBytes(vault.scrupleWallets[0]!.encrypted.ciphertext);
    wBytes[0] = (wBytes[0] ?? 0) ^ 0xff;
    const tamperedItem: EncryptedVaultV2 = {
      ...vault,
      scrupleWallets: [
        {
          ...vault.scrupleWallets[0]!,
          encrypted: {
            ...vault.scrupleWallets[0]!.encrypted,
            ciphertext: bytesToBase64(wBytes),
          },
        },
      ],
    };
    await expect(unlockVaultV2WithPassword(tamperedItem, 'tamper-pass-2')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );

    // Tamper slot AAD (iterations mismatch)
    const tamperedSlot: EncryptedVaultV2 = {
      ...vault,
      slots: [{ ...vault.slots[0]!, iterations: 100_001 }],
    };
    await expect(unlockVaultV2WithPassword(tamperedSlot, 'tamper-pass-2')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );
  });

  it('zeroes sensitive byte buffers in place', () => {
    const secret = new Uint8Array([1, 2, 3, 4, 255, 128]);
    zeroBytes(secret);
    expect([...secret]).toEqual([0, 0, 0, 0, 0, 0]);
  });
});

describe('mill-keystore-v2 migrations, v1->v2 one-cycle backup, and storage separation', () => {
  it('migrates legacy v1 vault automatically on unlock and clears one-cycle backup on next v2 unlock', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    const store = new KeystoreStore({ localArea, sessionArea });

    const v1Payload: VaultPayloadV1 = {
      schemaVersion: 1,
      wallets: [makeSampleScrupleWallet()],
    };
    const { blob: v1Blob } = await encryptVaultPayloadV1(v1Payload, 'legacy-pass-1', {
      iterations: 100_000,
    });
    expect(v1Blob.format).toBe(KEYSTORE_FORMAT_V1);

    // Seed storage.local with legacy v1 blob
    await localArea.set({ [STORAGE_KEY_VAULT]: v1Blob });

    // First unlock migrates v1 -> v2 and writes mill_keystore_v1_backup
    const firstUnlock = await store.unlockVault('legacy-pass-1');
    expect(firstUnlock.migratedFromV1).toBe(true);
    expect(firstUnlock.payload.schemaVersion).toBe(2);
    expect(firstUnlock.payload.scrupleWallets).toHaveLength(1);
    expect(firstUnlock.payload.nostrIdentities).toEqual([]);

    const dumpAfterFirst = await localArea.get(null);
    expect((dumpAfterFirst[STORAGE_KEY_VAULT] as EncryptedVaultV2).format).toBe(KEYSTORE_FORMAT);
    expect(dumpAfterFirst[STORAGE_KEY_V1_BACKUP]).toEqual(v1Blob);

    // Second native v2 unlock clears the one-cycle backup automatically
    await store.clearSession();
    const secondUnlock = await store.unlockVault('legacy-pass-1');
    expect(secondUnlock.migratedFromV1).toBe(false);
    expect(secondUnlock.payload.scrupleWallets[0]?.primaryAddress).toBe(
      v1Payload.wallets[0]?.primaryAddress,
    );

    const dumpAfterSecond = await localArea.get(null);
    expect(dumpAfterSecond[STORAGE_KEY_V1_BACKUP]).toBeUndefined();
  });

  it('migrates legacy v0 envelopes/payloads and rejects unknown future versions', () => {
    const migratedV1 = migrateEncryptedVaultV1({
      salt: bytesToBase64(new Uint8Array(SALT_BYTES)),
      iv: bytesToBase64(new Uint8Array(IV_BYTES)),
      ciphertext: bytesToBase64(new Uint8Array(32)),
    });
    expect(migratedV1.format).toBe(KEYSTORE_FORMAT_V1);
    expect(migratedV1.version).toBe(1);
    expect(migratedV1.iterations).toBe(PBKDF2_ITERATIONS);

    const migratedPayload = migrateVaultPayload({
      wallets: [
        {
          id: 'legacy-1',
          name: 'Legacy Wallet',
          network: 'regtest',
          recoveryWords: ['grain', 'mill'],
          primaryAddress: 'xsl1qlegacy',
        },
      ],
    });
    expect(migratedPayload.schemaVersion).toBe(2);
    expect(migratedPayload.scrupleWallets[0]?.derivationScheme).toBe('scruple-hd-v1');
    expect(migratedPayload.scrupleWallets[0]?.network).toBe('devnet');
    expect(migratedPayload.nostrIdentities).toEqual([]);

    expect(() => migrateEncryptedVaultV2({ format: KEYSTORE_FORMAT, version: 99 })).toThrow(
      KeystoreCryptoError,
    );
    expect(() => migrateVaultPayload({ schemaVersion: 99, scrupleWallets: [] })).toThrow(
      KeystoreCryptoError,
    );
  });

  it('normalizes partial public metadata safely including nostrIdentities', () => {
    const meta = migratePublicMetadata({
      theme: 'light',
      unit: 'grains',
      network: 'regtest',
      autoLockMinutes: 99999,
    });
    expect(meta.schemaVersion).toBe(2);
    expect(meta.theme).toBe('light');
    expect(meta.unit).toBe('grains');
    expect(meta.network).toBe('devnet');
    expect(meta.autoLockMinutes).toBe(15);
    expect(meta.nostrIdentities).toEqual([]);
    expect(migratePublicMetadata({ theme: 'pitch' }).theme).toBe('pitch');
    expect(migratePublicMetadata({ theme: 'sepia' }).theme).toBe('dark');
    expect(meta.activeNostrId).toBeNull();
    expect(meta.activeNodeId).toBe('electrum-mainnet');

    // Migrates legacy read-only Explorer profiles to Scruple Electrum while preserving local nodes.
    const migratedExplorer = migratePublicMetadata({
      activeNodeId: 'explorer-mainnet',
      nodeProfiles: [
        {
          id: 'local-mainnet',
          label: 'Local Scruple Node',
          url: 'http://127.0.0.1:18332',
          network: 'mainnet',
          mode: 'rpc',
          rpcToken: 'abc123',
        },
        {
          id: 'explorer-mainnet',
          label: 'Scruple Explorer',
          url: 'https://explorer.scruple.money',
          network: 'mainnet',
          mode: 'explorer-readonly',
        },
      ],
    });
    expect(migratedExplorer.activeNodeId).toBe('electrum-mainnet');
    expect(migratedExplorer.nodeProfiles).toContainEqual({
      id: 'electrum-mainnet',
      label: 'Scruple Electrum',
      url: 'https://electrum.scruple.money',
      network: 'mainnet',
      mode: 'electrum',
    });
    expect(migratedExplorer.nodeProfiles.some((p) => p.id === 'explorer-mainnet')).toBe(false);

    // Users already configured on a local node keep it active and still gain the Electrum profile.
    const preservedLocal = migratePublicMetadata({
      activeNodeId: 'local-mainnet',
      nodeProfiles: [
        {
          id: 'local-mainnet',
          label: 'Local Scruple Node',
          url: 'http://127.0.0.1:18332',
          network: 'mainnet',
          mode: 'rpc',
          rpcToken: 'abc123',
        },
      ],
    });
    expect(preservedLocal.activeNodeId).toBe('local-mainnet');
    expect(preservedLocal.nodeProfiles[0]?.id).toBe('electrum-mainnet');
    expect(preservedLocal.nodeProfiles.find((p) => p.id === 'local-mainnet')?.rpcToken).toBe('abc123');
  });

  it('separates encrypted vault, public metadata, and RAM-only session key with zero secret leakage', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    const store = new KeystoreStore({ localArea, sessionArea });

    await store.createVault('storage-sep-pass', makeSamplePayloadV2(), { iterations: 100_000 });

    const localDump = await localArea.get(null);
    const sessionDump = await sessionArea.get(null);

    expect(localDump[STORAGE_KEY_VAULT]).toBeDefined();
    expect(localDump[STORAGE_KEY_METADATA]).toBeDefined();
    expect(localDump[STORAGE_KEY_SESSION]).toBeUndefined();
    expect(sessionDump[STORAGE_KEY_SESSION]).toBeDefined();

    // Neither Scruple secrets nor Nostr private keys may ever appear in public metadata.
    const serializedMeta = JSON.stringify(localDump[STORAGE_KEY_METADATA]);
    expect(serializedMeta).not.toContain('word1');
    expect(serializedMeta).not.toContain('recoveryWords');
    expect(serializedMeta).not.toContain('masterSeedHex');
    expect(serializedMeta).not.toContain('aa'.repeat(64));
    expect(serializedMeta).not.toContain('privkeyHex');
    expect(serializedMeta).not.toContain('22'.repeat(32));

    // Session restoration validates verifier and restores both collections.
    const restored = await store.restoreSession();
    expect(restored?.payload.scrupleWallets).toHaveLength(1);
    expect(restored?.payload.nostrIdentities).toHaveLength(1);

    // Password change through store keeps session active and updates password atomically.
    expect(await store.verifyPassword('storage-sep-pass')).toBe(true);
    expect(await store.verifyPassword('wrong-pass')).toBe(false);
    await store.changePassword('storage-sep-pass', 'rotated-pass-123', { iterations: 100_000 });
    expect(await store.verifyPassword('storage-sep-pass')).toBe(false);
    expect(await store.verifyPassword('rotated-pass-123')).toBe(true);

    await store.clearSession();
    expect(await store.loadSession()).toBeNull();
  });
});
