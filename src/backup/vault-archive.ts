import {
  base64ToBytes,
  bytesToBase64,
  deriveAesKeyFromPassword,
  IV_BYTES,
  KeystoreCryptoError,
  MIN_PBKDF2_ITERATIONS,
  PBKDF2_ITERATIONS,
  randomBytes,
  SALT_BYTES,
  zeroBytes,
} from '../keystore/crypto';
import type { NostrRelayMap, ScrupleNetwork } from '../keystore/migrations';

export const VAULT_BACKUP_FORMAT = 'mill-vault-backup-v1' as const;
export const VAULT_BACKUP_VERSION = 1 as const;

export interface VaultBackupScrupleEntry {
  name: string;
  network: ScrupleNetwork;
  recoveryWords: string[];
  createdAt?: number;
}

export interface VaultBackupNostrEntry {
  name: string;
  privkeyHex: string;
  relays?: NostrRelayMap;
  createdAt?: number;
}

export interface VaultBackupPayloadV1 {
  format: typeof VAULT_BACKUP_FORMAT;
  version: typeof VAULT_BACKUP_VERSION;
  exportedAt: number;
  scrupleWallets: VaultBackupScrupleEntry[];
  nostrIdentities: VaultBackupNostrEntry[];
}

export interface EncryptedMillVaultArchive {
  format: typeof VAULT_BACKUP_FORMAT;
  version: typeof VAULT_BACKUP_VERSION;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-GCM-256';
  salt: string;
  iv: string;
  ciphertext: string;
  exportedAt: number;
  counts: {
    scrupleWallets: number;
    nostrIdentities: number;
  };
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function buildBackupAad(iterations: number): Uint8Array<ArrayBuffer> {
  const encoded = textEncoder.encode(`${VAULT_BACKUP_FORMAT}:v${VAULT_BACKUP_VERSION}:pbkdf2-${iterations}`);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buffer);
  view.set(encoded);
  return view;
}

export async function encryptVaultArchive(
  input: {
    scrupleWallets: VaultBackupScrupleEntry[];
    nostrIdentities: VaultBackupNostrEntry[];
  },
  exportPassword: string,
  options?: { iterations?: number; now?: number },
): Promise<EncryptedMillVaultArchive> {
  if (!exportPassword || exportPassword.length < 8) {
    throw new KeystoreCryptoError(
      'WEAK_PARAMETERS',
      'Backup encryption password must be at least 8 characters',
    );
  }
  if (input.scrupleWallets.length === 0 && input.nostrIdentities.length === 0) {
    throw new Error('Select at least one Scruple wallet or Nostr identity to export');
  }

  const iterations = options?.iterations ?? PBKDF2_ITERATIONS;
  const now = options?.now ?? Date.now();
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const key = await deriveAesKeyFromPassword(exportPassword, salt, iterations, false);

  const payload: VaultBackupPayloadV1 = {
    format: VAULT_BACKUP_FORMAT,
    version: VAULT_BACKUP_VERSION,
    exportedAt: now,
    scrupleWallets: input.scrupleWallets.map((w) => ({
      name: w.name,
      network: w.network,
      recoveryWords: [...w.recoveryWords],
      createdAt: w.createdAt,
    })),
    nostrIdentities: input.nostrIdentities.map((n) => ({
      name: n.name,
      privkeyHex: n.privkeyHex.toLowerCase(),
      relays: n.relays ? structuredClone(n.relays) : undefined,
      createdAt: n.createdAt,
    })),
  };

  const plaintext = textEncoder.encode(JSON.stringify(payload));
  try {
    const encrypted = await globalThis.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: buildBackupAad(iterations),
      },
      key,
      plaintext,
    );

    return {
      format: VAULT_BACKUP_FORMAT,
      version: VAULT_BACKUP_VERSION,
      kdf: 'PBKDF2-SHA256',
      iterations,
      cipher: 'AES-GCM-256',
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encrypted)),
      exportedAt: now,
      counts: {
        scrupleWallets: payload.scrupleWallets.length,
        nostrIdentities: payload.nostrIdentities.length,
      },
    };
  } finally {
    zeroBytes(plaintext);
  }
}

export async function decryptVaultArchive(
  rawArchive: string | EncryptedMillVaultArchive,
  exportPassword: string,
): Promise<VaultBackupPayloadV1> {
  let parsed: unknown;
  if (typeof rawArchive === 'string') {
    try {
      parsed = JSON.parse(rawArchive);
    } catch {
      throw new KeystoreCryptoError('INVALID_FORMAT', 'Backup file is not valid JSON');
    }
  } else {
    parsed = rawArchive;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Backup file must be a JSON object');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format !== VAULT_BACKUP_FORMAT || obj.version !== VAULT_BACKUP_VERSION) {
    throw new KeystoreCryptoError(
      'INVALID_FORMAT',
      `Unsupported Mill vault backup format: ${String(obj.format)}`,
    );
  }
  if (
    typeof obj.salt !== 'string' ||
    typeof obj.iv !== 'string' ||
    typeof obj.ciphertext !== 'string' ||
    typeof obj.iterations !== 'number' ||
    !Number.isInteger(obj.iterations) ||
    obj.iterations < MIN_PBKDF2_ITERATIONS
  ) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Backup file is missing required encryption fields');
  }

  const salt = base64ToBytes(obj.salt);
  const iv = base64ToBytes(obj.iv);
  const ciphertext = base64ToBytes(obj.ciphertext);
  if (iv.byteLength !== IV_BYTES || ciphertext.byteLength < 17) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Backup IV or ciphertext is invalid');
  }

  const key = await deriveAesKeyFromPassword(exportPassword, salt, obj.iterations, false);
  let decryptedBuf: ArrayBuffer;
  try {
    decryptedBuf = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: buildBackupAad(obj.iterations),
      },
      key,
      ciphertext,
    );
  } catch {
    throw new KeystoreCryptoError(
      'INVALID_PASSWORD_OR_TAMPERED',
      'Incorrect backup password or corrupted .mill-vault.json archive',
    );
  }

  const decryptedBytes = new Uint8Array(decryptedBuf);
  try {
    const payload = JSON.parse(textDecoder.decode(decryptedBytes)) as Partial<VaultBackupPayloadV1>;
    if (payload.format !== VAULT_BACKUP_FORMAT || payload.version !== VAULT_BACKUP_VERSION) {
      throw new KeystoreCryptoError('INVALID_FORMAT', 'Decrypted backup payload header mismatch');
    }
    return {
      format: VAULT_BACKUP_FORMAT,
      version: VAULT_BACKUP_VERSION,
      exportedAt: typeof payload.exportedAt === 'number' ? payload.exportedAt : Date.now(),
      scrupleWallets: Array.isArray(payload.scrupleWallets) ? payload.scrupleWallets : [],
      nostrIdentities: Array.isArray(payload.nostrIdentities) ? payload.nostrIdentities : [],
    };
  } catch (err) {
    if (err instanceof KeystoreCryptoError) throw err;
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Decrypted backup payload is not valid JSON');
  } finally {
    zeroBytes(decryptedBytes);
  }
}
