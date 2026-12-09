export const KEYSTORE_FORMAT = 'mill-keystore-v1' as const;
export const KEYSTORE_SCHEMA_VERSION = 1 as const;
export const PBKDF2_ITERATIONS = 600_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;

export interface EncryptedVaultBlob {
  format: typeof KEYSTORE_FORMAT;
  version: number;
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  cipher: 'AES-GCM-256';
  salt: string; // base64 (16 bytes)
  iv: string; // base64 (12 bytes)
  ciphertext: string; // base64 (ciphertext + 16-byte GCM tag)
  createdAt: number;
  updatedAt: number;
}

export class KeystoreCryptoError extends Error {
  readonly code: 'INVALID_PASSWORD_OR_TAMPERED' | 'INVALID_FORMAT' | 'WEAK_PARAMETERS';

  constructor(
    code: 'INVALID_PASSWORD_OR_TAMPERED' | 'INVALID_FORMAT' | 'WEAK_PARAMETERS',
    message: string,
  ) {
    super(message);
    this.name = 'KeystoreCryptoError';
    this.code = code;
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function getCrypto(): Crypto {
  if (!globalThis.crypto?.subtle) {
    throw new Error('WebCrypto SubtleCrypto is unavailable in this environment');
  }
  return globalThis.crypto;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

export function base64ToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  let binary: string;
  try {
    binary = atob(encoded);
  } catch {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Invalid base64 encoding in keystore');
  }
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(length);
  const bytes = new Uint8Array(buffer);
  getCrypto().getRandomValues(bytes);
  return bytes;
}

function buildAad(format: string, version: number, iterations: number): Uint8Array<ArrayBuffer> {
  const encoded = textEncoder.encode(`${format}:v${version}:pbkdf2-${iterations}`);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buffer);
  view.set(encoded);
  return view;
}

export async function deriveAesKeyFromPassword(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number = PBKDF2_ITERATIONS,
  extractable = true,
): Promise<CryptoKey> {
  if (password.length === 0) {
    throw new KeystoreCryptoError('WEAK_PARAMETERS', 'Vault password cannot be empty');
  }
  if (salt.byteLength !== SALT_BYTES) {
    throw new KeystoreCryptoError('INVALID_FORMAT', `Salt must be ${SALT_BYTES} bytes`);
  }
  if (!Number.isInteger(iterations) || iterations < 100_000) {
    throw new KeystoreCryptoError(
      'WEAK_PARAMETERS',
      'PBKDF2 iteration count is below minimum security threshold',
    );
  }

  const subtle = getCrypto().subtle;
  const passwordKey = await subtle.importKey(
    'raw',
    textEncoder.encode(password),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    passwordKey,
    {
      name: 'AES-GCM',
      length: 256,
    },
    extractable,
    ['encrypt', 'decrypt'],
  );
}

export async function exportSessionKey(key: CryptoKey): Promise<string> {
  const raw = await getCrypto().subtle.exportKey('raw', key);
  return bytesToBase64(new Uint8Array(raw));
}

export async function importSessionKey(encodedKey: string): Promise<CryptoKey> {
  const raw = base64ToBytes(encodedKey);
  if (raw.byteLength !== 32) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Session key must be 256 bits');
  }
  return getCrypto().subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptVaultPayload<T>(
  payload: T,
  password: string,
  options?: {
    iterations?: number;
    createdAt?: number;
    now?: number;
  },
): Promise<{ blob: EncryptedVaultBlob; sessionKey: CryptoKey }> {
  const iterations = options?.iterations ?? PBKDF2_ITERATIONS;
  const now = options?.now ?? Date.now();
  const createdAt = options?.createdAt ?? now;
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);

  const sessionKey = await deriveAesKeyFromPassword(password, salt, iterations, true);
  const plaintext = textEncoder.encode(JSON.stringify(payload));
  const aad = buildAad(KEYSTORE_FORMAT, KEYSTORE_SCHEMA_VERSION, iterations);

  const encrypted = await getCrypto().subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: aad,
    },
    sessionKey,
    plaintext,
  );

  const blob: EncryptedVaultBlob = {
    format: KEYSTORE_FORMAT,
    version: KEYSTORE_SCHEMA_VERSION,
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-GCM-256',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    createdAt,
    updatedAt: now,
  };

  return { blob, sessionKey };
}

export async function reencryptVaultWithKey<T>(
  payload: T,
  existingBlob: EncryptedVaultBlob,
  sessionKey: CryptoKey,
  now: number = Date.now(),
): Promise<EncryptedVaultBlob> {
  // Always generate a fresh 12-byte random IV for every AES-GCM encryption.
  const iv = randomBytes(IV_BYTES);
  const plaintext = textEncoder.encode(JSON.stringify(payload));
  const aad = buildAad(existingBlob.format, existingBlob.version, existingBlob.iterations);

  const encrypted = await getCrypto().subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: aad,
    },
    sessionKey,
    plaintext,
  );

  return {
    ...existingBlob,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    updatedAt: now,
  };
}

export async function decryptVaultWithKey<T>(
  blob: EncryptedVaultBlob,
  key: CryptoKey,
): Promise<T> {
  const iv = base64ToBytes(blob.iv);
  const ciphertext = base64ToBytes(blob.ciphertext);

  if (iv.byteLength !== IV_BYTES) {
    throw new KeystoreCryptoError('INVALID_FORMAT', `IV must be ${IV_BYTES} bytes`);
  }
  if (ciphertext.byteLength < 17) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Ciphertext is truncated');
  }

  const aad = buildAad(blob.format, blob.version, blob.iterations);

  let decrypted: ArrayBuffer;
  try {
    decrypted = await getCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad,
      },
      key,
      ciphertext,
    );
  } catch {
    throw new KeystoreCryptoError(
      'INVALID_PASSWORD_OR_TAMPERED',
      'Incorrect vault password or tampered keystore data',
    );
  }

  try {
    return JSON.parse(textDecoder.decode(decrypted)) as T;
  } catch {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Decrypted vault payload is not valid JSON');
  }
}

export async function decryptVaultPayload<T>(
  blob: EncryptedVaultBlob,
  password: string,
): Promise<{ payload: T; sessionKey: CryptoKey }> {
  const salt = base64ToBytes(blob.salt);
  const sessionKey = await deriveAesKeyFromPassword(password, salt, blob.iterations, true);
  const payload = await decryptVaultWithKey<T>(blob, sessionKey);
  return { payload, sessionKey };
}
