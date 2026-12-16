import {
  Archive,
  Bug,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code,
  ExternalLink,
  Eclipse,
  FileDown,
  PenLine,
  FileKey2,
  FileText,
  KeyRound,
  Lock,
  Moon,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  Upload,
} from 'lucide-react';
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import type {
  DisplayUnit,
  EngineStatusSnapshot,
  ScrupleAuthorizedAppEntry,
  ScrupleNetwork,
  SettingsPatch,
  ThemeMode,
} from '../../engine/protocol';
import { requestHostPermissionForUrl } from '../../lib/ext';
import { useBlankSheetDownload } from '../components/BlankSheetPrompt';
import { RecoveryWords } from '../components/RecoveryWords';
import { RemoveWalletModal } from '../components/RemoveWalletModal';
import { SecretQr } from '../components/QrDisplay';
import { encodeStandardSeedQr } from '../../lib/seed-qr';
import { useToast } from '../components/Toast';
import {
  Button,
  CopyButton,
  ErrorText,
  Field,
  Input,
  Modal,
  Switch,
} from '../components/ui';
import { walletClient } from '../wallet-client';
import { formatMillVersion } from '../../lib/version';

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadBase64Pdf(filename: string, base64: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  downloadBlob(filename, new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }));
}

export interface SettingsTabProps {
  status: EngineStatusSnapshot;
  onUpdateSettings: (patch: SettingsPatch) => Promise<void>;
  onLock: () => Promise<void>;
  onStatusChange: (next: EngineStatusSnapshot) => void;
}

const MILL_REPO_URL = 'https://github.com/dmnyc/mill';

/**
 * New-issue link with the version and browser pre-filled. Only public build info goes
 * in the URL; the user sees and edits everything before submitting on GitHub.
 */
function buildIssueUrl(version: string, target: 'chrome' | 'firefox'): string {
  const browser = target === 'firefox' ? 'Firefox' : 'Chrome';
  const body = [
    '**What happened?**',
    '',
    '',
    '**What did you expect?**',
    '',
    '',
    '**Steps to reproduce**',
    '1. ',
    '',
    '---',
    `${formatMillVersion(version)} · ${browser}`,
    '',
    '_Please do not paste recovery words, nsec keys, passwords, or RPC tokens._',
  ].join('\n');
  return `${MILL_REPO_URL}/issues/new?body=${encodeURIComponent(body)}`;
}

const AUTO_LOCK_OPTIONS = [
  { minutes: 5, label: '5 min' },
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 hr' },
  { minutes: 0, label: 'Never' },
] as const;

const DEFAULT_RPC_PORTS: Record<ScrupleNetwork, number> = {
  mainnet: 18332,
  testnet: 28332,
  devnet: 38332,
};

function buildLocalNodeLlmPrompt(network: ScrupleNetwork, rpcUrl: string): string {
  const port = DEFAULT_RPC_PORTS[network];
  const targetUrl = rpcUrl.trim() || `http://127.0.0.1:${port}`;
  const macCookiePath =
    network === 'mainnet'
      ? '~/Library/Application Support/Scruple/.cookie'
      : `~/Library/Application Support/Scruple/${network}/.cookie`;

  return [
    `Help me set up a local Scruple (${network}) full node and find the RPC details to connect my Mill browser wallet.`,
    '',
    'Node repository: https://github.com/scruple-money/scruple',
    `Target network: ${network}`,
    `Expected RPC endpoint URL: ${targetUrl} (default ${network} port: ${port})`,
    '',
    'Please walk me through this step by step:',
    '1. Ask my operating system (macOS, Linux, or Windows) if needed, and check whether a Scruple node is already installed or running.',
    `2. If it is not installed or running yet, help me download or build and start the Scruple node on ${network} with local RPC enabled.`,
    `3. Help me find the node RPC endpoint URL and auth secret: either the 64-character hex inside its .cookie file (for example on macOS: ${macCookiePath}) or a static --rpc-token.`,
    `4. Give me a curl command to verify the RPC works using POST ${targetUrl} with headers "Content-Type: application/json" and "X-Scruple-Cookie: <token>" and body {"method":"info","params":{}}, confirming it returns "${network}".`,
    '5. Print the final RPC endpoint URL and RPC cookie/token so I can paste them into Mill (Settings -> Scruple node -> Save & Sync).',
    '',
    'Note: Do not ask for my wallet recovery phrase, private keys, or vault password. I only need help running the local node and finding its RPC URL and .cookie token.',
  ].join('\n');
}

