export const KEYSTORE_FORMAT_V1 = 'mill-keystore-v1' as const;
export const KEYSTORE_FORMAT = 'mill-keystore-v2' as const;
export const KEYSTORE_SCHEMA_VERSION = 2 as const;

export const PBKDF2_ITERATIONS = 600_000;
export const MIN_PBKDF2_ITERATIONS = 100_000;
export const SALT_BYTES = 16;
export const IV_BYTES = 12;
export const DEK_BYTES = 32;

const DEK_VERIFIER_PLAINTEXT = 'mill-keystore-v2:dek-ok';

/** Collections whose items are encrypted individually under the vault DEK (bound via AAD). */
export type VaultItemCollection = 'scruple' | 'nostr' | 'ecash';

export interface EncryptedField {
  iv: string; // base64 (12 bytes)
  ciphertext: string; // base64 (ciphertext + 16-byte GCM tag)
}

export interface PasswordKeySlot {
  id: string;
  type: 'password';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string; // base64 (16 bytes)
  iv: string; // base64 (12 bytes)
  wrappedDek: string; // base64 (32-byte raw DEK + 16-byte GCM tag)
  createdAt: number;
  updatedAt: number;
}

export interface EncryptedScrupleWalletEntry {
  id: string;
  encrypted: EncryptedField;
}

export interface EncryptedNostrIdentityEntry {
  id: string;
  pubkey: string;
  encrypted: EncryptedField;
}

export interface EncryptedVaultV2 {
  format: typeof KEYSTORE_FORMAT;
  version: typeof KEYSTORE_SCHEMA_VERSION;
  cipher: 'AES-GCM-256';
  slots: PasswordKeySlot[];
  verifier: EncryptedField;
  scrupleWallets: EncryptedScrupleWalletEntry[];
  nostrIdentities: EncryptedNostrIdentityEntry[];
  createdAt: number;
  updatedAt: number;
}

/** Legacy v1 single-blob vault envelope (kept for automatic v1 -> v2 migration). */
export interface EncryptedVaultBlobV1 {
  format: typeof KEYSTORE_FORMAT_V1;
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

export function zeroBytes(bytes: Uint8Array | null | undefined): void {
  if (!bytes) return;
  bytes.fill(0);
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

function encodeAad(label: string): Uint8Array<ArrayBuffer> {
  const encoded = textEncoder.encode(label);
  const buffer = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buffer);
  view.set(encoded);
  return view;
}

function buildV1Aad(format: string, version: number, iterations: number): Uint8Array<ArrayBuffer> {
  return encodeAad(`${format}:v${version}:pbkdf2-${iterations}`);
}

function buildSlotAad(slotId: string, iterations: number): Uint8Array<ArrayBuffer> {
  return encodeAad(`${KEYSTORE_FORMAT}:slot:${slotId}:pbkdf2-${iterations}`);
}

function buildVerifierAad(): Uint8Array<ArrayBuffer> {
  return encodeAad(`${KEYSTORE_FORMAT}:verifier`);
}

function buildItemAad(collection: VaultItemCollection, id: string): Uint8Array<ArrayBuffer> {
  return encodeAad(`${KEYSTORE_FORMAT}:item:${collection}:${id}`);
}

export async function deriveAesKeyFromPassword(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number = PBKDF2_ITERATIONS,
  extractable = false,
): Promise<CryptoKey> {
  if (password.length === 0) {
    throw new KeystoreCryptoError('WEAK_PARAMETERS', 'Vault password cannot be empty');
  }
  if (salt.byteLength !== SALT_BYTES) {
    throw new KeystoreCryptoError('INVALID_FORMAT', `Salt must be ${SALT_BYTES} bytes`);
  }
  if (!Number.isInteger(iterations) || iterations < MIN_PBKDF2_ITERATIONS) {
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

export async function importRawDek(
  rawDek: Uint8Array<ArrayBuffer>,
  extractable = true,
): Promise<CryptoKey> {
  if (rawDek.byteLength !== DEK_BYTES) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'DEK must be 256 bits (32 bytes)');
  }
  return getCrypto().subtle.importKey('raw', rawDek, { name: 'AES-GCM', length: 256 }, extractable, [
    'encrypt',
    'decrypt',
  ]);
}

export async function exportSessionKey(key: CryptoKey): Promise<string> {
  const raw = new Uint8Array(await getCrypto().subtle.exportKey('raw', key));
  try {
    return bytesToBase64(raw);
  } finally {
    zeroBytes(raw);
  }
}

export async function importSessionKey(encodedKey: string): Promise<CryptoKey> {
  const raw = base64ToBytes(encodedKey);
  try {
    if (raw.byteLength !== DEK_BYTES) {
      throw new KeystoreCryptoError('INVALID_FORMAT', 'Session key must be 256 bits');
    }
    return await importRawDek(raw, true);
  } finally {
    zeroBytes(raw);
  }
}

async function encryptFieldWithDek(
  plaintext: Uint8Array<ArrayBuffer>,
  dek: CryptoKey,
  aad: Uint8Array<ArrayBuffer>,
): Promise<EncryptedField> {
  const iv = randomBytes(IV_BYTES);
  const encrypted = await getCrypto().subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: aad,
    },
    dek,
    plaintext,
  );
  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

