import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  Send,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import type {
  AddressValidationResult,
  EngineStatusSnapshot,
  SendTxResult,
  WalletHistoryRecord,
} from '../../engine/protocol';
import { WALLET_NAME_MAX_LENGTH } from '../../engine/protocol';
import {
  formatCompactScruple,
  formatScruple,
  GRAINS_PER_XSL,
  parseScrupleToGrains,
  XSL_GLYPH,
  XSL_TICKER,
  type DisplayUnit,
} from '../../lib/amount';
import {
  RECEIVE_GAP_LIMIT,
  receiveAddressStatus,
  type ReceiveAddressStatus,
} from '../../lib/receive-addresses';
import { buildHistoryCsv, historyCsvFilename } from '../../lib/history-csv';
import {
  openScannerTab,
  storageSessionGet,
  storageSessionRemove,
} from '../../lib/ext';
import { BlankSheetPrompt } from '../components/BlankSheetPrompt';
import { HiddenValue } from '../components/HiddenValue';
import { WalletSwitcher } from '../components/WalletSwitcher';
import {
  NewPhraseSource,
  useDicePhraseWaiting,
  type PhraseSource,
} from '../components/NewPhraseSource';
import { QrDisplay } from '../components/QrDisplay';
import { RecoveryWords } from '../components/RecoveryWords';
import { SeedPhraseQrImport } from '../components/SeedPhraseQrImport';
import { useToast } from '../components/Toast';
import {
  Button,
  CopyButton,
  ErrorText,
  Field,
  IconButton,
  InlineCopyText,
  Input,
  LoadingPill,
  Modal,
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

function splitDecimal(formatted: string): { whole: string; frac: string | null } {
  const dotIdx = formatted.indexOf('.');
  if (dotIdx === -1) return { whole: formatted, frac: null };
  return {
    whole: formatted.slice(0, dotIdx),
    frac: formatted.slice(dotIdx),
  };
}

/** In the mempool: seen by the node but not yet in a block. */
function isPendingTx(tx: { blockHeight: number | null; confirmations: number }): boolean {
  return tx.blockHeight === null || tx.confirmations === 0;
}

function historyDirectionMeta(direction: WalletHistoryRecord['direction']) {
  switch (direction) {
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

const EXPLORER_BASE_URL = 'https://explorer.scruple.money';

function explorerTxUrl(txid: string): string {
  return `${EXPLORER_BASE_URL}/tx/${encodeURIComponent(txid.toLowerCase())}`;
}

function explorerAddressUrl(address: string): string {
  return `${EXPLORER_BASE_URL}/address/${encodeURIComponent(address.toLowerCase())}`;
}

const ADDRESS_STATUS_META: Record<
  ReceiveAddressStatus,
  { label: string; title: string; bg: string; color: string }
> = {
  used: {
    label: 'Used',
    title: 'This address has been used. Don’t share it again.',
    bg: 'var(--surface-soft)',
    color: 'var(--text-subtle)',
  },
  shared: {
    label: 'Shared',
    title: 'Copied or replaced before, or created before Mill tracked sharing. Not paid yet.',
    bg: 'var(--warning-soft)',
    color: 'var(--warning-text)',
  },
  unused: {
    label: 'Unused',
    title: 'Mill hasn’t shared this address or seen a payment to it.',
    bg: 'var(--success-soft)',
    color: 'var(--success-text)',
  },
};

function AddressStatusChip({ status }: { status: ReceiveAddressStatus }) {
  const meta = ADDRESS_STATUS_META[status];
  return (
    <span
      className="shrink-0 rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[10px] leading-none font-medium whitespace-nowrap"
      style={{ backgroundColor: meta.bg, color: meta.color }}
      title={meta.title}
    >
      {meta.label}
    </span>
  );
}

function TxExplorerActions({
  txid,
  onCopiedLink,
  size = 'xs',
}: {
  txid: string;
  onCopiedLink: () => void;
  size?: 'xs' | 'sm';
}) {
  const [copied, setCopied] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const timerRef = useRef<number | null>(null);
  const url = explorerTxUrl(txid);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setHasInteracted(true);
      setCopied(true);
      onCopiedLink();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1600);
    } catch {
      // Clipboard API may be blocked in insecure contexts.
    }
  }

  const btnSize =
    size === 'sm'
      ? 'h-7 w-7 rounded-[var(--radius-control)]'
      : 'h-5 w-5 rounded-[var(--radius-chip)]';
  const iconSize = size === 'sm' ? 'h-3.5 w-3.5' : 'h-3 w-3';
  const variantClass =
    size === 'sm' ? 'mill-icon-btn border' : 'mill-icon-btn mill-icon-btn-quiet border';

  return (
    <span className="inline-flex shrink-0 items-center gap-0.5">
      <button
        type="button"
        onClick={() => void handleCopyLink()}
        aria-label={copied ? 'Explorer link copied' : 'Copy Scruple Explorer link'}
        title={copied ? 'Explorer link copied' : 'Copy Scruple Explorer link'}
        data-active={copied ? 'true' : undefined}
        className={`${variantClass} inline-flex ${btnSize} shrink-0 items-center justify-center cursor-pointer`}
      >
        <span
          key={copied ? 'check' : 'link'}
          className={hasInteracted ? 'inline-flex shrink-0 mill-pop' : 'inline-flex shrink-0'}
        >
          {copied ? <Check className={iconSize} /> : <Link2 className={iconSize} />}
        </span>
      </button>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="View on Scruple Explorer"
        title="View on Scruple Explorer"
        className={`${variantClass} inline-flex ${btnSize} shrink-0 items-center justify-center`}
      >
        <ExternalLink className={iconSize} />
      </a>
    </span>
  );
}

