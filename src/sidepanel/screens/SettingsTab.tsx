import {
  KeyRound,
  Lock,
  Moon,
  RefreshCw,
  Server,
  Sun,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import type {
  DisplayUnit,
  EngineStatusSnapshot,
  ScrupleNetwork,
  SettingsPatch,
  ThemeMode,
} from '../../engine/protocol';
import { RecoveryWords } from '../components/RecoveryWords';
import { useToast } from '../components/Toast';
import { Button, Card, Modal, Switch } from '../components/ui';
import { walletClient } from '../wallet-client';

export interface SettingsTabProps {
  status: EngineStatusSnapshot;
  onUpdateSettings: (patch: SettingsPatch) => Promise<void>;
  onLock: () => Promise<void>;
  onStatusChange: (next: EngineStatusSnapshot) => void;
}

const AUTO_LOCK_OPTIONS = [
  { minutes: 5, label: '5 min' },
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hr' },
  { minutes: 0, label: 'Never' },
] as const;

export function SettingsTab({
  status,
  onUpdateSettings,
  onLock,
  onStatusChange,
}: SettingsTabProps) {
  const { pushToast } = useToast();
  const { metadata, node } = status;

  const [pingBusy, setPingBusy] = useState(false);
  const [wordsModalOpen, setWordsModalOpen] = useState(false);
  const [exportedWords, setExportedWords] = useState<string[]>([]);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);

  async function handleOpenWords() {
    try {
      const res = await walletClient.exportRecoveryWords(status.activeWallet?.id);
      setExportedWords(res.words);
      setWordsModalOpen(true);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to read recovery words', 'danger');
    }
  }

  async function handlePingNode() {
    setPingBusy(true);
    try {
      const pinged = await walletClient.pingNode(metadata.activeNodeId);
      const next = await walletClient.getStatus();
      onStatusChange(next);
      pushToast(pinged.errorMessage ?? 'Node checked', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Ping failed', 'danger');
    } finally {
      setPingBusy(false);
    }
  }

  async function handleResetVault() {
    setResetBusy(true);
    try {
      const next = await walletClient.resetVault();
      setResetModalOpen(false);
      pushToast('Vault reset', 'warning');
      onStatusChange(next);
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {/* Appearance & Display */}
      <Card className="space-y-3">
        <h2
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--text-secondary)' }}
        >
          Appearance &amp; Units
        </h2>

        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
              Theme
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              Dark Umber default or Light Parchment
            </p>
          </div>
          <div
            className="inline-flex rounded-lg border p-0.5"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            {(
              [
                { id: 'dark' as ThemeMode, label: 'Umber', Icon: Moon },
                { id: 'light' as ThemeMode, label: 'Parchment', Icon: Sun },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = metadata.theme === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => void onUpdateSettings({ theme: id })}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                    color: active ? 'var(--text-strong)' : 'var(--text-subtle)',
                  }}
                >
                  <Icon className="h-3 w-3" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
              Display Unit
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              1 ℈ = 100,000,000 grains
            </p>
          </div>
          <div
            className="inline-flex rounded-lg border p-0.5"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            {(
              [
                { id: 'xsl' as DisplayUnit, label: '℈ XSL' },
                { id: 'grains' as DisplayUnit, label: 'grains' },
              ] as const
            ).map(({ id, label }) => {
              const active = metadata.unit === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => void onUpdateSettings({ unit: id })}
                  className="rounded-md px-2.5 py-1 font-mono text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                    color: active ? 'var(--text-strong)' : 'var(--text-subtle)',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
              Privacy Mask
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              Hide balances behind grain stalk glyphs
            </p>
          </div>
          <Switch
            checked={metadata.hideBalances}
            onChange={(checked) => void onUpdateSettings({ hideBalances: checked })}
            ariaLabel="Toggle balance privacy mask"
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
              Ambient Mill Scene
            </p>
            <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              Subtle chaff particles (honors reduced motion)
            </p>
          </div>
          <Switch
            checked={metadata.ambientScene}
            onChange={(checked) => void onUpdateSettings({ ambientScene: checked })}
            ariaLabel="Toggle ambient mill canvas"
          />
        </div>
      </Card>

      {/* Node & Network */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <h2
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            Scruple Node &amp; Network
          </h2>
          <Server className="h-3.5 w-3.5" style={{ color: 'var(--text-subtle)' }} />
        </div>

        <div
          className="grid grid-cols-3 gap-1 rounded-xl border p-1"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
          }}
        >
          {(['mainnet', 'testnet', 'regtest'] as ScrupleNetwork[]).map((net) => {
            const active = metadata.network === net;
            return (
              <button
                key={net}
                type="button"
                onClick={() => void onUpdateSettings({ network: net })}
                className="h-7 rounded-lg font-mono text-[11px] capitalize cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                  color: active ? 'var(--text-strong)' : 'var(--text-subtle)',
                }}
              >
                {net}
              </button>
            );
          })}
        </div>

        <div className="space-y-1.5">
          {metadata.nodeProfiles.map((profile) => {
            const selected = profile.id === metadata.activeNodeId;
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => void onUpdateSettings({ activeNodeId: profile.id })}
                className="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left cursor-pointer transition-colors"
                style={{
                  backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-soft)',
                  borderColor: selected ? 'var(--accent-border)' : 'var(--border-default)',
                }}
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                    {profile.label}
                  </p>
                  <p className="truncate font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                    {profile.url}
                  </p>
                </div>
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase"
                  style={{
                    backgroundColor: 'var(--surface-card)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {profile.network}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="truncate text-[11px]" style={{ color: 'var(--text-subtle)' }}>
            {node.errorMessage ?? '17 Scruple JSON-RPC endpoints connect in Phase 2'}
          </span>
          <Button variant="secondary" size="sm" loading={pingBusy} onClick={() => void handlePingNode()}>
            <RefreshCw className="h-3 w-3" />
            <span>Check</span>
          </Button>
        </div>
      </Card>

      {/* Vault Security */}
      <Card className="space-y-3">
        <h2
          className="text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--text-secondary)' }}
        >
          Vault &amp; Security
        </h2>

        <div className="space-y-1.5">
          <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
            Auto-Lock Timer
          </p>
          <div className="grid grid-cols-5 gap-1">
            {AUTO_LOCK_OPTIONS.map((opt) => {
              const active = metadata.autoLockMinutes === opt.minutes;
              return (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => void onUpdateSettings({ autoLockMinutes: opt.minutes })}
                  className="h-7 rounded-lg border font-mono text-[10px] cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-soft)',
                    borderColor: active ? 'var(--accent-border)' : 'var(--border-default)',
                    color: active ? 'var(--accent-strong)' : 'var(--text-secondary)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button variant="secondary" size="sm" onClick={() => void handleOpenWords()}>
            <KeyRound className="h-3.5 w-3.5" />
            <span>Recovery Words</span>
          </Button>
          <Button variant="secondary" size="sm" onClick={() => void onLock()}>
            <Lock className="h-3.5 w-3.5" />
            <span>Lock Now</span>
          </Button>
        </div>

        <Button
          variant="danger"
          size="sm"
          fullWidth
          onClick={() => setResetModalOpen(true)}
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Reset Local Vault</span>
        </Button>

        <div
          className="flex items-center justify-between pt-1 font-mono text-[10px]"
          style={{ color: 'var(--text-subtle)' }}
        >
          <span>Mill v{status.version} ({status.target})</span>
          <span>mill-keystore-v1</span>
        </div>
      </Card>

      <Modal
        open={wordsModalOpen}
        title="Vault Recovery Phrase"
        onClose={() => {
          setWordsModalOpen(false);
          setExportedWords([]);
        }}
      >
        <RecoveryWords
          words={exportedWords}
          defaultRevealed={false}
          onCopied={() => pushToast('Recovery phrase copied', 'warning')}
        />
      </Modal>

      <Modal
        open={resetModalOpen}
        title="Reset Local Vault?"
        onClose={() => setResetModalOpen(false)}
      >
        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          This permanently removes your local encrypted vault and resets settings. Ensure your
          24-word recovery phrase is backed up before proceeding.
        </p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={() => setResetModalOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={resetBusy}
            onClick={() => void handleResetVault()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Wipe Vault</span>
          </Button>
        </div>
      </Modal>
    </div>
  );
}