async function decryptFieldWithDek(
  field: EncryptedField,
  dek: CryptoKey,
  aad: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  const iv = base64ToBytes(field.iv);
  const ciphertext = base64ToBytes(field.ciphertext);
  if (iv.byteLength !== IV_BYTES) {
    throw new KeystoreCryptoError('INVALID_FORMAT', `IV must be ${IV_BYTES} bytes`);
  }
  if (ciphertext.byteLength < 17) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Ciphertext is truncated');
  }
  try {
    const decrypted = await getCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad,
      },
      dek,
      ciphertext,
    );
    return new Uint8Array(decrypted);
  } catch {
    throw new KeystoreCryptoError(
      'INVALID_PASSWORD_OR_TAMPERED',
      'Incorrect vault password or tampered keystore data',
    );
  }
}

export async function encryptJsonItemWithDek<T>(
  collection: VaultItemCollection,
  id: string,
  item: T,
  dek: CryptoKey,
): Promise<EncryptedField> {
  const raw = textEncoder.encode(JSON.stringify(item));
  const buffer = new ArrayBuffer(raw.byteLength);
  const view = new Uint8Array(buffer);
  view.set(raw);
  try {
    return await encryptFieldWithDek(view, dek, buildItemAad(collection, id));
  } finally {
    zeroBytes(raw);
    zeroBytes(view);
  }
}

export async function decryptJsonItemWithDek<T>(
  collection: VaultItemCollection,
  id: string,
  field: EncryptedField,
  dek: CryptoKey,
): Promise<T> {
  const decrypted = await decryptFieldWithDek(field, dek, buildItemAad(collection, id));
  try {
    return JSON.parse(textDecoder.decode(decrypted)) as T;
  } catch {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Decrypted vault item is not valid JSON');
  } finally {
    zeroBytes(decrypted);
  }
}

export async function createVerifierField(dek: CryptoKey): Promise<EncryptedField> {
  const encoded = textEncoder.encode(DEK_VERIFIER_PLAINTEXT);
  const buf = new ArrayBuffer(encoded.byteLength);
  const view = new Uint8Array(buf);
  view.set(encoded);
  return encryptFieldWithDek(view, dek, buildVerifierAad());
}

export async function verifyDekAgainstVault(
  vault: EncryptedVaultV2,
  dek: CryptoKey,
): Promise<void> {
  const decrypted = await decryptFieldWithDek(vault.verifier, dek, buildVerifierAad());
  try {
    const text = textDecoder.decode(decrypted);
    if (text !== DEK_VERIFIER_PLAINTEXT) {
      throw new KeystoreCryptoError(
        'INVALID_PASSWORD_OR_TAMPERED',
        'Vault DEK verifier mismatch',
      );
    }
  } finally {
    zeroBytes(decrypted);
  }
}

export async function wrapDekInPasswordSlot(
  rawDek: Uint8Array<ArrayBuffer>,
  password: string,
  options?: {
    slotId?: string;
    iterations?: number;
    createdAt?: number;
    now?: number;
  },
): Promise<PasswordKeySlot> {
  if (rawDek.byteLength !== DEK_BYTES) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'DEK must be 32 bytes');
  }
  const slotId = options?.slotId ?? 'password-primary';
  const iterations = options?.iterations ?? PBKDF2_ITERATIONS;
  const now = options?.now ?? Date.now();
  const createdAt = options?.createdAt ?? now;
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);
  const kek = await deriveAesKeyFromPassword(password, salt, iterations, false);
  const aad = buildSlotAad(slotId, iterations);

  const wrapped = await getCrypto().subtle.encrypt(
    {
      name: 'AES-GCM',
      iv,
      additionalData: aad,
    },
    kek,
    rawDek,
  );

  return {
    id: slotId,
    type: 'password',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    wrappedDek: bytesToBase64(new Uint8Array(wrapped)),
    createdAt,
    updatedAt: now,
  };
}

