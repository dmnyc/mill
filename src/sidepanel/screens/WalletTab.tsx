import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Plus,
  RefreshCw,
  ScanLine,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  WifiOff,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  AddressValidationResult,
  EngineStatusSnapshot,
  SendTxResult,
  WalletHistoryRecord,
} from '../../engine/protocol';
import {
  formatScruple,
  parseScrupleToGrains,
  XSL_GLYPH,
  XSL_TICKER,
  type DisplayUnit,
} from '../../lib/amount';
import {
  openScannerTab,
  storageSessionGet,
  storageSessionRemove,
} from '../../lib/ext';
import { HiddenValue } from '../components/HiddenValue';
import { RecoveryWords } from '../components/RecoveryWords';
import { useToast } from '../components/Toast';
import {
  Button,
  Card,
  CopyButton,
  ErrorText,
  Field,
  InlineCopyText,
  Input,
  LoadingPill,
  Modal,
  TelemetryNumber,
  Textarea,
} from '../components/ui';
import { walletClient } from '../wallet-client';

const STORAGE_KEY_SCANNED_QR = 'mill:scanned_qr';
const DUST_FLOOR_GRAINS = 5_000n;

interface ScannedQrRecord {
  payload: string;
  detectedAt: number;
}

export interface WalletTabProps {
  status: EngineStatusSnapshot;
  onToggleUnit: (unit: DisplayUnit) => void;
  onStatusChange: (next: EngineStatusSnapshot) => void;
  onOpenSettings?: () => void;
}

function readComputedToken(token: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return val || fallback;
}

function parseScrupleQrPayload(raw: string): { address: string; amount?: string } {
  const trimmed = raw.trim();
  if (/^scruple:/i.test(trimmed)) {
    const rest = trimmed.slice('scruple:'.length);
    const [addrPart, queryPart] = rest.split('?');
    const params = new URLSearchParams(queryPart ?? '');
    return {
      address: (addrPart ?? '').trim(),
      amount: params.get('amount') ?? undefined,
    };
  }
  return { address: trimmed };
}

function pickVerificationIndices(wordCount: number): number[] {
  const pool = Array.from({ length: wordCount }, (_, i) => i);
  const picked: number[] = [];
  for (let n = 0; n < 3 && pool.length > 0; n += 1) {
    const rand = new Uint32Array(1);
    crypto.getRandomValues(rand);
    const pos = (rand[0] ?? 0) % pool.length;
    picked.push(pool.splice(pos, 1)[0]!);
  }
  return picked.sort((a, b) => a - b);
}

function shortHash(hex: string, lead = 8, tail = 6): string {
  if (hex.length <= lead + tail + 3) return hex;
  return `${hex.slice(0, lead)}…${hex.slice(-tail)}`;
}

function historyDirectionMeta(direction: WalletHistoryRecord['direction']) {
  switch (direction) {
    case 'mined':
      return {
        label: 'Mined',
        sign: '+',
        color: 'var(--accent-strong)',
        bg: 'var(--accent-soft)',
      };
    case 'received':
      return {
        label: 'Received',
        sign: '+',
        color: 'var(--success-text)',
        bg: 'var(--success-soft)',
      };
    case 'sent':
      return {
        label: 'Sent',
        sign: '-',
        color: 'var(--danger-text)',
        bg: 'var(--danger-soft)',
      };
    case 'self':
      return {
        label: 'Self',
        sign: '',
        color: 'var(--text-secondary)',
        bg: 'var(--surface-soft)',
      };
  }
}

