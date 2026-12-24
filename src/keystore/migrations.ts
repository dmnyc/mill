import type { DisplayUnit } from '../lib/amount';
import {
  type EncryptedField,
  type EncryptedNostrIdentityEntry,
  type EncryptedScrupleWalletEntry,
  type EncryptedVaultBlobV1,
  type EncryptedVaultV2,
  KEYSTORE_FORMAT,
  KEYSTORE_FORMAT_V1,
  KEYSTORE_SCHEMA_VERSION,
  KeystoreCryptoError,
  type PasswordKeySlot,
  PBKDF2_ITERATIONS,
} from './crypto';

export { KEYSTORE_SCHEMA_VERSION };

export type ThemeMode = 'dark' | 'light' | 'pitch';
export type ScrupleNetwork = 'mainnet' | 'testnet' | 'devnet';
export type NodeProfileMode = 'electrum' | 'rpc';

export interface NodeProfile {
  id: string;
  label: string;
  url: string;
  network: ScrupleNetwork;
  /** Transport mode: Scruple Electrum JSON-RPC 2.0 (default) or full Scruple node RPC. */
  mode?: NodeProfileMode;
  /** Optional Scruple RPC `.cookie` hex or static `--rpc-token` auth secret (full node RPC only). */
  rpcToken?: string;
}

export interface DerivedAddressRecord {
  index: number;
  kind: 'receive' | 'change';
  addressHashHex: string;
  pubkeyHex: string;
  address: string;
  createdAt: number;
  /** When sync first saw activity on this address, per network (epoch ms). */
  usedOn?: AddressNetworkTimes;
  /** When this address was last given out, per network (epoch ms). */
  sharedOn?: AddressNetworkTimes;
}

export type AddressNetworkTimes = Partial<Record<ScrupleNetwork, number>>;

export interface WalletSecretRecord {
  id: string;
  name: string;
  createdAt: number;
  network: ScrupleNetwork;
  derivationScheme: 'scruple-hd-v1';
  /** 24-word BIP-39 English recovery phrase stored only inside the encrypted vault payload. */
  recoveryWords: string[];
  /** 64-byte (128 hex char) BIP-39 master seed stored only inside the encrypted vault payload. */
  masterSeedHex: string;
  /** Next unused even receive index (0, 2, 4, ...). */
  nextReceiveIndex: number;
  /** Next unused odd change index (1, 3, 5, ...). */
  nextChangeIndex: number;
  /** Derived public SQIsign L1 addresses for this wallet. */
  addresses: DerivedAddressRecord[];
  /** Primary receiving address (index 0, Bech32m-encoded for active network). */
  primaryAddress: string;
  /** Cached spendable (mature) balance in exact integer grains (stringified bigint). */
  balanceGrains: string;
  /** Cached immature coinbase balance in exact integer grains (stringified bigint). */
  immatureBalanceGrains: string;
  /** Epoch ms when the user confirmed/verified offline backup of the 24 words, or null if unbacked. */
  backedUpAt: number | null;
}

export interface WalletSummary {
  id: string;
  name: string;
  createdAt: number;
  network: ScrupleNetwork;
  derivationScheme: 'scruple-hd-v1';
  primaryAddress: string;
  addresses: DerivedAddressRecord[];
  nextReceiveIndex: number;
  nextChangeIndex: number;
  balanceGrains: string;
  immatureBalanceGrains: string;
  backedUpAt: number | null;
}

export interface NostrRelayPolicy {
  read: boolean;
  write: boolean;
}

export type NostrRelayMap = Record<string, NostrRelayPolicy>;

export interface NostrProfileMetadata {
  name?: string;
  displayName?: string;
  about?: string;
  picture?: string;
  banner?: string;
  nip05?: string;
  lud16?: string;
  website?: string;
  updatedAt?: number;
}

/**
 * Sidecar-aligned bootstrap relay defaults (avoids unreliable relays like `nos.lol`
 * and mega-hub-only defaults). Newly created keys receive a deterministic 3-relay
 * starter set via `starterRelayMapFor(pubkey)`.
 */
export const DEFAULT_NOSTR_RELAYS: NostrRelayMap = {
  'wss://relay.primal.net': { read: true, write: true },
  'wss://relay.ditto.pub': { read: true, write: true },
  'wss://relay.nostr.net': { read: true, write: true },
  'wss://nostr.data.haus': { read: true, write: true },
  'wss://relay.nos.social': { read: true, write: false },
};