export async function unwrapDekFromPasswordSlot(
  slot: PasswordKeySlot,
  password: string,
): Promise<{ rawDek: Uint8Array<ArrayBuffer>; dek: CryptoKey }> {
  const salt = base64ToBytes(slot.salt);
  const iv = base64ToBytes(slot.iv);
  const wrapped = base64ToBytes(slot.wrappedDek);

  if (iv.byteLength !== IV_BYTES) {
    throw new KeystoreCryptoError('INVALID_FORMAT', `Key slot IV must be ${IV_BYTES} bytes`);
  }
  if (wrapped.byteLength !== DEK_BYTES + 16) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Wrapped DEK has unexpected length');
  }

  const kek = await deriveAesKeyFromPassword(password, salt, slot.iterations, false);
  const aad = buildSlotAad(slot.id, slot.iterations);

  let unwrapped: ArrayBuffer;
  try {
    unwrapped = await getCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad,
      },
      kek,
      wrapped,
    );
  } catch {
    throw new KeystoreCryptoError(
      'INVALID_PASSWORD_OR_TAMPERED',
      'Incorrect vault password or tampered key slot',
    );
  }

  const rawDek = new Uint8Array(unwrapped);
  const dek = await importRawDek(rawDek, true);
  return { rawDek, dek };
}

export interface VaultV2CollectionsInput<TScruple extends { id: string }, TNostr extends { id: string; pubkey: string }> {
  scrupleWallets: TScruple[];
  nostrIdentities: TNostr[];
}

export async function encryptVaultV2<
  TScruple extends { id: string },
  TNostr extends { id: string; pubkey: string },
>(
  collections: VaultV2CollectionsInput<TScruple, TNostr>,
  password: string,
  options?: {
    iterations?: number;
    createdAt?: number;
    now?: number;
  },
): Promise<{ vault: EncryptedVaultV2; dek: CryptoKey }> {
  const now = options?.now ?? Date.now();
  const createdAt = options?.createdAt ?? now;
  const rawDek = randomBytes(DEK_BYTES);

  try {
    const dek = await importRawDek(rawDek, true);
    const slot = await wrapDekInPasswordSlot(rawDek, password, {
      iterations: options?.iterations,
      createdAt,
      now,
    });
    const verifier = await createVerifierField(dek);

    const scrupleWallets: EncryptedScrupleWalletEntry[] = [];
    for (const wallet of collections.scrupleWallets) {
      scrupleWallets.push({
        id: wallet.id,
        encrypted: await encryptJsonItemWithDek('scruple', wallet.id, wallet, dek),
      });
    }

    const nostrIdentities: EncryptedNostrIdentityEntry[] = [];
    for (const identity of collections.nostrIdentities) {
      nostrIdentities.push({
        id: identity.id,
        pubkey: identity.pubkey,
        encrypted: await encryptJsonItemWithDek('nostr', identity.id, identity, dek),
      });
    }

    const vault: EncryptedVaultV2 = {
      format: KEYSTORE_FORMAT,
      version: KEYSTORE_SCHEMA_VERSION,
      cipher: 'AES-GCM-256',
      slots: [slot],
      verifier,
      scrupleWallets,
      nostrIdentities,
      createdAt,
      updatedAt: now,
    };

    return { vault, dek };
  } finally {
    zeroBytes(rawDek);
  }
}

export async function decryptVaultV2WithDek<TScruple, TNostr>(
  vault: EncryptedVaultV2,
  dek: CryptoKey,
): Promise<{ scrupleWallets: TScruple[]; nostrIdentities: TNostr[] }> {
  await verifyDekAgainstVault(vault, dek);

  const scrupleWallets: TScruple[] = [];
  for (const entry of vault.scrupleWallets) {
    scrupleWallets.push(await decryptJsonItemWithDek<TScruple>('scruple', entry.id, entry.encrypted, dek));
  }

  const nostrIdentities: TNostr[] = [];
  for (const entry of vault.nostrIdentities) {
    nostrIdentities.push(await decryptJsonItemWithDek<TNostr>('nostr', entry.id, entry.encrypted, dek));
  }

  return { scrupleWallets, nostrIdentities };
}

