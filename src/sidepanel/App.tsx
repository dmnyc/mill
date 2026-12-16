import {
  Coins,
  Compass,
  Eclipse,
  Eye,
  EyeOff,
  Lock,
  Moon,
  Radio,
  Settings,
  Sun,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EngineStatusSnapshot,
  NodeStatusSnapshot,
  NostrApprovalGrant,
  SettingsPatch,
  ThemeMode,
} from '../engine/protocol';
import type { PendingNostrPromptView } from '../provider/prompt-protocol';
import type { PendingScruplePromptView } from '../provider/scruple-protocol';
import { hasExtensionRuntime } from '../lib/ext';
import { MillLogo, MillMark } from './components/MillLogo';
import { MillScene } from './components/MillScene';
import { NostrApprovalQueue } from './components/NostrApprovalQueue';
import { ScrupleApprovalQueue } from './components/ScrupleApprovalQueue';
import { ToastProvider, useToast } from './components/Toast';
import { IconButton, Spinner, StatusDot } from './components/ui';
import { getMainTabs, type MainTabId } from './navigation';
import { CoinsTab } from './screens/CoinsTab';
import { ExplorerTab, getNodeStatusTone } from './screens/ExplorerTab';
import { NostrTab } from './screens/NostrTab';
import { OnboardingScreen } from './screens/Onboarding';
import { SettingsTab } from './screens/SettingsTab';
import { UnlockScreen } from './screens/Unlock';
import { useDicePhraseWaiting } from './components/NewPhraseSource';
import { WalletTab } from './screens/WalletTab';
import { walletClient } from './wallet-client';

/** Short theme names flashed in the title bar after a switch. */
const THEME_NAMES: Record<ThemeMode, string> = {
  dark: 'Umber',
  light: 'Vellum',
  pitch: 'Pitch',
};
const THEME_FLASH_MS = 1600;

/**
 * Background re-sync cadence while the panel is open and unlocked, so incoming coins show up
 * from the mempool without a manual refresh. Faster while something is still unconfirmed;
 * slightly gentler against the shared public Electrum server than a local node.
 */
const POLL_MS = {
  rpc: { idle: 10_000, pending: 5_000 },
  electrum: { idle: 20_000, pending: 8_000 },
} as const;

/** Header quick toggle cycles Umber → Vellum → Pitch → Umber. */
const THEME_CYCLE: Record<ThemeMode, { next: ThemeMode; label: string }> = {
  dark: { next: 'light', label: 'Light Vellum' },
  light: { next: 'pitch', label: 'Pitch Black' },
  pitch: { next: 'dark', label: 'Dark Umber' },
};

function resolveInitialTab(tabs: ReturnType<typeof getMainTabs>): MainTabId {
  if (import.meta.env.DEV && !hasExtensionRuntime() && typeof window !== 'undefined') {
    const requested = new URLSearchParams(window.location.search).get('tab');
    if (requested && tabs.some((t) => t.id === requested)) {
      return requested as MainTabId;
    }
  }
  return 'wallet';
}

function renderTabIcon(id: MainTabId, node: NodeStatusSnapshot) {
  switch (id) {
    case 'wallet':
      return <Wallet className="h-4 w-4" />;
    case 'explorer': {
      const tone = getNodeStatusTone(node);
      return (
        <span className="relative inline-flex">
          <Compass className="h-4 w-4" />
          <span className="pointer-events-none absolute -top-0.5 -right-1 inline-flex">
            <StatusDot tone={tone} pulse={node.state === 'connecting'} size="sm" />
          </span>
        </span>
      );
    }
    case 'coins':
      return <Coins className="h-4 w-4" />;
    case 'nostr':
      return <Radio className="h-4 w-4" />;
    case 'settings':
      return <Settings className="h-4 w-4" />;
  }
}