/**
 * Independent `secp256k1` Nostr identity stored encrypted inside `mill-keystore-v2`.
 * Cryptographically independent of Scruple wallets (never derived from any BIP-39 seed).
 */
export interface NostrIdentitySecretRecord {
  id: string;
  name: string;
  /** 64-char lowercase x-only secp256k1 public key hex. */
  pubkey: string;
  /** NIP-19 `npub1...` representation of `pubkey`. */
  npub: string;
  /** 64-char lowercase secp256k1 private key hex, stored ONLY inside encrypted vault. */
  privkeyHex: string;
  createdAt: number;
  order: number;
  relays: NostrRelayMap;
  backedUpAt: number | null;
  profile?: NostrProfileMetadata;
}

/** Public projection of a Nostr identity (never contains `privkeyHex`). */
export interface NostrIdentitySummary {
  id: string;
  name: string;
  pubkey: string;
  npub: string;
  createdAt: number;
  order: number;
  relays: NostrRelayMap;
  backedUpAt: number | null;
  profile?: NostrProfileMetadata;
}

export interface VaultPayloadV2 {
  schemaVersion: typeof KEYSTORE_SCHEMA_VERSION;
  scrupleWallets: WalletSecretRecord[];
  nostrIdentities: NostrIdentitySecretRecord[];
}

/** Legacy v1 decrypted payload shape (migrated automatically to `VaultPayloadV2`). */
export interface VaultPayloadV1 {
  schemaVersion: 1;
  wallets: WalletSecretRecord[];
}

export interface PublicMetadata {
  schemaVersion: typeof KEYSTORE_SCHEMA_VERSION;
  wallets: WalletSummary[];
  activeWalletId: string | null;
  nostrIdentities: NostrIdentitySummary[];
  activeNostrId: string | null;
  network: ScrupleNetwork;
  theme: ThemeMode;
  unit: DisplayUnit;
  hideBalances: boolean;
  ambientScene: boolean;
  autoLockMinutes: number;
  nodeProfiles: NodeProfile[];
  activeNodeId: string;
  /** Last node selected on each network, so switching networks back restores it. */
  lastActiveNodeIds?: Partial<Record<ScrupleNetwork, string>>;
}

export const ELECTRUM_DEFAULT_NODE_ID = 'electrum-mainnet' as const;
export const ELECTRUM_DEFAULT_URL = 'https://electrum.scruple.money' as const;
const LEGACY_EXPLORER_NODE_ID = 'explorer-mainnet' as const;

export const DEFAULT_NODE_PROFILES: NodeProfile[] = [
  {
    id: ELECTRUM_DEFAULT_NODE_ID,
    label: 'Scruple Electrum',
    url: ELECTRUM_DEFAULT_URL,
    network: 'mainnet',
    mode: 'electrum',
  },
  {
    id: 'local-mainnet',
    label: 'Local Scruple Node',
    url: 'http://127.0.0.1:18332',
    network: 'mainnet',
    mode: 'rpc',
  },
  {
    id: 'local-testnet',
    label: 'Local Testnet Node',
    url: 'http://127.0.0.1:28332',
    network: 'testnet',
    mode: 'rpc',
  },
  {
    id: 'local-devnet',
    label: 'Local Devnet Node',
    url: 'http://127.0.0.1:38332',
    network: 'devnet',
    mode: 'rpc',
  },
];

