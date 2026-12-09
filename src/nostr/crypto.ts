import { cbc } from '@noble/ciphers/aes.js';
import { chacha20 } from '@noble/ciphers/chacha.js';
import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js';
import { expand as hkdfExpand, extract as hkdfExtract } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { base64, bech32 } from '@scure/base';
import { zeroBytes } from '../keystore/crypto';

export interface UnsignedNostrEvent {
  pubkey?: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
}

export interface SignedNostrEvent {
  id: string;
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
  sig: string;
}

export interface GeneratedNostrKeypair {
  privkeyHex: string;
  pubkey: string;
  npub: string;
  nsec: string;
}

const HEX_64_RE = /^[0-9a-f]{64}$/i;
const NIP44_SALT = utf8ToBytes('nip44-v2');
const NIP44_MIN_PLAINTEXT_SIZE = 1;
const NIP44_MAX_PLAINTEXT_SIZE = 65_535;
const textDecoder = new TextDecoder('utf-8', { fatal: true });

// Session-only ECDH conversation key cache; explicitly zeroed and cleared on vault lock.
const conversationKeyCache = new Map<string, Uint8Array>();

export function clearNostrCryptoCaches(): void {
  for (const key of conversationKeyCache.values()) {
    zeroBytes(key);
  }
  conversationKeyCache.clear();
}

export function isValidPubkeyHex(hex: string): boolean {
  return HEX_64_RE.test(hex.trim());
}

export function isValidPrivateKeyHex(hex: string): boolean {
  const trimmed = hex.trim();
  if (!HEX_64_RE.test(trimmed)) return false;
  const bytes = hexToBytes(trimmed);
  try {
    return secp256k1.utils.isValidSecretKey(bytes);
  } finally {
    zeroBytes(bytes);
  }
}

export function getPublicKeyHex(privkeyHex: string): string {
  const privBytes = hexToBytes(privkeyHex.trim());
  try {
    if (!secp256k1.utils.isValidSecretKey(privBytes)) {
      throw new Error('Invalid secp256k1 private key');
    }
    return bytesToHex(schnorr.getPublicKey(privBytes));
  } finally {
    zeroBytes(privBytes);
  }
}

export function encodeNpub(pubkeyHex: string): string {
  const trimmed = pubkeyHex.trim().toLowerCase();
  if (!HEX_64_RE.test(trimmed)) {
    throw new Error('Public key must be 32-byte hex');
  }
  return bech32.encode('npub', bech32.toWords(hexToBytes(trimmed)));
}

export function encodeNsec(privkeyHex: string): string {
  const trimmed = privkeyHex.trim().toLowerCase();
  const bytes = hexToBytes(trimmed);
  try {
    if (!secp256k1.utils.isValidSecretKey(bytes)) {
      throw new Error('Invalid secp256k1 private key');
    }
    return bech32.encode('nsec', bech32.toWords(bytes));
  } finally {
    zeroBytes(bytes);
  }
}

