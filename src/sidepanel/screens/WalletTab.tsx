import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Plus,
  QrCode,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  AddressValidationResult,
  EngineStatusSnapshot,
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
  Input,
  LoadingPill,
  Modal,
  TelemetryNumber,
  Textarea,
} from '../components/ui';
import { walletClient } from '../wallet-client';

const STORAGE_KEY_SCANNED_QR = 'mill:scanned_qr';

interface ScannedQrRecord {
  payload: string;
  detectedAt: number;
}

export interface WalletTabProps {
  status: EngineStatusSnapshot;
  onToggleUnit: (unit: DisplayUnit) => void;
  onStatusChange: (next: EngineStatusSnapshot) => void;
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

export function WalletTab({ status, onToggleUnit, onStatusChange }: WalletTabProps) {
  const { pushToast } = useToast();
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [selectedReceiveIdx, setSelectedReceiveIdx] = useState<number>(0);
  const [derivingAddress, setDerivingAddress] = useState(false);

  const [sendOpen, setSendOpen] = useState(false);
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('');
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

  const { metadata, activeWallet, wallets } = status;
  const balanceGrains = activeWallet?.balanceGrains ?? '0';
  const unit = metadata.unit;
  const primaryAddress = activeWallet?.primaryAddress ?? '';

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
      const record = await storageSessionGet<ScannedQrRecord>(STORAGE_KEY_SCANNED_QR);
      if (!record?.payload) return;
      await storageSessionRemove(STORAGE_KEY_SCANNED_QR);
      const parsed = parseScrupleQrPayload(record.payload);
      if (parsed.address) {
        setSendRecipient(parsed.address);
        if (parsed.amount) setSendAmount(parsed.amount);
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
      if (grains < 0n) {
        return { grains: null, error: 'Amount must be non-negative.' };
      }
      return { grains, error: null };
    } catch (err) {
      return {
        grains: null,
        error: err instanceof Error ? err.message : 'Invalid amount',
      };
    }
  }, [sendAmount, unit]);

  const nextUnit: DisplayUnit = unit === 'xsl' ? 'grains' : 'xsl';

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

      {/* Balance Card */}
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p
                className="truncate text-[11px] uppercase tracking-wider"
                style={{ color: 'var(--text-subtle)' }}
              >
                {activeWallet?.name ?? 'Scruple Wallet'}
              </p>
              <span
                className="rounded px-1.5 py-0.5 font-mono text-[9px] uppercase"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  color: 'var(--text-subtle)',
                }}
              >
                {metadata.network}
              </span>
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <HiddenValue hidden={metadata.hideBalances} size="lg" stalks={5}>
                <TelemetryNumber
                  size="xl"
                  value={unit === 'xsl' ? `${XSL_GLYPH} ${formattedPrimary}` : formattedPrimary}
                  unit={unit === 'xsl' ? XSL_TICKER : 'grains'}
                />
              </HiddenValue>
            </div>
            <div className="mt-1 text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              <HiddenValue hidden={metadata.hideBalances} size="sm" stalks={3}>
                <span className="font-mono">{formattedSecondary}</span>
              </HiddenValue>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onToggleUnit(nextUnit)}
            className="shrink-0 rounded-lg border px-2 py-1 font-mono text-[10px] font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-secondary)',
            }}
            title="Switch display unit (1 ℈ = 100,000,000 grains)"
          >
            {unit === 'xsl' ? '℈ XSL ⇄ grains' : 'grains ⇄ ℈ XSL'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Button variant="primary" size="md" onClick={() => setReceiveOpen(true)}>
            <QrCode className="h-3.5 w-3.5" />
            <span>Receive</span>
          </Button>
          <Button variant="secondary" size="md" onClick={() => setSendOpen(true)}>
            <ArrowUpRight className="h-3.5 w-3.5" />
            <span>Send</span>
          </Button>
          <Button
            variant="secondary"
            size="md"
            onClick={() => {
              void openScannerTab();
            }}
          >
            <ScanLine className="h-3.5 w-3.5" />
            <span>Scan</span>
          </Button>
        </div>
      </Card>

      {/* Primary Post-Quantum Address Card */}
      <Card className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11px] font-medium uppercase tracking-wide"
            style={{ color: 'var(--text-secondary)' }}
          >
            Receive Address #{activeReceiveRecord?.index ?? 0}
          </span>
          <span
            className="rounded px-1.5 py-0.5 font-mono text-[10px]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-strong)',
            }}
          >
            SQIsign L1 · scruple-hd-v1
          </span>
        </div>

        <div
          className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
          }}
        >
          <code
            className="truncate text-[11px] font-mono"
            style={{ color: 'var(--text-strong)' }}
          >
            {activeReceiveRecord?.address || primaryAddress || 'No address derived'}
          </code>
          {activeReceiveRecord?.address || primaryAddress ? (
            <CopyButton
              value={activeReceiveRecord?.address || primaryAddress}
              label="Copy address"
              compact
              onCopied={() => pushToast('Bech32m address copied', 'success')}
            />
          ) : null}
        </div>

        <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-subtle)' }}>
          <span>
            {receiveAddresses.length}{' '}
            {receiveAddresses.length === 1 ? 'derived address' : 'derived addresses'}
          </span>
          <button
            type="button"
            onClick={() => setReceiveOpen(true)}
            className="font-medium underline-offset-2 hover:underline cursor-pointer"
            style={{ color: 'var(--accent-strong)' }}
          >
            Manage addresses
          </button>
        </div>
      </Card>

      {/* Recent Activity Card */}
      <Card className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span
            className="text-[11px] font-medium uppercase tracking-wide"
            style={{ color: 'var(--text-secondary)' }}
          >
            Recent Activity
          </span>
          <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
            0 txs
          </span>
        </div>
        <p className="py-3 text-center text-xs" style={{ color: 'var(--text-subtle)' }}>
          Connect a Scruple node in Phase 2 to sync UTXOs and broadcast signed transactions.
        </p>
      </Card>

      {/* Receive & HD Address Manager Modal */}
      <Modal
        open={receiveOpen}
        title="Receive Scruple (℈ XSL)"
        onClose={() => setReceiveOpen(false)}
      >
        <div className="space-y-3">
          <div className="flex flex-col items-center gap-2.5">
            <div
              className="rounded-xl border p-3"
              style={{
                backgroundColor: 'var(--surface-card)',
                borderColor: 'var(--border-default)',
              }}
            >
              <QRCodeSVG
                value={activeReceiveRecord?.address || primaryAddress || 'scruple:'}
                size={164}
                bgColor={qrColors.bg}
                fgColor={qrColors.fg}
                level="M"
              />
            </div>

            <code
              className="w-full break-all rounded-xl border p-2.5 text-center font-mono text-[11px]"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-strong)',
              }}
            >
              {activeReceiveRecord?.address || primaryAddress}
            </code>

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
                    <code
                      className="min-w-0 flex-1 truncate font-mono text-[10px]"
                      style={{ color: 'var(--text-strong)' }}
                    >
                      {rec.address}
                    </code>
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
      </Modal>

      {/* Send Preview & Bech32m Validator Modal */}
      <Modal open={sendOpen} title="Send Scruple (℈ XSL)" onClose={() => setSendOpen(false)}>
        <div className="space-y-3">
          <Field
            label="Recipient Address"
            htmlFor="mill-send-recipient"
            hint={`Bech32m (${metadata.network === 'mainnet' ? 'xsl1' : metadata.network === 'testnet' ? 'txsl1' : 'dxsl1'}) validated via scruple-wasm`}
          >
            <Input
              id="mill-send-recipient"
              value={sendRecipient}
              onChange={(e) => setSendRecipient(e.target.value)}
              placeholder={
                metadata.network === 'mainnet'
                  ? 'xsl1p...'
                  : metadata.network === 'testnet'
                    ? 'txsl1p...'
                    : 'dxsl1p...'
              }
              className="font-mono"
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
                  Valid {addressCheck.network} {addressCheck.kind === 'multisig' ? 'multisig' : 'single-sig'} address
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
              onChange={(e) => setSendAmount(e.target.value)}
              placeholder={unit === 'xsl' ? '1.25000000' : '125000000'}
              className="font-mono"
              hasError={Boolean(parsedSendPreview.error)}
            />
          </Field>

          {parsedSendPreview.error ? <ErrorText>{parsedSendPreview.error}</ErrorText> : null}

          {parsedSendPreview.grains !== null ? (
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

          <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
            Offline SQIsign transaction signing is ready in <code className="font-mono">scruple-wasm</code>.
            Live UTXO selection and broadcast wire up with Scruple JSON-RPC in Phase 2.
          </p>

          <div className="flex justify-end gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                void openScannerTab();
              }}
            >
              <ScanLine className="h-3.5 w-3.5" />
              <span>Scan QR</span>
            </Button>
            <Button variant="primary" size="sm" onClick={() => setSendOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>

      {/* Add / Import Wallet Modal */}
      <Modal
        open={addWalletOpen}
        title={addedWords ? 'Back Up New Wallet' : 'Add Scruple Wallet'}
        onClose={closeAddWalletModal}
      >
        {addedWords ? (
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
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
            <p className="text-xs leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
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
            <p className="text-xs leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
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