export function createDefaultPublicMetadata(): PublicMetadata {
  return {
    schemaVersion: KEYSTORE_SCHEMA_VERSION,
    wallets: [],
    activeWalletId: null,
    nostrIdentities: [],
    activeNostrId: null,
    network: 'mainnet',
    theme: 'dark',
    unit: 'xsl',
    hideBalances: false,
    ambientScene: true,
    autoLockMinutes: 15,
    nodeProfiles: structuredClone(DEFAULT_NODE_PROFILES),
    activeNodeId: ELECTRUM_DEFAULT_NODE_ID,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeNetwork(raw: unknown): ScrupleNetwork {
  if (raw === 'testnet') return 'testnet';
  if (raw === 'devnet' || raw === 'regtest') return 'devnet';
  return 'mainnet';
}

function normalizeNetworkTimes(raw: unknown): AddressNetworkTimes | null {
  if (!isRecord(raw)) return null;
  const out: AddressNetworkTimes = {};
  for (const network of ['mainnet', 'testnet', 'devnet'] as const) {
    const at = raw[network];
    if (typeof at === 'number' && Number.isFinite(at)) out[network] = at;
  }
  return out;
}

function normalizeDerivedAddresses(
  raw: unknown,
  fallbackCreatedAt: number,
  network: ScrupleNetwork,
): DerivedAddressRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: DerivedAddressRecord[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const index =
      typeof item.index === 'number' && Number.isInteger(item.index) && item.index >= 0
        ? item.index
        : null;
    if (index === null) continue;
    const address = typeof item.address === 'string' ? item.address : '';
    const addressHashHex = typeof item.addressHashHex === 'string' ? item.addressHashHex : '';
    const pubkeyHex = typeof item.pubkeyHex === 'string' ? item.pubkeyHex : '';
    if (!address) continue;
    const createdAt = typeof item.createdAt === 'number' ? item.createdAt : fallbackCreatedAt;
    const usedOn = normalizeNetworkTimes(item.usedOn);
    out.push({
      index,
      kind: item.kind === 'change' || index % 2 === 1 ? 'change' : 'receive',
      addressHashHex,
      pubkeyHex,
      address,
      createdAt,
      ...(usedOn ? { usedOn } : {}),
      // Vaults from before sharing was tracked can't say which addresses were given
      // out, so assume they all were.
      sharedOn: normalizeNetworkTimes(item.sharedOn) ?? { [network]: createdAt },
    });
  }
  return out;
}

export function normalizeNostrRelays(raw: unknown): NostrRelayMap {
  if (!isRecord(raw)) {
    return structuredClone(DEFAULT_NOSTR_RELAYS);
  }
  const out: NostrRelayMap = {};
  for (const [url, policy] of Object.entries(raw)) {
    const trimmed = url.trim();
    if (!/^wss?:\/\/.+/i.test(trimmed)) continue;
    if (isRecord(policy)) {
      out[trimmed] = {
        read: policy.read !== false,
        write: policy.write !== false,
      };
    }
  }
  return Object.keys(out).length > 0 ? out : structuredClone(DEFAULT_NOSTR_RELAYS);
}

function sanitizeHttpsProfileUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function sanitizeProfileText(raw: unknown, maxLen: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

export function normalizeNostrProfile(raw: unknown): NostrProfileMetadata | undefined {
  if (!isRecord(raw)) return undefined;
  const out: NostrProfileMetadata = {};
  const name = sanitizeProfileText(raw.name, 80);
  const displayName = sanitizeProfileText(raw.displayName ?? raw.display_name, 80);
  const about = sanitizeProfileText(raw.about, 600);
  const picture = sanitizeHttpsProfileUrl(raw.picture);
  const banner = sanitizeHttpsProfileUrl(raw.banner);
  const nip05 = sanitizeProfileText(raw.nip05, 160);
  const lud16 = sanitizeProfileText(raw.lud16, 160);
  const website = sanitizeHttpsProfileUrl(raw.website);
  const updatedAt =
    typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) && raw.updatedAt > 0
      ? raw.updatedAt
      : undefined;

  if (name) out.name = name;
  if (displayName) out.displayName = displayName;
  if (about) out.about = about;
  if (picture) out.picture = picture;
  if (banner) out.banner = banner;
  if (nip05) out.nip05 = nip05;
  if (lud16) out.lud16 = lud16;
  if (website) out.website = website;
  if (updatedAt !== undefined) out.updatedAt = updatedAt;

  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeEncryptedField(raw: unknown, label: string): EncryptedField {
  if (!isRecord(raw) || typeof raw.iv !== 'string' || typeof raw.ciphertext !== 'string') {
    throw new KeystoreCryptoError('INVALID_FORMAT', `Invalid encrypted field for ${label}`);
  }
  return {
    iv: raw.iv,
    ciphertext: raw.ciphertext,
  };
}

export function isEncryptedVaultV2(raw: unknown): raw is EncryptedVaultV2 {
  return isRecord(raw) && raw.format === KEYSTORE_FORMAT && raw.version === 2;
}

export function isEncryptedVaultV1(raw: unknown): raw is EncryptedVaultBlobV1 {
  if (!isRecord(raw)) return false;
  if (raw.format === KEYSTORE_FORMAT_V1) return true;
  // Unversioned/v0 draft envelope carrying salt + iv + ciphertext
  if (
    raw.format === undefined &&
    (raw.version === undefined || raw.version === 0 || raw.version === 1) &&
    typeof raw.salt === 'string' &&
    typeof raw.iv === 'string' &&
    typeof raw.ciphertext === 'string'
  ) {
    return true;
  }
  return false;
}

/**
 * Validate and normalize a legacy `mill-keystore-v1` (or v0 draft) encrypted envelope.
 */
export function migrateEncryptedVaultV1(raw: unknown): EncryptedVaultBlobV1 {
  if (!isRecord(raw)) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Encrypted vault must be an object');
  }

  const version = typeof raw.version === 'number' ? raw.version : 0;
  if (version > 1) {
    throw new KeystoreCryptoError(
      'INVALID_FORMAT',
      `Unexpected v1 keystore version: ${version}`,
    );
  }

  const format =
    raw.format === KEYSTORE_FORMAT_V1 || (version === 0 && raw.format === undefined)
      ? KEYSTORE_FORMAT_V1
      : null;

  if (!format) {
    throw new KeystoreCryptoError(
      'INVALID_FORMAT',
      `Unsupported v1 keystore format: ${String(raw.format)}`,
    );
  }

  const salt = raw.salt;
  const iv = raw.iv;
  const ciphertext = raw.ciphertext;
  if (typeof salt !== 'string' || typeof iv !== 'string' || typeof ciphertext !== 'string') {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Encrypted v1 vault is missing salt, iv, or ciphertext');
  }

  const iterations =
    typeof raw.iterations === 'number' && Number.isInteger(raw.iterations)
      ? raw.iterations
      : PBKDF2_ITERATIONS;

  const now = Date.now();
  return {
    format: KEYSTORE_FORMAT_V1,
    version: version === 0 ? 1 : version,
    kdf: 'PBKDF2-SHA256',
    iterations,
    cipher: 'AES-GCM-256',
    salt,
    iv,
    ciphertext,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
  };
}

/**
 * Validate and normalize a `mill-keystore-v2` encrypted DEK + Key-Slot envelope.
 */
export function migrateEncryptedVaultV2(raw: unknown): EncryptedVaultV2 {
  if (!isRecord(raw)) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Encrypted vault must be an object');
  }

  const version = typeof raw.version === 'number' ? raw.version : 0;
  if (version > KEYSTORE_SCHEMA_VERSION) {
    throw new KeystoreCryptoError(
      'INVALID_FORMAT',
      `Unsupported future keystore version: ${version}`,
    );
  }
  if (raw.format !== KEYSTORE_FORMAT || version !== KEYSTORE_SCHEMA_VERSION) {
    throw new KeystoreCryptoError(
      'INVALID_FORMAT',
      `Unsupported keystore format: ${String(raw.format)} (v${version})`,
    );
  }

  if (!Array.isArray(raw.slots) || raw.slots.length === 0) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Encrypted v2 vault has no key slots');
  }

  const now = Date.now();
  const slots: PasswordKeySlot[] = raw.slots.map((slot, idx) => {
    if (!isRecord(slot) || slot.type !== 'password') {
      throw new KeystoreCryptoError('INVALID_FORMAT', `Unsupported key slot at index ${idx}`);
    }
    if (
      typeof slot.id !== 'string' ||
      !slot.id ||
      typeof slot.salt !== 'string' ||
      typeof slot.iv !== 'string' ||
      typeof slot.wrappedDek !== 'string'
    ) {
      throw new KeystoreCryptoError('INVALID_FORMAT', `Malformed password key slot at index ${idx}`);
    }
    const iterations =
      typeof slot.iterations === 'number' && Number.isInteger(slot.iterations)
        ? slot.iterations
        : PBKDF2_ITERATIONS;
    return {
      id: slot.id,
      type: 'password',
      kdf: 'PBKDF2-SHA256',
      iterations,
      salt: slot.salt,
      iv: slot.iv,
      wrappedDek: slot.wrappedDek,
      createdAt: typeof slot.createdAt === 'number' ? slot.createdAt : now,
      updatedAt: typeof slot.updatedAt === 'number' ? slot.updatedAt : now,
    };
  });

  const verifier = normalizeEncryptedField(raw.verifier, 'verifier');

  const scrupleWallets: EncryptedScrupleWalletEntry[] = Array.isArray(raw.scrupleWallets)
    ? raw.scrupleWallets.map((entry, idx) => {
        if (!isRecord(entry) || typeof entry.id !== 'string' || !entry.id) {
          throw new KeystoreCryptoError('INVALID_FORMAT', `Malformed scruple wallet entry at index ${idx}`);
        }
        return {
          id: entry.id,
          encrypted: normalizeEncryptedField(entry.encrypted, `scruple:${entry.id}`),
        };
      })
    : [];

  const nostrIdentities: EncryptedNostrIdentityEntry[] = Array.isArray(raw.nostrIdentities)
    ? raw.nostrIdentities.map((entry, idx) => {
        if (
          !isRecord(entry) ||
          typeof entry.id !== 'string' ||
          !entry.id ||
          typeof entry.pubkey !== 'string'
        ) {
          throw new KeystoreCryptoError('INVALID_FORMAT', `Malformed nostr identity entry at index ${idx}`);
        }
        return {
          id: entry.id,
          pubkey: entry.pubkey.toLowerCase(),
          encrypted: normalizeEncryptedField(entry.encrypted, `nostr:${entry.id}`),
        };
      })
    : [];

  return {
    format: KEYSTORE_FORMAT,
    version: KEYSTORE_SCHEMA_VERSION,
    cipher: 'AES-GCM-256',
    slots,
    verifier,
    scrupleWallets,
    nostrIdentities,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : now,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : now,
  };
}