export function decodeNpub(input: string): string {
  const trimmed = input.trim();
  if (HEX_64_RE.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  const decoded = bech32.decode(trimmed as `${string}1${string}`);
  if (decoded.prefix !== 'npub') {
    throw new Error(`Expected npub1… prefix, got "${decoded.prefix}"`);
  }
  const bytes = new Uint8Array(bech32.fromWords(decoded.words));
  if (bytes.length !== 32) {
    throw new Error('Decoded npub must be 32 bytes');
  }
  return bytesToHex(bytes);
}

/**
 * Decode a plaintext Nostr secret (`nsec1...` or 64-character hex) and validate curve bounds.
 */
export function decodeNostrSecret(input: string): {
  privkeyHex: string;
  pubkey: string;
  npub: string;
} {
  const trimmed = input.trim();
  let privBytes: Uint8Array;

  if (/^nsec1/i.test(trimmed)) {
    const decoded = bech32.decode(trimmed.toLowerCase() as `${string}1${string}`);
    if (decoded.prefix !== 'nsec') {
      throw new Error('Invalid nsec prefix');
    }
    privBytes = new Uint8Array(bech32.fromWords(decoded.words));
  } else if (HEX_64_RE.test(trimmed)) {
    privBytes = hexToBytes(trimmed);
  } else {
    throw new Error('Enter a valid nsec1… key or 64-character hex private key');
  }

  try {
    if (privBytes.length !== 32 || !secp256k1.utils.isValidSecretKey(privBytes)) {
      throw new Error('Private key is out of secp256k1 curve range');
    }
    const privkeyHex = bytesToHex(privBytes);
    const pubkey = bytesToHex(schnorr.getPublicKey(privBytes));
    const npub = encodeNpub(pubkey);
    return { privkeyHex, pubkey, npub };
  } finally {
    zeroBytes(privBytes);
  }
}

export function generateNostrKeypair(): GeneratedNostrKeypair {
  const privBytes = schnorr.utils.randomSecretKey();
  try {
    const privkeyHex = bytesToHex(privBytes);
    const pubkey = bytesToHex(schnorr.getPublicKey(privBytes));
    const npub = encodeNpub(pubkey);
    const nsec = bech32.encode('nsec', bech32.toWords(privBytes));
    return { privkeyHex, pubkey, npub, nsec };
  } finally {
    zeroBytes(privBytes);
  }
}

export function computeEventId(event: {
  pubkey: string;
  created_at: number;
  kind: number;
  tags: string[][];
  content: string;
}): string {
  const serialized = JSON.stringify([
    0,
    event.pubkey,
    event.created_at,
    event.kind,
    event.tags,
    event.content,
  ]);
  return bytesToHex(sha256(utf8ToBytes(serialized)));
}

export function signNostrEvent(
  unsigned: UnsignedNostrEvent,
  privkeyHex: string,
): SignedNostrEvent {
  const privBytes = hexToBytes(privkeyHex.trim());
  try {
    if (!secp256k1.utils.isValidSecretKey(privBytes)) {
      throw new Error('Invalid secp256k1 private key');
    }
    const pubkey = bytesToHex(schnorr.getPublicKey(privBytes));
    if (unsigned.pubkey && unsigned.pubkey.toLowerCase() !== pubkey) {
      throw new Error('Event pubkey does not match the signing identity');
    }

    const normalized = {
      pubkey,
      created_at:
        typeof unsigned.created_at === 'number' && Number.isFinite(unsigned.created_at)
          ? Math.floor(unsigned.created_at)
          : Math.floor(Date.now() / 1000),
      kind: unsigned.kind,
      tags: Array.isArray(unsigned.tags) ? unsigned.tags.map((t) => t.map(String)) : [],
      content: typeof unsigned.content === 'string' ? unsigned.content : '',
    };

    const id = computeEventId(normalized);
    const sig = bytesToHex(schnorr.sign(hexToBytes(id), privBytes));
    return {
      id,
      ...normalized,
      sig,
    };
  } finally {
    zeroBytes(privBytes);
  }
}

export function verifyNostrEvent(event: SignedNostrEvent): boolean {
  try {
    const expectedId = computeEventId(event);
    if (expectedId !== event.id.toLowerCase()) return false;
    return schnorr.verify(hexToBytes(event.sig), hexToBytes(expectedId), hexToBytes(event.pubkey));
  } catch {
    return false;
  }
}

function computeSharedX(privkeyHex: string, peerPubkeyHex: string): Uint8Array {
  const peerHex = peerPubkeyHex.trim().toLowerCase();
  if (!HEX_64_RE.test(peerHex)) {
    throw new Error('Peer public key must be 64-char hex');
  }
  const privBytes = hexToBytes(privkeyHex.trim());
  const peerCompressed = new Uint8Array(33);
  peerCompressed[0] = 0x02;
  peerCompressed.set(hexToBytes(peerHex), 1);

  try {
    const sharedPoint = secp256k1.getSharedSecret(privBytes, peerCompressed);
    try {
      return new Uint8Array(sharedPoint.subarray(1, 33));
    } finally {
      zeroBytes(sharedPoint);
    }
  } finally {
    zeroBytes(privBytes);
  }
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

export function calcNip44PaddedLen(unpaddedLen: number): number {
  if (!Number.isInteger(unpaddedLen) || unpaddedLen < 1) {
    throw new Error('Invalid NIP-44 unpadded length');
  }
  if (unpaddedLen <= 32) return 32;
  const nextPower = 1 << (Math.floor(Math.log2(unpaddedLen - 1)) + 1);
  const chunk = nextPower <= 256 ? 32 : nextPower / 8;
  return chunk * (Math.floor((unpaddedLen - 1) / chunk) + 1);
}

function padNip44(plaintext: string): Uint8Array {
  const unpadded = utf8ToBytes(plaintext);
  const unpaddedLen = unpadded.length;
  if (unpaddedLen < NIP44_MIN_PLAINTEXT_SIZE || unpaddedLen > NIP44_MAX_PLAINTEXT_SIZE) {
    throw new Error(
      `NIP-44 plaintext length must be between ${NIP44_MIN_PLAINTEXT_SIZE} and ${NIP44_MAX_PLAINTEXT_SIZE} bytes`,
    );
  }
  const paddedLen = calcNip44PaddedLen(unpaddedLen);
  const out = new Uint8Array(2 + paddedLen);
  out[0] = (unpaddedLen >> 8) & 0xff;
  out[1] = unpaddedLen & 0xff;
  out.set(unpadded, 2);
  return out;
}

function unpadNip44(padded: Uint8Array): string {
  if (padded.length < 34) {
    throw new Error('Invalid NIP-44 padded plaintext');
  }
  const unpaddedLen = ((padded[0] ?? 0) << 8) | (padded[1] ?? 0);
  if (
    unpaddedLen < NIP44_MIN_PLAINTEXT_SIZE ||
    unpaddedLen > NIP44_MAX_PLAINTEXT_SIZE ||
    padded.length !== 2 + calcNip44PaddedLen(unpaddedLen)
  ) {
    throw new Error('Invalid NIP-44 padding length');
  }
  // Verify trailing padding bytes are strictly zero
  for (let i = 2 + unpaddedLen; i < padded.length; i += 1) {
    if (padded[i] !== 0) {
      throw new Error('Invalid non-zero NIP-44 padding');
    }
  }
  return textDecoder.decode(padded.subarray(2, 2 + unpaddedLen));
}

export function getNip44ConversationKey(privkeyHex: string, peerPubkeyHex: string): Uint8Array {
  const selfPub = getPublicKeyHex(privkeyHex);
  const cacheKey = `${selfPub}:${peerPubkeyHex.trim().toLowerCase()}`;
  const cached = conversationKeyCache.get(cacheKey);
  if (cached) return cached;

  const sharedX = computeSharedX(privkeyHex, peerPubkeyHex);
  try {
    const convKey = hkdfExtract(sha256, sharedX, NIP44_SALT);
    conversationKeyCache.set(cacheKey, convKey);
    return convKey;
  } finally {
    zeroBytes(sharedX);
  }
}

function getNip44MessageKeys(
  conversationKey: Uint8Array,
  nonce: Uint8Array,
): { chachaKey: Uint8Array; chachaNonce: Uint8Array; hmacKey: Uint8Array; raw: Uint8Array } {
  const raw = hkdfExpand(sha256, conversationKey, nonce, 76);
  return {
    chachaKey: raw.subarray(0, 32),
    chachaNonce: raw.subarray(32, 44),
    hmacKey: raw.subarray(44, 76),
    raw,
  };
}

export function nip44Encrypt(
  plaintext: string,
  privkeyHex: string,
  peerPubkeyHex: string,
  customNonce?: Uint8Array,
): string {
  const conversationKey = getNip44ConversationKey(privkeyHex, peerPubkeyHex);
  const nonce = customNonce ?? randomBytes(32);
  if (nonce.length !== 32) {
    throw new Error('NIP-44 nonce must be 32 bytes');
  }

  const keys = getNip44MessageKeys(conversationKey, nonce);
  const padded = padNip44(plaintext);
  try {
    const ciphertext = chacha20(keys.chachaKey, keys.chachaNonce, padded);
    const mac = hmac(sha256, keys.hmacKey, concatBytes(nonce, ciphertext));
    const payload = concatBytes(new Uint8Array([2]), nonce, ciphertext, mac);
    return base64.encode(payload);
  } finally {
    zeroBytes(keys.raw);
    zeroBytes(padded);
  }
}

export function nip44Decrypt(
  payloadB64: string,
  privkeyHex: string,
  peerPubkeyHex: string,
): string {
  if (!payloadB64 || payloadB64[0] === '#') {
    throw new Error('Unsupported NIP-44 payload version');
  }
  if (payloadB64.length < 132 || payloadB64.length > 87_472) {
    throw new Error('Invalid NIP-44 payload length');
  }
  const raw = base64.decode(payloadB64);
  if (raw.length < 99 || raw.length > 65_603) {
    throw new Error('Invalid NIP-44 decoded payload length');
  }
  if (raw[0] !== 2) {
    throw new Error(`Unsupported NIP-44 version: ${raw[0]}`);
  }

  const nonce = raw.subarray(1, 33);
  const ciphertext = raw.subarray(33, raw.length - 32);
  const mac = raw.subarray(raw.length - 32);

  const conversationKey = getNip44ConversationKey(privkeyHex, peerPubkeyHex);
  const keys = getNip44MessageKeys(conversationKey, nonce);
  try {
    const expectedMac = hmac(sha256, keys.hmacKey, concatBytes(nonce, ciphertext));
    if (!constantTimeEqual(mac, expectedMac)) {
      throw new Error('Invalid NIP-44 MAC');
    }
    const padded = chacha20(keys.chachaKey, keys.chachaNonce, ciphertext);
    try {
      return unpadNip44(padded);
    } finally {
      zeroBytes(padded);
    }
  } finally {
    zeroBytes(keys.raw);
  }
}

export function nip04Encrypt(
  plaintext: string,
  privkeyHex: string,
  peerPubkeyHex: string,
  customIv?: Uint8Array,
): string {
  const sharedX = computeSharedX(privkeyHex, peerPubkeyHex);
  const iv = customIv ?? randomBytes(16);
  if (iv.length !== 16) {
    throw new Error('NIP-04 IV must be 16 bytes');
  }
  const plaintextBytes = utf8ToBytes(plaintext);
  try {
    const encrypted = cbc(sharedX, iv).encrypt(plaintextBytes);
    return `${base64.encode(encrypted)}?iv=${base64.encode(iv)}`;
  } finally {
    zeroBytes(sharedX);
    zeroBytes(plaintextBytes);
  }
}

export function nip04Decrypt(
  payload: string,
  privkeyHex: string,
  peerPubkeyHex: string,
): string {
  const parts = payload.split('?iv=');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Invalid NIP-04 ciphertext format');
  }
  const ciphertext = base64.decode(parts[0]);
  const iv = base64.decode(parts[1]);
  if (iv.length !== 16) {
    throw new Error('Invalid NIP-04 IV length');
  }

  const sharedX = computeSharedX(privkeyHex, peerPubkeyHex);
  try {
    const decrypted = cbc(sharedX, iv).decrypt(ciphertext);
    try {
      return textDecoder.decode(decrypted);
    } finally {
      zeroBytes(decrypted);
    }
  } finally {
    zeroBytes(sharedX);
  }
}
