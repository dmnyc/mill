import { MineTabView } from '@mill/mine-ui';
import {
  Coins,
  Cpu,
  Eye,
  EyeOff,
  Lock,
  Moon,
  Radio,
  Settings,
  Sun,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { EngineStatusSnapshot, SettingsPatch } from '../engine/protocol';
import { ConnectionBar } from './components/ConnectionBar';
import { MillLogo } from './components/MillLogo';
import { MillScene } from './components/MillScene';
import { ToastProvider, useToast } from './components/Toast';
import { IconButton, Spinner } from './components/ui';
import { getMainTabs, type MainTabId } from './navigation';
import { CoinsTab } from './screens/CoinsTab';
import { NostrTab } from './screens/NostrTab';
import { OnboardingScreen } from './screens/Onboarding';
import { SettingsTab } from './screens/SettingsTab';
import { UnlockScreen } from './screens/Unlock';
import { WalletTab } from './screens/WalletTab';
import { walletClient } from './wallet-client';

function renderTabIcon(id: MainTabId) {
  switch (id) {
    case 'wallet':
      return <Wallet className="h-3.5 w-3.5" />;
    case 'mine':
      return __MILL_MINING__ ? <Cpu className="h-3.5 w-3.5" /> : null;
    case 'coins':
      return <Coins className="h-3.5 w-3.5" />;
    case 'nostr':
      return <Radio className="h-3.5 w-3.5" />;
    case 'settings':
      return <Settings className="h-3.5 w-3.5" />;
  }
}

function MillSidePanelShell() {
  const { pushToast } = useToast();
  const [status, setStatus] = useState<EngineStatusSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<MainTabId>('wallet');

  const tabs = getMainTabs(__MILL_MINING__);

  const refreshStatus = useCallback(async () => {
    try {
      const next = await walletClient.getStatus();
      setStatus(next);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to Mill engine');
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
    const unsubscribe = walletClient.subscribe((event) => {
      if (event.type === 'STATE_CHANGED') {
        setStatus(event.snapshot);
      } else if (event.type === 'AUTO_LOCKED' && event.reason === 'inactivity') {
        pushToast('Vault auto-locked due to inactivity', 'info');
      }
    });
    return unsubscribe;
  }, [refreshStatus, pushToast]);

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

  useEffect(() => {
    if (vaultState !== 'unlocked' || !activeWalletId || !activeNodeKey) return;
    void walletClient.syncWallet({ walletId: activeWalletId }).catch(() => {
      // Sync errors are surfaced via STATE_CHANGED snapshot on node/activeWalletSync.
    });
  }, [vaultState, activeWalletId, activeNodeKey, activeNetwork]);

  const handleUpdateSettings = useCallback(
    async (patch: SettingsPatch) => {
      try {
        const next = await walletClient.updateSettings(patch);
        setStatus(next);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : 'Failed to update settings', 'danger');
      }
    },
    [pushToast],
  );

  const handleLock = useCallback(async () => {
    try {
      const next = await walletClient.lockVault();
      setStatus(next);
      pushToast('Vault locked', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to lock vault', 'danger');
    }
  }, [pushToast]);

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
    <div className="relative mx-auto flex h-full min-h-screen w-full max-w-[440px] flex-col">
      <MillScene enabled={ambientScene} theme={theme} />

      {status.vaultState === 'uninitialized' ? (
        <div className="relative z-10 flex-1 overflow-y-auto">
          <OnboardingScreen onComplete={(next) => setStatus(next)} />
        </div>
      ) : status.vaultState === 'locked' ? (
        <div className="relative z-10 flex-1 overflow-y-auto">
          <UnlockScreen
            walletCount={status.wallets.length}
            onUnlocked={(next) => setStatus(next)}
            onReset={(next) => setStatus(next)}
          />
        </div>
      ) : (
        <>
          {/* Header */}
          <header
            className="relative z-20 flex items-center justify-between gap-2 border-b px-3.5 py-2.5"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-default)',
            }}
          >
            <div className="flex items-center gap-2">
              <MillLogo className="h-6 w-auto" accentStalk />
              <span
                className="rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-strong)',
                }}
              >
                ℈ XSL
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <IconButton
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
                label={theme === 'dark' ? 'Switch to Light Parchment' : 'Switch to Dark Umber'}
                onClick={() =>
                  void handleUpdateSettings({ theme: theme === 'dark' ? 'light' : 'dark' })
                }
              >
                {theme === 'dark' ? (
                  <Sun className="h-3.5 w-3.5" />
                ) : (
                  <Moon className="h-3.5 w-3.5" />
                )}
              </IconButton>

              <IconButton label="Lock vault" onClick={() => void handleLock()}>
                <Lock className="h-3.5 w-3.5" />
              </IconButton>
            </div>
          </header>

          {/* Flavor-Aware Tab Navigation (4 tabs in store, 5 tabs in full) */}
          <nav
            aria-label="Mill sections"
            className={[
              'relative z-20 grid gap-1 border-b px-2 py-1.5',
              __MILL_MINING__ ? 'grid-cols-5' : 'grid-cols-4',
            ].join(' ')}
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            {tabs.map(({ id, label }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className="flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                    color: active ? 'var(--accent-strong)' : 'var(--text-secondary)',
                    boxShadow: active ? '0 1px 2px rgba(0, 0, 0, 0.12)' : 'none',
                  }}
                >
                  {renderTabIcon(id)}
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </nav>

          {/* Main Tab Content */}
          <main className="relative z-10 flex-1 overflow-y-auto px-3 py-3">
            {activeTab === 'wallet' ? (
              <WalletTab
                status={status}
                onToggleUnit={(unit) => void handleUpdateSettings({ unit })}
                onStatusChange={setStatus}
                onOpenSettings={() => setActiveTab('settings')}
              />
            ) : __MILL_MINING__ && activeTab === 'mine' ? (
              <MineTabView status={status} onStatusChange={setStatus} />
            ) : activeTab === 'coins' ? (
              <CoinsTab
                status={status}
                onStatusChange={setStatus}
                onOpenSettings={() => setActiveTab('settings')}
              />
            ) : activeTab === 'nostr' ? (
              <NostrTab status={status} onStatusChange={setStatus} />
            ) : (
              <SettingsTab
                status={status}
                onUpdateSettings={handleUpdateSettings}
                onLock={handleLock}
                onStatusChange={setStatus}
              />
            )}
          </main>
        </>
      )}

      {/* Persistent Footer */}
      <ConnectionBar
        node={status.node}
        miner={__MILL_MINING__ ? status.miner : undefined}
        onOpenSettings={
          status.vaultState === 'unlocked' ? () => setActiveTab('settings') : undefined
        }
      />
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