export async function unlockVaultV2WithPassword<TScruple, TNostr>(
  vault: EncryptedVaultV2,
  password: string,
): Promise<{ scrupleWallets: TScruple[]; nostrIdentities: TNostr[]; dek: CryptoKey }> {
  const passwordSlots = vault.slots.filter((s) => s.type === 'password');
  if (passwordSlots.length === 0) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Vault contains no password key slots');
  }

  let lastError: unknown = null;
  for (const slot of passwordSlots) {
    let rawDek: Uint8Array<ArrayBuffer> | null = null;
    try {
      const unwrapped = await unwrapDekFromPasswordSlot(slot, password);
      rawDek = unwrapped.rawDek;
      const decrypted = await decryptVaultV2WithDek<TScruple, TNostr>(vault, unwrapped.dek);
      return { ...decrypted, dek: unwrapped.dek };
    } catch (err) {
      lastError = err;
    } finally {
      zeroBytes(rawDek);
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new KeystoreCryptoError('INVALID_PASSWORD_OR_TAMPERED', 'Incorrect vault password');
}

/**
 * Atomic password rotation: verifies `currentPassword` against the existing password slot,
 * unwraps the 32-byte DEK, re-wraps ONLY that DEK under `newPassword` with a fresh salt + IV,
 * and leaves all Scruple wallet and Nostr identity ciphertexts completely untouched.
 */
export async function rotateVaultV2Password(
  vault: EncryptedVaultV2,
  currentPassword: string,
  newPassword: string,
  options?: { iterations?: number; now?: number },
): Promise<{ vault: EncryptedVaultV2; dek: CryptoKey }> {
  const primarySlot = vault.slots.find((s) => s.type === 'password');
  if (!primarySlot) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Vault contains no password key slot');
  }

  const { rawDek, dek } = await unwrapDekFromPasswordSlot(primarySlot, currentPassword);
  try {
    await verifyDekAgainstVault(vault, dek);
    const now = options?.now ?? Date.now();
    const rotatedSlot = await wrapDekInPasswordSlot(rawDek, newPassword, {
      slotId: primarySlot.id,
      iterations: options?.iterations ?? primarySlot.iterations,
      createdAt: primarySlot.createdAt,
      now,
    });

    const nextVault: EncryptedVaultV2 = {
      ...vault,
      slots: vault.slots.map((s) => (s.id === primarySlot.id ? rotatedSlot : s)),
      updatedAt: now,
    };

    return { vault: nextVault, dek };
  } finally {
    zeroBytes(rawDek);
  }
}

export async function reencryptVaultV2ItemsWithDek<
  TScruple extends { id: string },
  TNostr extends { id: string; pubkey: string },
>(
  existingVault: EncryptedVaultV2,
  collections: VaultV2CollectionsInput<TScruple, TNostr>,
  dek: CryptoKey,
  now: number = Date.now(),
): Promise<EncryptedVaultV2> {
  await verifyDekAgainstVault(existingVault, dek);

  const scrupleWallets: EncryptedScrupleWalletEntry[] = [];
  for (const wallet of collections.scrupleWallets) {
    scrupleWallets.push({
      id: wallet.id,
      encrypted: await encryptJsonItemWithDek('scruple', wallet.id, wallet, dek),
    });
  }

  const nostrIdentities: EncryptedNostrIdentityEntry[] = [];
  for (const identity of collections.nostrIdentities) {
    nostrIdentities.push({
      id: identity.id,
      pubkey: identity.pubkey,
      encrypted: await encryptJsonItemWithDek('nostr', identity.id, identity, dek),
    });
  }

  return {
    ...existingVault,
    scrupleWallets,
    nostrIdentities,
    updatedAt: now,
  };
}

/**
 * Legacy `mill-keystore-v1` encryption helper (retained for v1 -> v2 migration tests).
 */
export async function encryptVaultPayloadV1<T>(
  payload: T,
  password: string,
  options?: {
    iterations?: number;
    createdAt?: number;
    now?: number;
  },
): Promise<{ blob: EncryptedVaultBlobV1; sessionKey: CryptoKey }> {
  const iterations = options?.iterations ?? PBKDF2_ITERATIONS;
  const now = options?.now ?? Date.now();
  const createdAt = options?.createdAt ?? now;
  const salt = randomBytes(SALT_BYTES);
  const iv = randomBytes(IV_BYTES);

  const sessionKey = await deriveAesKeyFromPassword(password, salt, iterations, true);
  const plaintext = textEncoder.encode(JSON.stringify(payload));
  const aad = buildV1Aad(KEYSTORE_FORMAT_V1, 1, iterations);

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
    blob: {
      format: KEYSTORE_FORMAT_V1,
      version: 1,
      kdf: 'PBKDF2-SHA256',
      iterations,
      cipher: 'AES-GCM-256',
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encrypted)),
      createdAt,
      updatedAt: now,
    },
    sessionKey,
  };
}

export async function decryptVaultPayloadV1<T>(
  blob: EncryptedVaultBlobV1,
  password: string,
): Promise<T> {
  const salt = base64ToBytes(blob.salt);
  const iv = base64ToBytes(blob.iv);
  const ciphertext = base64ToBytes(blob.ciphertext);

  if (iv.byteLength !== IV_BYTES) {
    throw new KeystoreCryptoError('INVALID_FORMAT', `IV must be ${IV_BYTES} bytes`);
  }
  if (ciphertext.byteLength < 17) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Ciphertext is truncated');
  }

  const key = await deriveAesKeyFromPassword(password, salt, blob.iterations, false);
  const aad = buildV1Aad(blob.format, blob.version, blob.iterations);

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
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Decrypted v1 vault payload is not valid JSON');
  }
}
