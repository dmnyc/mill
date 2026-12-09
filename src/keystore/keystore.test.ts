import { describe, expect, it } from 'vitest';
import { MemoryStorageArea } from '../lib/ext';
import {
  base64ToBytes,
  bytesToBase64,
  decryptVaultPayload,
  encryptVaultPayload,
  IV_BYTES,
  KEYSTORE_FORMAT,
  KeystoreCryptoError,
  PBKDF2_ITERATIONS,
  reencryptVaultWithKey,
  SALT_BYTES,
} from './crypto';
import {
  KEYSTORE_SCHEMA_VERSION,
  migrateEncryptedVault,
  migratePublicMetadata,
  migrateVaultPayload,
  type VaultPayloadV1,
} from './migrations';
import {
  KeystoreStore,
  STORAGE_KEY_METADATA,
  STORAGE_KEY_SESSION,
  STORAGE_KEY_VAULT,
} from './store';

function makeSamplePayload(): VaultPayloadV1 {
  return {
    schemaVersion: KEYSTORE_SCHEMA_VERSION,
    wallets: [
      {
        id: 'xsl-w-001',
        name: 'Primary Harvest',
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
      },
    ],
  };
}

describe('mill-keystore-v1 crypto (PBKDF2-600k + AES-GCM-256)', () => {
  it('encrypts and decrypts round-trip with 600,000 PBKDF2 iterations, 16B salt, and 12B IV', async () => {
    const payload = makeSamplePayload();
    const { blob, sessionKey } = await encryptVaultPayload(payload, 'scruple-passphrase-1');

    expect(blob.format).toBe(KEYSTORE_FORMAT);
    expect(blob.version).toBe(1);
    expect(blob.kdf).toBe('PBKDF2-SHA256');
    expect(blob.iterations).toBe(PBKDF2_ITERATIONS);
    expect(blob.iterations).toBe(600_000);
    expect(blob.cipher).toBe('AES-GCM-256');
    expect(base64ToBytes(blob.salt).byteLength).toBe(SALT_BYTES);
    expect(base64ToBytes(blob.iv).byteLength).toBe(IV_BYTES);

    const decrypted = await decryptVaultPayload<VaultPayloadV1>(blob, 'scruple-passphrase-1');
    expect(decrypted.payload).toEqual(payload);

    // Re-encrypting with active sessionKey uses a fresh 12-byte IV.
    const reencrypted = await reencryptVaultWithKey(payload, blob, sessionKey);
    expect(reencrypted.iv).not.toBe(blob.iv);
    expect(reencrypted.salt).toBe(blob.salt);
    const decryptedAfterReencrypt = await decryptVaultPayload<VaultPayloadV1>(
      reencrypted,
      'scruple-passphrase-1',
    );
    expect(decryptedAfterReencrypt.payload).toEqual(payload);
  }, 15_000);

  it('rejects wrong password with KeystoreCryptoError', async () => {
    const { blob } = await encryptVaultPayload(makeSamplePayload(), 'correct-horse-grain', {
      iterations: 100_000,
    });

    await expect(decryptVaultPayload(blob, 'wrong-password')).rejects.toMatchObject({
      name: 'KeystoreCryptoError',
      code: 'INVALID_PASSWORD_OR_TAMPERED',
    });
  });

  it('rejects tampered ciphertext, IV, salt, or AAD header fields', async () => {
    const { blob } = await encryptVaultPayload(makeSamplePayload(), 'tamper-test-pass', {
      iterations: 100_000,
    });

    // 1. Flip a bit in ciphertext
    const ctBytes = base64ToBytes(blob.ciphertext);
    ctBytes[0] = (ctBytes[0] ?? 0) ^ 0x01;
    const tamperedCt = { ...blob, ciphertext: bytesToBase64(ctBytes) };
    await expect(decryptVaultPayload(tamperedCt, 'tamper-test-pass')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );

    // 2. Flip a bit in IV
    const ivBytes = base64ToBytes(blob.iv);
    ivBytes[0] = (ivBytes[0] ?? 0) ^ 0xff;
    const tamperedIv = { ...blob, iv: bytesToBase64(ivBytes) };
    await expect(decryptVaultPayload(tamperedIv, 'tamper-test-pass')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );

    // 3. Flip a bit in salt
    const saltBytes = base64ToBytes(blob.salt);
    saltBytes[0] = (saltBytes[0] ?? 0) ^ 0x80;
    const tamperedSalt = { ...blob, salt: bytesToBase64(saltBytes) };
    await expect(decryptVaultPayload(tamperedSalt, 'tamper-test-pass')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );

    // 4. Tamper with authenticated version header (AAD)
    const tamperedVersion = { ...blob, version: 2 };
    await expect(decryptVaultPayload(tamperedVersion, 'tamper-test-pass')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );
  });
});

