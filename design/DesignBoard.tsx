import { Compass, Eye, EyeOff, Lock, Moon, Radio, Settings, Sun, Wallet } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import type { EngineStatusSnapshot, SettingsPatch, ThemeMode } from '../src/engine/protocol';
import { StatusDot } from '../src/sidepanel/components/ConnectionBar';
import { MillLogo } from '../src/sidepanel/components/MillLogo';
import { ToastProvider } from '../src/sidepanel/components/Toast';
import { IconButton, ModalPortalContext } from '../src/sidepanel/components/ui';
import { WalletSubscreen } from '../src/sidepanel/components/WalletSubscreen';
import { tabForScreen, type MainTabId, type ScreenId } from '../src/sidepanel/navigation';
import { CoinsTab } from '../src/sidepanel/screens/CoinsTab';
import { ExplorerTab } from '../src/sidepanel/screens/ExplorerTab';
import { NostrTab } from '../src/sidepanel/screens/NostrTab';
import { OnboardingScreen } from '../src/sidepanel/screens/Onboarding';
import { SettingsTab } from '../src/sidepanel/screens/SettingsTab';
import { UnlockScreen } from '../src/sidepanel/screens/Unlock';
import { WalletTab } from '../src/sidepanel/screens/WalletTab';

type ScreenKey =
  | 'board'
  | 'wallet'
  | 'explorer'
  | 'coins'
  | 'nostr-empty'
  | 'nostr-import'
  | 'nostr-active'
  | 'nostr-security'
  | 'nostr-edit-profile'
  | 'settings-explorer'
  | 'settings-local'
  | 'onboarding'
  | 'unlock';

const SAMPLE_ADDRESS = 'xsl1pm50ttxrpfnnrr8zfrm5eqc0adjwv8su4q9h0h3g8k2w7x2n8p9q5r';
const SAMPLE_NPUB = 'npub1q8m4v9x7y2w5t3r6n8k4j2h9g5f3d7s1a6z8x4c2v9b5n3m7k1j8h4g2';