export function WalletTab({
  status,
  onToggleUnit,
  onStatusChange,
  onOpenSettings,
}: WalletTabProps) {
  const { pushToast } = useToast();
  const [addressesOpen, setAddressesOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [revealReceiveInModal, setRevealReceiveInModal] = useState(false);
  const [selectedReceiveIdx, setSelectedReceiveIdx] = useState<number>(0);
  const [derivingAddress, setDerivingAddress] = useState(false);
  const [manualSyncing, setManualSyncing] = useState(false);

  const [sendOpen, setSendOpen] = useState(false);
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
  const [sendFeeRate, setSendFeeRate] = useState<number>(1);
  const [sendingTx, setSendingTx] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendReceipt, setSendReceipt] = useState<SendTxResult | null>(null);
  const [addressCheck, setAddressCheck] = useState<AddressValidationResult | null>(null);
  const [validatingAddr, setValidatingAddr] = useState(false);

  const [addWalletOpen, setAddWalletOpen] = useState(false);
  const [addMode, setAddMode] = useState<'create' | 'import'>('create');
  const [addName, setAddName] = useState('');
  const [addPhrase, setAddPhrase] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addedWords, setAddedWords] = useState<string[] | null>(null);

  const [backupOpen, setBackupOpen] = useState(false);
  const [backupWords, setBackupWords] = useState<string[]>([]);
  const [backupStep, setBackupStep] = useState<'display' | 'verify'>('display');
  const [backupAck, setBackupAck] = useState(false);
  const [backupVerifyIndices, setBackupVerifyIndices] = useState<number[]>([]);
  const [backupVerifyInputs, setBackupVerifyInputs] = useState<Record<number, string>>({});
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupError, setBackupError] = useState<string | null>(null);

  const { metadata, activeWallet, activeWalletSync, wallets, node } = status;
  const balanceGrains = activeWallet?.balanceGrains ?? '0';
  const immatureGrains = activeWallet?.immatureBalanceGrains ?? '0';
  const hasImmature = BigInt(immatureGrains) > 0n;
  const unit = metadata.unit;
  const primaryAddress = activeWallet?.primaryAddress ?? '';
  const isSyncing = manualSyncing || Boolean(activeWalletSync?.syncing);
  const history = activeWalletSync?.history ?? [];

  const receiveAddresses = useMemo(() => {
    const list = (activeWallet?.addresses ?? []).filter((a) => a.kind === 'receive');
    if (list.length > 0) return list;
    if (!primaryAddress) return [];
    return [
      {
        index: 0,
        kind: 'receive' as const,
        addressHashHex: '',
        pubkeyHex: '',
        address: primaryAddress,
        createdAt: activeWallet?.createdAt ?? 0,
      },
    ];
  }, [activeWallet, primaryAddress]);

  const activeReceiveRecord =
    receiveAddresses.find((a) => a.index === selectedReceiveIdx) ??
    receiveAddresses[receiveAddresses.length - 1] ??
    receiveAddresses[0] ??
    null;

  useEffect(() => {
    const latest = receiveAddresses[receiveAddresses.length - 1];
    if (latest && !receiveAddresses.some((a) => a.index === selectedReceiveIdx)) {
      setSelectedReceiveIdx(latest.index);
    }
  }, [receiveAddresses, selectedReceiveIdx]);

  // Pick up scanned QR payload handed off by src/scanner/scanner.ts via storage.session
  const consumeScannedQr = useCallback(async () => {
    try {
      const record = await storageSessionGet<ScannedQrRecord & { purpose?: string }>(
        STORAGE_KEY_SCANNED_QR,
      );
      if (!record?.payload) return;
      if (record.purpose && record.purpose !== 'scruple-address') return;
      await storageSessionRemove(STORAGE_KEY_SCANNED_QR);
      if (/^(nsec1|ncryptsec1)/i.test(record.payload.trim())) {
        pushToast('Rejected Nostr secret key in Scruple Send mode', 'danger');
        return;
      }
      const parsed = parseScrupleQrPayload(record.payload);
      if (parsed.address) {
        setSendRecipient(parsed.address);
        if (parsed.amount) setSendAmount(parsed.amount);
        setSendReceipt(null);
        setSendError(null);
        setSendOpen(true);
        pushToast('Scanned Scruple address loaded', 'success');
      }
    } catch {
      // Ignore transient storage access issues.
    }
  }, [pushToast]);

  useEffect(() => {
    void consumeScannedQr();
    const onFocus = () => void consumeScannedQr();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [consumeScannedQr]);

  // Live Bech32m address validation via scruple-wasm in engine
  useEffect(() => {
    const trimmed = sendRecipient.trim();
    if (!trimmed) {
      setAddressCheck(null);
      setValidatingAddr(false);
      return;
    }

    let cancelled = false;
    setValidatingAddr(true);
    const timer = setTimeout(() => {
      void walletClient
        .validateAddress(trimmed, metadata.network)
        .then((res) => {
          if (!cancelled) {
            setAddressCheck(res);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setAddressCheck({
              valid: false,
              error: err instanceof Error ? err.message : 'Address validation failed',
            });
          }
        })
        .finally(() => {
          if (!cancelled) setValidatingAddr(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sendRecipient, metadata.network]);

  const formattedPrimary = formatScruple(balanceGrains, {
    unit,
    showSymbol: false,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });

  const formattedSecondary = formatScruple(balanceGrains, {
    unit: unit === 'xsl' ? 'grains' : 'xsl',
    showSymbol: true,
    minDecimals: 2,
  });

  const formattedImmature = formatScruple(immatureGrains, {
    unit,
    showSymbol: true,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });

  const qrColors = useMemo(() => {
    void metadata.theme;
    return {
      bg: readComputedToken('--surface-card', 'transparent'),
      fg: readComputedToken('--text-strong', 'currentColor'),
    };
  }, [metadata.theme]);

  const parsedSendPreview = useMemo(() => {
    if (!sendAmount.trim()) return { grains: null as bigint | null, error: null as string | null };
    try {
      const grains = parseScrupleToGrains(sendAmount, unit);
      if (grains <= 0n) {
        return { grains: null, error: 'Amount must be greater than zero.' };
      }
      if (grains < DUST_FLOOR_GRAINS) {
        return { grains, error: `Below Scruple dust floor (${DUST_FLOOR_GRAINS.toLocaleString()} grains).` };
      }
      if (grains > BigInt(balanceGrains)) {
        return { grains, error: 'Exceeds available spendable balance.' };
      }
      return { grains, error: null };
    } catch (err) {
      return {
        grains: null,
        error: err instanceof Error ? err.message : 'Invalid amount',
      };
    }
  }, [sendAmount, unit, balanceGrains]);

  const nextUnit: DisplayUnit = unit === 'xsl' ? 'grains' : 'xsl';

  async function handleSyncWallet(rescan = false) {
    if (!activeWallet) return;
    setManualSyncing(true);
    try {
      const next = await walletClient.syncWallet({ walletId: activeWallet.id, rescan });
      onStatusChange(next);
      if (next.node.state === 'connected') {
        const heightStr =
          next.node.blockHeight !== null ? `#${next.node.blockHeight.toLocaleString()}` : '';
        pushToast(
          rescan ? `Rescanned wallet at ${heightStr}`.trim() : `Synced at ${heightStr}`.trim(),
          'success',
        );
      } else if (next.node.errorCode === 'UNAUTHORIZED') {
        pushToast('Scruple node requires RPC cookie authentication in Settings', 'warning');
      } else if (next.node.errorMessage) {
        pushToast(next.node.errorMessage, 'warning');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to sync wallet', 'danger');
    } finally {
      setManualSyncing(false);
    }
  }

  async function handleSelectWallet(walletId: string) {
    try {
      const next = await walletClient.selectWallet(walletId);
      onStatusChange(next);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to switch wallet', 'danger');
    }
  }

  async function handleDeriveNextReceive() {
    if (!activeWallet) return;
    setDerivingAddress(true);
    try {
      const res = await walletClient.deriveNextAddress({
        walletId: activeWallet.id,
        kind: 'receive',
      });
      onStatusChange(res.status);
      setSelectedReceiveIdx(res.address.index);
      pushToast(`Derived receive address #${res.address.index}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to derive address', 'danger');
    } finally {
      setDerivingAddress(false);
    }
  }

  function closeSendModal() {
    setSendOpen(false);
    setSendError(null);
    setSendReceipt(null);
  }

  async function handleSendSubmit(event: FormEvent) {
    event.preventDefault();
    if (!activeWallet) return;
    setSendError(null);

    if (!addressCheck?.valid) {
      setSendError(addressCheck?.error ?? 'Enter a valid Scruple Bech32m recipient address.');
      return;
    }
    if (parsedSendPreview.grains === null || parsedSendPreview.error) {
      setSendError(parsedSendPreview.error ?? 'Enter a valid amount.');
      return;
    }
    if (node.readOnly) {
      setSendError(
        'Scruple Explorer bootstrap is read-only (balances & history only). Download and run your own Scruple full node and connect it in Settings to send XSL.',
      );
      return;
    }
    if (node.state !== 'connected') {
      setSendError('Connect and authenticate your Scruple node in Settings before sending.');
      return;
    }

    setSendingTx(true);
    try {
      const res = await walletClient.sendTransaction({
        walletId: activeWallet.id,
        toAddress: addressCheck.canonical ?? sendRecipient.trim(),
        amountGrains: parsedSendPreview.grains.toString(),
        feeRateGrainsPerByte: sendFeeRate,
      });
      onStatusChange(res.status);
      setSendReceipt(res);
      setSendRecipient('');
      setSendAmount('');
      pushToast(`Broadcast transaction ${shortHash(res.txid, 8, 6)}`, 'success');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Transaction broadcast failed');
    } finally {
      setSendingTx(false);
    }
  }

  async function handleAddWalletSubmit(event: FormEvent) {
    event.preventDefault();
    setAddError(null);

    let recoveryWords: string[] | undefined;
    if (addMode === 'import') {
      const parsed = addPhrase
        .replace(/\b\d+[.)]\s*/g, ' ')
        .trim()
        .toLowerCase()
        .split(/[\s,]+/)
        .filter(Boolean);
      if (parsed.length !== 24) {
        setAddError(`Enter exactly 24 BIP-39 words (currently ${parsed.length}).`);
        return;
      }
      recoveryWords = parsed;
    }

    setAddBusy(true);
    try {
      const res = await walletClient.addWallet({
        walletName: addName.trim() || `Wallet ${wallets.length + 1}`,
        recoveryWords,
      });
      onStatusChange(res.status);

      if (addMode === 'import') {
        pushToast(`Imported "${res.wallet.name}"`, 'success');
        closeAddWalletModal();
      } else {
        setAddedWords(res.recoveryWords);
        pushToast(`Created "${res.wallet.name}"`, 'success');
      }
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to add wallet');
    } finally {
      setAddBusy(false);
    }
  }

  function closeAddWalletModal() {
    setAddWalletOpen(false);
    setAddName('');
    setAddPhrase('');
    setAddError(null);
    setAddedWords(null);
    setAddMode('create');
  }

  function closeBackupModal() {
    setBackupOpen(false);
    setBackupWords([]);
    setBackupStep('display');
    setBackupAck(false);
    setBackupVerifyIndices([]);
    setBackupVerifyInputs({});
    setBackupError(null);
  }

  async function handleOpenBackupModal(prefetchedWords?: string[]) {
    if (!activeWallet) return;
    setBackupError(null);
    setBackupBusy(true);
    try {
      const words =
        prefetchedWords && prefetchedWords.length === 24
          ? prefetchedWords
          : (await walletClient.exportRecoveryWords(activeWallet.id)).words;
      setBackupWords(words);
      setBackupVerifyIndices(pickVerificationIndices(words.length));
      setBackupVerifyInputs({});
      setBackupAck(false);
      setBackupStep('display');
      setBackupOpen(true);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load recovery words', 'danger');
    } finally {
      setBackupBusy(false);
    }
  }

  async function handleVerifyBackupSubmit(event: FormEvent) {
    event.preventDefault();
    if (!activeWallet) return;
    setBackupError(null);

    for (const idx of backupVerifyIndices) {
      const expected = backupWords[idx]?.toLowerCase() ?? '';
      const entered = (backupVerifyInputs[idx] ?? '').trim().toLowerCase();
      if (entered !== expected) {
        setBackupError(`Word #${idx + 1} does not match your recovery phrase.`);
        return;
      }
    }

    setBackupBusy(true);
    try {
      const next = await walletClient.markWalletBackedUp(activeWallet.id);
      onStatusChange(next);
      closeBackupModal();
      pushToast(`Backup verified for "${activeWallet.name}"`, 'success');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Failed to save backup status');
    } finally {
      setBackupBusy(false);
    }
  }

  const needsSeedBackup = Boolean(activeWallet && activeWallet.backedUpAt === null);
  const canBroadcast =
    Boolean(addressCheck?.valid) &&
    parsedSendPreview.grains !== null &&
    !parsedSendPreview.error &&
    node.state === 'connected' &&
    !node.readOnly &&
    !sendingTx;

  return (
    <div className="space-y-3">
      {/* Multi-Wallet Selector Strip */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
          {wallets.map((w) => {
            const active = w.id === activeWallet?.id;
            return (
              <button
                key={w.id}
                type="button"
                onClick={() => void handleSelectWallet(w.id)}
                className="shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer"
                style={{
                  backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-card)',
                  borderColor: active ? 'var(--accent-border)' : 'var(--border-default)',
                  color: active ? 'var(--accent-strong)' : 'var(--text-secondary)',
                }}
              >
                {w.name}
              </button>
            );
          })}
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setAddName(`Wallet ${wallets.length + 1}`);
            setAddWalletOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Wallet</span>
        </Button>
      </div>

      {/* Prominent Seed Backup Card (shown whenever active wallet has never been backed up) */}
      {needsSeedBackup && activeWallet ? (
        <Card
          className="space-y-3"
          style={{
            backgroundColor: 'var(--warning-soft)',
            borderColor: 'var(--warning-text)',
          }}
        >
          <div className="flex items-start gap-2.5">
            <div
              className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: 'var(--surface-card)',
                borderColor: 'var(--accent-border)',
                color: 'var(--warning-text)',
              }}
            >
              <ShieldAlert className="h-4 w-4" />
            </div>
            <div className="min-w-0 space-y-1">
              <h2
                className="text-[13px] font-semibold leading-snug"
                style={{ color: 'var(--text-strong)' }}
              >
                Back up your recovery phrase
              </h2>
              <p
                className="text-xs leading-relaxed text-pretty"
                style={{ color: 'var(--text-secondary)' }}
              >
                You haven&apos;t verified an offline backup for{' '}
                <strong style={{ color: 'var(--text-strong)' }}>{activeWallet.name}</strong> yet.
                Save your 24 words offline so you never lose access to your funds.
              </p>
            </div>
          </div>
          <Button
            fullWidth
            variant="primary"
            size="md"
            loading={backupBusy}
            onClick={() => void handleOpenBackupModal()}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Back Up 24 Words Now</span>
          </Button>
        </Card>
      ) : null}

      {/* Node Auth / Network Mismatch / Offline Banner */}
      {node.errorCode === 'UNAUTHORIZED' ? (
        <Card
          className="space-y-2.5"
          style={{
            backgroundColor: 'var(--warning-soft)',
            borderColor: 'var(--warning-text)',
          }}
        >
          <div className="flex items-start gap-2">
            <KeyRound
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: 'var(--warning-text)' }}
            />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                Node RPC cookie required
              </p>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Your Scruple node at <code className="font-mono">{node.url}</code> is online, but
                requires its <code className="font-mono">.cookie</code> token to read balances and
                UTXOs.
              </p>
            </div>
          </div>
          {onOpenSettings ? (
            <Button fullWidth variant="secondary" size="sm" onClick={onOpenSettings}>
              <Settings className="h-3.5 w-3.5" />
              <span>Configure Node Cookie</span>
            </Button>
          ) : null}
        </Card>
      ) : node.errorCode === 'NETWORK_MISMATCH' ? (
        <Card
          className="space-y-2.5"
          style={{
            backgroundColor: 'var(--danger-soft)',
            borderColor: 'var(--danger-text)',
          }}
        >
          <div className="flex items-start gap-2">
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: 'var(--danger-text)' }}
            />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                Node network mismatch
              </p>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {node.errorMessage}
              </p>
            </div>
          </div>
          {onOpenSettings ? (
            <Button fullWidth variant="secondary" size="sm" onClick={onOpenSettings}>
              <Settings className="h-3.5 w-3.5" />
              <span>Switch Network in Settings</span>
            </Button>
          ) : null}
        </Card>
      ) : node.state === 'error' && node.errorCode === 'OFFLINE' ? (
        <Card className="space-y-2 py-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <WifiOff
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--danger-text)' }}
              />
              <div className="min-w-0 space-y-0.5">
                <p className="truncate text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Node offline ({node.url})
                </p>
                <p className="text-[11px] leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
                  Start your local{' '}
                  <a
                    href="https://github.com/scruple-money/scruple"
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium underline"
                    style={{ color: 'var(--accent-strong)' }}
                  >
                    Scruple node
                  </a>{' '}
                  (recommended to keep RPC load decentralized) or switch endpoint in Settings.
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                loading={isSyncing}
                onClick={() => void handleSyncWallet(false)}
              >
                Retry
              </Button>
              {onOpenSettings ? (
                <Button variant="ghost" size="sm" onClick={onOpenSettings}>
                  Settings
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      ) : node.readOnly ? (
        <Card
          className="space-y-2.5"
          style={{
            backgroundColor: 'var(--warning-soft)',
            borderColor: 'var(--accent-border)',
          }}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <Eye className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--warning-text)' }} />
              <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                Read-only Explorer bootstrap
              </p>
            </div>
            <p
              className="text-[11px] leading-relaxed text-pretty"
              style={{ color: 'var(--text-secondary)' }}
            >
              Connected to <code className="font-mono">explorer.scruple.money</code> to{' '}
              <strong style={{ color: 'var(--text-strong)' }}>view balances and history only</strong>.
              Run your own Scruple full node to send XSL and keep queries private.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <a
              href="https://github.com/scruple-money/scruple"
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-xl border px-3.5 text-[13px] font-semibold whitespace-nowrap transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                borderColor: 'var(--accent)',
                color: 'var(--accent-fg)',
              }}
            >
              <span>Download Full Node</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
            {onOpenSettings ? (
              <Button variant="secondary" size="md" fullWidth onClick={onOpenSettings}>
                <Settings className="h-3.5 w-3.5 shrink-0" />
                <span>Connect Local Node</span>
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}

      {/* Balance Card */}
      <Card className="space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <p
              className="text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap"
              style={{ color: 'var(--text-subtle)' }}
            >
              Balance
            </p>
            <span
              className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase leading-none"
              style={{
                backgroundColor: 'var(--surface-soft)',
                color: 'var(--text-subtle)',
              }}
            >
              {metadata.network}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleSyncWallet(false)}
              disabled={isSyncing}
              className="flex h-7 w-7 items-center justify-center rounded-lg border transition-colors cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-secondary)',
              }}
              title="Sync balance & UTXOs with Scruple node"
              aria-label="Sync wallet"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => onToggleUnit(nextUnit)}
              className="h-7 shrink-0 rounded-lg border px-2 font-mono text-[10px] font-medium whitespace-nowrap cursor-pointer transition-colors"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-secondary)',
              }}
              title="Switch display unit (1 ℈ = 100,000,000 grains)"
            >
              {unit === 'xsl' ? '⇄ grains' : '⇄ ℈ XSL'}
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <div className="overflow-x-auto">
            <HiddenValue hidden={metadata.hideBalances} size="lg" grains={5}>
              <TelemetryNumber
                size="xl"
                value={unit === 'xsl' ? `${XSL_GLYPH} ${formattedPrimary}` : formattedPrimary}
                unit={unit === 'xsl' ? XSL_TICKER : 'grains'}
              />
            </HiddenValue>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
            <span style={{ color: 'var(--text-subtle)' }}>
              <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                <span className="font-mono">{formattedSecondary}</span>
              </HiddenValue>
            </span>
            {hasImmature ? (
              <span className="font-mono text-[10px]" style={{ color: 'var(--warning-text)' }}>
                +{' '}
                <HiddenValue hidden={metadata.hideBalances} size="sm" grains={2}>
                  <span>{formattedImmature}</span>
                </HiddenValue>{' '}
                immature
              </span>
            ) : null}
          </div>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
          <Button
            variant="primary"
            size="lg"
            onClick={() => {
              setRevealReceiveInModal(false);
              setReceiveOpen(true);
            }}
          >
            <ArrowDownLeft className="h-4 w-4 shrink-0" />
            <span>Receive</span>
          </Button>
          <Button
            variant="secondary"
            size="lg"
            className="w-11 !px-0"
            aria-label="Scan QR code"
            title="Scan QR code"
            onClick={() => {
              void openScannerTab();
            }}
          >
            <ScanLine className="h-[18px] w-[18px] shrink-0" />
          </Button>
          <Button
            variant="secondary"
            size="lg"
            onClick={() => {
              setSendReceipt(null);
              setSendError(null);
              setSendOpen(true);
            }}
          >
            <ArrowUpRight className="h-4 w-4 shrink-0" />
            <span>Send</span>
          </Button>
        </div>
      </Card>

      {/* Collapsible Receive Addresses Bar (collapsed by default) */}
      <Card className={addressesOpen ? 'space-y-2.5 py-3' : 'py-2.5'}>
        <button
          type="button"
          onClick={() => setAddressesOpen((v) => !v)}
          aria-expanded={addressesOpen}
          className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="text-[11px] font-semibold uppercase tracking-wide whitespace-nowrap"
              style={{ color: 'var(--text-secondary)' }}
            >
              Receive Addresses
            </span>
            <span
              className="shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] leading-none whitespace-nowrap"
              style={{
                backgroundColor: 'var(--surface-soft)',
                color: 'var(--text-subtle)',
              }}
            >
              {receiveAddresses.length}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className="rounded-md px-1.5 py-0.5 font-mono text-[10px] leading-none whitespace-nowrap"
              style={{
                backgroundColor: 'var(--accent-soft)',
                color: 'var(--accent-strong)',
              }}
              title="SQIsign Level 1 · scruple-hd-v1"
            >
              SQIsign L1
            </span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${addressesOpen ? 'rotate-180' : ''}`}
              style={{ color: 'var(--text-subtle)' }}
            />
          </div>
        </button>

        {addressesOpen ? (
          <div className="space-y-2.5 pt-0.5">
            <div
              className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <div className="min-w-0 flex-1">
                <HiddenValue
                  hidden={metadata.hideBalances}
                  size="sm"
                  grains={5}
                  label="Hidden address"
                  className="block max-w-full"
                >
                  <code
                    className="block truncate text-[11px] font-mono"
                    style={{ color: 'var(--text-strong)' }}
                  >
                    {activeReceiveRecord?.address || primaryAddress || 'No address derived'}
                  </code>
                </HiddenValue>
              </div>
              {activeReceiveRecord?.address || primaryAddress ? (
                <CopyButton
                  value={activeReceiveRecord?.address || primaryAddress}
                  label="Copy address"
                  compact
                  onCopied={() => pushToast('Bech32m address copied', 'success')}
                />
              ) : null}
            </div>

            <div
              className="flex items-center justify-between text-[11px]"
              style={{ color: 'var(--text-subtle)' }}
            >
              <span>Active #{activeReceiveRecord?.index ?? 0}</span>
              <button
                type="button"
                onClick={() => {
                  setRevealReceiveInModal(false);
                  setReceiveOpen(true);
                }}
                className="font-medium underline-offset-2 hover:underline cursor-pointer"
                style={{ color: 'var(--accent-strong)' }}
              >
                Manage addresses
              </button>
            </div>
          </div>
        ) : null}
      </Card>

      {/* Recent Activity Card */}
      <Card className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11px] font-medium uppercase tracking-wide"
            style={{ color: 'var(--text-secondary)' }}
          >
            Recent Activity
          </span>
          <div className="flex items-center gap-2">
            {activeWalletSync?.syncedHeight !== null &&
            activeWalletSync?.syncedHeight !== undefined ? (
              <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                #{activeWalletSync.syncedHeight.toLocaleString()}
              </span>
            ) : null}
            <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
              {history.length} {history.length === 1 ? 'tx' : 'txs'}
            </span>
          </div>
        </div>

        {isSyncing && history.length === 0 ? (
          <div className="flex justify-center py-3">
            <LoadingPill label="Scanning HD addresses & UTXOs…" />
          </div>
        ) : history.length === 0 ? (
          <div className="space-y-2 py-2.5 text-center">
            <p className="text-xs" style={{ color: 'var(--text-subtle)' }}>
              {node.state === 'connected'
                ? 'No transactions found on your derived addresses yet.'
                : 'Connect your Scruple node in Settings to sync balance, UTXOs, and history.'}
            </p>
            {node.state === 'connected' ? (
              <Button
                variant="ghost"
                size="sm"
                loading={isSyncing}
                onClick={() => void handleSyncWallet(true)}
              >
                <RefreshCw className="h-3 w-3" />
                <span>Full HD Rescan</span>
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-1.5">
            {history.slice(0, 12).map((tx) => {
              const meta = historyDirectionMeta(tx.direction);
              const rawGrains = BigInt(tx.amountGrains);
              const absGrains = rawGrains < 0n ? -rawGrains : rawGrains;
              const formattedAmt = formatScruple(absGrains, {
                unit,
                showSymbol: true,
                minDecimals: unit === 'xsl' ? 2 : 0,
              });
              return (
                <div
                  key={`${tx.txid}-${tx.direction}`}
                  className="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2"
                  style={{
                    backgroundColor: 'var(--surface-soft)',
                    borderColor: 'var(--border-default)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <div
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                      style={{ backgroundColor: meta.bg, color: meta.color }}
                    >
                      {tx.direction === 'sent' ? (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      ) : tx.direction === 'mined' ? (
                        <Sparkles className="h-3.5 w-3.5" />
                      ) : tx.direction === 'self' ? (
                        <RefreshCw className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDownLeft className="h-3.5 w-3.5" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="text-xs font-semibold"
                          style={{ color: 'var(--text-strong)' }}
                        >
                          {meta.label}
                        </span>
                        <span
                          className="font-mono text-[10px]"
                          style={{ color: 'var(--text-subtle)' }}
                        >
                          {tx.confirmations === 0 || tx.blockHeight === null
                            ? 'Mempool'
                            : `${tx.confirmations.toLocaleString()} conf`}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center">
                        <InlineCopyText
                          value={tx.txid}
                          display={shortHash(tx.txid, 8, 6)}
                          label="Copy transaction ID"
                          onCopied={() => pushToast('Transaction ID copied', 'success')}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right font-mono text-xs font-semibold whitespace-nowrap">
                    <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                      <span style={{ color: meta.color }}>
                        {meta.sign}
                        {formattedAmt}
                      </span>
                    </HiddenValue>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Receive & HD Address Manager Modal */}
      <Modal
        open={receiveOpen}
        title="Receive Scruple (℈ XSL)"
        onClose={() => {
          setReceiveOpen(false);
          setRevealReceiveInModal(false);
        }}
      >
        {(() => {
          const maskReceiveAddress = metadata.hideBalances && !revealReceiveInModal;
          return (
            <div className="space-y-3">
              <div className="flex flex-col items-center gap-2.5">
                <div
                  className="rounded-xl border p-3"
                  style={{
                    backgroundColor: 'var(--surface-card)',
                    borderColor: 'var(--border-default)',
                  }}
                >
                  {maskReceiveAddress ? (
                    <div
                      className="flex h-[164px] w-[164px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-3 text-center"
                      style={{
                        backgroundColor: 'var(--surface-soft)',
                        borderColor: 'var(--border-default)',
                      }}
                    >
                      <EyeOff className="h-5 w-5" style={{ color: 'var(--accent-strong)' }} />
                      <p className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                        Address hidden
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setRevealReceiveInModal(true)}
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>Reveal</span>
                      </Button>
                    </div>
                  ) : (
                    <QRCodeSVG
                      value={activeReceiveRecord?.address || primaryAddress || 'scruple:'}
                      size={164}
                      bgColor={qrColors.bg}
                      fgColor={qrColors.fg}
                      level="M"
                    />
                  )}
                </div>

                {metadata.hideBalances && revealReceiveInModal ? (
                  <button
                    type="button"
                    onClick={() => setRevealReceiveInModal(false)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium underline-offset-2 hover:underline cursor-pointer"
                    style={{ color: 'var(--text-subtle)' }}
                  >
                    <EyeOff className="h-3 w-3" />
                    <span>Hide address again</span>
                  </button>
                ) : null}

                <div
                  className="flex w-full items-center justify-center rounded-xl border p-2.5 text-center"
                  style={{
                    backgroundColor: 'var(--surface-soft)',
                    borderColor: 'var(--border-default)',
                  }}
                >
                  <HiddenValue
                    hidden={maskReceiveAddress}
                    size="sm"
                    grains={6}
                    label="Hidden address"
                    className="max-w-full"
                  >
                    <code
                      className="block break-all font-mono text-[11px]"
                      style={{ color: 'var(--text-strong)' }}
                    >
                      {activeReceiveRecord?.address || primaryAddress}
                    </code>
                  </HiddenValue>
                </div>

                <div className="flex w-full items-center justify-between gap-2">
                  <CopyButton
                    value={activeReceiveRecord?.address || primaryAddress}
                    label="Copy Bech32m"
                    onCopied={() => pushToast('Address copied to clipboard', 'success')}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={derivingAddress}
                    onClick={() => void handleDeriveNextReceive()}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>New Address</span>
                  </Button>
                </div>
              </div>

              {derivingAddress ? (
                <div className="flex justify-center">
                  <LoadingPill label="Deriving SQIsign L1 key…" />
                </div>
              ) : null}

              <div className="space-y-1.5">
                <p
                  className="text-[11px] font-medium uppercase tracking-wide"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Derived Receive Addresses (Even HD Indices)
                </p>
                <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5">
                  {receiveAddresses.map((rec) => {
                    const selected = rec.index === activeReceiveRecord?.index;
                    return (
                      <button
                        key={rec.index}
                        type="button"
                        onClick={() => setSelectedReceiveIdx(rec.index)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer"
                        style={{
                          backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-soft)',
                          borderColor: selected ? 'var(--accent-border)' : 'var(--border-default)',
                        }}
                      >
                        <span
                          className="shrink-0 font-mono text-[10px] font-semibold"
                          style={{ color: selected ? 'var(--accent-strong)' : 'var(--text-subtle)' }}
                        >
                          #{rec.index}
                        </span>
                        <div className="min-w-0 flex-1">
                          <HiddenValue
                            hidden={maskReceiveAddress}
                            size="sm"
                            grains={4}
                            label="Hidden address"
                            className="block max-w-full"
                          >
                            <code
                              className="block truncate font-mono text-[10px]"
                              style={{ color: 'var(--text-strong)' }}
                            >
                              {rec.address}
                            </code>
                          </HiddenValue>
                        </div>
                        {selected ? (
                          <CheckCircle2
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: 'var(--accent-strong)' }}
                          />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Live Send & Broadcast Modal */}
      <Modal open={sendOpen} title="Send Scruple (℈ XSL)" onClose={closeSendModal}>
        {sendReceipt ? (
          <div className="space-y-3">
            <div
              className="flex items-start gap-2.5 rounded-xl border p-3"
              style={{
                backgroundColor: 'var(--success-soft)',
                borderColor: 'var(--success-text)',
              }}
            >
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0"
                style={{ color: 'var(--success-text)' }}
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Transaction broadcast to Scruple mempool
                </p>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  Signed with SQIsign L1 ({sendReceipt.sizeBytes.toLocaleString()} bytes) · Fee{' '}
                  {formatScruple(sendReceipt.feeGrains, { unit: 'grains', showSymbol: true })}
                </p>
              </div>
            </div>

            <div className="space-y-1">
              <p
                className="text-[11px] font-medium uppercase tracking-wide"
                style={{ color: 'var(--text-secondary)' }}
              >
                Transaction ID
              </p>
              <div
                className="flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <code
                  className="truncate font-mono text-[11px]"
                  style={{ color: 'var(--text-strong)' }}
                >
                  {sendReceipt.txid}
                </code>
                <CopyButton
                  value={sendReceipt.txid}
                  label="Copy txid"
                  compact
                  onCopied={() => pushToast('Transaction ID copied', 'success')}
                />
              </div>
            </div>

            <Button fullWidth variant="primary" size="md" onClick={closeSendModal}>
              Done
            </Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => void handleSendSubmit(e)}>
            {node.readOnly ? (
              <div
                className="space-y-2 rounded-xl border p-3"
                style={{
                  backgroundColor: 'var(--warning-soft)',
                  borderColor: 'var(--warning-text)',
                }}
              >
                <div className="flex items-start gap-2">
                  <Eye
                    className="mt-0.5 h-4 w-4 shrink-0"
                    style={{ color: 'var(--warning-text)' }}
                  />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                      Sending requires a Scruple full node
                    </p>
                    <p
                      className="text-[11px] leading-relaxed text-pretty"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      The Explorer bootstrap only views balances and history and cannot broadcast
                      transactions. Download and run the Scruple full node, then connect it in
                      Settings to send XSL.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href="https://github.com/scruple-money/scruple"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-medium transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: 'var(--accent)',
                      borderColor: 'var(--accent)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    <span>Download Node</span>
                    <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                  {onOpenSettings ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        closeSendModal();
                        onOpenSettings();
                      }}
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Node Settings</span>
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div
              className="flex items-center justify-between rounded-xl border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <span style={{ color: 'var(--text-subtle)' }}>Available Spendable</span>
              <span className="font-mono font-semibold" style={{ color: 'var(--telemetry-fg)' }}>
                <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                  <span>
                    {formatScruple(balanceGrains, {
                      unit,
                      showSymbol: true,
                      minDecimals: unit === 'xsl' ? 2 : 0,
                    })}
                  </span>
                </HiddenValue>
              </span>
            </div>

            <Field
              label="Recipient Address"
              htmlFor="mill-send-recipient"
              hint={`Bech32m (${metadata.network === 'mainnet' ? 'xsl1' : metadata.network === 'testnet' ? 'txsl1' : 'dxsl1'}) validated via scruple-wasm`}
            >
              <Input
                id="mill-send-recipient"
                value={sendRecipient}
                onChange={(e) => {
                  setSendRecipient(e.target.value);
                  setSendError(null);
                }}
                placeholder={
                  metadata.network === 'mainnet'
                    ? 'xsl1p...'
                    : metadata.network === 'testnet'
                      ? 'txsl1p...'
                      : 'dxsl1p...'
                }
                className="font-mono"
                disabled={sendingTx}
                hasError={Boolean(addressCheck && !addressCheck.valid)}
              />
            </Field>

            {validatingAddr ? (
              <LoadingPill label="Validating Bech32m checksum…" />
            ) : addressCheck ? (
              addressCheck.valid ? (
                <div
                  className="flex items-center gap-1.5 text-xs font-medium"
                  style={{ color: 'var(--success-text)' }}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Valid {addressCheck.network}{' '}
                    {addressCheck.kind === 'multisig' ? 'multisig' : 'single-sig'} address
                  </span>
                </div>
              ) : (
                <ErrorText>{addressCheck.error ?? 'Invalid Scruple address'}</ErrorText>
              )
            ) : null}

            <Field
              label={`Exact Amount (${unit === 'xsl' ? '℈ XSL' : 'grains'})`}
              htmlFor="mill-send-preview"
              hint="1 ℈ = 100,000,000 grains · dust floor 5,000 grains"
            >
              <Input
                id="mill-send-preview"
                value={sendAmount}
                onChange={(e) => {
                  setSendAmount(e.target.value);
                  setSendError(null);
                }}
                placeholder={unit === 'xsl' ? '1.25000000' : '125000000'}
                className="font-mono"
                disabled={sendingTx}
                hasError={Boolean(parsedSendPreview.error)}
              />
            </Field>

            {parsedSendPreview.error ? <ErrorText>{parsedSendPreview.error}</ErrorText> : null}

            {parsedSendPreview.grains !== null && !parsedSendPreview.error ? (
              <div
                className="rounded-xl border p-2.5 space-y-1 text-xs font-mono"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-subtle)' }}>XSL</span>
                  <span style={{ color: 'var(--telemetry-fg)' }}>
                    {formatScruple(parsedSendPreview.grains, { unit: 'xsl' })}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--text-subtle)' }}>Grains</span>
                  <span style={{ color: 'var(--text-strong)' }}>
                    {formatScruple(parsedSendPreview.grains, { unit: 'grains' })}
                  </span>
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <span
                className="block text-[11px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Fee Rate
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { rate: 1, label: 'Min · 1 g/B' },
                  { rate: 2, label: 'Normal · 2 g/B' },
                  { rate: 5, label: 'Priority · 5 g/B' },
                ].map((opt) => {
                  const active = sendFeeRate === opt.rate;
                  return (
                    <button
                      key={opt.rate}
                      type="button"
                      disabled={sendingTx}
                      onClick={() => setSendFeeRate(opt.rate)}
                      className="rounded-lg border px-2 py-1.5 font-mono text-[10px] font-semibold transition-colors cursor-pointer"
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

            {node.state !== 'connected' ? (
              <ErrorText>
                Node is not connected. Configure your Scruple node &amp; cookie in Settings to
                broadcast transactions.
              </ErrorText>
            ) : null}

            {sendError ? <ErrorText>{sendError}</ErrorText> : null}

            {sendingTx ? (
              <div className="flex justify-center">
                <LoadingPill label="Signing SQIsign L1 transaction & broadcasting…" />
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={sendingTx}
                onClick={() => {
                  void openScannerTab();
                }}
              >
                <ScanLine className="h-3.5 w-3.5" />
                <span>Scan QR</span>
              </Button>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={sendingTx}
                  onClick={closeSendModal}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={sendingTx}
                  disabled={!canBroadcast}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Sign &amp; Send</span>
                </Button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Add / Import Wallet Modal */}
      <Modal
        open={addWalletOpen}
        title={addedWords ? 'Back Up New Wallet' : 'Add Scruple Wallet'}
        onClose={closeAddWalletModal}
      >
        {addedWords ? (
          <div className="space-y-3">
            <p
              className="text-xs leading-relaxed text-pretty"
              style={{ color: 'var(--text-secondary)' }}
            >
              Write down this 24-word BIP-39 phrase offline. It derives all SQIsign keys for your
              new wallet.
            </p>
            <RecoveryWords
              words={addedWords}
              defaultRevealed
              onCopied={() => pushToast('Recovery words copied', 'warning')}
            />
            <div className="space-y-2">
              <Button
                fullWidth
                variant="primary"
                size="md"
                onClick={() => {
                  const words = [...addedWords];
                  closeAddWalletModal();
                  void handleOpenBackupModal(words);
                }}
              >
                <span>Verify 3 Words</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
              <Button fullWidth variant="ghost" size="sm" onClick={closeAddWalletModal}>
                I&apos;ll back up later
              </Button>
            </div>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => void handleAddWalletSubmit(e)}>
            <div
              className="grid grid-cols-2 gap-1 rounded-xl border p-1"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              {(['create', 'import'] as const).map((tab) => {
                const active = addMode === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setAddMode(tab);
                      setAddError(null);
                    }}
                    className="h-8 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                      color: active ? 'var(--text-strong)' : 'var(--text-secondary)',
                    }}
                  >
                    {tab === 'create' ? 'Generate New' : 'Import 24 Words'}
                  </button>
                );
              })}
            </div>

            <Field label="Wallet Label" htmlFor="mill-add-wallet-name">
              <Input
                id="mill-add-wallet-name"
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                placeholder={`Wallet ${wallets.length + 1}`}
                maxLength={40}
                disabled={addBusy}
              />
            </Field>

            {addMode === 'import' ? (
              <Field
                label="24-Word Recovery Phrase"
                htmlFor="mill-add-wallet-phrase"
                hint="Separate words with spaces."
              >
                <Textarea
                  id="mill-add-wallet-phrase"
                  rows={3}
                  value={addPhrase}
                  onChange={(e) => setAddPhrase(e.target.value)}
                  placeholder="abandon ability able..."
                  disabled={addBusy}
                  className="font-mono"
                />
              </Field>
            ) : null}

            {addError ? <ErrorText>{addError}</ErrorText> : null}

            {addBusy ? (
              <div className="flex justify-center">
                <LoadingPill label="Deriving SQIsign L1 address…" />
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-1">
              <Button variant="secondary" size="sm" onClick={closeAddWalletModal} disabled={addBusy}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={addBusy}>
                <span>{addMode === 'create' ? 'Create Wallet' : 'Import Wallet'}</span>
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Dashboard Seed Backup & 3-Word Verification Modal */}
      <Modal
        open={backupOpen}
        title={
          backupStep === 'verify'
            ? 'Verify Recovery Phrase'
            : `Back Up ${activeWallet?.name ?? 'Wallet'}`
        }
        onClose={closeBackupModal}
      >
        {backupStep === 'verify' ? (
          <form className="space-y-3" onSubmit={(e) => void handleVerifyBackupSubmit(e)}>
            <p
              className="text-xs leading-relaxed text-pretty"
              style={{ color: 'var(--text-secondary)' }}
            >
              Enter these three words from your 24-word recovery phrase to confirm your offline
              backup.
            </p>
            <div className="space-y-2.5">
              {backupVerifyIndices.map((idx) => (
                <Field
                  key={idx}
                  label={`Word #${idx + 1}`}
                  htmlFor={`mill-dash-verify-word-${idx}`}
                >
                  <Input
                    id={`mill-dash-verify-word-${idx}`}
                    value={backupVerifyInputs[idx] ?? ''}
                    onChange={(e) => {
                      setBackupVerifyInputs((prev) => ({ ...prev, [idx]: e.target.value }));
                      setBackupError(null);
                    }}
                    placeholder={`Enter word #${idx + 1}`}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={backupBusy}
                    className="font-mono"
                  />
                </Field>
              ))}
            </div>

            {backupError ? <ErrorText>{backupError}</ErrorText> : null}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={backupBusy}
                onClick={() => {
                  setBackupStep('display');
                  setBackupError(null);
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>View Words</span>
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={backupBusy}
                disabled={
                  !backupVerifyIndices.every(
                    (idx) => (backupVerifyInputs[idx] ?? '').trim().length > 0,
                  )
                }
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Confirm Backup</span>
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3">
            <p
              className="text-xs leading-relaxed text-pretty"
              style={{ color: 'var(--text-secondary)' }}
            >
              Write down all 24 words in order and store them offline. Anyone with this phrase can
              spend funds from this wallet.
            </p>

            <RecoveryWords
              words={backupWords}
              defaultRevealed
              onCopied={() => pushToast('Recovery words copied', 'warning')}
            />

            <label
              className="flex items-start gap-2.5 rounded-xl border p-2.5 text-xs leading-relaxed text-pretty cursor-pointer"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-secondary)',
              }}
            >
              <input
                type="checkbox"
                checked={backupAck}
                onChange={(e) => setBackupAck(e.target.checked)}
                className="mt-0.5 accent-[var(--accent)]"
              />
              <span>I have recorded my 24-word recovery phrase offline.</span>
            </label>

            <Button
              fullWidth
              variant="primary"
              size="md"
              disabled={!backupAck}
              onClick={() => {
                setBackupStep('verify');
                setBackupError(null);
              }}
            >
              <span>Verify 3 Words</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