export function WalletTab({
  status,
  onToggleUnit,
  onStatusChange,
  onOpenSettings,
}: WalletTabProps) {
  const { pushToast } = useToast();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const heroRef = useRef<HTMLElement | null>(null);
  const heroCollapsedRef = useRef(false);
  const [heroCollapsed, setHeroCollapsed] = useState(false);
  const [addressesOpen, setAddressesOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [revealReceiveInModal, setRevealReceiveInModal] = useState(false);
  // Which address the Receive modal shows. Null while a fresh one is being fetched.
  const [receiveTarget, setReceiveTarget] = useState<{
    walletId: string;
    index: number;
    gapLimitReached: boolean;
  } | null>(null);
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [replacedUsedIdx, setReplacedUsedIdx] = useState<number | null>(null);
  const receiveRequestRef = useRef(0);
  const [manualSyncing, setManualSyncing] = useState(false);

  useEffect(() => {
    const rootEl = rootRef.current;
    const scrollEl = rootEl?.closest('main');
    if (!scrollEl) return;

    // Because the compact bar is rendered inside a zero-height sticky overlay
    // and the expanded hero card never changes layout height, scrollHeight is
    // invariant and scroll anchoring can never push scrollTop back across a
    // threshold when scrolling up.
    const handleScroll = () => {
      const st = scrollEl.scrollTop;
      const heroHeight = heroRef.current?.offsetHeight ?? 196;
      const showThreshold = Math.max(88, heroHeight - 72);
      const hideThreshold = Math.max(44, showThreshold - 36);

      if (!heroCollapsedRef.current) {
        if (st >= showThreshold) {
          heroCollapsedRef.current = true;
          setHeroCollapsed(true);
        }
      } else if (st <= hideThreshold) {
        heroCollapsedRef.current = false;
        setHeroCollapsed(false);
      }
    };

    handleScroll();
    scrollEl.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      scrollEl.removeEventListener('scroll', handleScroll);
    };
  }, []);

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
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [addMode, setAddMode] = useState<'create' | 'import'>('create');
  const [addPhraseSource, setAddPhraseSource] = useState<PhraseSource>('device');
  const [addDiceWords, setAddDiceWords] = useState<string[] | null>(null);
  const [addName, setAddName] = useState('');
  const [addPhrase, setAddPhrase] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [addedWords, setAddedWords] = useState<string[] | null>(null);

  // Words sent from the dice tab while the Add Wallet dialog wasn't open on Create
  // (e.g. the panel was closed and reopened): open it there with dice selected, where
  // they're picked up. Never interrupts an import in progress.
  useDicePhraseWaiting(() => {
    if (addBusy || addedWords) return;
    if (addWalletOpen && (addMode !== 'create' || addPhraseSource === 'dice')) return;
    setAddWalletOpen(true);
    setAddMode('create');
    setAddPhraseSource('dice');
    setAddError(null);
    pushToast('Your dice phrase is ready', 'success');
  });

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
  const isSyncing = manualSyncing || Boolean(activeWalletSync?.syncing);
  const history = activeWalletSync?.history ?? [];
  const [exportingCsv, setExportingCsv] = useState(false);

  const handleExportCsv = useCallback(async () => {
    if (!activeWallet || exportingCsv) return;
    setExportingCsv(true);
    try {
      const exp = await walletClient.exportHistory(activeWallet.id);
      const csv = buildHistoryCsv(exp);
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = historyCsvFilename(exp.walletName, exp.exportedAt);
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      const count = `${exp.entries.length} ${exp.entries.length === 1 ? 'transaction' : 'transactions'}`;
      pushToast(
        exp.truncated ? `Exported the newest ${count} (export limit reached)` : `Exported ${count}`,
        'success',
      );
    } catch (err) {
      pushToast(
        `Export failed: ${err instanceof Error ? err.message : String(err)}`,
        'danger',
      );
    } finally {
      setExportingCsv(false);
    }
  }, [activeWallet, exportingCsv, pushToast]);

  const network = metadata.network;
  const receiveAddresses = useMemo(
    () =>
      (activeWallet?.addresses ?? [])
        .filter((a) => a.kind === 'receive')
        .map((record) => ({ record, status: receiveAddressStatus(record, network) }))
        .sort((a, b) => b.record.index - a.record.index),
    [activeWallet, network],
  );
  const usedAddressCount = receiveAddresses.filter((a) => a.status === 'used').length;
  const activeWalletId = activeWallet?.id;
  const shownReceive =
    receiveTarget && receiveTarget.walletId === activeWalletId
      ? (receiveAddresses.find((a) => a.record.index === receiveTarget.index) ?? null)
      : null;

  const loadFreshAddress = useCallback(
    async (skipIndex?: number) => {
      if (!activeWalletId) return;
      const requestId = ++receiveRequestRef.current;
      setReceiveTarget(null);
      setReceiveError(null);
      setReplacedUsedIdx(null);
      try {
        const res = await walletClient.getReceiveAddress({ walletId: activeWalletId, skipIndex });
        if (requestId !== receiveRequestRef.current) return;
        onStatusChange(res.status);
        setReceiveTarget({
          walletId: activeWalletId,
          index: res.address.index,
          gapLimitReached: res.gapLimitReached,
        });
      } catch (err) {
        if (requestId !== receiveRequestRef.current) return;
        setReceiveError(err instanceof Error ? err.message : 'Could not get an address');
      }
    },
    [activeWalletId, onStatusChange],
  );

  function openReceive() {
    setRevealReceiveInModal(false);
    setReceiveOpen(true);
    void loadFreshAddress();
    if (activeWalletId) {
      // Catch any payment that arrived since the last poll.
      void walletClient.syncWallet({ walletId: activeWalletId, background: true }).catch(() => {
        // Errors surface through the STATE_CHANGED snapshot.
      });
    }
  }

  function openSharedAddress(index: number) {
    if (!activeWalletId) return;
    receiveRequestRef.current += 1;
    setRevealReceiveInModal(false);
    setReceiveError(null);
    setReplacedUsedIdx(null);
    setReceiveTarget({ walletId: activeWalletId, index, gapLimitReached: false });
    setReceiveOpen(true);
  }

  function markShownAddressShared() {
    if (!shownReceive || !activeWalletId) return;
    void walletClient
      .markAddressShared({ walletId: activeWalletId, index: shownReceive.record.index })
      .then(onStatusChange)
      .catch((err: unknown) => {
        pushToast(
          `Couldn't mark the address as shared: ${err instanceof Error ? err.message : String(err)}`,
          'danger',
        );
      });
  }

  // Replace the address on screen as soon as a payment to it shows up.
  const shownUsedIdx =
    receiveOpen && shownReceive?.status === 'used' ? shownReceive.record.index : null;
  useEffect(() => {
    if (shownUsedIdx === null) return;
    void loadFreshAddress().then(() => setReplacedUsedIdx(shownUsedIdx));
  }, [shownUsedIdx, loadFreshAddress]);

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

  const primaryParts = useMemo(() => splitDecimal(formattedPrimary), [formattedPrimary]);
  const compactPrimary = useMemo(
    () => formatCompactScruple(balanceGrains, unit),
    [balanceGrains, unit],
  );
  const fullBalanceLabel = formatScruple(balanceGrains, {
    unit,
    showSymbol: true,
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

  // Incoming coins seen in the mempool but not yet in a block (not part of the balance yet).
  const pendingIncomingGrains = history.reduce((sum, tx) => {
    if (!isPendingTx(tx) || tx.direction !== 'received') return sum;
    const amt = BigInt(tx.amountGrains);
    return sum + (amt < 0n ? -amt : amt);
  }, 0n);
  const formattedPendingIncoming = formatScruple(pendingIncomingGrains, {
    unit,
    showSymbol: true,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });

  // Change from our own sends still in the mempool (not spendable until confirmed).
  const pendingChangeGrains = BigInt(activeWalletSync?.pendingChangeGrains ?? '0');
  const formattedPendingChange = formatScruple(pendingChangeGrains, {
    unit,
    showSymbol: true,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });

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

  async function handleRenameWallet(e: FormEvent) {
    e.preventDefault();
    if (!activeWallet) return;
    const nextName = renameValue.trim();
    if (!nextName) return;
    if (nextName === activeWallet.name) {
      setRenameOpen(false);
      return;
    }
    setRenameBusy(true);
    try {
      const next = await walletClient.renameWallet(activeWallet.id, nextName);
      onStatusChange(next);
      setRenameOpen(false);
      pushToast(`Renamed to "${nextName}"`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Rename failed', 'danger');
    } finally {
      setRenameBusy(false);
    }
  }

  function closeSendModal() {
    setSendOpen(false);
    setSendError(null);
    setSendReceipt(null);
  }

  function handleSwitchSendUnit(targetUnit: DisplayUnit) {
    if (targetUnit === unit) return;
    const trimmed = sendAmount.trim();
    if (trimmed) {
      try {
        const grains = parseScrupleToGrains(trimmed, unit);
        if (grains >= 0n) {
          if (targetUnit === 'grains') {
            setSendAmount(grains.toString());
          } else {
            const whole = grains / GRAINS_PER_XSL;
            const rem = grains % GRAINS_PER_XSL;
            const frac = rem.toString().padStart(8, '0').replace(/0+$/, '');
            setSendAmount(frac.length > 0 ? `${whole}.${frac}` : whole.toString());
          }
        }
      } catch {
        // Keep partially entered text if it is not yet a valid number.
      }
    }
    setSendError(null);
    onToggleUnit(targetUnit);
  }

  async function handleSendSubmit(event: FormEvent) {
    event.preventDefault();
    if (!activeWallet) return;
    setSendError(null);

    // Validate the exact text being sent at submit time. The live check is debounced,
    // so its last result can describe an address the user has since edited.
    const recipient = sendRecipient.trim();
    let submitCheck: AddressValidationResult;
    try {
      submitCheck = recipient
        ? await walletClient.validateAddress(recipient, metadata.network)
        : { valid: false, error: 'Enter a valid Scruple Bech32m recipient address.' };
    } catch (err) {
      submitCheck = {
        valid: false,
        error: err instanceof Error ? err.message : 'Address validation failed',
      };
    }
    if (!submitCheck.valid) {
      setAddressCheck(submitCheck);
      setSendError(submitCheck.error ?? 'Enter a valid Scruple Bech32m recipient address.');
      return;
    }
    if (parsedSendPreview.grains === null || parsedSendPreview.error) {
      setSendError(parsedSendPreview.error ?? 'Enter a valid amount.');
      return;
    }
    if (node.state !== 'connected') {
      setSendError(
        node.mode === 'electrum'
          ? 'Unable to reach Electrum server. Check your connection or switch nodes in Settings before sending.'
          : 'Connect and authenticate your Scruple node in Settings before sending.',
      );
      return;
    }

    setSendingTx(true);
    try {
      const res = await walletClient.sendTransaction({
        walletId: activeWallet.id,
        toAddress: submitCheck.canonical ?? recipient,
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
    } else if (addPhraseSource === 'dice') {
      if (!addDiceWords) {
        setAddError('Finish recording your rolls or flips first.');
        return;
      }
      recoveryWords = addDiceWords;
    }

    setAddBusy(true);
    try {
      const res = await walletClient.addWallet({
        walletName: addName.trim() || `Wallet ${wallets.length + 1}`,
        recoveryWords,
        // Dice words are a brand-new phrase: it still has to be written down and verified.
        needsBackup: addMode === 'create' && addPhraseSource === 'dice',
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
    setAddPhraseSource('device');
    setAddDiceWords(null);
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
    !validatingAddr &&
    parsedSendPreview.grains !== null &&
    !parsedSendPreview.error &&
    node.state === 'connected' &&
    !sendingTx;

  return (
    <div ref={rootRef} className="space-y-5">
      {/* Zero-height sticky compact mini bar overlay (never mutates scrollHeight) */}
      <div
        className="mill-hero-dock"
        data-collapsed={heroCollapsed ? 'true' : 'false'}
        aria-hidden={!heroCollapsed || undefined}
      >
        <div className="mill-hero-dock-inner">
          <section className="mill-hero mill-hero-compact px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                tabIndex={heroCollapsed ? 0 : -1}
                onClick={() => {
                  if (window.getSelection()?.toString().trim()) return;
                  onToggleUnit(nextUnit);
                }}
                aria-label={`Switch display unit to ${nextUnit === 'xsl' ? 'XSL' : 'grains'}`}
                title={
                  compactPrimary.abbreviated && !metadata.hideBalances
                    ? `${fullBalanceLabel} · Tap to switch between ${XSL_GLYPH} ${XSL_TICKER} and grains`
                    : `Tap to switch between ${XSL_GLYPH} ${XSL_TICKER} and grains`
                }
                className="mill-tactile group block min-w-0 flex-1 py-0 text-left cursor-pointer rounded-[var(--radius-control)] focus-visible:outline-offset-4"
              >
                <span
                  className="block truncate pb-0.5 text-[10px] font-medium leading-tight"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  {activeWallet?.name ?? 'Wallet'}
                </span>

                <div className="overflow-x-auto overflow-y-hidden">
                  <HiddenValue hidden={metadata.hideBalances} size="sm" grains={4}>
                    <span className="mill-telemetry inline-flex items-baseline gap-1.5 whitespace-nowrap select-text">
                      <span className="mill-balance-amount font-semibold tracking-tight">
                        <span>
                          {unit === 'xsl' ? `${XSL_GLYPH} ` : ''}
                          {compactPrimary.whole}
                        </span>
                        {compactPrimary.frac ? (
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {compactPrimary.frac}
                          </span>
                        ) : null}
                        {compactPrimary.suffix ? <span>{compactPrimary.suffix}</span> : null}
                      </span>
                      <span
                        className="mill-balance-unit font-medium"
                        style={{ color: 'var(--text-subtle)' }}
                      >
                        {unit === 'xsl' ? XSL_TICKER : 'grains'}
                      </span>
                    </span>
                  </HiddenValue>
                </div>
              </button>

              {/* Compact Receive · Scan · Send · Sync buttons */}
              <div className="mill-compact-actions shrink-0">
                <button
                  type="button"
                  tabIndex={heroCollapsed ? 0 : -1}
                  aria-label="Receive"
                  title="Receive"
                  onClick={openReceive}
                  className="mill-btn-primary mill-tactile inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border cursor-pointer"
                >
                  <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" />
                </button>
                <button
                  type="button"
                  tabIndex={heroCollapsed ? 0 : -1}
                  aria-label="Scan QR code"
                  title="Scan QR code"
                  onClick={() => {
                    void openScannerTab();
                  }}
                  className="mill-btn-secondary mill-tactile inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border cursor-pointer"
                >
                  <ScanLine className="h-3.5 w-3.5 shrink-0" />
                </button>
                <button
                  type="button"
                  tabIndex={heroCollapsed ? 0 : -1}
                  aria-label="Send"
                  title="Send"
                  onClick={() => {
                    setSendReceipt(null);
                    setSendError(null);
                    setSendOpen(true);
                  }}
                  className="mill-btn-secondary mill-tactile inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border cursor-pointer"
                >
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                </button>
                <IconButton
                  quiet
                  label="Sync wallet"
                  disabled={isSyncing}
                  tabIndex={heroCollapsed ? 0 : -1}
                  onClick={() => void handleSyncWallet(false)}
                  className="h-7 w-7 shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                </IconButton>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* Fixed-height In-Flow Expanded Wallet Balance Card */}
      <div
        className="mill-hero-expanded"
        data-faded={heroCollapsed ? 'true' : 'false'}
        aria-hidden={heroCollapsed || undefined}
      >
        <section ref={heroRef} className="mill-hero p-4">
          {/* Top Row: Wallet selector + quiet sync */}
          <div className="flex items-center justify-between gap-2 pb-4">
            <WalletSwitcher
              wallets={wallets}
              activeId={activeWallet?.id ?? null}
              hideBalances={metadata.hideBalances}
              formatBalance={(grains) =>
                formatScruple(grains, {
                  unit,
                  showSymbol: true,
                  minDecimals: unit === 'xsl' ? 2 : 0,
                })
              }
              onSelect={(id) => void handleSelectWallet(id)}
              onRename={() => {
                if (!activeWallet) return;
                setRenameValue(activeWallet.name);
                setRenameOpen(true);
              }}
              onAdd={() => {
                setAddName(`Wallet ${wallets.length + 1}`);
                setAddWalletOpen(true);
              }}
              tabIndex={heroCollapsed ? -1 : 0}
            />

            <IconButton
              quiet
              label="Sync wallet"
              disabled={isSyncing}
              tabIndex={heroCollapsed ? -1 : 0}
              onClick={() => void handleSyncWallet(false)}
              className="shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            </IconButton>
          </div>

          {/* Tappable Full Balance Display (XSL ↔ grains) */}
          <button
            type="button"
            tabIndex={heroCollapsed ? -1 : 0}
            onClick={() => {
              if (window.getSelection()?.toString().trim()) return;
              onToggleUnit(nextUnit);
            }}
            aria-label={`Switch display unit to ${nextUnit === 'xsl' ? 'XSL' : 'grains'}`}
            title={`Tap to switch between ${XSL_GLYPH} ${XSL_TICKER} and grains`}
            className="mill-tactile group block w-full min-w-0 py-1 text-left cursor-pointer rounded-[var(--radius-control)] focus-visible:outline-offset-4"
          >
            {/* Scrolls sideways only for very long balances. overflow-x alone would make
                it scroll vertically too (the fallback ℈ glyph is a hair taller than the
                line), so the wheel could nudge the number; the padding keeps the glyph
                from being clipped. */}
            <div className="-my-1 overflow-x-auto overflow-y-hidden py-1">
              <HiddenValue hidden={metadata.hideBalances} size="lg" grains={5}>
                <span className="mill-telemetry inline-flex items-baseline gap-1.5 whitespace-nowrap select-text">
                  <span className="mill-balance-amount font-semibold tracking-tight">
                    {unit === 'xsl' ? (
                      <>
                        <span>
                          {XSL_GLYPH} {primaryParts.whole}
                        </span>
                        {primaryParts.frac ? (
                          <span style={{ color: 'var(--text-secondary)' }}>
                            {primaryParts.frac}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span>{formattedPrimary}</span>
                    )}
                  </span>
                  <span
                    className="mill-balance-unit font-medium"
                    style={{ color: 'var(--text-subtle)' }}
                  >
                    {unit === 'xsl' ? XSL_TICKER : 'grains'}
                  </span>
                </span>
              </HiddenValue>
            </div>

            {/* Secondary grains & immature balance */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
              <span
                className="inline-flex items-center gap-1 font-mono transition-colors group-hover:underline"
                style={{ color: 'var(--text-subtle)' }}
              >
                <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                  <span className="select-text">{formattedSecondary}</span>
                </HiddenValue>
                <ArrowLeftRight className="h-2.5 w-2.5 opacity-60 transition-opacity group-hover:opacity-100" />
              </span>
              {hasImmature ? (
                <span
                  className="font-mono text-[10px]"
                  style={{ color: 'var(--warning-text)' }}
                >
                  +{' '}
                  <HiddenValue hidden={metadata.hideBalances} size="sm" grains={2}>
                    <span className="select-text">{formattedImmature}</span>
                  </HiddenValue>{' '}
                  locked
                </span>
              ) : null}
              {pendingIncomingGrains > 0n ? (
                <span
                  className="mill-pending-text font-mono text-[10px]"
                  style={{ color: 'var(--warning-text)' }}
                >
                  +{' '}
                  <HiddenValue hidden={metadata.hideBalances} size="sm" grains={2}>
                    <span className="select-text">{formattedPendingIncoming}</span>
                  </HiddenValue>{' '}
                  incoming
                </span>
              ) : null}
              {pendingChangeGrains > 0n ? (
                <span
                  className="mill-pending-text font-mono text-[10px]"
                  style={{ color: 'var(--warning-text)' }}
                >
                  +{' '}
                  <HiddenValue hidden={metadata.hideBalances} size="sm" grains={2}>
                    <span className="select-text">{formattedPendingChange}</span>
                  </HiddenValue>{' '}
                  change pending
                </span>
              ) : null}
            </div>
          </button>

          {/* Receive · Scan · Send Action Bar */}
          <div className="grid grid-cols-[1fr_auto_1fr] gap-2 pt-4">
            <Button
              variant="primary"
              size="lg"
              tabIndex={heroCollapsed ? -1 : 0}
              onClick={openReceive}
            >
              <ArrowDownLeft className="h-4 w-4 shrink-0" />
              <span>Receive</span>
            </Button>
            <Button
              variant="secondary"
              size="lg"
              tabIndex={heroCollapsed ? -1 : 0}
              className="w-10 !px-0"
              aria-label="Scan QR code"
              title="Scan QR code"
              onClick={() => {
                void openScannerTab();
              }}
            >
              <ScanLine className="h-[17px] w-[17px] shrink-0" />
            </Button>
            <Button
              variant="secondary"
              size="lg"
              tabIndex={heroCollapsed ? -1 : 0}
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
        </section>
      </div>

      {/* Slim Single-Line Clickable Notices */}
      {(needsSeedBackup ||
        node.errorCode === 'UNAUTHORIZED' ||
        node.errorCode === 'NETWORK_MISMATCH' ||
        (node.state === 'error' && node.errorCode === 'OFFLINE')) && (
        <div className="space-y-3">
          {needsSeedBackup && activeWallet ? (
            <button
              type="button"
              disabled={backupBusy}
              onClick={() => void handleOpenBackupModal()}
              className="mill-notice mill-attention flex w-full items-center justify-between gap-2 px-3 py-2 text-left cursor-pointer disabled:opacity-50"
            >
              <span className="flex min-w-0 items-center gap-2">
                <ShieldAlert
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--warning-text)' }}
                />
                <span
                  className="truncate text-xs font-medium"
                  style={{ color: 'var(--text-strong)' }}
                >
                  Back up your recovery phrase
                </span>
              </span>
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--text-subtle)' }}
              />
            </button>
          ) : null}

          {node.errorCode === 'UNAUTHORIZED' ? (
            <button
              type="button"
              onClick={onOpenSettings}
              className="mill-notice flex w-full items-center justify-between gap-2 px-3 py-2 text-left cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2">
                <KeyRound
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--warning-text)' }}
                />
                <span className="truncate text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  RPC cookie required · Configure node
                </span>
              </span>
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--text-subtle)' }}
              />
            </button>
          ) : node.errorCode === 'NETWORK_MISMATCH' ? (
            <button
              type="button"
              onClick={onOpenSettings}
              className="mill-notice flex w-full items-center justify-between gap-2 px-3 py-2 text-left cursor-pointer"
            >
              <span className="flex min-w-0 items-center gap-2">
                <ShieldAlert
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--danger-text)' }}
                />
                <span className="truncate text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Node network mismatch · Switch network
                </span>
              </span>
              <ChevronRight
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--text-subtle)' }}
              />
            </button>
          ) : node.state === 'error' && node.errorCode === 'OFFLINE' ? (
            <div
              className="mill-notice flex w-full items-center justify-between gap-2 px-3 py-1.5"
            >
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
              >
                <WifiOff
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--danger-text)' }}
                />
                <span className="truncate text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Node offline · Settings
                </span>
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => void handleSyncWallet(false)}
                className="shrink-0 text-[11px] font-semibold cursor-pointer hover:underline disabled:opacity-50"
                style={{ color: 'var(--accent-strong)' }}
              >
                {isSyncing ? 'Retrying…' : 'Retry'}
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Collapsible Receive Addresses — collapsed by default, flat hairline canvas */}
      <section className="border-b" style={{ borderColor: 'var(--divider)' }}>
        <div className="py-2">
          <button
            type="button"
            onClick={() => setAddressesOpen((v) => !v)}
            aria-expanded={addressesOpen}
            className="flex w-full items-center justify-between gap-2 py-0.5 text-left cursor-pointer"
          >
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="mill-section-title">Receive addresses</h2>
              <span
                className="shrink-0 rounded-[var(--radius-chip)] px-1.5 py-0.5 font-mono text-[10px] leading-none whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  color: 'var(--text-subtle)',
                }}
              >
                {receiveAddresses.length}
              </span>
              {usedAddressCount > 0 ? (
                <span
                  className="font-mono text-[10px] whitespace-nowrap"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  {usedAddressCount} used
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className="rounded-[var(--radius-chip)] px-1.5 py-0.5 font-mono text-[10px] leading-none whitespace-nowrap"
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

          <div className="mill-collapse" data-open={addressesOpen ? 'true' : 'false'}>
            <div className="mill-collapse-inner">
              <div className="space-y-2 pt-2.5">
                <div className="max-h-52 overflow-y-auto">
                  {receiveAddresses.map(({ record, status: addressStatus }) => (
                    <div key={record.index} className="flex h-8 items-center gap-2">
                      <span
                        className="w-7 shrink-0 font-mono text-[10px]"
                        style={{ color: 'var(--text-subtle)' }}
                      >
                        #{record.index}
                      </span>
                      <div className="min-w-0 flex-1">
                        <HiddenValue
                          hidden={metadata.hideBalances}
                          size="sm"
                          grains={4}
                          label="Hidden address"
                          className="block max-w-full"
                        >
                          <code
                            className="block truncate font-mono text-[11px]"
                            style={{
                              color:
                                addressStatus === 'used'
                                  ? 'var(--text-subtle)'
                                  : 'var(--text-strong)',
                            }}
                            title={record.address}
                          >
                            {shortHash(record.address, 12, 8)}
                          </code>
                        </HiddenValue>
                      </div>
                      <AddressStatusChip status={addressStatus} />
                      <span className="flex w-7 shrink-0 justify-end">
                        {addressStatus === 'used' ? (
                          <a
                            href={explorerAddressUrl(record.address)}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={`View address #${record.index} in Scruple Explorer`}
                            title="View in Scruple Explorer"
                            className="mill-icon-btn mill-icon-btn-quiet inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-chip)] border"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : addressStatus === 'shared' ? (
                          <button
                            type="button"
                            onClick={() => openSharedAddress(record.index)}
                            aria-label={`Show address #${record.index} again`}
                            title="Show this address again"
                            className="mill-icon-btn mill-icon-btn-quiet inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-chip)] border cursor-pointer"
                          >
                            <QrCode className="h-3 w-3" />
                          </button>
                        ) : null}
                      </span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={openReceive}
                  className="text-[11px] font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--accent-strong)' }}
                >
                  Get a new address
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Recent Activity — directly on canvas with hairline dividers */}
      <section className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="mill-section-title">Activity</h2>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              {history.length > 0
                ? `${history.length} ${history.length === 1 ? 'tx' : 'txs'}`
                : activeWalletSync?.syncedHeight !== null &&
                    activeWalletSync?.syncedHeight !== undefined
                  ? `#${activeWalletSync.syncedHeight.toLocaleString()}`
                  : null}
            </span>
            {history.length > 0 ? (
              <IconButton
                label={exportingCsv ? 'Exporting transactions…' : 'Export transactions (CSV)'}
                onClick={() => void handleExportCsv()}
                disabled={exportingCsv}
              >
                <Download className={`w-3.5 h-3.5 ${exportingCsv ? 'animate-pulse' : ''}`} />
              </IconButton>
            ) : null}
          </div>
        </div>

        {isSyncing && history.length === 0 ? (
          <div className="flex justify-center py-4">
            <LoadingPill label="Scanning HD addresses & UTXOs…" />
          </div>
        ) : history.length === 0 ? (
          <div className="mill-list">
            <div className="py-5 text-center space-y-2">
              <p className="text-xs" style={{ color: 'var(--text-subtle)' }}>
                {node.state === 'connected'
                  ? 'No transactions on your derived addresses yet.'
                  : 'Connect your Scruple node in Settings to sync balance and history.'}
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
          </div>
        ) : (
          <div
            key={activeWallet?.id ?? 'activity'}
            className="mill-list"
            style={{ '--stagger-base': '40ms' } as CSSProperties}
          >
            {history.slice(0, 12).map((tx, index) => {
              const meta = historyDirectionMeta(tx.direction);
              const pending = isPendingTx(tx);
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
                  className="mill-stagger-item flex items-center justify-between gap-2.5 py-2.5"
                  style={{ '--stagger-index': index } as CSSProperties}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)]${pending ? ' mill-attention' : ''}`}
                      style={{ backgroundColor: meta.bg, color: meta.color }}
                    >
                      {tx.direction === 'sent' ? (
                        <ArrowUpRight className="h-3.5 w-3.5" />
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
                          className={`font-mono text-[10px]${pending ? ' mill-pending-text' : ''}`}
                          style={{ color: pending ? 'var(--warning-text)' : 'var(--text-subtle)' }}
                        >
                          ·{' '}
                          {pending ? 'Mempool' : `${tx.confirmations.toLocaleString()} conf`}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1">
                        <InlineCopyText
                          value={tx.txid}
                          display={shortHash(tx.txid, 6, 4)}
                          label="Copy transaction ID"
                          onCopied={() => pushToast('Transaction ID copied', 'success')}
                        />
                        <TxExplorerActions
                          txid={tx.txid}
                          onCopiedLink={() => pushToast('Explorer link copied', 'success')}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 text-right font-mono text-xs font-semibold whitespace-nowrap">
                    <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                      <span className="select-text cursor-text" style={{ color: meta.color }}>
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
      </section>

      {/* Receive modal: always opens on an address that hasn't been used or shared */}
      <Modal
        open={receiveOpen}
        title="Receive Scruple (℈ XSL)"
        onClose={() => {
          receiveRequestRef.current += 1;
          setReceiveOpen(false);
          setRevealReceiveInModal(false);
        }}
      >
        {(() => {
          if (receiveError) {
            return (
              <div className="space-y-3">
                <ErrorText>{receiveError}</ErrorText>
                <Button variant="secondary" size="sm" onClick={() => void loadFreshAddress()}>
                  Try again
                </Button>
              </div>
            );
          }
          if (!shownReceive || shownReceive.status === 'used') {
            return (
              <div className="flex h-[280px] items-center justify-center">
                <LoadingPill label="Getting a new address…" />
              </div>
            );
          }

          const { record, status: addressStatus } = shownReceive;
          const maskReceiveAddress = metadata.hideBalances && !revealReceiveInModal;
          const unchecked = !activeWalletSync?.syncedAt || Boolean(activeWalletSync.error);
          let note: string;
          if (receiveTarget?.gapLimitReached) {
            note = `You have ${RECEIVE_GAP_LIMIT} shared addresses with no payment yet, so this is the oldest one again. Going past ${RECEIVE_GAP_LIMIT} could hide payments when you restore from your recovery phrase.`;
          } else if (addressStatus === 'shared') {
            note = 'You’ve shared this address. It still works, but use a new one for anyone else.';
          } else if (unchecked) {
            note = 'Not shared from this wallet. Mill hasn’t checked it for past payments yet.';
          } else {
            note = 'Never used. Once you copy it or it’s paid, Receive shows a new one.';
          }

          return (
            <div className="flex flex-col items-center gap-2.5">
              {replacedUsedIdx !== null ? (
                <p
                  role="status"
                  className="w-full rounded-[var(--radius-control)] px-2.5 py-1.5 text-center text-[11px] font-medium"
                  style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success-text)' }}
                >
                  Address #{replacedUsedIdx} has been used. Here’s a new one.
                </p>
              ) : null}

              {maskReceiveAddress ? (
                <div
                  className="rounded-[var(--radius-inset)] border p-3"
                  style={{
                    backgroundColor: 'var(--surface-card)',
                    borderColor: 'var(--border-default)',
                  }}
                >
                  <div className="flex h-[168px] w-[168px] flex-col items-center justify-center gap-2.5 text-center">
                    <HiddenValue hidden size="lg" grains={4} label="Hidden receive QR code">
                      <span />
                    </HiddenValue>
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
                </div>
              ) : (
                <QrDisplay value={record.address} logo label="Receive address QR code" />
              )}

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
                className="flex w-full items-center justify-center rounded-[var(--radius-control)] border p-2.5 text-center"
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
                    className="block break-all font-mono text-[11px] select-all cursor-text"
                    style={{ color: 'var(--text-strong)' }}
                    onCopy={markShownAddressShared}
                  >
                    {record.address}
                  </code>
                </HiddenValue>
              </div>

              <div className="w-full space-y-1 text-center">
                <div className="flex items-center justify-center gap-1.5">
                  <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                    #{record.index}
                  </span>
                  <AddressStatusChip status={addressStatus} />
                </div>
                <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                  {note}
                </p>
              </div>

              <div className="flex w-full items-center justify-between gap-2">
                <CopyButton
                  value={record.address}
                  label="Copy address"
                  onCopied={() => {
                    markShownAddressShared();
                    pushToast('Address copied to clipboard', 'success');
                  }}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadFreshAddress(record.index)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>New address</span>
                </Button>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* Live Send & Broadcast Modal */}
      <Modal open={sendOpen} title="Send Scruple" onClose={closeSendModal}>
        {sendReceipt ? (
          <div className="space-y-3">
            <div
              className="flex items-start gap-2.5 rounded-[var(--radius-inset)] border p-3"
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
              <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                Transaction ID
              </p>
              <div
                className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border px-2.5 py-2"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <code
                  className="truncate font-mono text-[11px] select-all cursor-text"
                  style={{ color: 'var(--text-strong)' }}
                >
                  {sendReceipt.txid}
                </code>
                <div className="flex shrink-0 items-center gap-1">
                  <CopyButton
                    value={sendReceipt.txid}
                    label="Copy txid"
                    compact
                    onCopied={() => pushToast('Transaction ID copied', 'success')}
                  />
                  <TxExplorerActions
                    txid={sendReceipt.txid}
                    size="sm"
                    onCopiedLink={() => pushToast('Explorer link copied', 'success')}
                  />
                </div>
              </div>
            </div>

            <Button fullWidth variant="primary" size="md" onClick={closeSendModal}>
              Done
            </Button>
          </div>
        ) : (
          <form className="space-y-3" onSubmit={(e) => void handleSendSubmit(e)}>
            <div
              className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <span style={{ color: 'var(--text-subtle)' }}>Available spendable</span>
              <button
                type="button"
                disabled={sendingTx}
                onClick={() => handleSwitchSendUnit(nextUnit)}
                title="Switch between ℈ XSL and grains"
                className="mill-tactile inline-flex items-center gap-1 font-mono font-semibold cursor-pointer hover:underline"
                style={{ color: 'var(--telemetry-fg)' }}
              >
                <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                  <span className="select-text">
                    {formatScruple(balanceGrains, {
                      unit,
                      showSymbol: true,
                      minDecimals: unit === 'xsl' ? 2 : 0,
                    })}
                  </span>
                </HiddenValue>
              </button>
            </div>

            <Field
              label="Recipient address"
              htmlFor="mill-send-recipient"
              hint={
                !validatingAddr && !addressCheck
                  ? `Bech32m (${metadata.network === 'mainnet' ? 'xsl1' : metadata.network === 'testnet' ? 'txsl1' : 'dxsl1'}) address`
                  : undefined
              }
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
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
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
              label="Amount"
              htmlFor="mill-send-preview"
              trailing={
                <div
                  className="inline-flex shrink-0 rounded-[var(--radius-chip)] border p-0.5"
                  style={{
                    backgroundColor: 'var(--surface-soft)',
                    borderColor: 'var(--border-default)',
                  }}
                  role="group"
                  aria-label="Send amount unit"
                >
                  {(
                    [
                      { id: 'xsl' as DisplayUnit, label: `${XSL_GLYPH} XSL` },
                      { id: 'grains' as DisplayUnit, label: 'grains' },
                    ] as const
                  ).map(({ id, label }) => {
                    const active = unit === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        disabled={sendingTx}
                        onClick={() => handleSwitchSendUnit(id)}
                        className="mill-tactile rounded-[4px] px-2 py-0.5 font-mono text-[10px] font-semibold leading-tight cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                          color: active ? 'var(--accent-strong)' : 'var(--text-subtle)',
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              }
              hint={
                parsedSendPreview.grains !== null && !parsedSendPreview.error
                  ? `= ${formatScruple(parsedSendPreview.grains, {
                      unit: nextUnit,
                      showSymbol: true,
                      minDecimals: nextUnit === 'xsl' ? 2 : 0,
                    })}`
                  : '1 ℈ = 100,000,000 grains · dust floor 5,000 grains'
              }
            >
              <Input
                id="mill-send-preview"
                value={sendAmount}
                onChange={(e) => {
                  setSendAmount(e.target.value);
                  setSendError(null);
                }}
                placeholder={unit === 'xsl' ? '1.25000000' : '125000000'}
                inputMode={unit === 'xsl' ? 'decimal' : 'numeric'}
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
                disabled={sendingTx}
                hasError={Boolean(parsedSendPreview.error)}
              />
            </Field>

            {parsedSendPreview.error ? <ErrorText>{parsedSendPreview.error}</ErrorText> : null}

            <Field
              label="Fee rate"
              trailing={
                <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                  {sendFeeRate} {sendFeeRate === 1 ? 'grain' : 'grains'}/B
                </span>
              }
            >
              <div
                className="grid grid-cols-3 gap-1 rounded-[var(--radius-control)] border p-1"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
                role="radiogroup"
                aria-label="Transaction fee rate"
              >
                {(
                  [
                    { rate: 1, name: 'Min', rateLabel: '1 g/B' },
                    { rate: 2, name: 'Normal', rateLabel: '2 g/B' },
                    { rate: 5, name: 'Priority', rateLabel: '5 g/B' },
                  ] as const
                ).map((opt) => {
                  const active = sendFeeRate === opt.rate;
                  return (
                    <button
                      key={opt.rate}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={sendingTx}
                      onClick={() => setSendFeeRate(opt.rate)}
                      className="mill-tactile flex flex-col items-center justify-center gap-0.5 rounded-[var(--radius-chip)] border px-2 py-2 text-center transition-colors cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        borderColor: active ? 'var(--accent-border)' : 'transparent',
                      }}
                    >
                      <span
                        className="text-xs font-semibold leading-tight"
                        style={{ color: active ? 'var(--accent-strong)' : 'var(--text-strong)' }}
                      >
                        {opt.name}
                      </span>
                      <span
                        className="font-mono text-[10px] leading-tight whitespace-nowrap"
                        style={{ color: active ? 'var(--accent-strong)' : 'var(--text-subtle)' }}
                      >
                        {opt.rateLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Field>

            {node.state !== 'connected' ? (
              <ErrorText>
                {node.mode === 'electrum'
                  ? 'Electrum server is not connected. Check your connection or switch nodes in Settings to broadcast transactions.'
                  : 'Node is not connected. Configure your Scruple node & cookie in Settings to broadcast transactions.'}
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

      {/* Rename Wallet Modal */}
      <Modal
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="Rename wallet"
        subtitle="Changes how this wallet appears in Mill. Addresses and keys stay the same."
      >
        <form onSubmit={(e) => void handleRenameWallet(e)} className="space-y-4">
          <Field label="Wallet label" htmlFor="mill-rename-wallet">
            <Input
              id="mill-rename-wallet"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              maxLength={WALLET_NAME_MAX_LENGTH}
              disabled={renameBusy}
              autoFocus
            />
          </Field>
          <div className="flex gap-2">
            <Button variant="secondary" fullWidth onClick={() => setRenameOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={renameBusy}
              disabled={!renameValue.trim()}
            >
              Save
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add / Import Wallet Modal */}
      <Modal
        open={addWalletOpen}
        title={addedWords ? 'Back up new wallet' : 'Add Scruple wallet'}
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
              onCopied={() => pushToast('Recovery words copied', 'warning')}
            />
            <BlankSheetPrompt />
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
              className="grid grid-cols-2 gap-1 rounded-[var(--radius-inset)] border p-1"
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
                    className="h-8 rounded-[var(--radius-control)] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer"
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

            <Field label="Wallet label" htmlFor="mill-add-wallet-name">
              <Input
                id="mill-add-wallet-name"
                value={addName}
                onChange={(e) => setAddName(e.target.value)}
                placeholder={`Wallet ${wallets.length + 1}`}
                maxLength={WALLET_NAME_MAX_LENGTH}
                disabled={addBusy}
              />
            </Field>

            {addMode === 'create' ? (
              <NewPhraseSource
                value={addPhraseSource}
                onChange={(next) => {
                  setAddPhraseSource(next);
                  setAddError(null);
                }}
                diceWords={addDiceWords}
                onDiceWords={setAddDiceWords}
                disabled={addBusy}
              />
            ) : null}

            {addMode === 'import' ? (
              <Field
                label="24-word recovery phrase"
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
            {addMode === 'import' ? (
              <SeedPhraseQrImport
                disabled={addBusy}
                onPhrase={(phrase) => {
                  setAddPhrase(phrase);
                  pushToast('Recovery phrase loaded from QR code', 'success');
                }}
                onError={setAddError}
              />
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
              <Button
                type="submit"
                variant="primary"
                size="sm"
                loading={addBusy}
                disabled={addMode === 'create' && addPhraseSource === 'dice' && !addDiceWords}
              >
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
            ? 'Verify recovery phrase'
            : `Back up ${activeWallet?.name ?? 'wallet'}`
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
              onCopied={() => pushToast('Recovery words copied', 'warning')}
            />
            <BlankSheetPrompt />

            <label
              className="flex items-start gap-2.5 rounded-[var(--radius-control)] border p-2.5 text-xs leading-relaxed text-pretty cursor-pointer"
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
