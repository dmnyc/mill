import type { DisplayUnit } from '../lib/amount';
import {
  type EncryptedVaultBlob,
  KEYSTORE_FORMAT,
  KEYSTORE_SCHEMA_VERSION,
  KeystoreCryptoError,
  PBKDF2_ITERATIONS,
} from './crypto';

export { KEYSTORE_SCHEMA_VERSION };

export type ThemeMode = 'dark' | 'light';
export type ScrupleNetwork = 'mainnet' | 'testnet' | 'devnet';

export interface NodeProfile {
  id: string;
  label: string;
  url: string;
  network: ScrupleNetwork;
  /** Optional Scruple RPC `.cookie` hex or static `--rpc-token` auth secret. */
  rpcToken?: string;
}

export interface PoolProfile {
  id: string;
  label: string;
  url: string;
  workerName: string;
}

export interface DerivedAddressRecord {
  index: number;
  kind: 'receive' | 'change';
  addressHashHex: string;
  pubkeyHex: string;
  address: string;
  createdAt: number;
}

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

export interface VaultPayloadV1 {
  schemaVersion: typeof KEYSTORE_SCHEMA_VERSION;
  wallets: WalletSecretRecord[];
}

export interface PublicMetadata {
  schemaVersion: typeof KEYSTORE_SCHEMA_VERSION;
  wallets: WalletSummary[];
  activeWalletId: string | null;
  network: ScrupleNetwork;
  theme: ThemeMode;
  unit: DisplayUnit;
  hideBalances: boolean;
  ambientScene: boolean;
  autoLockMinutes: number;
  nodeProfiles: NodeProfile[];
  activeNodeId: string;
  poolProfiles: PoolProfile[];
  activePoolId: string;
}

export const DEFAULT_NODE_PROFILES: NodeProfile[] = [
  {
    id: 'local-mainnet',
    label: 'Local Scruple Node',
    url: 'http://127.0.0.1:18332',
    network: 'mainnet',
  },
  {
    id: 'local-testnet',
    label: 'Local Testnet Node',
    url: 'http://127.0.0.1:28332',
    network: 'testnet',
  },
  {
    id: 'local-devnet',
    label: 'Local Devnet Node',
    url: 'http://127.0.0.1:38332',
    network: 'devnet',
  },
];

export const DEFAULT_POOL_PROFILES: PoolProfile[] = __MILL_MINING__
  ? [
      {
        id: 'local-pool',
        label: 'Local scruple-pool-v1',
        url: 'ws://127.0.0.1:3333',
        workerName: 'mill-worker-1',
      },
    ]
  : [];

export function createDefaultPublicMetadata(): PublicMetadata {
  return {
    schemaVersion: KEYSTORE_SCHEMA_VERSION,
    wallets: [],
    activeWalletId: null,
    network: 'mainnet',
    theme: 'dark',
    unit: 'xsl',
    hideBalances: false,
    ambientScene: true,
    autoLockMinutes: 15,
    nodeProfiles: structuredClone(DEFAULT_NODE_PROFILES),
    activeNodeId: DEFAULT_NODE_PROFILES[0]!.id,
    poolProfiles: structuredClone(DEFAULT_POOL_PROFILES),
    activePoolId: DEFAULT_POOL_PROFILES[0]?.id ?? '',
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

function normalizeDerivedAddresses(raw: unknown, fallbackCreatedAt: number): DerivedAddressRecord[] {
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
    out.push({
      index,
      kind: item.kind === 'change' || index % 2 === 1 ? 'change' : 'receive',
      addressHashHex,
      pubkeyHex,
      address,
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : fallbackCreatedAt,
    });
  }
  return out;
}

/**
 * Validate and migrate an encrypted vault envelope to `mill-keystore-v1`.
 */
export function migrateEncryptedVault(raw: unknown): EncryptedVaultBlob {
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

  // Support migrating an unversioned/v0 draft envelope that already carries PBKDF2 + AES-GCM fields.
  const format =
    raw.format === KEYSTORE_FORMAT || (version === 0 && raw.format === undefined)
      ? KEYSTORE_FORMAT
      : null;

  if (!format) {
    throw new KeystoreCryptoError(
      'INVALID_FORMAT',
      `Unsupported keystore format: ${String(raw.format)}`,
    );
  }

  const salt = raw.salt;
  const iv = raw.iv;
  const ciphertext = raw.ciphertext;
  if (typeof salt !== 'string' || typeof iv !== 'string' || typeof ciphertext !== 'string') {
    throw new KeystoreCryptoError('INVALID_FORMAT', 'Encrypted vault is missing salt, iv, or ciphertext');
  }

  const iterations =
    typeof raw.iterations === 'number' && Number.isInteger(raw.iterations)
      ? raw.iterations
      : PBKDF2_ITERATIONS;

  const now = Date.now();
  return {
    format: KEYSTORE_FORMAT,
    version: version === 0 ? KEYSTORE_SCHEMA_VERSION : version,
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
 * Validate and migrate decrypted vault payload to `VaultPayloadV1`.
 */
export function migrateVaultPayload(raw: unknown): VaultPayloadV1 {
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

  const rawWallets = Array.isArray(raw.wallets) ? raw.wallets : [];
  const wallets: WalletSecretRecord[] = rawWallets.map((entry, idx) => {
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
    const addresses = normalizeDerivedAddresses(entry.addresses, createdAt);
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
  });

  return {
    schemaVersion: KEYSTORE_SCHEMA_VERSION,
    wallets,
  };
}

/**
 * Normalize and migrate public metadata stored in `storage.local`.
 */
export function migratePublicMetadata(raw: unknown): PublicMetadata {
  const defaults = createDefaultPublicMetadata();
  if (!isRecord(raw)) return defaults;

  const theme: ThemeMode = raw.theme === 'light' ? 'light' : 'dark';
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
          const addresses = normalizeDerivedAddresses(w.addresses, createdAt);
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

  const nodeProfiles =
    Array.isArray(raw.nodeProfiles) && raw.nodeProfiles.length > 0
      ? (raw.nodeProfiles as NodeProfile[]).map((n) => ({
          id: typeof n.id === 'string' && n.id ? n.id : 'node-custom',
          label: typeof n.label === 'string' && n.label ? n.label : 'Scruple Node',
          url: typeof n.url === 'string' && n.url ? n.url : 'http://127.0.0.1:18332',
          network: normalizeNetwork(n.network),
          ...(typeof n.rpcToken === 'string' && n.rpcToken.trim()
            ? { rpcToken: n.rpcToken.trim() }
            : {}),
        }))
      : defaults.nodeProfiles;
  const activeNodeId =
    typeof raw.activeNodeId === 'string' && nodeProfiles.some((n) => n.id === raw.activeNodeId)
      ? raw.activeNodeId
      : nodeProfiles[0]!.id;

  const poolProfiles =
    Array.isArray(raw.poolProfiles) && raw.poolProfiles.length > 0
      ? (raw.poolProfiles as PoolProfile[])
      : defaults.poolProfiles;
  const activePoolId =
    typeof raw.activePoolId === 'string' && poolProfiles.some((p) => p.id === raw.activePoolId)
      ? raw.activePoolId
      : poolProfiles[0]?.id ?? '';

  return {
    schemaVersion: KEYSTORE_SCHEMA_VERSION,
    wallets,
    activeWalletId,
    network,
    theme,
    unit,
    hideBalances,
    ambientScene,
    autoLockMinutes,
    nodeProfiles,
    activeNodeId,
    poolProfiles,
    activePoolId,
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