export function migrateWalletSecretRecord(entry: unknown, idx: number): WalletSecretRecord {
  if (!isRecord(entry)) {
    throw new KeystoreCryptoError('INVALID_FORMAT', `Invalid wallet entry at index ${idx}`);
  }
  const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id : `wallet-${idx + 1}`;
  const name =
    typeof entry.name === 'string' && entry.name.trim() ? entry.name : `Wallet ${idx + 1}`;
  const createdAt = typeof entry.createdAt === 'number' ? entry.createdAt : Date.now();
  const network = normalizeNetwork(entry.network);
  const recoveryWords = Array.isArray(entry.recoveryWords)
    ? entry.recoveryWords.filter((w): w is string => typeof w === 'string')
    : [];
  const masterSeedHex =
    typeof entry.masterSeedHex === 'string' && /^[0-9a-f]{128}$/i.test(entry.masterSeedHex)
      ? entry.masterSeedHex.toLowerCase()
      : '';
  const addresses = normalizeDerivedAddresses(entry.addresses, createdAt, network);
  const primaryAddress =
    typeof entry.primaryAddress === 'string' && entry.primaryAddress
      ? entry.primaryAddress
      : addresses[0]?.address ?? '';

  const highestReceive = addresses
    .filter((a) => a.kind === 'receive')
    .reduce((max, a) => Math.max(max, a.index), -2);
  const highestChange = addresses
    .filter((a) => a.kind === 'change')
    .reduce((max, a) => Math.max(max, a.index), -1);

  const nextReceiveIndex =
    typeof entry.nextReceiveIndex === 'number' &&
    Number.isInteger(entry.nextReceiveIndex) &&
    entry.nextReceiveIndex >= 0 &&
    entry.nextReceiveIndex % 2 === 0
      ? Math.max(entry.nextReceiveIndex, highestReceive + 2)
      : Math.max(2, highestReceive + 2);

  const nextChangeIndex =
    typeof entry.nextChangeIndex === 'number' &&
    Number.isInteger(entry.nextChangeIndex) &&
    entry.nextChangeIndex >= 1 &&
    entry.nextChangeIndex % 2 === 1
      ? Math.max(entry.nextChangeIndex, highestChange + 2)
      : Math.max(1, highestChange + 2);

  const balanceGrains =
    typeof entry.balanceGrains === 'string' && /^\d+$/.test(entry.balanceGrains)
      ? entry.balanceGrains
      : '0';

  const immatureBalanceGrains =
    typeof entry.immatureBalanceGrains === 'string' && /^\d+$/.test(entry.immatureBalanceGrains)
      ? entry.immatureBalanceGrains
      : '0';

  const backedUpAt =
    typeof entry.backedUpAt === 'number' && Number.isFinite(entry.backedUpAt) && entry.backedUpAt > 0
      ? entry.backedUpAt
      : null;

  return {
    id,
    name,
    createdAt,
    network,
    derivationScheme: 'scruple-hd-v1',
    recoveryWords,
    masterSeedHex,
    nextReceiveIndex,
    nextChangeIndex,
    addresses,
    primaryAddress,
    balanceGrains,
    immatureBalanceGrains,
    backedUpAt,
  };
}