describe('mill-keystore-v1 schema migrations and storage separation', () => {
  it('migrates legacy v0 vault envelope and payload into v1 and rejects unknown future versions', () => {
    const migratedBlob = migrateEncryptedVault({
      salt: bytesToBase64(new Uint8Array(SALT_BYTES)),
      iv: bytesToBase64(new Uint8Array(IV_BYTES)),
      ciphertext: bytesToBase64(new Uint8Array(32)),
    });
    expect(migratedBlob.format).toBe(KEYSTORE_FORMAT);
    expect(migratedBlob.version).toBe(1);
    expect(migratedBlob.iterations).toBe(PBKDF2_ITERATIONS);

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
    expect(migratedPayload.schemaVersion).toBe(1);
    expect(migratedPayload.wallets[0]?.derivationScheme).toBe('scruple-hd-v1');
    expect(migratedPayload.wallets[0]?.network).toBe('devnet');
    expect(migratedPayload.wallets[0]?.nextReceiveIndex).toBe(2);
    expect(migratedPayload.wallets[0]?.nextChangeIndex).toBe(1);
    expect(migratedPayload.wallets[0]?.balanceGrains).toBe('0');

    expect(() => migrateEncryptedVault({ format: KEYSTORE_FORMAT, version: 99 })).toThrow(
      KeystoreCryptoError,
    );
    expect(() => migrateVaultPayload({ schemaVersion: 99, wallets: [] })).toThrow(
      KeystoreCryptoError,
    );
  });

  it('normalizes partial public metadata safely', () => {
    const meta = migratePublicMetadata({
      theme: 'light',
      unit: 'grains',
      network: 'regtest',
      autoLockMinutes: 99999, // invalid -> fallback to default 15
    });
    expect(meta.theme).toBe('light');
    expect(meta.unit).toBe('grains');
    expect(meta.network).toBe('devnet');
    expect(meta.autoLockMinutes).toBe(15);
    expect(meta.nodeProfiles.length).toBeGreaterThan(0);
    expect(meta.poolProfiles.length).toBeGreaterThan(0);
  });

  it('separates encrypted vault, public metadata, and RAM-only session key across storage areas', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    const store = new KeystoreStore({ localArea, sessionArea });

    await store.createVault('storage-sep-pass', makeSamplePayload(), { iterations: 100_000 });

    const localDump = await localArea.get(null);
    const sessionDump = await sessionArea.get(null);

    expect(localDump[STORAGE_KEY_VAULT]).toBeDefined();
    expect(localDump[STORAGE_KEY_METADATA]).toBeDefined();
    expect(localDump[STORAGE_KEY_SESSION]).toBeUndefined();
    expect(sessionDump[STORAGE_KEY_SESSION]).toBeDefined();

    // Recovery words and master seed must never leak into public metadata.
    const serializedMeta = JSON.stringify(localDump[STORAGE_KEY_METADATA]);
    expect(serializedMeta).not.toContain('word1');
    expect(serializedMeta).not.toContain('recoveryWords');
    expect(serializedMeta).not.toContain('masterSeedHex');
    expect(serializedMeta).not.toContain('aa'.repeat(64));

    await store.clearSession();
    expect(await store.loadSession()).toBeNull();
  });
});
