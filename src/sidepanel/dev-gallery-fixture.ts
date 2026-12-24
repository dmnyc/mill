import type {
  AuthorizedAppEntry,
  EngineStatusSnapshot,
  IdentityPermissionsSnapshot,
  NostrIdentitySummary,
  NostrSigningHistoryEntry,
  ScrupleNetwork,
  ThemeMode,
  WalletHistoryRecord,
  WalletSummary,
  WalletUtxoRecord,
} from '../engine/protocol';
import { parseScrupleToGrains } from '../lib/amount';

export interface DevGalleryState {
  snapshot: EngineStatusSnapshot;
  permissionsByPubkey: Record<string, IdentityPermissionsSnapshot>;
  authorizedApps: AuthorizedAppEntry[];
  signingHistory: NostrSigningHistoryEntry[];
}

const DEMO_PRIMARY_PUBKEY =
  'e469138e6d53c59573b3a6f7f1614c98e2524c2838c569dc41c1343e1b448b84';
const DEMO_PRIMARY_NPUB =
  'npub1u3538rnd20ze2uan5mmlzc2vnr39ynpg8rzknhzpcy6rux6y3wzqd5r5wl';
const DEMO_WORK_PUBKEY =
  '7b9e2c140f884a31d6c5e023b7a14f90c3e8d21a5b6f09e4c1d8a7f3e2b5c4a1';
const DEMO_WORK_NPUB =
  'npub10w0zc9q03p9rr4k9uq3m0g20jrp735s6tdhsnexpmznl8c44cjssead99q';

const DEMO_ADDR_0 =
  'xsl1q9k4v7x2m8p3w6n5r0t4y8u2c6f9h3j7l5d0s4a8e2g6k9m3p7r5v0w4x8z2q6c';
const DEMO_ADDR_2 =
  'xsl1q4m8p2r6v0w5x9z3c7f1h4j8l2n6q0s4u8w2y6a0d4g8k2m6p0r4t8v2x6z0p9r';
const DEMO_ADDR_4 =
  'xsl1q7r2t6v0x4z8c2f6h0j4l8n2p6q0s4u8w2y6a0d4g8k2m6p0r4t8v2x6z0c4f8a';
const DEMO_CHANGE_1 =
  'xsl1q2c6f0h4j8l2n6p0r4t8v2x6z0a4d8g2k6m0p4r8t2v6x0z4c8f2h6j0l4n8w3s';