export function migrateNostrIdentitySecretRecord(
  entry: unknown,
  idx: number,
): NostrIdentitySecretRecord {
  if (!isRecord(entry)) {
    throw new KeystoreCryptoError('INVALID_FORMAT', `Invalid nostr identity entry at index ${idx}`);
  }
  const pubkey =
    typeof entry.pubkey === 'string' && /^[0-9a-f]{64}$/i.test(entry.pubkey)
      ? entry.pubkey.toLowerCase()
      : '';
  const privkeyHex =
    typeof entry.privkeyHex === 'string' && /^[0-9a-f]{64}$/i.test(entry.privkeyHex)
      ? entry.privkeyHex.toLowerCase()
      : '';
  const npub = typeof entry.npub === 'string' && entry.npub.startsWith('npub1') ? entry.npub : '';

  if (!pubkey || !privkeyHex || !npub) {
    throw new KeystoreCryptoError(
      'INVALID_FORMAT',
      `Nostr identity at index ${idx} is missing valid pubkey, npub, or privkeyHex`,
    );
  }

  const profile = normalizeNostrProfile(entry.profile);
  return {
    id: typeof entry.id === 'string' && entry.id.trim() ? entry.id : `nostr-${idx + 1}`,
    name:
      typeof entry.name === 'string' && entry.name.trim()
        ? entry.name
        : `Nostr Identity ${idx + 1}`,
    pubkey,
    npub,
    privkeyHex,
    createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : Date.now(),
    order: typeof entry.order === 'number' && Number.isFinite(entry.order) ? entry.order : idx,
    relays: normalizeNostrRelays(entry.relays),
    backedUpAt:
      typeof entry.backedUpAt === 'number' && Number.isFinite(entry.backedUpAt) && entry.backedUpAt > 0
        ? entry.backedUpAt
        : null,
    ...(profile ? { profile } : {}),
  };
}