function makeBaseStatus(theme: ThemeMode, overrides?: Partial<EngineStatusSnapshot>): EngineStatusSnapshot {
  const now = Date.now();
  const addresses = Array.from({ length: 7 }, (_, i) => ({
    index: i * 2,
    kind: 'receive' as const,
    addressHashHex: `${i.toString(16).padStart(2, '0')}`.repeat(32),
    pubkeyHex: '00'.repeat(83),
    address: i === 0 ? SAMPLE_ADDRESS : `xsl1paddr${i}millscruplehdv1sqisign000000000000000000000000`,
    createdAt: now - (7 - i) * 3600_000,
  }));

  const wallet = {
    id: 'xsl-w-1',
    name: 'Primary Stash',
    createdAt: now - 86_400_000 * 5,
    network: 'mainnet' as const,
    derivationScheme: 'scruple-hd-v1' as const,
    primaryAddress: SAMPLE_ADDRESS,
    addresses,
    nextReceiveIndex: 14,
    nextChangeIndex: 1,
    balanceGrains: '800515863',
    immatureBalanceGrains: '0',
    backedUpAt: now - 86_400_000 * 4,
  };

  const base: EngineStatusSnapshot = {
    vaultState: 'unlocked',
    activeWallet: wallet,
    activeWalletSync: {
      walletId: wallet.id,
      syncing: false,
      syncedHeight: 1519,
      syncedAt: now,
      spendableGrains: '800515863',
      immatureGrains: '0',
      discoveredAddresses: 7,
      error: null,
      utxos: [
        {
          outpointKey: '62f37cfb91e4a0c21f09b88e13a9dae93d:0',
          height: 1341,
          txIndex: 0,
          outIndex: 0,
          txidHex: '62f37cfb91e4a0c21f09b88e13a944019a22cc81e7f4b109c3a50199dae93d',
          addrHashHex: '00'.repeat(32),
          address: SAMPLE_ADDRESS,
          hdIndex: 0,
          addressKind: 'receive',
          amountGrains: '100000000',
          isCoinbase: false,
          mature: true,
          confirmations: 178,
        },
        {
          outpointKey: 'c3ffe77f44b911c092a351be84d9b252fa:0',
          height: 1031,
          txIndex: 0,
          outIndex: 0,
          txidHex: 'c3ffe77f44b911c092a351be84d90188732a109fb43c210884a19940b252fa',
          addrHashHex: '00'.repeat(32),
          address: SAMPLE_ADDRESS,
          hdIndex: 2,
          addressKind: 'receive',
          amountGrains: '700515863',
          isCoinbase: false,
          mature: true,
          confirmations: 488,
        },
      ],
      history: [
        {
          txid: '62f37cfb91e4a0c21f09b88e13a944019a22cc81e7f4b109c3a50199dae93d',
          direction: 'received',
          amountGrains: '100000000',
          feeGrains: '0',
          blockHeight: 1341,
          timestamp: now - 3600_000 * 6,
          confirmations: 178,
          coinbase: false,
        },
        {
          txid: 'c3ffe77f44b911c092a351be84d90188732a109fb43c210884a19940b252fa',
          direction: 'received',
          amountGrains: '100000000',
          feeGrains: '0',
          blockHeight: 1031,
          timestamp: now - 3600_000 * 18,
          confirmations: 488,
          coinbase: false,
        },
        {
          txid: 'a910cc318b2d4e7f90112233445566778899aabbccddeeff00112233445566',
          direction: 'received',
          amountGrains: '600515863',
          feeGrains: '5000',
          blockHeight: 980,
          timestamp: now - 3600_000 * 24,
          confirmations: 539,
          coinbase: false,
        },
      ],
    },
    wallets: [wallet],
    activeNostrIdentity: null,
    nostrIdentities: [],
    metadata: {
      schemaVersion: 2,
      wallets: [wallet],
      activeWalletId: wallet.id,
      nostrIdentities: [],
      activeNostrId: null,
      network: 'mainnet',
      theme,
      unit: 'xsl',
      hideBalances: false,
      ambientScene: false,
      autoLockMinutes: 15,
      nodeProfiles: [
        {
          id: 'electrum-mainnet',
          label: 'Scruple Electrum',
          url: 'https://electrum.scruple.money',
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
      ],
      activeNodeId: 'electrum-mainnet',
    },
    node: {
      state: 'connected',
      profileId: 'electrum-mainnet',
      label: 'Scruple Electrum',
      url: 'https://electrum.scruple.money',
      network: 'mainnet',
      mode: 'electrum',
      blockHeight: 1519,
      peerCount: null,
      mempoolLen: 3,
      coinbaseMaturity: 24,
      dustFloorGrains: '5000',
      tipHash: '000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f',
      lastCheckedAt: now,
      errorCode: null,
      errorMessage: null,
    },
    version: '0.1.0',
    target: 'chrome',
    unlockedAt: now,
    lastActivityAt: now,
  };

  return { ...base, ...overrides };
}

function makeNostrActiveStatus(theme: ThemeMode): EngineStatusSnapshot {
  const base = makeBaseStatus(theme);
  const id1 = {
    id: 'nostr-1',
    name: 'Alice Miller',
    pubkey: 'a'.repeat(64),
    npub: SAMPLE_NPUB,
    createdAt: Date.now() - 86_400_000 * 3,
    order: 0,
    relays: {
      'wss://relay.btcforplebs.com': { read: true, write: true },
      'wss://nostr.data.haus': { read: true, write: true },
      'wss://nostr.bitcoiner.social': { read: true, write: true },
    },
    backedUpAt: Date.now() - 86_400_000 * 2,
    profile: {
      displayName: 'Alice Miller',
      name: 'alice',
      about: 'Building post-quantum wallets and running my own Scruple node and Nostr relays.',
      nip05: 'alice@scruple.money',
      lud16: 'alice@coinos.io',
      website: 'https://scruple.money',
      updatedAt: Date.now() - 3600_000,
    },
  };
  return {
    ...base,
    activeNostrIdentity: id1,
    nostrIdentities: [id1],
    metadata: {
      ...base.metadata,
      nostrIdentities: [id1],
      activeNostrId: id1.id,
    },
  };
}

function makeLocalNodeStatus(theme: ThemeMode): EngineStatusSnapshot {
  const base = makeBaseStatus(theme);
  return {
    ...base,
    metadata: {
      ...base.metadata,
      activeNodeId: 'local-mainnet',
    },
    node: {
      ...base.node,
      profileId: 'local-mainnet',
      label: 'Local Scruple Node',
      url: 'http://127.0.0.1:18332',
      mode: 'rpc',
      peerCount: 8,
    },
  };
}

function SidePanelFrame({
  title,
  subtitle,
  width,
  activeTab,
  status,
  theme,
  onTogglePrivacy,
  children,
}: {
  title: string;
  subtitle?: string;
  width: number;
  activeTab?: ScreenId;
  status: EngineStatusSnapshot;
  theme: ThemeMode;
  onTogglePrivacy?: () => void;
  children: ReactNode;
}) {
  const tabs: Array<{ id: MainTabId; label: string; Icon: typeof Wallet }> = [
    { id: 'wallet', label: 'Wallet', Icon: Wallet },
    { id: 'explorer', label: 'Explorer', Icon: Compass },
    { id: 'nostr', label: 'Nostr', Icon: Radio },
    { id: 'settings', label: 'Settings', Icon: Settings },
  ];
  const highlightedTab = activeTab ? tabForScreen(activeTab) : null;
  const activeTabIndex = tabs.findIndex((t) => t.id === highlightedTab);

  const [frameEl, setFrameEl] = useState<HTMLDivElement | null>(null);

  const frameHeight = (() => {
    const raw = Number(new URLSearchParams(window.location.search).get('h'));
    return Number.isFinite(raw) && raw >= 640 && raw <= 2200 ? Math.round(raw) : 760;
  })();

  return (
    <section className="flex flex-col gap-2 shrink-0" style={{ width }}>
      <div className="flex items-baseline justify-between gap-2 px-1">
        <h2 className="text-xs font-semibold tracking-tight" style={{ color: 'var(--text-strong)' }}>
          {title}
        </h2>
        <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
          {subtitle ?? `${width}px`}
        </span>
      </div>

      <div
        ref={setFrameEl}
        data-theme={theme}
        className="relative flex flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          width,
          height: frameHeight,
          backgroundColor: 'var(--page-bg)',
          borderColor: 'var(--border-hover)',
          color: 'var(--text-strong)',
        }}
      >
        <ModalPortalContext.Provider value={frameEl}>
          {activeTab ? (
            <>
              <header
                className="mill-chrome relative z-20 flex h-[var(--header-height)] shrink-0 items-center justify-between gap-2 border-b px-3.5"
                style={{ borderColor: 'var(--border-default)' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MillLogo className="h-6 w-auto shrink-0" accentStalk />
                </div>
                <div className="flex items-center gap-0.5 shrink-0">
                  <IconButton
                    quiet
                    label={
                      status.metadata.hideBalances
                        ? 'Show balances and addresses'
                        : 'Hide balances and addresses'
                    }
                    active={status.metadata.hideBalances}
                    onClick={onTogglePrivacy}
                  >
                    {status.metadata.hideBalances ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </IconButton>
                  <IconButton quiet label="Toggle theme">
                    {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  </IconButton>
                  <IconButton quiet label="Lock vault">
                    <Lock className="h-3.5 w-3.5" />
                  </IconButton>
                </div>
              </header>

              <main className="relative z-10 flex-1 overflow-y-auto px-3.5 py-3.5">{children}</main>

              <nav
                aria-label="Mill sections"
                className="mill-nav mill-chrome relative z-20 shrink-0 border-t px-2 py-1.5"
                style={{ borderColor: 'var(--border-default)' }}
              >
                <div className="relative grid grid-cols-4">
                  <span
                    aria-hidden="true"
                    className="mill-nav-indicator pointer-events-none absolute inset-y-0 left-0"
                    style={{
                      width: `calc(100% / ${tabs.length})`,
                      transform: `translateX(calc(${activeTabIndex} * 100%))`,
                    }}
                  />
                  {tabs.map(({ id, label, Icon }) => {
                    const active = id === highlightedTab;
                    return (
                      <div
                        key={id}
                        data-active={active ? 'true' : undefined}
                        className="mill-tab min-w-0 select-none"
                      >
                        <span className="inline-flex shrink-0">
                          {id === 'explorer' ? (
                            <span className="relative inline-flex">
                              <Icon className="h-3.5 w-3.5" />
                              <span className="absolute -right-0.5 -top-0.5 flex">
                                <StatusDot state={status.node.state} size="xs" />
                              </span>
                            </span>
                          ) : (
                            <Icon className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <span className="truncate">{label}</span>
                      </div>
                    );
                  })}
                </div>
              </nav>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto">{children}</div>
          )}
        </ModalPortalContext.Provider>
      </div>
    </section>
  );
}

const SWATCH_TOKENS = [
  { name: 'Page BG', cssVar: '--page-bg' },
  { name: 'Card', cssVar: '--surface-card' },
  { name: 'Soft', cssVar: '--surface-soft' },
  { name: 'Border', cssVar: '--border-default' },
  { name: 'Accent', cssVar: '--accent' },
  { name: 'Earth', cssVar: '--accent-earth' },
  { name: 'Success', cssVar: '--success-text' },
  { name: 'Danger', cssVar: '--danger-text' },
];

function initialScreenFromUrl(): ScreenKey {
  const param = new URLSearchParams(window.location.search).get('screen');
  const valid: ScreenKey[] = [
    'board',
    'wallet',
    'explorer',
    'coins',
    'nostr-empty',
    'nostr-import',
    'nostr-active',
    'nostr-security',
    'nostr-edit-profile',
    'settings-explorer',
    'settings-local',
    'onboarding',
    'unlock',
  ];
  return valid.includes(param as ScreenKey) ? (param as ScreenKey) : 'board';
}

function initialThemeFromUrl(): ThemeMode {
  return new URLSearchParams(window.location.search).get('theme') === 'light' ? 'light' : 'dark';
}

function isBareFromUrl(): boolean {
  return new URLSearchParams(window.location.search).get('bare') === '1';
}

function initialPrivacyFromUrl(): boolean {
  return new URLSearchParams(window.location.search).get('privacy') === '1';
}

export function DesignBoard() {
  const [theme, setTheme] = useState<ThemeMode>(initialThemeFromUrl);
  const [hideBalances, setHideBalances] = useState<boolean>(initialPrivacyFromUrl);
  const [width, setWidth] = useState<number>(360);
  const [screen, setScreen] = useState<ScreenKey>(initialScreenFromUrl);
  const bare = isBareFromUrl();

  const [walletStatus, setWalletStatus] = useState<EngineStatusSnapshot>(() =>
    makeBaseStatus(theme),
  );
  const [nostrEmptyStatus, setNostrEmptyStatus] = useState<EngineStatusSnapshot>(() =>
    makeBaseStatus(theme),
  );
  const [nostrActiveStatus, setNostrActiveStatus] = useState<EngineStatusSnapshot>(() =>
    makeNostrActiveStatus(theme),
  );
  const [settingsExplorerStatus, setSettingsExplorerStatus] = useState<EngineStatusSnapshot>(() =>
    makeBaseStatus(theme),
  );
  const [settingsLocalStatus, setSettingsLocalStatus] = useState<EngineStatusSnapshot>(() =>
    makeLocalNodeStatus(theme),
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    setWalletStatus((s) => ({ ...s, metadata: { ...s.metadata, theme, hideBalances } }));
    setNostrEmptyStatus((s) => ({ ...s, metadata: { ...s.metadata, theme, hideBalances } }));
    setNostrActiveStatus((s) => ({ ...s, metadata: { ...s.metadata, theme, hideBalances } }));
    setSettingsExplorerStatus((s) => ({ ...s, metadata: { ...s.metadata, theme, hideBalances } }));
    setSettingsLocalStatus((s) => ({ ...s, metadata: { ...s.metadata, theme, hideBalances } }));
  }, [theme, hideBalances]);

  useEffect(() => {
    if (screen !== 'board') return;
    const raf = requestAnimationFrame(() => {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      window.scrollTo(0, 0);
    });
    return () => cancelAnimationFrame(raf);
  }, [screen]);

  async function patchStatus(
    setter: React.Dispatch<React.SetStateAction<EngineStatusSnapshot>>,
    patch: SettingsPatch,
  ) {
    setter((prev) => {
      const metadata = { ...prev.metadata, ...patch };
      const profile =
        metadata.nodeProfiles.find((p) => p.id === metadata.activeNodeId) ??
        metadata.nodeProfiles[0]!;
      return {
        ...prev,
        metadata,
        node: {
          ...prev.node,
          profileId: profile.id,
          label: profile.label,
          url: profile.url,
          network: profile.network,
          mode: profile.mode === 'electrum' ? 'electrum' : 'rpc',
        },
      };
    });
  }

  const navItems: Array<{ id: ScreenKey; label: string }> = [
    { id: 'board', label: 'All Artboards' },
    { id: 'wallet', label: 'Wallet' },
    { id: 'explorer', label: 'Explorer' },
    { id: 'coins', label: 'Coins' },
    { id: 'nostr-empty', label: 'Nostr (Empty)' },
    { id: 'nostr-import', label: 'Nostr (Import)' },
    { id: 'nostr-active', label: 'Nostr (Active)' },
    { id: 'nostr-security', label: 'Nostr (Manage Key)' },
    { id: 'nostr-edit-profile', label: 'Nostr (Edit Profile)' },
    { id: 'settings-explorer', label: 'Settings (Electrum)' },
    { id: 'settings-local', label: 'Settings (Local)' },
    { id: 'onboarding', label: 'Onboarding' },
    { id: 'unlock', label: 'Unlock' },
  ];

  const show = (k: ScreenKey) => screen === 'board' || screen === k;

  return (
    <ToastProvider>
      <div
        className="min-h-screen w-full"
        style={{ backgroundColor: 'var(--page-bg)', color: 'var(--text-strong)' }}
      >
        {/* Top Figma-style Design Board Toolbar */}
        {!bare ? (
          <header
            className="sticky top-0 z-40 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 backdrop-blur-md"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-default)',
            }}
          >
          <div className="flex items-center gap-3">
            <MillLogo className="h-5 w-auto" accentStalk />
            <span
              className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent-border)',
                color: 'var(--accent-strong)',
              }}
            >
              Design Board · v0.1.0
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {navItems.map((item) => {
              const active = screen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setScreen(item.id)}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--surface-soft)',
                    color: active ? 'var(--accent-fg)' : 'var(--text-secondary)',
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex rounded-lg border p-0.5"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              {[340, 360, 400].map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setWidth(w)}
                  className="rounded-md px-2 py-0.5 font-mono text-[10px] font-medium cursor-pointer"
                  style={{
                    backgroundColor: width === w ? 'var(--surface-card)' : 'transparent',
                    color: width === w ? 'var(--text-strong)' : 'var(--text-subtle)',
                  }}
                >
                  {w}px
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setHideBalances((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
              style={{
                backgroundColor: hideBalances ? 'var(--accent-soft)' : 'var(--surface-soft)',
                borderColor: hideBalances ? 'var(--accent-border)' : 'var(--border-default)',
                color: hideBalances ? 'var(--accent-strong)' : 'var(--text-strong)',
              }}
            >
              {hideBalances ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              <span>{hideBalances ? 'Privacy On' : 'Privacy'}</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-strong)',
              }}
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              <span>{theme === 'dark' ? 'Umber' : 'Vellum'}</span>
            </button>
          </div>
        </header>
        ) : null}

        {/* Design Tokens Strip (Board view only) */}
        {screen === 'board' && !bare ? (
          <div
            className="flex flex-wrap items-center gap-3 border-b px-5 py-3"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            <span
              className="font-mono text-[10px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-subtle)' }}
            >
              Palette ({theme === 'dark' ? 'Dark Umber' : 'Light Vellum'})
            </span>
            {SWATCH_TOKENS.map((t) => (
              <div key={t.cssVar} className="inline-flex items-center gap-1.5">
                <span
                  className="h-4 w-4 rounded-md border"
                  style={{
                    backgroundColor: `var(${t.cssVar})`,
                    borderColor: 'var(--border-hover)',
                  }}
                />
                <span className="font-mono text-[10px]" style={{ color: 'var(--text-secondary)' }}>
                  {t.name}
                </span>
              </div>
            ))}
          </div>
        ) : null}

        {/* Artboard Canvas */}
        <div
          className={
            screen === 'board'
              ? 'flex flex-wrap items-start gap-8 p-8'
              : bare
                ? 'flex justify-center p-4'
                : 'flex justify-center p-6'
          }
        >
          {show('wallet') ? (
            <SidePanelFrame
              title="01 · Wallet (Explorer Read-Only)"
              width={width}
              activeTab="wallet"
              status={walletStatus}
              theme={theme}
              onTogglePrivacy={() => setHideBalances((v) => !v)}
            >
              <WalletTab
                status={walletStatus}
                onToggleUnit={(unit) => void patchStatus(setWalletStatus, { unit })}
                onStatusChange={setWalletStatus}
                onOpenSettings={() => setScreen('settings-explorer')}
                onOpenEcash={() => {}}
                onOpenCoins={() => setScreen('coins')}
              />
            </SidePanelFrame>
          ) : null}

          {show('explorer') ? (
            <SidePanelFrame
              title="01b · Explorer (Chain & Lookup)"
              width={width}
              activeTab="explorer"
              status={walletStatus}
              theme={theme}
              onTogglePrivacy={() => setHideBalances((v) => !v)}
            >
              <ExplorerTab
                status={walletStatus}
                onStatusChange={setWalletStatus}
                onOpenSettings={() => setScreen('settings-explorer')}
              />
            </SidePanelFrame>
          ) : null}

          {show('coins') ? (
            <SidePanelFrame
              title="02 · Coins (UTXO Coin Control)"
              width={width}
              activeTab="coins"
              status={walletStatus}
              theme={theme}
              onTogglePrivacy={() => setHideBalances((v) => !v)}
            >
              <WalletSubscreen
                title="Coins"
                walletName={walletStatus.activeWallet?.name}
                onBack={() => setScreen('wallet')}
              >
                <CoinsTab
                  status={walletStatus}
                  onStatusChange={setWalletStatus}
                  onOpenSettings={() => setScreen('settings-explorer')}
                />
              </WalletSubscreen>
            </SidePanelFrame>
          ) : null}

          {show('nostr-empty') ? (
            <SidePanelFrame
              title="03 · Nostr (Empty + Explainer)"
              width={width}
              activeTab="nostr"
              status={nostrEmptyStatus}
              theme={theme}
            >
              <NostrTab status={nostrEmptyStatus} onStatusChange={setNostrEmptyStatus} />
            </SidePanelFrame>
          ) : null}

          {screen === 'nostr-import' ? (
            <SidePanelFrame
              title="03b · Import Nostr Key (Live kind:0 Preview)"
              width={width}
              activeTab="nostr"
              status={nostrEmptyStatus}
              theme={theme}
            >
              <NostrTab
                status={nostrEmptyStatus}
                onStatusChange={setNostrEmptyStatus}
                initialImportOpen
                initialImportSecret="nsec1vl029mgpspedva04g90vltkh6fvh240zqtv9k0t9af8935ke9laqsnlfe5"
                initialImportPreview={{
                  pubkey: 'e469138e6d53c59573b3a6f7f1614c98e2524c2838c569dc41c1343e1b448b84',
                  npub: 'npub1u3538rnda4ze2uanytmhzr2vnr39ynpg8rzkn8zpc26rux6y3wzq36x6e0',
                  alreadyImported: false,
                  profile: {
                    displayName: 'Alice Miller',
                    name: 'alice',
                    nip05: 'alice@scruple.money',
                    about:
                      'Building self-custodial post-quantum wallets and local-first Nostr tools.',
                    lud16: 'alice@getalby.com',
                    website: 'https://scruple.money',
                  },
                  relays: {
                    'wss://relay.btcforplebs.com': { read: true, write: true },
                    'wss://nostr.data.haus': { read: true, write: true },
                    'wss://nostr.bitcoiner.social': { read: true, write: true },
                  },
                  respondedRelays: ['wss://purplepag.es', 'wss://relay.primal.net'],
                }}
              />
            </SidePanelFrame>
          ) : null}

          {show('nostr-active') ? (
            <SidePanelFrame
              title="04 · Nostr (Active Identity)"
              width={width}
              activeTab="nostr"
              status={nostrActiveStatus}
              theme={theme}
            >
              <NostrTab status={nostrActiveStatus} onStatusChange={setNostrActiveStatus} />
            </SidePanelFrame>
          ) : null}

          {show('nostr-security') ? (
            <SidePanelFrame
              title="04b · Nostr (Manage Key)"
              width={width}
              activeTab="nostr"
              status={nostrActiveStatus}
              theme={theme}
            >
              <NostrTab
                status={nostrActiveStatus}
                onStatusChange={setNostrActiveStatus}
                initialSubview="security"
              />
            </SidePanelFrame>
          ) : null}

          {screen === 'nostr-edit-profile' ? (
            <SidePanelFrame
              title="04c · Edit Profile"
              width={width}
              activeTab="nostr"
              status={nostrActiveStatus}
              theme={theme}
            >
              <NostrTab
                status={nostrActiveStatus}
                onStatusChange={setNostrActiveStatus}
                initialEditProfileOpen
              />
            </SidePanelFrame>
          ) : null}

          {show('settings-explorer') ? (
            <SidePanelFrame
              title="05 · Settings (Electrum Default)"
              width={width}
              activeTab="settings"
              status={settingsExplorerStatus}
              theme={theme}
            >
              <SettingsTab
                status={settingsExplorerStatus}
                onUpdateSettings={(patch) => patchStatus(setSettingsExplorerStatus, patch)}
                onLock={async () => {}}
                onStatusChange={setSettingsExplorerStatus}
              />
            </SidePanelFrame>
          ) : null}

          {show('settings-local') ? (
            <SidePanelFrame
              title="06 · Settings (Local Full Node)"
              width={width}
              activeTab="settings"
              status={settingsLocalStatus}
              theme={theme}
            >
              <SettingsTab
                status={settingsLocalStatus}
                onUpdateSettings={(patch) => patchStatus(setSettingsLocalStatus, patch)}
                onLock={async () => {}}
                onStatusChange={setSettingsLocalStatus}
              />
            </SidePanelFrame>
          ) : null}

          {show('onboarding') ? (
            <SidePanelFrame
              title="07 · Onboarding"
              width={width}
              status={{ ...walletStatus, vaultState: 'uninitialized' }}
              theme={theme}
            >
              <OnboardingScreen onComplete={() => {}} />
            </SidePanelFrame>
          ) : null}

          {show('unlock') ? (
            <SidePanelFrame
              title="08 · Unlock Vault"
              width={width}
              status={{ ...walletStatus, vaultState: 'locked' }}
              theme={theme}
            >
              <UnlockScreen
                walletCount={1}
                onUnlocked={() => {}}
                onReset={() => {}}
                autoFocus={screen === 'unlock'}
              />
            </SidePanelFrame>
          ) : null}
        </div>
      </div>
    </ToastProvider>
  );
}