function parseOptionalGrains(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = parseScrupleToGrains(raw.trim(), 'xsl');
    return parsed >= 0n ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Dev-only mock display-funds and gallery snapshot builder.
 * Only reachable in `vite dev` / `design:board` (`import.meta.env.DEV`) outside
 * browser extension runtimes. Completely tree-shaken from production builds.
 */
export function buildDevGalleryState(
  baseSnapshot: EngineStatusSnapshot,
): DevGalleryState | null {
  if (typeof window === 'undefined') return null;

  const params = new URLSearchParams(window.location.search);
  const demoMode = params.get('demo');
  if (demoMode !== 'gallery' && demoMode !== 'funds') {
    return null;
  }

  const screen = params.get('screen');
  const themeParam = params.get('theme');
  const theme: ThemeMode =
    themeParam === 'light' || themeParam === 'pitch' ? themeParam : 'dark';
  const networkParam = params.get('network');
  const network: ScrupleNetwork =
    networkParam === 'testnet' || networkParam === 'devnet' ? networkParam : 'mainnet';
  const now = Date.now();
  const min = 60_000;
  const hr = 60 * min;
  const day = 24 * hr;

  const customSpendable = parseOptionalGrains(params.get('funds'));
  const customImmature = parseOptionalGrains(params.get('immature'));

  const rawUtxos: WalletUtxoRecord[] = [
    {
      outpointKey: 'a4f91e0c7d3b28e541c9a06f3b8e2d7491c5a8f0e3d6b2947c1e5a8d3f6b0912:0',
      height: 18_412,
      txIndex: 0,
      outIndex: 0,
      txidHex: 'a4f91e0c7d3b28e541c9a06f3b8e2d7491c5a8f0e3d6b2947c1e5a8d3f6b0912',
      addrHashHex: '11'.repeat(32),
      address: DEMO_ADDR_0,
      hdIndex: 0,
      addressKind: 'receive',
      amountGrains: customImmature ?? '125000000',
      isCoinbase: false,
      mature: true,
      confirmations: 18,
    },
    {
      outpointKey: '7c3e9a1f5b8d204e6a9c1f3d7b5e8204c6a9d1f3e5b7a902c4e6f8a1b3d5e709:0',
      height: 18_398,
      txIndex: 2,
      outIndex: 0,
      txidHex: '7c3e9a1f5b8d204e6a9c1f3d7b5e8204c6a9d1f3e5b7a902c4e6f8a1b3d5e709',
      addrHashHex: '11'.repeat(32),
      address: DEMO_ADDR_0,
      hdIndex: 0,
      addressKind: 'receive',
      amountGrains: customSpendable ?? '186500000',
      isCoinbase: false,
      mature: true,
      confirmations: 32,
    },
    {
      outpointKey: 'e8b24d6f9a1c305e7b9d2f4a6c8e0135a7c9e1f3b5d7a9c0e2f4b6d8a0c2e418:0',
      height: 18_290,
      txIndex: 0,
      outIndex: 0,
      txidHex: 'e8b24d6f9a1c305e7b9d2f4a6c8e0135a7c9e1f3b5d7a9c0e2f4b6d8a0c2e418',
      addrHashHex: '22'.repeat(32),
      address: DEMO_ADDR_2,
      hdIndex: 2,
      addressKind: 'receive',
      amountGrains: customSpendable ? '0' : '125000000',
      isCoinbase: false,
      mature: true,
      confirmations: 140,
    },
    {
      outpointKey: '3d7a1c5e9b2f406a8c0e2d4f6a8b1357c9e1f3a5b7d9c0e2f4a6b8d0c2e4f621:1',
      height: 18_215,
      txIndex: 4,
      outIndex: 1,
      txidHex: '3d7a1c5e9b2f406a8c0e2d4f6a8b1357c9e1f3a5b7d9c0e2f4a6b8d0c2e4f621',
      addrHashHex: '22'.repeat(32),
      address: DEMO_ADDR_2,
      hdIndex: 2,
      addressKind: 'receive',
      amountGrains: customSpendable ? '0' : '72418586',
      isCoinbase: false,
      mature: true,
      confirmations: 215,
    },
    {
      outpointKey: '9f1c3e5a7b9d0246e8a0c2e4f6b8d012a4c6e8f0b2d4a6c8e0f2b4d6a8c0e234:1',
      height: 18_140,
      txIndex: 1,
      outIndex: 1,
      txidHex: '9f1c3e5a7b9d0246e8a0c2e4f6b8d012a4c6e8f0b2d4a6c8e0f2b4d6a8c0e234',
      addrHashHex: '33'.repeat(32),
      address: DEMO_CHANGE_1,
      hdIndex: 1,
      addressKind: 'change',
      amountGrains: customSpendable ? '0' : '21850000',
      isCoinbase: false,
      mature: true,
      confirmations: 290,
    },
  ];
  const utxos: WalletUtxoRecord[] = rawUtxos.filter((u) => BigInt(u.amountGrains) > 0n);

  const spendableGrains = utxos
    .filter((u) => u.mature)
    .reduce((acc, u) => acc + BigInt(u.amountGrains), 0n)
    .toString();
  const immatureGrains = utxos
    .filter((u) => !u.mature)
    .reduce((acc, u) => acc + BigInt(u.amountGrains), 0n)
    .toString();

  const history: WalletHistoryRecord[] = [
    {
      txid: 'a4f91e0c7d3b28e541c9a06f3b8e2d7491c5a8f0e3d6b2947c1e5a8d3f6b0912',
      direction: 'received',
      amountGrains: '125000000',
      feeGrains: '0',
      blockHeight: 18_412,
      timestamp: Math.floor((now - 18 * min) / 1000),
      confirmations: 18,
      coinbase: false,
    },
    {
      txid: '7c3e9a1f5b8d204e6a9c1f3d7b5e8204c6a9d1f3e5b7a902c4e6f8a1b3d5e709',
      direction: 'received',
      amountGrains: '186500000',
      feeGrains: '12400',
      blockHeight: 18_398,
      timestamp: Math.floor((now - 2 * hr) / 1000),
      confirmations: 32,
      coinbase: false,
    },
    {
      txid: '5b1d8f3a6c9e0247a1c3e5f7b9d02468a0c2e4f6b8d01234a6c8e0f2b4d6a855',
      direction: 'sent',
      amountGrains: '50000000',
      feeGrains: '18500',
      blockHeight: 18_344,
      timestamp: Math.floor((now - 6 * hr) / 1000),
      confirmations: 86,
      coinbase: false,
    },
    {
      txid: 'e8b24d6f9a1c305e7b9d2f4a6c8e0135a7c9e1f3b5d7a9c0e2f4b6d8a0c2e418',
      direction: 'received',
      amountGrains: '125000000',
      feeGrains: '0',
      blockHeight: 18_290,
      timestamp: Math.floor((now - 1 * day) / 1000),
      confirmations: 140,
      coinbase: false,
    },
    {
      txid: '3d7a1c5e9b2f406a8c0e2d4f6a8b1357c9e1f3a5b7d9c0e2f4a6b8d0c2e4f621',
      direction: 'received',
      amountGrains: '72418586',
      feeGrains: '14200',
      blockHeight: 18_215,
      timestamp: Math.floor((now - 2 * day) / 1000),
      confirmations: 215,
      coinbase: false,
    },
    {
      txid: '9f1c3e5a7b9d0246e8a0c2e4f6b8d012a4c6e8f0b2d4a6c8e0f2b4d6a8c0e234',
      direction: 'sent',
      amountGrains: '32500000',
      feeGrains: '15800',
      blockHeight: 18_140,
      timestamp: Math.floor((now - 4 * day) / 1000),
      confirmations: 290,
      coinbase: false,
    },
  ];

  // `&pending=1` adds an unconfirmed (mempool) receive to preview the pending state.
  if (params.get('pending') === '1') {
    history.unshift({
      txid: 'b05f81798b561af20a897fd612a5942c659db94e1f46f7e45fa80100609eada0',
      direction: 'received',
      amountGrains: '25000',
      feeGrains: '4185',
      blockHeight: null,
      timestamp: Math.floor((now - 20_000) / 1000),
      confirmations: 0,
      coinbase: false,
    });
  }

  const primaryWallet: WalletSummary = {
    id: 'xsl-w-demo-1',
    name: 'Primary Stash',
    createdAt: now - 14 * day,
    network: 'mainnet',
    derivationScheme: 'scruple-hd-v1',
    primaryAddress: DEMO_ADDR_0,
    addresses: [
      {
        index: 0,
        kind: 'receive',
        addressHashHex: '11'.repeat(32),
        pubkeyHex: '11'.repeat(83),
        address: DEMO_ADDR_0,
        createdAt: now - 14 * day,
        usedOn: { mainnet: now - 13 * day },
        sharedOn: { mainnet: now - 14 * day },
      },
      {
        index: 2,
        kind: 'receive',
        addressHashHex: '22'.repeat(32),
        pubkeyHex: '22'.repeat(83),
        address: DEMO_ADDR_2,
        createdAt: now - 9 * day,
        usedOn: { mainnet: now - 8 * day },
        sharedOn: { mainnet: now - 9 * day },
      },
      {
        index: 1,
        kind: 'change',
        addressHashHex: '33'.repeat(32),
        pubkeyHex: '33'.repeat(83),
        address: DEMO_CHANGE_1,
        createdAt: now - 4 * day,
      },
      {
        index: 4,
        kind: 'receive',
        addressHashHex: '44'.repeat(32),
        pubkeyHex: '44'.repeat(83),
        address: DEMO_ADDR_4,
        createdAt: now - 1 * day,
        sharedOn: { mainnet: now - 1 * day },
      },
    ],
    nextReceiveIndex: 6,
    nextChangeIndex: 3,
    balanceGrains: spendableGrains,
    immatureBalanceGrains: immatureGrains,
    // ?backup=pending shows the not-yet-backed-up state (backup notice with attention glow).
    backedUpAt: params.get('backup') === 'pending' ? null : now - 14 * day,
  };

  // ?wallets=N (2-8) adds extra wallets to preview the wallet menu and Remove wallet.
  const extraWalletNames = ['Savings', 'Business', 'Spending', 'Cold Reserve', 'Gifts', 'Test Wallet', 'Old Stash'];
  const walletCount = Math.min(8, Math.max(1, Number(params.get('wallets') ?? '1') || 1));
  const extraWallets: WalletSummary[] = extraWalletNames.slice(0, walletCount - 1).map((name, i) => ({
    ...primaryWallet,
    id: `wallet-demo-${i + 2}`,
    name,
    balanceGrains: i % 3 === 2 ? '0' : String(BigInt(i + 1) * 12_345_678n),
    immatureBalanceGrains: '0',
    backedUpAt: i === 1 ? null : now - 3 * day,
  }));
  const allWallets = [primaryWallet, ...extraWallets];

  const primaryIdentity: NostrIdentitySummary = {
    id: 'nostr-demo-1',
    name: 'Riley Mills',
    pubkey: DEMO_PRIMARY_PUBKEY,
    npub: DEMO_PRIMARY_NPUB,
    createdAt: now - 12 * day,
    order: 0,
    relays: {
      'wss://relay.primal.net': { read: true, write: true },
      'wss://relay.ditto.pub': { read: true, write: true },
      'wss://nostr.data.haus': { read: true, write: true },
    },
    backedUpAt: now - 12 * day,
    profile: {
      displayName: 'Riley Mills',
      name: 'rileymills',
      about: `Milling grain, signing notes. #Scruple #Nostr\nAlt: nostr:${DEMO_WORK_NPUB}`,
      updatedAt: now - 2 * day,
    },
  };

  const workIdentity: NostrIdentitySummary = {
    id: 'nostr-demo-2',
    name: 'Burner',
    pubkey: DEMO_WORK_PUBKEY,
    npub: DEMO_WORK_NPUB,
    createdAt: now - 5 * day,
    order: 1,
    relays: {
      'wss://relay.nostr.net': { read: true, write: true },
      'wss://relay.ditto.pub': { read: true, write: true },
    },
    backedUpAt: now - 5 * day,
    profile: {
      displayName: 'burner',
      name: 'burner',
      updatedAt: now - 5 * day,
    },
  };

  const nodeProfiles = baseSnapshot.metadata.nodeProfiles.map((profile) =>
    profile.id === 'local-mainnet'
      ? {
          ...profile,
          rpcToken: '9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a39281706f5e4d3c2b1a0',
        }
      : profile,
  );

  const isOnboarding = screen === 'onboarding';

  const snapshot: EngineStatusSnapshot = {
    ...baseSnapshot,
    vaultState: isOnboarding ? 'uninitialized' : 'unlocked',
    activeWallet: isOnboarding ? null : primaryWallet,
    activeWalletSync: isOnboarding
      ? null
      : {
          walletId: primaryWallet.id,
          syncing: false,
          syncedHeight: 18_429,
          syncedAt: now - 15_000,
          spendableGrains,
          immatureGrains,
          pendingChangeGrains: '0',
          utxos,
          history,
          discoveredAddresses: 4,
          error: null,
        },
    wallets: isOnboarding ? [] : allWallets,
    activeNostrIdentity: isOnboarding ? null : primaryIdentity,
    nostrIdentities: isOnboarding ? [] : [primaryIdentity, workIdentity],
    metadata: {
      ...baseSnapshot.metadata,
      theme,
      wallets: isOnboarding ? [] : allWallets,
      activeWalletId: isOnboarding ? null : primaryWallet.id,
      nostrIdentities: isOnboarding ? [] : [primaryIdentity, workIdentity],
      activeNostrId: isOnboarding ? null : primaryIdentity.id,
      network,
      activeNodeId: `local-${network}`,
      nodeProfiles,
    },
    node:
      params.get('node') === 'electrum'
        ? {
            state: 'connected',
            profileId: 'electrum-mainnet',
            label: 'Scruple Electrum',
            url: 'https://electrum.scruple.money',
            network: 'mainnet',
            mode: 'electrum',
            blockHeight: 18_429,
            peerCount: null,
            mempoolLen: 3,
            coinbaseMaturity: 24,
            dustFloorGrains: '5000',
            tipHash: '0000000000049f8e2c7d1a5b9e3f0428c6a1d9e7b3f5a2c8d0e4f6a1b3c5d7e9',
            lastCheckedAt: now - 15_000,
            errorCode: null,
            errorMessage: null,
          }
        : {
            state: 'connected',
            profileId: 'local-mainnet',
            label: 'Local Scruple Node',
            url: 'http://127.0.0.1:18332',
            network: 'mainnet',
            mode: 'rpc',
            blockHeight: 18_429,
            peerCount: 12,
            mempoolLen: 3,
            coinbaseMaturity: 24,
            dustFloorGrains: '5000',
            tipHash: '0000000000049f8e2c7d1a5b9e3f0428c6a1d9e7b3f5a2c8d0e4f6a1b3c5d7e9',
            lastCheckedAt: now - 15_000,
            errorCode: null,
            errorMessage: null,
          },
    unlockedAt: isOnboarding ? null : now - 10 * min,
    lastActivityAt: isOnboarding ? null : now,
  };

  const permissionsByPubkey: Record<string, IdentityPermissionsSnapshot> = {
    [DEMO_PRIMARY_PUBKEY]: {
      pubkey: DEMO_PRIMARY_PUBKEY,
      hosts: [
        {
          host: 'jumble.social',
          level: 'trusted',
          updatedAt: now - 35 * min,
          allowedKinds: [1, 7],
          relaxExpiresAt: null,
          isDefaultForSite: true,
        },
        {
          host: 'scruple.xyz',
          level: 'readonly',
          updatedAt: now - 90 * min,
          allowedKinds: [],
          relaxExpiresAt: null,
          isDefaultForSite: true,
        },
        {
          host: 'coracle.social',
          level: 'readonly',
          updatedAt: now - 3 * hr,
          allowedKinds: [],
          relaxExpiresAt: null,
          isDefaultForSite: true,
        },
        {
          host: 'highlighter.com',
          level: 'ask',
          updatedAt: now - 1 * day,
          allowedKinds: [1],
          relaxExpiresAt: null,
          isDefaultForSite: true,
        },
      ],
    },
    [DEMO_WORK_PUBKEY]: {
      pubkey: DEMO_WORK_PUBKEY,
      hosts: [
        {
          host: 'gitworkshop.dev',
          level: 'ask',
          updatedAt: now - 2 * day,
          allowedKinds: [],
          relaxExpiresAt: null,
          isDefaultForSite: true,
        },
      ],
    },
  };

  const authorizedApps: AuthorizedAppEntry[] = Object.entries(permissionsByPubkey).flatMap(
    ([pubkey, perms]) =>
      perms.hosts.map((h) => ({
        pubkey,
        host: h.host,
        level: h.level,
        updatedAt: h.updatedAt,
        allowedKinds: h.allowedKinds,
        relaxExpiresAt: h.relaxExpiresAt,
        isDefaultForSite: Boolean(h.isDefaultForSite),
      })),
  );

  const signingHistory: NostrSigningHistoryEntry[] = [
    {
      id: 'nh-demo-1',
      timestamp: now - 12 * min,
      host: 'jumble.social',
      pubkey: DEMO_PRIMARY_PUBKEY,
      method: 'signEvent',
      outcome: 'auto_allowed',
      eventKind: 1,
      eventId: '8a1c3e5f7b9d0246a8c0e2f4b6d8a0c2e4f6b8d01234a6c8e0f2b4d6a8c0e211',
      summary: 'Short text note (kind 1)',
    },
    {
      id: 'nh-demo-2',
      timestamp: now - 48 * min,
      host: 'jumble.social',
      pubkey: DEMO_PRIMARY_PUBKEY,
      method: 'nip44.encrypt',
      outcome: 'approved',
      summary: 'Encrypted direct message',
    },
    {
      id: 'nh-demo-scruple',
      timestamp: now - 90 * min,
      host: 'scruple.xyz',
      pubkey: DEMO_PRIMARY_PUBKEY,
      method: 'getPublicKey',
      outcome: 'approved',
      summary: 'Shared public key',
    },
    {
      id: 'nh-demo-3',
      timestamp: now - 3 * hr,
      host: 'coracle.social',
      pubkey: DEMO_PRIMARY_PUBKEY,
      method: 'getPublicKey',
      outcome: 'auto_allowed',
      summary: 'Shared public key',
    },
    {
      id: 'nh-demo-4',
      timestamp: now - 5 * hr,
      host: 'highlighter.com',
      pubkey: DEMO_PRIMARY_PUBKEY,
      method: 'signEvent',
      outcome: 'approved',
      eventKind: 9802,
      eventId: '4c6e8a0b2d4f6a8c0e2f4b6d8a0c2e4f6b8d01234a6c8e0f2b4d6a8c0e2f499',
      summary: 'Highlight (kind 9802)',
    },
  ];

  return {
    snapshot,
    permissionsByPubkey,
    authorizedApps,
    signingHistory,
  };
}