/**
 * Validate and migrate a decrypted payload (v0/v1 `{ wallets }` or v2 `{ scrupleWallets, nostrIdentities }`)
 * into canonical `VaultPayloadV2`.
 */
export function migrateVaultPayload(raw: unknown): VaultPayloadV2 {
  if (!isRecord(raw)) {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Vault payload must be an object');
  }

  const schemaVersion = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  if (schemaVersion > KEYSTORE_SCHEMA_VERSION) {
    throw new KeystoreCryptoError(
      'INVALID_FORMAT',
      `Unsupported future vault payload schema version: ${schemaVersion}`,
    );
  }

  const rawWallets = Array.isArray(raw.scrupleWallets)
    ? raw.scrupleWallets
    : Array.isArray(raw.wallets)
      ? raw.wallets
      : [];

  const rawNostr = Array.isArray(raw.nostrIdentities) ? raw.nostrIdentities : [];

  const scrupleWallets = rawWallets.map((entry, idx) => migrateWalletSecretRecord(entry, idx));
  const nostrIdentities = rawNostr
    .map((entry, idx) => migrateNostrIdentitySecretRecord(entry, idx))
    .sort((a, b) => a.order - b.order)
    .map((identity, idx) => ({ ...identity, order: idx }));

  return {
    schemaVersion: KEYSTORE_SCHEMA_VERSION,
    scrupleWallets,
    nostrIdentities,
  };
}

/**
 * Normalize and migrate public metadata stored in `storage.local`.
 */