function MillSidePanelShell() {
  const { pushToast, hasActiveToast } = useToast();
  const tabs = getMainTabs();
  const [status, setStatus] = useState<EngineStatusSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MainTabId>(() => resolveInitialTab(tabs));
  const [pendingPrompts, setPendingPrompts] = useState<PendingNostrPromptView[]>([]);
  const [promptsMinimized, setPromptsMinimized] = useState(false);
  const seenPromptIdsRef = useRef<Set<string>>(new Set());
  const [pendingScruplePrompts, setPendingScruplePrompts] = useState<PendingScruplePromptView[]>([]);
  const [scruplePromptsMinimized, setScruplePromptsMinimized] = useState(false);
  const seenScruplePromptIdsRef = useRef<Set<string>>(new Set());
  const prevVaultStateRef = useRef<EngineStatusSnapshot['vaultState'] | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);

  // The header logo goes back to the Wallet tab, or to the top of it if already there.
  const goHome = useCallback(() => {
    if (activeTab !== 'wallet') {
      setActiveTab('wallet');
      return;
    }
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    mainRef.current?.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  }, [activeTab]);

  const applyStatus = useCallback(
    (next: EngineStatusSnapshot) => {
      const prev = prevVaultStateRef.current;
      prevVaultStateRef.current = next.vaultState;
      if (prev === 'locked' && next.vaultState === 'unlocked') {
        pushToast('Vault unlocked', 'success');
      }
      setStatus(next);
    },
    [pushToast],
  );

  const refreshStatus = useCallback(async () => {
    try {
      const next = await walletClient.getStatus();
      applyStatus(next);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to Mill engine');
    }
  }, [applyStatus]);

  useEffect(() => {
    void refreshStatus();
    const unsubscribe = walletClient.subscribe((event) => {
      if (event.type === 'STATE_CHANGED') {
        applyStatus(event.snapshot);
      } else if (event.type === 'AUTO_LOCKED' && event.reason === 'inactivity') {
        pushToast('Vault auto-locked due to inactivity', 'info');
      }
    });
    const unsubscribePrompts = walletClient.subscribePrompts((nextPrompts) => {
      const prevSeen = seenPromptIdsRef.current;
      const hasNewPrompt = nextPrompts.some((p) => !prevSeen.has(p.promptId));
      seenPromptIdsRef.current = new Set(nextPrompts.map((p) => p.promptId));
      setPendingPrompts(nextPrompts);
      if (nextPrompts.length === 0 || hasNewPrompt) {
        setPromptsMinimized(false);
      }
    });
    const unsubscribeScruplePrompts = walletClient.subscribeScruplePrompts((nextPrompts) => {
      const prevSeen = seenScruplePromptIdsRef.current;
      const hasNewPrompt = nextPrompts.some((p) => !prevSeen.has(p.promptId));
      seenScruplePromptIdsRef.current = new Set(nextPrompts.map((p) => p.promptId));
      setPendingScruplePrompts(nextPrompts);
      if (nextPrompts.length === 0 || hasNewPrompt) {
        setScruplePromptsMinimized(false);
      }
    });
    return () => {
      unsubscribe();
      unsubscribePrompts();
      unsubscribeScruplePrompts();
    };
  }, [refreshStatus, applyStatus, pushToast]);

  const theme = status?.metadata.theme ?? 'dark';
  const ambientScene = status?.metadata.ambientScene ?? true;
  const vaultState = status?.vaultState;
  const activeWalletId = status?.activeWallet?.id ?? null;
  const activeNodeId = status?.metadata.activeNodeId ?? null;
  const activeNetwork = status?.metadata.network ?? null;
  const activeNodeProfile = status?.metadata.nodeProfiles.find((n) => n.id === activeNodeId);
  const activeNodeKey = activeNodeProfile
    ? `${activeNodeProfile.id}|${activeNodeProfile.url}|${Boolean(activeNodeProfile.rpcToken)}`
    : '';

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Flash the new theme's name in the title bar after a switch (not on first load).
  const hasStatus = status !== null;
  const lastThemeRef = useRef<ThemeMode | null>(null);
  // A phrase sent from the dice tab is finished on the Wallet tab (Add Wallet), so
  // bring that tab forward once the vault is unlocked.
  useDicePhraseWaiting(() => setActiveTab('wallet'), status?.vaultState === 'unlocked');

  const [themeFlash, setThemeFlash] = useState<{ name: string; key: number } | null>(null);
  useEffect(() => {
    if (!hasStatus) return;
    const previous = lastThemeRef.current;
    lastThemeRef.current = theme;
    if (previous === null || previous === theme) return;
    setThemeFlash((current) => ({ name: THEME_NAMES[theme], key: (current?.key ?? 0) + 1 }));
    const timer = setTimeout(() => setThemeFlash(null), THEME_FLASH_MS);
    return () => clearTimeout(timer);
  }, [theme, hasStatus]);

  useEffect(() => {
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [activeTab]);

  useEffect(() => {
    if (vaultState !== 'unlocked' || !activeWalletId || !activeNodeKey) return;
    void walletClient.syncWallet({ walletId: activeWalletId }).catch(() => {
      // Sync errors are surfaced via STATE_CHANGED snapshot on node/activeWalletSync.
    });
  }, [vaultState, activeWalletId, activeNodeKey, activeNetwork]);

  const hasPendingTx = Boolean(
    status?.activeWalletSync?.history.some((tx) => tx.blockHeight === null || tx.confirmations === 0),
  );
  const pollMs =
    POLL_MS[activeNodeProfile?.mode === 'electrum' ? 'electrum' : 'rpc'][
      hasPendingTx ? 'pending' : 'idle'
    ];

  // Keep the active wallet fresh while the panel is visible. Background syncs don't count as
  // activity for auto-lock and don't spin the refresh button.
  useEffect(() => {
    if (vaultState !== 'unlocked' || !activeWalletId || !activeNodeKey) return;
    const poll = () => {
      if (document.visibilityState !== 'visible') return;
      void walletClient.syncWallet({ walletId: activeWalletId, background: true }).catch(() => {
        // Errors surface through the STATE_CHANGED snapshot.
      });
    };
    const timer = window.setInterval(poll, pollMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible') poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [vaultState, activeWalletId, activeNodeKey, pollMs]);

  const handleUpdateSettings = useCallback(
    async (patch: SettingsPatch) => {
      try {
        const next = await walletClient.updateSettings(patch);
        applyStatus(next);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to update settings', 'danger');
      }
    },
    [applyStatus, pushToast],
  );

  const handleLock = useCallback(async () => {
    try {
      const next = await walletClient.lockVault();
      applyStatus(next);
      pushToast('Vault locked', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to lock vault', 'danger');
    }
  }, [applyStatus, pushToast]);

  const handlePromptUnlock = useCallback(async (password: string) => {
    const remaining = await walletClient.unlockNostrPrompts(password);
    setPendingPrompts(remaining);
  }, []);

  const handlePromptSelectIdentity = useCallback(async (promptId: string, pubkey: string) => {
    const updated = await walletClient.setNostrPromptIdentity(promptId, pubkey);
    setPendingPrompts(updated);
  }, []);

  const handlePromptDecide = useCallback(
    async (promptId: string, decision: 'approve' | 'deny' | 'block', grant?: NostrApprovalGrant) => {
      const remaining = await walletClient.decideNostrPrompt(promptId, decision, grant);
      setPendingPrompts(remaining);
    },
    [],
  );

  const handlePromptDecideBulk = useCallback(
    async (params: {
      scope: 'all' | 'host';
      host?: string;
      decision: 'deny' | 'block';
      pubkey?: string;
    }) => {
      const remaining = await walletClient.decideNostrPromptsBulk(params);
      setPendingPrompts(remaining);
    },
    [],
  );

  const handleScruplePromptUnlock = useCallback(async (password: string) => {
    const remaining = await walletClient.unlockScruplePrompts(password);
    setPendingScruplePrompts(remaining);
  }, []);

  const handleScruplePromptSelectWallet = useCallback(async (promptId: string, walletId: string) => {
    const updated = await walletClient.setScruplePromptWallet(promptId, walletId);
    setPendingScruplePrompts(updated);
  }, []);

  const handleScruplePromptDecide = useCallback(
    async (
      promptId: string,
      decision: 'approve' | 'deny' | 'block',
      feeRateGrainsPerByte?: number,
    ) => {
      const remaining = await walletClient.decideScruplePrompt(
        promptId,
        decision,
        feeRateGrainsPerByte,
      );
      setPendingScruplePrompts(remaining);
    },
    [],
  );

  const handleScruplePromptDecideBulk = useCallback(
    async (params: {
      scope: 'all' | 'host';
      host?: string;
      decision: 'deny' | 'block';
      walletId?: string;
    }) => {
      const remaining = await walletClient.decideScruplePromptsBulk(params);
      setPendingScruplePrompts(remaining);
    },
    [],
  );

  if (!status) {
    return (
      <div className="relative flex h-full w-full flex-col items-center justify-center p-6 text-center">
        <MillScene enabled theme="dark" />
        <div className="relative z-10 flex flex-col items-center gap-3">
          <MillLogo className="h-8 w-auto" accentStalk />
          {loadError ? (
            <p className="text-xs" style={{ color: 'var(--danger-text)' }}>
              {loadError}
            </p>
          ) : (
            <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Spinner size="sm" />
              <span>Connecting to mill-engine…</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="relative mx-auto flex h-screen w-full max-w-[440px] flex-col overflow-hidden">
      <MillScene enabled={ambientScene} theme={theme} />

      {/* Minimized Pending Scruple Approval Banner */}
      {pendingScruplePrompts.length > 0 && scruplePromptsMinimized && (
        <button
          type="button"
          onClick={() => setScruplePromptsMinimized(false)}
          className="mill-banner-interactive relative z-30 flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <MillMark className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-strong)' }} />
            <span className="truncate text-xs font-semibold">
              {pendingScruplePrompts.length === 1
                ? `Scruple request from ${pendingScruplePrompts[0]!.host}`
                : `${pendingScruplePrompts.length} Scruple requests pending`}
            </span>
          </div>
          <span
            className="shrink-0 rounded-[var(--radius-chip)] px-2 py-0.5 text-[11px] font-semibold"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            Review
          </span>
        </button>
      )}

      {/* Minimized Pending Nostr Approval Banner */}
      {pendingPrompts.length > 0 && promptsMinimized && (
        <button
          type="button"
          onClick={() => setPromptsMinimized(false)}
          className="mill-banner-interactive relative z-30 flex shrink-0 items-center justify-between gap-2 border-b px-3.5 py-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Radio className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-strong)' }} />
            <span className="truncate text-xs font-semibold">
              {pendingPrompts.length === 1
                ? `Nostr request from ${pendingPrompts[0]!.host}`
                : `${pendingPrompts.length} Nostr signing requests pending`}
            </span>
          </div>
          <span
            className="shrink-0 rounded-[var(--radius-chip)] px-2 py-0.5 text-[11px] font-semibold"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--accent-fg)',
            }}
          >
            Review
          </span>
        </button>
      )}

      {status.vaultState === 'uninitialized' ? (
        <div className="mill-view-enter relative z-10 flex-1 overflow-y-auto">
          <OnboardingScreen onComplete={applyStatus} />
        </div>
      ) : status.vaultState === 'locked' ? (
        <div className="mill-view-enter relative z-10 flex-1 overflow-y-auto">
          <UnlockScreen
            walletCount={status.wallets.length}
            onUnlocked={applyStatus}
            onReset={applyStatus}
          />
        </div>
      ) : (
        <>
          {/* Calm Translucent Header */}
          <header
            className="mill-chrome relative z-20 flex h-[var(--header-height)] shrink-0 items-center border-b px-3.5"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <div
              data-toast-active={hasActiveToast ? 'true' : undefined}
              aria-hidden={hasActiveToast || undefined}
              className="mill-header-content flex w-full items-center justify-between gap-2"
            >
              <button
                type="button"
                onClick={goHome}
                aria-label="Go to wallet"
                title="Wallet"
                className="mill-tactile -m-1 shrink-0 cursor-pointer rounded-[var(--radius-control)] p-1"
              >
                <MillLogo className="h-6 w-auto" accentStalk />
              </button>

              {/* Centered network label; steps aside while the theme name flashes. */}
              {activeNetwork && activeNetwork !== 'mainnet' && !themeFlash && (
                <span
                  className="mill-network-badge absolute left-1/2 top-1/2"
                  data-network={activeNetwork}
                  title={`Connected to ${activeNetwork}. Coins here have no real value.`}
                >
                  {activeNetwork === 'testnet' ? 'Testnet' : 'Devnet'}
                </span>
              )}

              {themeFlash && (
                <span
                  key={themeFlash.key}
                  role="status"
                  className="mill-theme-flash pointer-events-none absolute left-1/2 top-1/2 whitespace-nowrap text-xs font-medium tracking-wide"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  Theme: <span style={{ color: 'var(--text-strong)' }}>{themeFlash.name}</span>
                </span>
              )}

              <div className="flex shrink-0 items-center gap-0.5">
                <IconButton
                  quiet
                  label={
                    status.metadata.hideBalances
                      ? 'Show balances and addresses'
                      : 'Hide balances and addresses'
                  }
                  active={status.metadata.hideBalances}
                  onClick={() =>
                    void handleUpdateSettings({ hideBalances: !status.metadata.hideBalances })
                  }
                >
                  {status.metadata.hideBalances ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                </IconButton>

                <IconButton
                  quiet
                  label={`Switch to ${THEME_CYCLE[theme].label}`}
                  onClick={() => void handleUpdateSettings({ theme: THEME_CYCLE[theme].next })}
                >
                  {theme === 'dark' ? (
                    <Sun className="h-3.5 w-3.5" />
                  ) : theme === 'light' ? (
                    <Eclipse className="h-3.5 w-3.5" />
                  ) : (
                    <Moon className="h-3.5 w-3.5" />
                  )}
                </IconButton>

                <IconButton quiet label="Lock vault" onClick={() => void handleLock()}>
                  <Lock className="h-3.5 w-3.5" />
                </IconButton>
              </div>
            </div>
          </header>

          {/* Main Tab Content */}
          <main
            ref={mainRef}
            className={[
              'relative z-10 flex-1 overflow-y-auto [overflow-anchor:none] px-3.5 pb-3.5',
              activeTab === 'wallet' ? 'pt-0' : 'pt-3.5',
            ].join(' ')}
          >
            <div key={activeTab} className="mill-view-enter">
              {activeTab === 'wallet' ? (
                <WalletTab
                  status={status}
                  onToggleUnit={(unit) => void handleUpdateSettings({ unit })}
                  onStatusChange={applyStatus}
                  onOpenSettings={() => setActiveTab('settings')}
                />
              ) : activeTab === 'explorer' ? (
                <ExplorerTab
                  status={status}
                  onStatusChange={applyStatus}
                  onOpenSettings={() => setActiveTab('settings')}
                />
              ) : activeTab === 'coins' ? (
                <CoinsTab
                  status={status}
                  onStatusChange={applyStatus}
                  onOpenSettings={() => setActiveTab('settings')}
                />
              ) : activeTab === 'nostr' ? (
                <NostrTab status={status} onStatusChange={applyStatus} />
              ) : (
                <SettingsTab
                  status={status}
                  onUpdateSettings={handleUpdateSettings}
                  onLock={handleLock}
                  onStatusChange={applyStatus}
                />
              )}
            </div>
          </main>

          {/* Bottom-Docked Tab Bar (5 tabs in both store and full) */}
          <nav
            aria-label="Mill sections"
            className="mill-nav mill-chrome relative z-20 shrink-0 border-t px-2 py-1.5"
            style={{ borderColor: 'var(--border-default)' }}
          >
            <div
              className={[
                'relative grid',
                tabs.length >= 5 ? 'grid-cols-5' : 'grid-cols-4',
              ].join(' ')}
            >
              <span
                aria-hidden="true"
                className="mill-nav-indicator pointer-events-none absolute inset-y-0 left-0"
                style={{
                  width: `calc(100% / ${tabs.length})`,
                  transform: `translateX(calc(${Math.max(
                    0,
                    tabs.findIndex((t) => t.id === activeTab),
                  )} * 100%))`,
                }}
              />
              {tabs.map(({ id, label }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    data-active={active ? 'true' : undefined}
                    onClick={() => setActiveTab(id)}
                    className="mill-tab min-w-0 cursor-pointer select-none"
                  >
                    <span className="inline-flex shrink-0">
                      {renderTabIcon(id, status.node)}
                    </span>
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </nav>
        </>
      )}

      {/* Full-panel Stacked Nostr Approval Overlay */}
      {pendingPrompts.length > 0 && !promptsMinimized && (
        <div className="mill-overlay-enter absolute inset-0 z-40 flex flex-col">
          <NostrApprovalQueue
            mode="panel"
            prompts={pendingPrompts}
            onUnlock={handlePromptUnlock}
            onSelectIdentity={handlePromptSelectIdentity}
            onDecide={handlePromptDecide}
            onDecideBulk={handlePromptDecideBulk}
            onMinimize={() => setPromptsMinimized(true)}
          />
        </div>
      )}

      {/* Full-panel Stacked Scruple Approval Overlay */}
      {pendingScruplePrompts.length > 0 && !scruplePromptsMinimized && (
        <div className="mill-overlay-enter absolute inset-0 z-40 flex flex-col">
          <ScrupleApprovalQueue
            mode="panel"
            prompts={pendingScruplePrompts}
            onUnlock={handleScruplePromptUnlock}
            onSelectWallet={handleScruplePromptSelectWallet}
            onDecide={handleScruplePromptDecide}
            onDecideBulk={handleScruplePromptDecideBulk}
            onMinimize={() => setScruplePromptsMinimized(true)}
          />
        </div>
      )}
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <MillSidePanelShell />
    </ToastProvider>
  );
}