export function SettingsTab({
  status,
  onUpdateSettings,
  onLock,
  onStatusChange,
}: SettingsTabProps) {
  const { pushToast } = useToast();
  const { metadata, node } = status;

  const networkProfiles = metadata.nodeProfiles.filter((n) => n.network === metadata.network);
  const visibleNodeProfiles = networkProfiles.length > 0 ? networkProfiles : metadata.nodeProfiles;
  const activeProfile =
    visibleNodeProfiles.find((n) => n.id === metadata.activeNodeId) ??
    visibleNodeProfiles[0] ??
    metadata.nodeProfiles[0]!;

  const [nodeUrlInput, setNodeUrlInput] = useState(activeProfile.url);
  const [rpcTokenInput, setRpcTokenInput] = useState(activeProfile.rpcToken ?? '');
  const [syncBusy, setSyncBusy] = useState(false);
  const [llmPromptExpanded, setLlmPromptExpanded] = useState(false);
  const [wordsModalOpen, setWordsModalOpen] = useState(false);
  const [removeWalletOpen, setRemoveWalletOpen] = useState(false);
  const [exportedWords, setExportedWords] = useState<string[]>([]);
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [scrupleApps, setScrupleApps] = useState<ScrupleAuthorizedAppEntry[]>([]);
  const [confirmDisconnectAll, setConfirmDisconnectAll] = useState(false);

  const refreshScrupleApps = useCallback(async () => {
    try {
      const res = await walletClient.getScruplePermissions();
      setScrupleApps(res.apps);
    } catch {
      // Ignore transient load errors.
    }
  }, []);

  useEffect(() => {
    void refreshScrupleApps();
    const unsub = walletClient.subscribe((event) => {
      if (event.type === 'SCRUPLE_PERMISSIONS_CHANGED' || event.type === 'STATE_CHANGED') {
        void refreshScrupleApps();
      }
    });
    return unsub;
  }, [refreshScrupleApps]);

  useEffect(() => {
    setConfirmDisconnectAll(false);
  }, [scrupleApps.length]);

  const disconnectScrupleSite = async (walletId: string, host: string, isBlocked = false) => {
    try {
      const res = await walletClient.removeScrupleHostPermission(walletId, host);
      setScrupleApps(res.apps);
      pushToast(`${isBlocked ? 'Unblocked' : 'Disconnected'} ${host}`, 'info');
    } catch (err) {
      pushToast(
        err instanceof Error
          ? err.message
          : `Failed to ${isBlocked ? 'unblock' : 'disconnect'} site`,
        'danger',
      );
    }
  };

  const disconnectAllScruple = async () => {
    if (!confirmDisconnectAll) {
      setConfirmDisconnectAll(true);
      return;
    }
    try {
      const res = await walletClient.disconnectAllScrupleSites();
      setScrupleApps(res.apps);
      setConfirmDisconnectAll(false);
      pushToast('Disconnected all Scruple sites', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to disconnect sites', 'danger');
    }
  };
  const [resetBusy, setResetBusy] = useState(false);
  const cookieFileRef = useRef<HTMLInputElement | null>(null);
  const archiveFileRef = useRef<HTMLInputElement | null>(null);

  // Change Vault Password modal
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  // Encrypted Vault Archive modal
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [archiveMode, setArchiveMode] = useState<'export' | 'restore'>('export');
  const [archiveIncludeScruple, setArchiveIncludeScruple] = useState(true);
  const [archiveIncludeNostr, setArchiveIncludeNostr] = useState(true);
  const [archivePass, setArchivePass] = useState('');
  const [archivePassConfirm, setArchivePassConfirm] = useState('');
  const [archiveJsonText, setArchiveJsonText] = useState('');
  const [archiveFileName, setArchiveFileName] = useState('');
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [archiveBusy, setArchiveBusy] = useState(false);

  // Scruple Paper PDF Backup modal
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfVaultPass, setPdfVaultPass] = useState('');
  const [pdfAck, setPdfAck] = useState(false);
  const blankSheet = useBlankSheetDownload();
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = useState(false);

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

      const isElectrumProfile = activeProfile.mode === 'electrum';
      const updatedProfiles = metadata.nodeProfiles.map((p) =>
        p.id === activeProfile.id
          ? {
              ...p,
              url: trimmedUrl,
              ...(!isElectrumProfile && trimmedToken
                ? { rpcToken: trimmedToken }
                : { rpcToken: undefined }),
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
        pushToast(`Synced with ${synced.node.label} ${heightText}`.trim(), 'success');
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
      setScrupleApps([]);
      setResetModalOpen(false);
      pushToast('Vault reset', 'warning');
      onStatusChange(next);
    } finally {
      setResetBusy(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (!currentPw) {
      setPwError('Enter your current vault password.');
      return;
    }
    if (newPw.length < 8) {
      setPwError('New password must be at least 8 characters.');
      return;
    }
    if (newPw !== confirmPw) {
      setPwError('New passwords do not match.');
      return;
    }
    setPwBusy(true);
    setPwError(null);
    try {
      const next = await walletClient.changeVaultPassword(currentPw, newPw);
      onStatusChange(next);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setPwModalOpen(false);
      pushToast('Vault password updated atomically', 'success');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Unable to change vault password');
    } finally {
      setPwBusy(false);
    }
  }

  async function handleArchiveFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      setArchiveJsonText(text);
      setArchiveFileName(file.name);
      setArchiveError(null);
    } catch {
      setArchiveError('Could not read archive file.');
    }
  }

  async function handleExportArchive(e: FormEvent) {
    e.preventDefault();
    if (!archiveIncludeScruple && !archiveIncludeNostr) {
      setArchiveError('Select at least Scruple wallets or Nostr identities.');
      return;
    }
    if (archivePass.length < 8) {
      setArchiveError('Archive passphrase must be at least 8 characters.');
      return;
    }
    if (archivePass !== archivePassConfirm) {
      setArchiveError('Passphrases do not match.');
      return;
    }
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      const res = await walletClient.exportVaultArchive({
        exportPassword: archivePass,
        includeScruple: archiveIncludeScruple,
        includeNostr: archiveIncludeNostr,
      });
      downloadBlob(res.filename, new Blob([res.json], { type: 'application/json' }));
      setArchivePass('');
      setArchivePassConfirm('');
      setArchiveModalOpen(false);
      pushToast(
        `Exported ${res.counts.scrupleWallets} Scruple + ${res.counts.nostrIdentities} Nostr`,
        'success',
      );
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : 'Archive export failed');
    } finally {
      setArchiveBusy(false);
    }
  }

  async function handleRestoreArchive(e: FormEvent) {
    e.preventDefault();
    if (!archiveJsonText.trim()) {
      setArchiveError('Choose a .mill-vault.json archive file first.');
      return;
    }
    if (!archivePass) {
      setArchiveError('Enter the archive encryption passphrase.');
      return;
    }
    setArchiveBusy(true);
    setArchiveError(null);
    try {
      const res = await walletClient.restoreVaultArchive(archiveJsonText, archivePass);
      onStatusChange(res.status);
      setArchivePass('');
      setArchiveJsonText('');
      setArchiveFileName('');
      setArchiveModalOpen(false);
      pushToast(
        `Restored ${res.importedScruple} Scruple (${res.skippedScruple} skipped), ${res.importedNostr} Nostr (${res.skippedNostr} skipped)`,
        'success',
      );
    } catch (err) {
      setArchiveError(err instanceof Error ? err.message : 'Archive decryption or restore failed');
    } finally {
      setArchiveBusy(false);
    }
  }

  async function handleDownloadScruplePdf(e: FormEvent) {
    e.preventDefault();
    if (!pdfAck) {
      setPdfError('Confirm how you will handle the PDF before downloading.');
      return;
    }
    if (!pdfVaultPass) {
      setPdfError('Enter your Mill vault password to authorize paper backup export.');
      return;
    }
    setPdfBusy(true);
    setPdfError(null);
    try {
      const res = await walletClient.exportScruplePaperBackupPdf({
        walletId: status.activeWallet?.id,
        password: pdfVaultPass,
      });
      downloadBase64Pdf(res.filename, res.pdfBase64);
      setPdfVaultPass('');
      setPdfModalOpen(false);
      pushToast(`Downloaded ${res.filename}`, 'success');
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Incorrect vault password');
    } finally {
      setPdfBusy(false);
    }
  }

  const cookieCopyCmd =
    metadata.network === 'mainnet'
      ? 'cat ~/Library/Application\\ Support/Scruple/.cookie | pbcopy'
      : `cat ~/Library/Application\\ Support/Scruple/${metadata.network}/.cookie | pbcopy`;

  const llmSetupPrompt = buildLocalNodeLlmPrompt(activeProfile.network, nodeUrlInput);

  return (
    <div className="space-y-6">
      {/* Display */}
      <section className="space-y-2">
        <h2 className="mill-section-title px-0.5">Display</h2>

        <div className="mill-list">
          <div className="py-2.5 px-0.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                Theme
              </p>
              <p className="text-[11px] truncate" style={{ color: 'var(--text-subtle)' }}>
                Color scheme
              </p>
            </div>
            <div
              className="inline-flex shrink-0 rounded-[var(--radius-control)] border p-0.5"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              {(
                [
                  { id: 'dark' as ThemeMode, label: 'Umber', Icon: Moon },
                  { id: 'light' as ThemeMode, label: 'Vellum', Icon: Sun },
                  { id: 'pitch' as ThemeMode, label: 'Pitch', Icon: Eclipse },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = metadata.theme === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => void onUpdateSettings({ theme: id })}
                    className="mill-tactile inline-flex items-center gap-1 rounded-[var(--radius-chip)] px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors"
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

          <div className="py-2.5 px-0.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                Display unit
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                1 ℈ = 100,000,000 grains
              </p>
            </div>
            <div
              className="inline-flex shrink-0 rounded-[var(--radius-control)] border p-0.5"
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
                    className="mill-tactile rounded-[var(--radius-chip)] px-2.5 py-1 font-mono text-[11px] font-medium cursor-pointer transition-colors"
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

          <div className="py-2.5 px-0.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                Privacy mask
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                Hide balances and receive addresses
              </p>
            </div>
            <Switch
              checked={metadata.hideBalances}
              onChange={(checked) => void onUpdateSettings({ hideBalances: checked })}
              ariaLabel="Toggle balance and address privacy mask"
            />
          </div>

          <div className="py-2.5 px-0.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                Ambient mill scene
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                Subtle background particles
              </p>
            </div>
            <Switch
              checked={metadata.ambientScene}
              onChange={(checked) => void onUpdateSettings({ ambientScene: checked })}
              ariaLabel="Toggle ambient mill canvas"
            />
          </div>
        </div>
      </section>

      {/* Scruple node */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h2 className="mill-section-title">Scruple node</h2>
          <a
            href="https://github.com/scruple-money/scruple"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap hover:underline"
            style={{ color: 'var(--accent-strong)' }}
          >
            <span>Get node</span>
            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
          </a>
        </div>

        <div
          className="grid grid-cols-3 gap-1 rounded-[var(--radius-control)] border p-0.5"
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
                className="mill-tactile h-7 rounded-[var(--radius-chip)] font-mono text-[11px] capitalize cursor-pointer transition-colors"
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

        {/* Hairline-divided Node Profiles (scoped to active network tab) */}
        <div className="mill-list">
          {visibleNodeProfiles.map((profile) => {
            const selected = profile.id === activeProfile.id;
            const isElectrumProfile = profile.mode === 'electrum';
            return (
              <button
                key={profile.id}
                type="button"
                onClick={() => void onUpdateSettings({ activeNodeId: profile.id })}
                className="mill-row-interactive w-full py-2.5 px-1.5 text-left flex items-center justify-between gap-3 cursor-pointer"
                style={{
                  backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                }}
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="truncate text-xs font-semibold"
                      style={{ color: 'var(--text-strong)' }}
                    >
                      {profile.label}
                    </span>
                    {!isElectrumProfile && profile.rpcToken ? (
                      <span
                        className="font-mono text-[10px] shrink-0"
                        style={{ color: 'var(--success-text)' }}
                      >
                        · auth
                      </span>
                    ) : null}
                  </div>
                  <p
                    className="truncate font-mono text-[10px]"
                    style={{ color: 'var(--text-subtle)' }}
                  >
                    {profile.url}
                  </p>
                </div>
                {selected ? (
                  <Check
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--accent-strong)' }}
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Active Node Endpoint & Auth (flat, separated by hairline) */}
        <div className="space-y-3 pt-1">
          <Field
            label={
              activeProfile.mode === 'electrum'
                ? 'Electrum RPC URL'
                : 'RPC endpoint URL'
            }
            htmlFor="mill-node-url"
            hint={
              activeProfile.mode === 'electrum'
                ? 'Syncs balances, history, and broadcasts signed transactions. Switch to Local Scruple Node above to use your own full node.'
                : undefined
            }
          >
            <Input
              id="mill-node-url"
              value={nodeUrlInput}
              onChange={(e) => setNodeUrlInput(e.target.value)}
              placeholder={
                activeProfile.mode === 'electrum'
                  ? 'https://electrum.scruple.money'
                  : `http://127.0.0.1:${DEFAULT_RPC_PORTS[activeProfile.network]}`
              }
              className="font-mono text-xs"
              disabled={syncBusy}
            />
          </Field>

          {activeProfile.mode !== 'electrum' ? (
            <>
              <Field
                label="RPC cookie / token"
                htmlFor="mill-node-token"
                trailing={
                  <button
                    type="button"
                    onClick={() => cookieFileRef.current?.click()}
                    disabled={syncBusy}
                    className="inline-flex items-center gap-1 text-[11px] font-medium whitespace-nowrap cursor-pointer hover:underline"
                    style={{ color: 'var(--accent-strong)' }}
                  >
                    <FileKey2 className="h-3 w-3 shrink-0" />
                    <span>Load .cookie</span>
                  </button>
                }
                hint="Paste your node's .cookie hex or --rpc-token."
              >
                <Input
                  id="mill-node-token"
                  type="password"
                  value={rpcTokenInput}
                  onChange={(e) => setRpcTokenInput(e.target.value)}
                  placeholder="64-char .cookie hex or RPC token"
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
                className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border px-2.5 py-1.5"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <code
                  className="min-w-0 flex-1 truncate font-mono text-[10px] select-all cursor-text"
                  style={{ color: 'var(--text-subtle)' }}
                  title={cookieCopyCmd}
                >
                  {cookieCopyCmd}
                </code>
                <CopyButton
                  value={cookieCopyCmd}
                  label="Copy"
                  compact
                  onCopied={() =>
                    pushToast('Terminal command copied. Run it, then paste above.', 'info')
                  }
                />
              </div>

              <div
                className="rounded-[var(--radius-control)] border overflow-hidden"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <button
                    type="button"
                    onClick={() => setLlmPromptExpanded((prev) => !prev)}
                    aria-expanded={llmPromptExpanded}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                  >
                    <Sparkles
                      className="h-3 w-3 shrink-0"
                      style={{ color: 'var(--accent-strong)' }}
                    />
                    <span
                      className="truncate text-[11px] font-medium"
                      style={{ color: 'var(--text-strong)' }}
                    >
                      LLM setup prompt
                    </span>
                    <ChevronDown
                      className={[
                        'h-3 w-3 shrink-0 transition-transform duration-200',
                        llmPromptExpanded ? 'rotate-180' : '',
                      ].join(' ')}
                      style={{ color: 'var(--text-subtle)' }}
                    />
                  </button>
                  <CopyButton
                    value={llmSetupPrompt}
                    label="Copy prompt"
                    compact
                    onCopied={() =>
                      pushToast('LLM setup prompt copied. Paste it into your AI assistant.', 'info')
                    }
                  />
                </div>
                <div
                  className="border-t px-2.5 py-2"
                  style={{ borderColor: 'var(--divider)' }}
                >
                  <pre
                    className={[
                      'overflow-y-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed select-all cursor-text transition-[max-height] duration-200',
                      llmPromptExpanded ? 'max-h-60' : 'max-h-[4.25rem]',
                    ].join(' ')}
                    style={{ color: 'var(--text-subtle)' }}
                  >
                    {llmSetupPrompt}
                  </pre>
                </div>
              </div>
            </>
          ) : null}

          <div
            className="flex items-center justify-between gap-2 pt-2.5 border-t"
            style={{ borderColor: 'var(--divider)' }}
          >
            {node.state === 'connected' ? (
              <span
                className="inline-flex min-w-0 items-center gap-1.5 truncate font-mono text-[11px]"
                style={{ color: 'var(--success-text)' }}
              >
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  #{node.blockHeight?.toLocaleString() ?? 0}
                  {node.peerCount !== null ? ` · ${node.peerCount} peers` : ' · Electrum'}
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
                {node.errorMessage ??
                  (activeProfile.mode === 'electrum'
                    ? 'Sync balances, history, and broadcast via Electrum'
                    : 'Enter your node .cookie token and sync')}
              </span>
            )}
            <Button
              variant="primary"
              size="sm"
              loading={syncBusy}
              className="shrink-0"
              onClick={() => void handleSaveAndSyncNode()}
            >
              {!syncBusy ? <RefreshCw className="h-3 w-3 shrink-0" /> : null}
              <span>Save &amp; Sync</span>
            </Button>
          </div>
        </div>
      </section>

      {/* Vault & security */}
      <section className="space-y-3">
        <h2 className="mill-section-title px-0.5">Vault &amp; security</h2>

        <div className="space-y-1.5">
          <p className="text-xs font-medium px-0.5" style={{ color: 'var(--text-secondary)' }}>
            Auto-lock timer
          </p>
          <div className="grid grid-cols-5 gap-1">
            {AUTO_LOCK_OPTIONS.map((opt) => {
              const active = metadata.autoLockMinutes === opt.minutes;
              return (
                <button
                  key={opt.minutes}
                  type="button"
                  onClick={() => void onUpdateSettings({ autoLockMinutes: opt.minutes })}
                  className="mill-tactile h-7 rounded-[var(--radius-control)] border font-mono text-[10px] cursor-pointer transition-colors"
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

        {/* Hairline-divided Security & Backup Navigation Rows */}
        <div className="mill-list">
          <button
            type="button"
            onClick={() => void handleOpenWords()}
            className="mill-row-interactive w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <KeyRound className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
              <span className="min-w-0">
                <span className="block text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Recovery phrase
                </span>
                <span className="block text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  View 24-word Scruple backup
                </span>
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
          </button>

          <button
            type="button"
            onClick={() => {
              setPdfVaultPass('');
              setPdfAck(false);
              setPdfError(null);
              setPdfModalOpen(true);
            }}
            className="mill-row-interactive w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <FileDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
              <span className="min-w-0">
                <span className="block text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Paper backup PDF
                </span>
                <span className="block text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  Printable vector seed &amp; address QR
                </span>
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
          </button>

          <button
            type="button"
            onClick={() => void blankSheet.download()}
            disabled={blankSheet.busy}
            className="mill-row-interactive w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <PenLine className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
              <span className="min-w-0">
                <span className="block text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Blank recovery sheet
                </span>
                <span className="block text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  Print it and write your 24 words by hand
                </span>
              </span>
            </span>
            <FileDown className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
          </button>

          <button
            type="button"
            onClick={() => {
              setArchiveMode('export');
              setArchivePass('');
              setArchivePassConfirm('');
              setArchiveError(null);
              setArchiveModalOpen(true);
            }}
            className="mill-row-interactive w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Archive className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
              <span className="min-w-0">
                <span className="block text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Vault archive
                </span>
                <span className="block text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  Export or restore .mill-vault.json
                </span>
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
          </button>

          <button
            type="button"
            onClick={() => {
              setCurrentPw('');
              setNewPw('');
              setConfirmPw('');
              setPwError(null);
              setPwModalOpen(true);
            }}
            className="mill-row-interactive w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <ShieldCheck
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--text-subtle)' }}
              />
              <span className="min-w-0">
                <span className="block text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Change password
                </span>
                <span className="block text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  Re-wrap vault encryption key
                </span>
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
          </button>

          <button
            type="button"
            onClick={() => setRemoveWalletOpen(true)}
            disabled={status.wallets.length <= 1}
            className="mill-row-interactive w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="inline-flex items-center gap-2.5 min-w-0">
              <Trash2 className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--danger-text)' }} />
              <span className="min-w-0">
                <span className="block text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Remove a wallet
                </span>
                <span className="block text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  {status.wallets.length <= 1
                    ? 'Your only wallet; use Reset vault instead'
                    : 'Delete one wallet’s keys from this browser'}
                </span>
              </span>
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-0.5">
          <Button variant="secondary" size="sm" onClick={() => void onLock()}>
            <Lock className="h-3.5 w-3.5" />
            <span>Lock now</span>
          </Button>
          <Button variant="danger" size="sm" onClick={() => setResetModalOpen(true)}>
            <Trash2 className="h-3.5 w-3.5" />
            <span>Reset vault</span>
          </Button>
        </div>

      </section>

      {/* Connected Scruple sites */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <h2 className="mill-section-title truncate">Connected sites</h2>
            {scrupleApps.length > 0 && (
              <span className="font-mono text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                {scrupleApps.length}
              </span>
            )}
          </div>
          {scrupleApps.length > 1 && (
            <button
              type="button"
              onClick={() => void disconnectAllScruple()}
              className="text-[11px] font-medium cursor-pointer hover:underline shrink-0"
              style={{ color: 'var(--danger-text)' }}
            >
              {confirmDisconnectAll ? 'Confirm disconnect all?' : 'Disconnect all'}
            </button>
          )}
        </div>

        <div className="mill-list">
          {scrupleApps.length === 0 ? (
            <p className="py-3 text-xs leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
              No connected sites yet. Approved <span className="font-mono">window.scruple</span>{' '}
              apps appear here.
            </p>
          ) : (
            scrupleApps.map((app) => {
              const walletLabel =
                status.wallets.find((w) => w.id === app.walletId)?.name ?? 'Wallet';
              const monogram =
                app.host
                  .replace(/^www\./i, '')
                  .replace(/[^a-zA-Z0-9]/g, '')
                  .slice(0, 1)
                  .toUpperCase() || 'S';
              return (
                <div
                  key={`${app.walletId}:${app.host}`}
                  className="py-2.5 px-1 flex items-center justify-between gap-2.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span
                      aria-hidden="true"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] font-mono text-xs font-semibold"
                      style={{
                        backgroundColor:
                          app.level === 'blocked' ? 'var(--danger-soft)' : 'var(--accent-soft)',
                        color:
                          app.level === 'blocked' ? 'var(--danger-text)' : 'var(--accent-strong)',
                      }}
                    >
                      {monogram}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate font-mono text-xs font-semibold"
                        style={{ color: 'var(--text-strong)' }}
                        title={app.host}
                      >
                        {app.host}
                      </p>
                      <p className="truncate text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                        <span
                          className="font-medium"
                          style={{
                            color:
                              app.level === 'blocked'
                                ? 'var(--danger-text)'
                                : 'var(--accent-strong)',
                          }}
                        >
                          {app.level === 'blocked' ? 'Blocked' : 'Connected'}
                        </span>
                        {status.wallets.length > 1 ? ` · ${walletLabel}` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void disconnectScrupleSite(app.walletId, app.host, app.level === 'blocked')
                    }
                    className="text-[11px] font-medium cursor-pointer hover:underline shrink-0"
                    style={{ color: 'var(--danger-text)' }}
                  >
                    {app.level === 'blocked' ? 'Unblock' : 'Disconnect'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Help & feedback */}
      <section className="space-y-3">
        <h2 className="mill-section-title px-0.5">Help &amp; feedback</h2>

        <div className="mill-list">
          {[
            {
              href: buildIssueUrl(status.version, status.target),
              Icon: Bug,
              title: 'Report an issue',
              detail: 'Open a GitHub issue with your Mill version filled in',
            },
            {
              href: MILL_REPO_URL,
              Icon: Code,
              title: 'Source code',
              detail: 'github.com/dmnyc/mill',
            },
            {
              href: `${MILL_REPO_URL}/blob/main/PRIVACY.md`,
              Icon: FileText,
              title: 'Privacy policy',
              detail: 'What Mill stores and what it sends',
            },
          ].map(({ href, Icon, title, detail }) => (
            <a
              key={title}
              href={href}
              target="_blank"
              rel="noreferrer"
              className="mill-row-interactive w-full py-2.5 px-1 flex items-center justify-between gap-3 text-left"
            >
              <span className="inline-flex items-center gap-2.5 min-w-0">
                <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
                <span className="min-w-0">
                  <span
                    className="block text-xs font-medium"
                    style={{ color: 'var(--text-strong)' }}
                  >
                    {title}
                  </span>
                  <span className="block text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                    {detail}
                  </span>
                </span>
              </span>
              <ExternalLink
                className="h-3 w-3 shrink-0"
                style={{ color: 'var(--text-subtle)' }}
              />
            </a>
          ))}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-x-3 pt-1 px-0.5 font-mono text-[10px]"
          style={{ color: 'var(--text-subtle)' }}
        >
          <span className="select-text">
            {formatMillVersion(status.version)} ({status.target})
          </span>
          <span>mill-keystore-v2</span>
        </div>
      </section>

      <Modal
        open={wordsModalOpen}
        title="Vault Recovery Phrase"
        onClose={() => {
          setWordsModalOpen(false);
          setExportedWords([]);
        }}
      >
        <div className="space-y-3">
          <RecoveryWords
            words={exportedWords}
            onCopied={() => pushToast('Recovery phrase copied', 'warning')}
          />
          {exportedWords.length > 0 ? (
            <SecretQr
              formats={[
                {
                  id: 'seedqr',
                  label: 'SeedQR',
                  value: encodeStandardSeedQr(exportedWords.join(' ')),
                },
                { id: 'text', label: 'Text', value: exportedWords.join(' ') },
              ]}
              label="Recovery phrase QR code"
              note="Restores this wallet on any device that scans it."
              autoHideSeconds={60}
            />
          ) : null}
        </div>
      </Modal>

      {/* Change Vault Password Modal */}
      <Modal
        open={pwModalOpen}
        title="Change Vault Password"
        onClose={() => setPwModalOpen(false)}
      >
        <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-3">
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Atomically re-wraps your vault&apos;s data encryption key (DEK) with a new PBKDF2-SHA256
            password slot without touching your underlying keys.
          </p>
          <Field label="Current Vault Password" htmlFor="mill-pw-current">
            <Input
              id="mill-pw-current"
              type="password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label="New Vault Password (8+ chars)" htmlFor="mill-pw-new">
            <Input
              id="mill-pw-new"
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
            />
          </Field>
          <Field label="Confirm New Password" htmlFor="mill-pw-confirm">
            <Input
              id="mill-pw-confirm"
              type="password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
            />
          </Field>
          {pwError && <ErrorText>{pwError}</ErrorText>}
          <div className="flex gap-2 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setPwModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" fullWidth loading={pwBusy}>
              Update Password
            </Button>
          </div>
        </form>
      </Modal>

      {/* Encrypted Vault Archive (.mill-vault.json) Modal */}
      <Modal
        open={archiveModalOpen}
        title="Encrypted Vault Archive"
        onClose={() => setArchiveModalOpen(false)}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'export', label: 'Export Backup' },
                { id: 'restore', label: 'Restore (Merge)' },
              ] as const
            ).map((opt) => {
              const active = archiveMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setArchiveMode(opt.id);
                    setArchiveError(null);
                  }}
                  className="mill-tactile h-8 rounded-[var(--radius-control)] border text-xs font-semibold cursor-pointer"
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

          {archiveMode === 'export' ? (
            <form onSubmit={(e) => void handleExportArchive(e)} className="space-y-3">
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
                Creates an AES-GCM-256 encrypted <code className="font-mono">.mill-vault.json</code>{' '}
                archive with separate Scruple and Nostr sections.
              </p>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs" style={{ color: 'var(--text-strong)' }}>
                    Include Scruple wallets ({status.wallets.length})
                  </span>
                  <Switch
                    checked={archiveIncludeScruple}
                    onChange={setArchiveIncludeScruple}
                    ariaLabel="Include Scruple wallets"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs" style={{ color: 'var(--text-strong)' }}>
                    Include Nostr identities ({status.nostrIdentities.length})
                  </span>
                  <Switch
                    checked={archiveIncludeNostr}
                    onChange={setArchiveIncludeNostr}
                    ariaLabel="Include Nostr identities"
                  />
                </div>
              </div>
              <Field label="Archive Passphrase (8+ chars)" htmlFor="mill-arch-pass">
                <Input
                  id="mill-arch-pass"
                  type="password"
                  value={archivePass}
                  onChange={(e) => setArchivePass(e.target.value)}
                />
              </Field>
              <Field label="Confirm Archive Passphrase" htmlFor="mill-arch-confirm">
                <Input
                  id="mill-arch-confirm"
                  type="password"
                  value={archivePassConfirm}
                  onChange={(e) => setArchivePassConfirm(e.target.value)}
                />
              </Field>
              {archiveError && <ErrorText>{archiveError}</ErrorText>}
              <div className="flex gap-2">
                <Button variant="secondary" fullWidth onClick={() => setArchiveModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" fullWidth loading={archiveBusy}>
                  <Archive className="h-3.5 w-3.5" />
                  <span>Download Archive</span>
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleRestoreArchive(e)} className="space-y-3">
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
                Non-destructive restore: imports any missing Scruple wallets and Nostr identities
                from your archive while skipping duplicates already in Mill.
              </p>
              <input
                ref={archiveFileRef}
                type="file"
                accept=".json,.mill-vault.json,application/json"
                className="hidden"
                onChange={(e) => void handleArchiveFileSelected(e)}
              />
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onClick={() => archiveFileRef.current?.click()}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{archiveFileName || 'Choose .mill-vault.json File'}</span>
              </Button>
              <Field label="Archive Passphrase" htmlFor="mill-arch-restore-pass">
                <Input
                  id="mill-arch-restore-pass"
                  type="password"
                  value={archivePass}
                  onChange={(e) => setArchivePass(e.target.value)}
                />
              </Field>
              {archiveError && <ErrorText>{archiveError}</ErrorText>}
              <div className="flex gap-2">
                <Button variant="secondary" fullWidth onClick={() => setArchiveModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" fullWidth loading={archiveBusy}>
                  Restore &amp; Merge
                </Button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {/* Printable Scruple Paper Backup PDF Modal */}
      <Modal
        open={pdfModalOpen}
        title="Printable Scruple Paper Backup"
        onClose={() => setPdfModalOpen(false)}
      >
        <form onSubmit={(e) => void handleDownloadScruplePdf(e)} className="space-y-3">
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Generates an offline vector PDF for{' '}
            <span className="font-semibold" style={{ color: 'var(--text-strong)' }}>
              {status.activeWallet?.name ?? 'your active Scruple wallet'}
            </span>{' '}
            with its 24-word recovery grid and primary receive address QR code.
          </p>
          <div
            className="rounded-xl border p-3 space-y-1.5 text-[11px] leading-relaxed text-pretty"
            style={{
              backgroundColor: 'var(--danger-soft)',
              borderColor: 'var(--danger-border)',
              color: 'var(--danger-text)',
            }}
          >
            <p className="font-semibold">This PDF holds your recovery phrase in plain text</p>
            <p>
              Anyone with the file or the printed page can take your funds. Print it, then delete
              the PDF and empty your downloads. Never store it on cloud servers (iCloud, Google
              Drive, Dropbox) or send it by email or chat.
            </p>
          </div>
          <label className="flex items-start gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={pdfAck}
              onChange={(e) => setPdfAck(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
            <span
              className="text-[11px] leading-relaxed text-pretty"
              style={{ color: 'var(--text-secondary)' }}
            >
              I will print this PDF, delete the file right after, and never upload it to the cloud
              or send it by email or chat.
            </span>
          </label>
          <Field label="Confirm Mill Vault Password" htmlFor="mill-scruple-pdf-pass">
            <Input
              id="mill-scruple-pdf-pass"
              type="password"
              value={pdfVaultPass}
              onChange={(e) => setPdfVaultPass(e.target.value)}
              autoFocus
            />
          </Field>
          {pdfError && <ErrorText>{pdfError}</ErrorText>}
          <div className="flex gap-2">
            <Button variant="secondary" fullWidth onClick={() => setPdfModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              fullWidth
              disabled={!pdfAck}
              loading={pdfBusy}
            >
              <FileDown className="h-3.5 w-3.5" />
              <span>Download PDF</span>
            </Button>
          </div>
        </form>
      </Modal>

      <RemoveWalletModal
        open={removeWalletOpen}
        wallets={status.wallets}
        activeWalletId={status.activeWallet?.id ?? null}
        onClose={() => setRemoveWalletOpen(false)}
        onRemoved={onStatusChange}
      />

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