export function migratePublicMetadata(raw: unknown): PublicMetadata {
  const defaults = createDefaultPublicMetadata();
  if (!isRecord(raw)) return defaults;

  const theme: ThemeMode = raw.theme === 'light' || raw.theme === 'pitch' ? raw.theme : 'dark';
  const unit: DisplayUnit = raw.unit === 'grains' ? 'grains' : 'xsl';
  const network = normalizeNetwork(raw.network);
  const hideBalances = typeof raw.hideBalances === 'boolean' ? raw.hideBalances : defaults.hideBalances;
  const ambientScene = typeof raw.ambientScene === 'boolean' ? raw.ambientScene : defaults.ambientScene;
  const autoLockMinutes =
    typeof raw.autoLockMinutes === 'number' &&
    Number.isFinite(raw.autoLockMinutes) &&
    raw.autoLockMinutes >= 0 &&
    raw.autoLockMinutes <= 1440
      ? Math.round(raw.autoLockMinutes)
      : defaults.autoLockMinutes;

  const wallets: WalletSummary[] = Array.isArray(raw.wallets)
    ? raw.wallets
        .filter(isRecord)
        .map((w, idx) => {
          const createdAt = typeof w.createdAt === 'number' ? w.createdAt : Date.now();
          const addresses = normalizeDerivedAddresses(
            w.addresses,
            createdAt,
            normalizeNetwork(w.network),
          );
          const primaryAddress =
            typeof w.primaryAddress === 'string' && w.primaryAddress
              ? w.primaryAddress
              : addresses[0]?.address ?? '';
          const highestReceive = addresses
            .filter((a) => a.kind === 'receive')
            .reduce((max, a) => Math.max(max, a.index), -2);
          const highestChange = addresses
            .filter((a) => a.kind === 'change')
            .reduce((max, a) => Math.max(max, a.index), -1);

          return {
            id: typeof w.id === 'string' ? w.id : `wallet-${idx + 1}`,
            name: typeof w.name === 'string' ? w.name : `Wallet ${idx + 1}`,
            createdAt,
            network: normalizeNetwork(w.network),
            derivationScheme: 'scruple-hd-v1' as const,
            primaryAddress,
            addresses,
            nextReceiveIndex:
              typeof w.nextReceiveIndex === 'number' &&
              Number.isInteger(w.nextReceiveIndex) &&
              w.nextReceiveIndex >= 0 &&
              w.nextReceiveIndex % 2 === 0
                ? Math.max(w.nextReceiveIndex, highestReceive + 2)
                : Math.max(2, highestReceive + 2),
            nextChangeIndex:
              typeof w.nextChangeIndex === 'number' &&
              Number.isInteger(w.nextChangeIndex) &&
              w.nextChangeIndex >= 1 &&
              w.nextChangeIndex % 2 === 1
                ? Math.max(w.nextChangeIndex, highestChange + 2)
                : Math.max(1, highestChange + 2),
            balanceGrains:
              typeof w.balanceGrains === 'string' && /^\d+$/.test(w.balanceGrains)
                ? w.balanceGrains
                : '0',
            immatureBalanceGrains:
              typeof w.immatureBalanceGrains === 'string' && /^\d+$/.test(w.immatureBalanceGrains)
                ? w.immatureBalanceGrains
                : '0',
            backedUpAt:
              typeof w.backedUpAt === 'number' && Number.isFinite(w.backedUpAt) && w.backedUpAt > 0
                ? w.backedUpAt
                : null,
          };
        })
    : [];

  const activeWalletId =
    typeof raw.activeWalletId === 'string' && wallets.some((w) => w.id === raw.activeWalletId)
      ? raw.activeWalletId
      : wallets[0]?.id ?? null;

  const nostrIdentities: NostrIdentitySummary[] = Array.isArray(raw.nostrIdentities)
    ? raw.nostrIdentities
        .filter(isRecord)
        .filter(
          (n) =>
            typeof n.pubkey === 'string' &&
            /^[0-9a-f]{64}$/i.test(n.pubkey) &&
            typeof n.npub === 'string' &&
            n.npub.startsWith('npub1'),
        )
        .map((n, idx) => {
          const profile = normalizeNostrProfile(n.profile);
          return {
            id: typeof n.id === 'string' && n.id ? n.id : `nostr-${idx + 1}`,
            name: typeof n.name === 'string' && n.name ? n.name : `Nostr Identity ${idx + 1}`,
            pubkey: (n.pubkey as string).toLowerCase(),
            npub: n.npub as string,
            createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
            order: typeof n.order === 'number' && Number.isFinite(n.order) ? n.order : idx,
            relays: normalizeNostrRelays(n.relays),
            backedUpAt:
              typeof n.backedUpAt === 'number' && Number.isFinite(n.backedUpAt) && n.backedUpAt > 0
                ? n.backedUpAt
                : null,
            ...(profile ? { profile } : {}),
          };
        })
        .sort((a, b) => a.order - b.order)
        .map((n, idx) => ({ ...n, order: idx }))
    : [];

  const activeNostrId =
    typeof raw.activeNostrId === 'string' &&
    nostrIdentities.some((n) => n.id === raw.activeNostrId)
      ? raw.activeNostrId
      : nostrIdentities[0]?.id ?? null;

  const rawNodeProfiles: NodeProfile[] =
    Array.isArray(raw.nodeProfiles) && raw.nodeProfiles.length > 0
      ? (raw.nodeProfiles as Array<Omit<NodeProfile, 'mode'> & { mode?: string }>)
          .map((n): NodeProfile => {
            const rawId = typeof n.id === 'string' && n.id ? n.id : 'node-custom';
            const isLegacyExplorer =
              rawId === LEGACY_EXPLORER_NODE_ID || n.mode === 'explorer-readonly';
            if (isLegacyExplorer) {
              return {
                id: ELECTRUM_DEFAULT_NODE_ID,
                label: 'Scruple Electrum',
                url: ELECTRUM_DEFAULT_URL,
                network: 'mainnet',
                mode: 'electrum',
              };
            }
            const mode: NodeProfileMode =
              n.mode === 'electrum' || rawId === ELECTRUM_DEFAULT_NODE_ID ? 'electrum' : 'rpc';
            const label =
              typeof n.label === 'string' && n.label
                ? n.label
                : mode === 'electrum'
                  ? 'Scruple Electrum'
                  : 'Scruple Node';
            return {
              id: rawId,
              label,
              url:
                typeof n.url === 'string' && n.url
                  ? n.url
                  : mode === 'electrum'
                    ? ELECTRUM_DEFAULT_URL
                    : 'http://127.0.0.1:18332',
              network: normalizeNetwork(n.network),
              mode,
              ...(mode === 'rpc' && typeof n.rpcToken === 'string' && n.rpcToken.trim()
                ? { rpcToken: n.rpcToken.trim() }
                : {}),
            };
          })
          .filter((profile, idx, list) => list.findIndex((p) => p.id === profile.id) === idx)
      : defaults.nodeProfiles;

  const nodeProfiles = rawNodeProfiles.some((n) => n.id === ELECTRUM_DEFAULT_NODE_ID)
    ? rawNodeProfiles
    : [
        {
          id: ELECTRUM_DEFAULT_NODE_ID,
          label: 'Scruple Electrum',
          url: ELECTRUM_DEFAULT_URL,
          network: 'mainnet' as const,
          mode: 'electrum' as const,
        },
        ...rawNodeProfiles,
      ];

  const migratedActiveNodeId =
    raw.activeNodeId === LEGACY_EXPLORER_NODE_ID ? ELECTRUM_DEFAULT_NODE_ID : raw.activeNodeId;
  const activeNodeId =
    typeof migratedActiveNodeId === 'string' &&
    nodeProfiles.some((n) => n.id === migratedActiveNodeId)
      ? migratedActiveNodeId
      : defaults.activeNodeId;

  const lastActiveNodeIds: Partial<Record<ScrupleNetwork, string>> = {};
  if (raw.lastActiveNodeIds && typeof raw.lastActiveNodeIds === 'object') {
    for (const [net, id] of Object.entries(raw.lastActiveNodeIds as Record<string, unknown>)) {
      const migratedId = id === LEGACY_EXPLORER_NODE_ID ? ELECTRUM_DEFAULT_NODE_ID : id;
      const profile = nodeProfiles.find((n) => n.id === migratedId);
      if (profile && profile.network === net) {
        lastActiveNodeIds[profile.network] = profile.id;
      }
    }
  }

  return {
    schemaVersion: KEYSTORE_SCHEMA_VERSION,
    wallets,
    activeWalletId,
    nostrIdentities,
    activeNostrId,
    network,
    theme,
    unit,
    hideBalances,
    ambientScene,
    autoLockMinutes,
    nodeProfiles,
    activeNodeId,
    ...(Object.keys(lastActiveNodeIds).length > 0 ? { lastActiveNodeIds } : {}),
  };
}

export function toWalletSummary(record: WalletSecretRecord): WalletSummary {
  return {
    id: record.id,
    name: record.name,
    createdAt: record.createdAt,
    network: record.network,
    derivationScheme: record.derivationScheme,
    primaryAddress: record.primaryAddress,
    addresses: record.addresses.map((a) => ({ ...a })),
    nextReceiveIndex: record.nextReceiveIndex,
    nextChangeIndex: record.nextChangeIndex,
    balanceGrains: record.balanceGrains,
    immatureBalanceGrains: record.immatureBalanceGrains,
    backedUpAt: record.backedUpAt,
  };
}

export function toNostrIdentitySummary(record: NostrIdentitySecretRecord): NostrIdentitySummary {
  return {
    id: record.id,
    name: record.name,
    pubkey: record.pubkey,
    npub: record.npub,
    createdAt: record.createdAt,
    order: record.order,
    relays: structuredClone(record.relays),
    backedUpAt: record.backedUpAt,
    ...(record.profile ? { profile: { ...record.profile } } : {}),
  };
}
