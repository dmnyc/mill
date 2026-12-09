import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { bech32 } from '@scure/base';
import { zeroBytes } from '../keystore/crypto';

export const NIP49_VERSION = 0x02;
export const NIP49_DEFAULT_LOG_N = 16;
export const NIP49_MIN_LOG_N = 12;
export const NIP49_MAX_LOG_N = 22;

export type Nip49KeySecurity = 0x00 | 0x01 | 0x02;

export async function nip49Encrypt(
  privkeyHex: string,
  password: string,
  options?: {
    logN?: number;
    keySecurity?: Nip49KeySecurity;
    salt?: Uint8Array;
    nonce?: Uint8Array;
  },
): Promise<string> {
  if (!password) {
    throw new Error('NIP-49 encryption password cannot be empty');
  }
  const logN = options?.logN ?? NIP49_DEFAULT_LOG_N;
  if (!Number.isInteger(logN) || logN < NIP49_MIN_LOG_N || logN > NIP49_MAX_LOG_N) {
    throw new Error(`NIP-49 log_n must be between ${NIP49_MIN_LOG_N} and ${NIP49_MAX_LOG_N}`);
  }
  const keySecurity: Nip49KeySecurity = options?.keySecurity ?? 0x02;
  const privBytes = hexToBytes(privkeyHex.trim());

  const salt = options?.salt ?? randomBytes(16);
  const nonce = options?.nonce ?? randomBytes(24);
  if (salt.length !== 16) throw new Error('NIP-49 salt must be 16 bytes');
  if (nonce.length !== 24) throw new Error('NIP-49 nonce must be 24 bytes');

  const normalizedPassword = utf8ToBytes(password.normalize('NFKC'));
  let symKey: Uint8Array | null = null;

  try {
    if (privBytes.length !== 32 || !secp256k1.utils.isValidSecretKey(privBytes)) {
      throw new Error('Invalid secp256k1 private key');
    }
    symKey = await scryptAsync(normalizedPassword, salt, {
      N: 1 << logN,
      r: 8,
      p: 1,
      dkLen: 32,
    });
    const aad = new Uint8Array([keySecurity]);
    const ciphertext = xchacha20poly1305(symKey, nonce, aad).encrypt(privBytes);
    const payload = concatBytes(
      new Uint8Array([NIP49_VERSION, logN]),
      salt,
      nonce,
      aad,
      ciphertext,
    );
    return bech32.encode('ncryptsec', bech32.toWords(payload), 1023);
  } finally {
    zeroBytes(privBytes);
    zeroBytes(normalizedPassword);
    zeroBytes(symKey);
  }
}

export async function nip49Decrypt(
  ncryptsec: string,
  password: string,
): Promise<{ privkeyHex: string; keySecurity: Nip49KeySecurity; logN: number }> {
  const trimmed = ncryptsec.trim().toLowerCase();
  if (!trimmed.startsWith('ncryptsec1')) {
    throw new Error('Expected an ncryptsec1… NIP-49 encrypted secret');
  }
  if (!password) {
    throw new Error('Enter the NIP-49 decryption password');
  }

  const decoded = bech32.decode(trimmed as `${string}1${string}`, 1023);
  if (decoded.prefix !== 'ncryptsec') {
    throw new Error(`Invalid NIP-49 prefix: ${decoded.prefix}`);
  }
  const payload = new Uint8Array(bech32.fromWords(decoded.words));
  if (payload.length !== 91) {
    throw new Error(`Invalid NIP-49 payload length (${payload.length}, expected 91)`);
  }

  const version = payload[0]!;
  if (version !== NIP49_VERSION) {
    throw new Error(`Unsupported NIP-49 version: ${version}`);
  }

  const logN = payload[1]!;
  if (logN < NIP49_MIN_LOG_N || logN > NIP49_MAX_LOG_N) {
    throw new Error(`Unsupported NIP-49 scrypt cost parameter log_n=${logN}`);
  }

  const salt = payload.subarray(2, 18);
  const nonce = payload.subarray(18, 42);
  const keySecurity = payload[42]! as Nip49KeySecurity;
  if (keySecurity !== 0x00 && keySecurity !== 0x01 && keySecurity !== 0x02) {
    throw new Error(`Invalid NIP-49 key security byte: ${keySecurity}`);
  }
  const ciphertext = payload.subarray(43, 91);

  const normalizedPassword = utf8ToBytes(password.normalize('NFKC'));
  let symKey: Uint8Array | null = null;
  let privBytes: Uint8Array | null = null;

  try {
    symKey = await scryptAsync(normalizedPassword, salt, {
      N: 1 << logN,
      r: 8,
      p: 1,
      dkLen: 32,
    });
    const aad = new Uint8Array([keySecurity]);
    try {
      privBytes = xchacha20poly1305(symKey, nonce, aad).decrypt(ciphertext);
    } catch {
      throw new Error('Incorrect NIP-49 password or corrupted ncryptsec');
    }

    if (privBytes.length !== 32 || !secp256k1.utils.isValidSecretKey(privBytes)) {
      throw new Error('Decrypted NIP-49 key is not a valid secp256k1 secret key');
    }

    return {
      privkeyHex: bytesToHex(privBytes),
      keySecurity,
      logN,
    };
  } finally {
    zeroBytes(normalizedPassword);
    zeroBytes(symKey);
    zeroBytes(privBytes);
  }
}

interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: unknown;
  error?: string;
}

let workerSeq = 0;

/**
 * Run NIP-49 scrypt + XChaCha20-Poly1305 off the main thread in a dedicated Web Worker
 * whenever `Worker` is available (e.g. Firefox background page or UI worker host),
 * falling back cleanly to async `scryptAsync` inside Chrome MV3 Service Workers and Node tests.
 */
async function runInNip49Worker<T>(
  op: 'encrypt' | 'decrypt',
  args: Record<string, unknown>,
  fallback: () => Promise<T>,
): Promise<T> {
  if (typeof Worker === 'undefined') {
    return fallback();
  }

  return new Promise<T>((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./nip49.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      void fallback().then(resolve, reject);
      return;
    }

    const id = ++workerSeq;
    const cleanup = () => {
      try {
        worker.terminate();
      } catch {
        // Ignore termination errors.
      }
    };

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      if (event.data?.id !== id) return;
      cleanup();
      if (event.data.ok) {
        resolve(event.data.result as T);
      } else {
        reject(new Error(event.data.error ?? 'NIP-49 worker error'));
      }
    };

    worker.onerror = () => {
      cleanup();
      // Fall back to in-context async scrypt if worker loading is blocked by host CSP/runtime.
      void fallback().then(resolve, reject);
    };

    worker.postMessage({ id, op, args });
  });
}

export async function nip49EncryptOffThread(
  privkeyHex: string,
  password: string,
  options?: { logN?: number; keySecurity?: Nip49KeySecurity },
): Promise<string> {
  return runInNip49Worker(
    'encrypt',
    {
      privkeyHex,
      password,
      logN: options?.logN ?? NIP49_DEFAULT_LOG_N,
      keySecurity: options?.keySecurity ?? 0x02,
    },
    () => nip49Encrypt(privkeyHex, password, options),
  );
}

export async function nip49DecryptOffThread(
  ncryptsec: string,
  password: string,
): Promise<{ privkeyHex: string; keySecurity: Nip49KeySecurity; logN: number }> {
  return runInNip49Worker(
    'decrypt',
    { ncryptsec, password },
    () => nip49Decrypt(ncryptsec, password),
  );
}
