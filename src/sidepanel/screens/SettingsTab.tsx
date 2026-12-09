import {
  CheckCircle2,
  FileKey2,
  KeyRound,
  Lock,
  Moon,
  RefreshCw,
  Server,
  Sun,
  Trash2,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import type {
  DisplayUnit,
  EngineStatusSnapshot,
  ScrupleNetwork,
  SettingsPatch,
  ThemeMode,
} from '../../engine/protocol';
import { requestHostPermissionForUrl } from '../../lib/ext';
import { RecoveryWords } from '../components/RecoveryWords';
import { useToast } from '../components/Toast';
import { Button, Card, CopyButton, Field, Input, Modal, Switch } from '../components/ui';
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

  const activeProfile =
    metadata.nodeProfiles.find((n) => n.id === metadata.activeNodeId) ?? metadata.nodeProfiles[0]!;

  const [nodeUrlInput, setNodeUrlInput] = useState(activeProfile.url);
  const [rpcTokenInput, setRpcTokenInput] = useState(activeProfile.rpcToken ?? '');
  const [syncBusy, setSyncBusy] = useState(false);
  const [wordsModalOpen, setWordsModalOpen] = useState(false);
  const [exportedWords, setExportedWords] = useState<string[]>([]);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const cookieFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setNodeUrlInput(activeProfile.url);
    setRpcTokenInput(activeProfile.rpcToken ?? '');
  }, [activeProfile.id, activeProfile.url, activeProfile.rpcToken]);

  async function handleOpenWords() {
    try {
      const res = await walletClient.exportRecoveryWords(status.activeWallet?.id);
      setExportedWords(res.words);
      setWordsModalOpen(true);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to read recovery words', 'danger');
    }
  }

  async function handleSaveAndSyncNode(overrideToken?: string) {
    const trimmedUrl = nodeUrlInput.trim();
    const trimmedToken = (overrideToken ?? rpcTokenInput).trim();
    if (!/^https?:\/\/.+/i.test(trimmedUrl)) {
      pushToast('Enter a valid http:// or https:// Scruple node RPC URL', 'danger');
      return;
    }

    setSyncBusy(true);
    try {
      const granted = await requestHostPermissionForUrl(trimmedUrl);
      if (!granted) {
        pushToast('Host permission is required to connect to a remote Scruple node', 'warning');
        return;
      }

      const updatedProfiles = metadata.nodeProfiles.map((p) =>
        p.id === activeProfile.id
          ? {
              ...p,
              url: trimmedUrl,
              ...(trimmedToken ? { rpcToken: trimmedToken } : { rpcToken: undefined }),
            }
          : p,
      );

      await onUpdateSettings({
        nodeProfiles: updatedProfiles,
        activeNodeId: activeProfile.id,
      });

      const synced = await walletClient.syncWallet({ rescan: true });
      onStatusChange(synced);

      if (synced.node.state === 'connected') {
        const heightText =
          synced.node.blockHeight !== null ? `#${synced.node.blockHeight.toLocaleString()}` : '';
        pushToast(
          `Synced with ${synced.node.label} ${heightText}`.trim(),
          'success',
        );
      } else {
        pushToast(synced.node.errorMessage ?? 'Unable to reach Scruple node', 'warning');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Node sync failed', 'danger');
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleCookieFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const content = (await file.text()).trim();
      if (!content) {
        pushToast('Selected .cookie file is empty', 'warning');
        return;
      }
      setRpcTokenInput(content);
      await handleSaveAndSyncNode(content);
    } catch {
      pushToast('Could not read .cookie file', 'danger');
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

  const cookieCopyCmd =
    metadata.network === 'mainnet'
      ? 'cat ~/Library/Application\\ Support/Scruple/.cookie | pbcopy'
      : `cat ~/Library/Application\\ Support/Scruple/${metadata.network}/.cookie | pbcopy`;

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
              Hide balances behind grain glyphs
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
          className="rounded-xl border px-3 py-2 text-[11px] leading-relaxed text-pretty"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent-border)',
            color: 'var(--text-secondary)',
          }}
        >
          <span className="font-semibold" style={{ color: 'var(--text-strong)' }}>
            Run your own local node (recommended):
          </span>{' '}
          Connecting to a local{' '}
          <a
            href="https://github.com/scruple-money/scruple"
            target="_blank"
            rel="noreferrer"
            className="font-medium underline"
            style={{ color: 'var(--accent-strong)' }}
          >
            Scruple node
          </a>{' '}
          reduces shared RPC load and keeps your address queries private. You can still change the
          RPC URL below to any custom endpoint.
        </div>

        <div
          className="grid grid-cols-3 gap-1 rounded-xl border p-1"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
          }}
        >
          {(['mainnet', 'testnet', 'devnet'] as ScrupleNetwork[]).map((net) => {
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
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                      {profile.label}
                    </p>
                    {profile.rpcToken ? (
                      <span
                        className="shrink-0 rounded px-1 py-0.5 font-mono text-[9px]"
                        style={{
                          backgroundColor: 'var(--success-soft)',
                          color: 'var(--success-text)',
                        }}
                      >
                        auth
                      </span>
                    ) : null}
                  </div>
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

        {/* Active Node Endpoint & RPC Auth Editor */}
        <div
          className="space-y-2.5 rounded-xl border p-3"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
          }}
        >
          <Field label="RPC Endpoint URL" htmlFor="mill-node-url">
            <Input
              id="mill-node-url"
              value={nodeUrlInput}
              onChange={(e) => setNodeUrlInput(e.target.value)}
              placeholder="http://127.0.0.1:18332"
              className="font-mono text-xs"
              disabled={syncBusy}
            />
          </Field>

          <Field
            label="RPC Cookie / Token"
            htmlFor="mill-node-token"
            trailing={
              <button
                type="button"
                onClick={() => cookieFileRef.current?.click()}
                disabled={syncBusy}
                className="inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer hover:underline"
                style={{ color: 'var(--accent-strong)' }}
              >
                <FileKey2 className="h-3 w-3" />
                <span>Load .cookie</span>
              </button>
            }
            hint="Required by Scruple node RPC (X-Scruple-Cookie). Paste your .cookie hex or static --rpc-token."
          >
            <Input
              id="mill-node-token"
              type="password"
              value={rpcTokenInput}
              onChange={(e) => setRpcTokenInput(e.target.value)}
              placeholder="Paste 64-char .cookie hex or RPC token"
              className="font-mono text-xs"
              autoComplete="off"
              spellCheck={false}
              disabled={syncBusy}
            />
          </Field>

          <input
            ref={cookieFileRef}
            type="file"
            accept=".cookie,text/plain,*"
            className="hidden"
            onChange={(e) => void handleCookieFileSelected(e)}
          />

          <div
            className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-default)',
            }}
          >
            <code
              className="min-w-0 flex-1 truncate font-mono text-[10px]"
              style={{ color: 'var(--text-subtle)' }}
              title={cookieCopyCmd}
            >
              {cookieCopyCmd}
            </code>
            <CopyButton
              value={cookieCopyCmd}
              label="Copy"
              compact
              onCopied={() => pushToast('Terminal command copied — run it then paste above', 'info')}
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            {node.state === 'connected' ? (
              <span
                className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px]"
                style={{ color: 'var(--success-text)' }}
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  #{node.blockHeight?.toLocaleString() ?? 0} · {node.peerCount ?? 0} peers
                </span>
              </span>
            ) : (
              <span
                className="min-w-0 flex-1 text-[11px] leading-snug text-pretty"
                style={{
                  color:
                    node.errorCode === 'UNAUTHORIZED'
                      ? 'var(--warning-text)'
                      : node.errorCode === 'NETWORK_MISMATCH'
                        ? 'var(--danger-text)'
                        : 'var(--text-subtle)',
                }}
              >
                {node.errorMessage ?? 'Enter your node .cookie token and sync'}
              </span>
            )}
            <Button
              variant="primary"
              size="sm"
              loading={syncBusy}
              onClick={() => void handleSaveAndSyncNode()}
            >
              <RefreshCw className="h-3 w-3" />
              <span>Save &amp; Sync</span>
            </Button>
          </div>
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
