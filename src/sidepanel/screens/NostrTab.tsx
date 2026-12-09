import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Clock,
  Download,
  Edit3,
  Eye,
  FileDown,
  Globe,
  HelpCircle,
  KeyRound,
  Lock,
  Plus,
  QrCode,
  Radio,
  ScanLine,
  Shield,
  Trash2,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  EngineStatusSnapshot,
  IdentityPermissionsSnapshot,
  NostrRelayMap,
  NostrTrustLevel,
} from '../../engine/protocol';
import { openScannerTab, storageSessionGet, storageSessionRemove } from '../../lib/ext';
import { useToast } from '../components/Toast';
import {
  Button,
  Card,
  CopyButton,
  ErrorText,
  Field,
  IconButton,
  Input,
  Modal,
  Textarea,
} from '../components/ui';
import { walletClient } from '../wallet-client';

const STORAGE_KEY_SCANNED_QR = 'mill:scanned_qr';

interface ScannedQrRecord {
  payload: string;
  purpose?: string;
  detectedAt: number;
}

export interface NostrTabProps {
  status: EngineStatusSnapshot;
  onStatusChange: (next: EngineStatusSnapshot) => void;
  /** Optional initial state for the Import Nostr Key modal (used by the Design Board). */
  initialImportOpen?: boolean;
}

function readComputedToken(token: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return val || fallback;
}

function shortenKey(key: string, lead = 12, tail = 8): string {
  if (key.length <= lead + tail + 3) return key;
  return `${key.slice(0, lead)}…${key.slice(-tail)}`;
}

function detectNostrSecretFormat(raw: string): 'nsec' | 'ncryptsec' | 'hex' | null {
  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) return null;
  if (trimmed.startsWith('nsec1')) return 'nsec';
  if (trimmed.startsWith('ncryptsec1')) return 'ncryptsec';
  if (/^[0-9a-f]{64}$/.test(trimmed)) return 'hex';
  return null;
}

function downloadBase64Pdf(filename: string, base64: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const TRUST_LEVEL_LABELS: Record<NostrTrustLevel, string> = {
  ask: 'Ask every time',
  readonly: 'Read-only',
  trusted: 'Trusted (non-high-risk)',
  blocked: 'Blocked',
};

function NostrExplainerCard({ defaultOpen }: { defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    setOpen(defaultOpen);
  }, [defaultOpen]);

  return (
    <Card className="space-y-2.5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
      >
        <div className="flex items-center gap-1.5">
          <HelpCircle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-strong)' }} />
          <h3
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--text-secondary)' }}
          >
            What is Nostr?
          </h3>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-subtle)' }}
        />
      </button>

      {open ? (
        <div className="space-y-2.5 pt-0.5">
          <p
            className="text-[11px] leading-relaxed text-pretty"
            style={{ color: 'var(--text-secondary)' }}
          >
            <strong style={{ color: 'var(--text-strong)' }}>Nostr</strong> is an open protocol for
            censorship-resistant social apps, messaging, and portable identity. Your account is a
            cryptographic keypair (<code className="font-mono">npub</code> public ID +{' '}
            <code className="font-mono">nsec</code> private key) that works across any Nostr app —
            no company can lock you out.
          </p>

          <div
            className="space-y-2 rounded-xl border p-2.5"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            <div className="flex items-start gap-2">
              <Shield
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--accent-strong)' }}
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Why sign through Mill?
                </p>
                <p
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  Mill exposes <code className="font-mono">window.nostr</code> (NIP-07 &amp; NIP-44)
                  with per-site approval rules so web apps can request signatures without ever
                  seeing your private key.
                </p>
              </div>
            </div>

            <div
              className="flex items-start gap-2 pt-2 border-t"
              style={{ borderColor: 'var(--border-default)' }}
            >
              <Lock
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--success-text)' }}
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Isolated from your Scruple wallet
                </p>
                <p
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  Nostr <code className="font-mono">secp256k1</code> keys are stored encrypted in
                  your Mill vault, completely independent of your post-quantum Scruple recovery
                  phrase.
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}

export function NostrTab({
  status,
  onStatusChange,
  initialImportOpen = false,
}: NostrTabProps) {
  const { pushToast } = useToast();
  const { nostrIdentities, activeNostrIdentity, metadata } = status;

  const [perms, setPerms] = useState<IdentityPermissionsSnapshot | null>(null);
  const [busy, setBusy] = useState(false);

  // Create identity modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');

  // Import identity modal
  const [importOpen, setImportOpen] = useState(initialImportOpen);
  const [importName, setImportName] = useState('');
  const [importSecret, setImportSecret] = useState('');
  const [importNip49Pass, setImportNip49Pass] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  // Rename modal
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');

  // Delete confirm modal
  const [deleteOpen, setDeleteOpen] = useState(false);

  // QR modal
  const [qrOpen, setQrOpen] = useState(false);

  // Reveal nsec modal (vault-password gated)
  const [nsecOpen, setNsecOpen] = useState(false);
  const [nsecPassword, setNsecPassword] = useState('');
  const [revealedNsec, setRevealedNsec] = useState<string | null>(null);
  const [nsecError, setNsecError] = useState<string | null>(null);

  // NIP-49 export modal
  const [nip49Open, setNip49Open] = useState(false);
  const [nip49Pass, setNip49Pass] = useState('');
  const [nip49Confirm, setNip49Confirm] = useState('');
  const [exportedNip49, setExportedNip49] = useState<string | null>(null);
  const [nip49Error, setNip49Error] = useState<string | null>(null);

  // Paper PDF modal
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfMode, setPdfMode] = useState<'ncryptsec' | 'nsec'>('ncryptsec');
  const [pdfPassword, setPdfPassword] = useState('');
  const [pdfError, setPdfError] = useState<string | null>(null);

  // Relay editor state
  const [relayDraft, setRelayDraft] = useState<NostrRelayMap>({});
  const [newRelayUrl, setNewRelayUrl] = useState('');
  const [relaysDirty, setRelaysDirty] = useState(false);

  const qrColors = useMemo(() => {
    void metadata.theme;
    return {
      bg: readComputedToken('--surface-card', 'transparent'),
      fg: readComputedToken('--text-strong', 'currentColor'),
    };
  }, [metadata.theme]);

  useEffect(() => {
    if (activeNostrIdentity) {
      setRelayDraft(structuredClone(activeNostrIdentity.relays));
      setRelaysDirty(false);
    } else {
      setRelayDraft({});
      setRelaysDirty(false);
    }
  }, [activeNostrIdentity]);

  const refreshPermissions = useCallback(async () => {
    if (!activeNostrIdentity?.pubkey) {
      setPerms(null);
      return;
    }
    try {
      const next = await walletClient.getNostrPermissions(activeNostrIdentity.pubkey);
      setPerms(next);
    } catch {
      // Ignore transient permission load errors.
    }
  }, [activeNostrIdentity?.pubkey]);

  useEffect(() => {
    void refreshPermissions();
  }, [refreshPermissions]);

  // Auto-hide revealed nsec after 45 seconds for shoulder-surfing safety
  useEffect(() => {
    if (!revealedNsec) return;
    const timer = setTimeout(() => {
      setRevealedNsec(null);
    }, 45_000);
    return () => clearTimeout(timer);
  }, [revealedNsec]);

  // Consume QR codes scanned specifically in 'nostr-secret' mode
  const consumeNostrQr = useCallback(async () => {
    try {
      const record = await storageSessionGet<ScannedQrRecord>(STORAGE_KEY_SCANNED_QR);
      if (!record?.payload || record.purpose !== 'nostr-secret') return;
      await storageSessionRemove(STORAGE_KEY_SCANNED_QR);
      setImportSecret(record.payload.trim());
      setImportError(null);
      setImportOpen(true);
      pushToast('Scanned Nostr key loaded into import form', 'success');
    } catch {
      // Ignore transient storage errors.
    }
  }, [pushToast]);

  useEffect(() => {
    void consumeNostrQr();
    const onFocus = () => void consumeNostrQr();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [consumeNostrQr]);

  async function handleCreateIdentity(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await walletClient.createNostrIdentity(createName.trim() || undefined);
      onStatusChange(res.status);
      setCreateName('');
      setCreateOpen(false);
      pushToast(`Created Nostr identity "${res.identity.name}"`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to create identity', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportIdentity(e: FormEvent) {
    e.preventDefault();
    const trimmed = importSecret.trim();
    if (!trimmed) {
      setImportError('Paste an nsec1…, ncryptsec1…, or 64-character hex private key.');
      return;
    }
    const needsPass = trimmed.toLowerCase().startsWith('ncryptsec1');
    if (needsPass && !importNip49Pass) {
      setImportError('Enter the NIP-49 passphrase to decrypt this ncryptsec1 key.');
      return;
    }
    setBusy(true);
    setImportError(null);
    try {
      const res = await walletClient.importNostrIdentity({
        name: importName.trim() || undefined,
        secret: trimmed,
        nip49Password: needsPass ? importNip49Pass : undefined,
      });
      onStatusChange(res.status);
      setImportName('');
      setImportSecret('');
      setImportNip49Pass('');
      setImportOpen(false);
      pushToast(`Imported Nostr identity "${res.identity.name}"`, 'success');
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import Nostr key');
    } finally {
      setBusy(false);
    }
  }

  async function handleSelectIdentity(id: string) {
    try {
      const next = await walletClient.selectNostrIdentity(id);
      onStatusChange(next);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to switch identity', 'danger');
    }
  }

  async function handleRename(e: FormEvent) {
    e.preventDefault();
    if (!activeNostrIdentity || !renameValue.trim()) return;
    setBusy(true);
    try {
      const next = await walletClient.renameNostrIdentity(
        activeNostrIdentity.id,
        renameValue.trim(),
      );
      onStatusChange(next);
      setRenameOpen(false);
      pushToast('Identity renamed', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Rename failed', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleMoveIdentity(id: string, direction: -1 | 1) {
    const idx = nostrIdentities.findIndex((n) => n.id === id);
    const swapIdx = idx + direction;
    if (idx < 0 || swapIdx < 0 || swapIdx >= nostrIdentities.length) return;
    const ids = nostrIdentities.map((n) => n.id);
    const tmp = ids[idx]!;
    ids[idx] = ids[swapIdx]!;
    ids[swapIdx] = tmp;
    try {
      const next = await walletClient.reorderNostrIdentities(ids);
      onStatusChange(next);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Reorder failed', 'danger');
    }
  }

  async function handleDeleteIdentity() {
    if (!activeNostrIdentity) return;
    setBusy(true);
    try {
      const name = activeNostrIdentity.name;
      const next = await walletClient.deleteNostrIdentity(activeNostrIdentity.id);
      onStatusChange(next);
      setDeleteOpen(false);
      pushToast(`Deleted "${name}" and purged its site permissions`, 'warning');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Delete failed', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevealNsec(e: FormEvent) {
    e.preventDefault();
    if (!activeNostrIdentity || !nsecPassword) return;
    setBusy(true);
    setNsecError(null);
    try {
      const res = await walletClient.exportNostrNsec({
        identityId: activeNostrIdentity.id,
        password: nsecPassword,
      });
      setRevealedNsec(res.nsec);
      setNsecPassword('');
    } catch (err) {
      setNsecError(err instanceof Error ? err.message : 'Incorrect vault password');
    } finally {
      setBusy(false);
    }
  }

  async function handleExportNip49(e: FormEvent) {
    e.preventDefault();
    if (!activeNostrIdentity) return;
    if (nip49Pass.length < 8) {
      setNip49Error('Passphrase must be at least 8 characters.');
      return;
    }
    if (nip49Pass !== nip49Confirm) {
      setNip49Error('Passphrases do not match.');
      return;
    }
    setBusy(true);
    setNip49Error(null);
    try {
      const res = await walletClient.exportNostrNip49({
        identityId: activeNostrIdentity.id,
        nip49Password: nip49Pass,
      });
      setExportedNip49(res.ncryptsec);
      setNip49Pass('');
      setNip49Confirm('');
      pushToast('NIP-49 encrypted backup generated', 'success');
    } catch (err) {
      setNip49Error(err instanceof Error ? err.message : 'NIP-49 encryption failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadPdf(e: FormEvent) {
    e.preventDefault();
    if (!activeNostrIdentity) return;
    if (!pdfPassword) {
      setPdfError(
        pdfMode === 'ncryptsec'
          ? 'Enter a passphrase (8+ characters) to encrypt the NIP-49 QR.'
          : 'Enter your Mill vault password to authorize plaintext nsec export.',
      );
      return;
    }
    setBusy(true);
    setPdfError(null);
    try {
      const res = await walletClient.exportNostrPaperBackupPdf({
        identityId: activeNostrIdentity.id,
        mode: pdfMode,
        vaultPassword: pdfMode === 'nsec' ? pdfPassword : undefined,
        nip49Password: pdfMode === 'ncryptsec' ? pdfPassword : undefined,
      });
      downloadBase64Pdf(res.filename, res.pdfBase64);
      setPdfPassword('');
      setPdfOpen(false);
      pushToast(`Downloaded ${res.filename}`, 'success');
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Failed to generate PDF');
    } finally {
      setBusy(false);
    }
  }

  function handleAddRelay() {
    const trimmed = newRelayUrl.trim();
    if (!/^wss?:\/\/.+/i.test(trimmed)) {
      pushToast('Relay URL must start with wss:// or ws://', 'warning');
      return;
    }
    setRelayDraft((prev) => ({ ...prev, [trimmed]: { read: true, write: true } }));
    setNewRelayUrl('');
    setRelaysDirty(true);
  }

  function handleToggleRelay(url: string, field: 'read' | 'write') {
    setRelayDraft((prev) => ({
      ...prev,
      [url]: {
        read: field === 'read' ? !prev[url]?.read : Boolean(prev[url]?.read),
        write: field === 'write' ? !prev[url]?.write : Boolean(prev[url]?.write),
      },
    }));
    setRelaysDirty(true);
  }

  function handleRemoveRelay(url: string) {
    setRelayDraft((prev) => {
      const copy = { ...prev };
      delete copy[url];
      return copy;
    });
    setRelaysDirty(true);
  }

  async function handleSaveRelays() {
    if (!activeNostrIdentity) return;
    setBusy(true);
    try {
      const next = await walletClient.updateNostrRelays(activeNostrIdentity.id, relayDraft);
      onStatusChange(next);
      setRelaysDirty(false);
      pushToast('Relay preferences saved', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save relays', 'danger');
    } finally {
      setBusy(false);
    }
  }

  const detectedImportFormat = detectNostrSecretFormat(importSecret);
  const isImportNip49 = detectedImportFormat === 'ncryptsec';
  const relayEntries = Object.entries(relayDraft);

  return (
    <div className="space-y-3">
      {/* Header / Identity Switcher */}
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Radio className="h-3.5 w-3.5" style={{ color: 'var(--accent-strong)' }} />
            <h2
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              {nostrIdentities.length > 0 ? 'Nostr Identities' : 'Nostr Identity'}
            </h2>
          </div>
          {nostrIdentities.length > 0 ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setImportError(null);
                  setImportOpen(true);
                }}
              >
                <Download className="h-3 w-3" />
                <span>Import</span>
              </Button>
              <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                <Plus className="h-3 w-3" />
                <span>New</span>
              </Button>
            </div>
          ) : null}
        </div>

        {nostrIdentities.length === 0 ? (
          <div
            className="rounded-xl border p-4 text-center space-y-3.5"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            <div
              className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent-border)',
                color: 'var(--accent-strong)',
              }}
            >
              <Radio className="h-4 w-4" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold" style={{ color: 'var(--text-strong)' }}>
                Set up a Nostr Identity
              </p>
              <p
                className="text-[11px] leading-relaxed text-pretty"
                style={{ color: 'var(--text-subtle)' }}
              >
                Create a fresh keypair or import an existing <code className="font-mono">nsec</code>{' '}
                / NIP-49 key (paste or scan QR).
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-0.5">
              <Button variant="primary" size="sm" fullWidth onClick={() => setCreateOpen(true)}>
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span>Create Identity</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onClick={() => {
                  setImportError(null);
                  setImportOpen(true);
                }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>Import Key</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-1.5">
            {nostrIdentities.map((idItem, index) => {
              const selected = idItem.id === activeNostrIdentity?.id;
              return (
                <div
                  key={idItem.id}
                  className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors"
                  style={{
                    backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-soft)',
                    borderColor: selected ? 'var(--accent-border)' : 'var(--border-default)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => void handleSelectIdentity(idItem.id)}
                    className="min-w-0 flex-1 text-left cursor-pointer space-y-0.5"
                  >
                    <div className="flex items-center gap-1.5">
                      <span
                        className="truncate text-xs font-semibold"
                        style={{ color: 'var(--text-strong)' }}
                      >
                        {idItem.name}
                      </span>
                      {selected && (
                        <span
                          className="shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase leading-none"
                          style={{
                            backgroundColor: 'var(--surface-card)',
                            borderColor: 'var(--accent-border)',
                            color: 'var(--accent-strong)',
                          }}
                        >
                          Active
                        </span>
                      )}
                    </div>
                    <p
                      className="truncate font-mono text-[10px]"
                      style={{ color: 'var(--text-subtle)' }}
                    >
                      {shortenKey(idItem.npub, 14, 10)}
                    </p>
                  </button>

                  {nostrIdentities.length > 1 && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={index === 0}
                        aria-label="Move identity up"
                        title="Move up"
                        onClick={() => void handleMoveIdentity(idItem.id, -1)}
                        className="p-1 rounded hover:opacity-80 disabled:opacity-30 cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        disabled={index === nostrIdentities.length - 1}
                        aria-label="Move identity down"
                        title="Move down"
                        onClick={() => void handleMoveIdentity(idItem.id, 1)}
                        className="p-1 rounded hover:opacity-80 disabled:opacity-30 cursor-pointer"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Active Identity Details & Backups */}
      {activeNostrIdentity && (
        <>
          <Card className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 space-y-1">
                <p
                  className="truncate text-sm font-semibold leading-snug"
                  style={{ color: 'var(--text-strong)' }}
                >
                  {activeNostrIdentity.name}
                </p>
                <span
                  className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium leading-none"
                  style={{
                    backgroundColor: activeNostrIdentity.backedUpAt
                      ? 'var(--success-soft)'
                      : 'var(--warning-soft)',
                    color: activeNostrIdentity.backedUpAt
                      ? 'var(--success-text)'
                      : 'var(--warning-text)',
                  }}
                >
                  {activeNostrIdentity.backedUpAt
                    ? `Backed up ${new Date(activeNostrIdentity.backedUpAt).toLocaleDateString()}`
                    : 'Not backed up yet'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <IconButton
                  label="Rename identity"
                  onClick={() => {
                    setRenameValue(activeNostrIdentity.name);
                    setRenameOpen(true);
                  }}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton label="Show npub QR code" onClick={() => setQrOpen(true)}>
                  <QrCode className="h-3.5 w-3.5" />
                </IconButton>
                <IconButton
                  label="Delete identity"
                  onClick={() => setDeleteOpen(true)}
                  style={{ color: 'var(--danger-text)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              </div>
            </div>

            <div
              className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <code
                className="min-w-0 flex-1 truncate font-mono text-[11px]"
                style={{ color: 'var(--text-strong)' }}
                title={activeNostrIdentity.npub}
              >
                {activeNostrIdentity.npub}
              </code>
              <CopyButton
                value={activeNostrIdentity.npub}
                label="Copy npub"
                compact
                onCopied={() => pushToast('npub copied to clipboard', 'success')}
              />
            </div>

            {/* Backup & Export Actions */}
            <div className="grid grid-cols-3 gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setRevealedNsec(null);
                  setNsecPassword('');
                  setNsecError(null);
                  setNsecOpen(true);
                }}
              >
                <Eye className="h-3 w-3" />
                <span>nsec</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setExportedNip49(null);
                  setNip49Pass('');
                  setNip49Confirm('');
                  setNip49Error(null);
                  setNip49Open(true);
                }}
              >
                <KeyRound className="h-3 w-3" />
                <span>NIP-49</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setPdfMode('ncryptsec');
                  setPdfPassword('');
                  setPdfError(null);
                  setPdfOpen(true);
                }}
              >
                <FileDown className="h-3 w-3" />
                <span>PDF</span>
              </Button>
            </div>
          </Card>

          {/* Relay Preferences */}
          <Card className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5" style={{ color: 'var(--text-subtle)' }} />
                <h3
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  NIP-07 Relays
                </h3>
              </div>
              {relaysDirty && (
                <Button
                  variant="primary"
                  size="sm"
                  loading={busy}
                  onClick={() => void handleSaveRelays()}
                >
                  Save
                </Button>
              )}
            </div>

            {relayEntries.length === 0 ? (
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
                No relays configured yet. Add a <code className="font-mono">wss://</code> relay
                below to advertise it via <code className="font-mono">getRelays()</code>.
              </p>
            ) : (
              <div className="space-y-1.5">
                {relayEntries.map(([url, policy]) => (
                  <div
                    key={url}
                    className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      borderColor: 'var(--border-default)',
                    }}
                  >
                    <span
                      className="min-w-0 flex-1 truncate font-mono text-[11px]"
                      style={{ color: 'var(--text-strong)' }}
                      title={url}
                    >
                      {url}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Toggle read for ${url}`}
                        aria-pressed={policy.read}
                        title={policy.read ? 'Read enabled' : 'Read disabled'}
                        onClick={() => handleToggleRelay(url, 'read')}
                        className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold border cursor-pointer"
                        style={{
                          backgroundColor: policy.read ? 'var(--accent-soft)' : 'transparent',
                          borderColor: policy.read
                            ? 'var(--accent-border)'
                            : 'var(--border-default)',
                          color: policy.read ? 'var(--accent-strong)' : 'var(--text-subtle)',
                        }}
                      >
                        R
                      </button>
                      <button
                        type="button"
                        aria-label={`Toggle write for ${url}`}
                        aria-pressed={policy.write}
                        title={policy.write ? 'Write enabled' : 'Write disabled'}
                        onClick={() => handleToggleRelay(url, 'write')}
                        className="rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold border cursor-pointer"
                        style={{
                          backgroundColor: policy.write ? 'var(--accent-soft)' : 'transparent',
                          borderColor: policy.write
                            ? 'var(--accent-border)'
                            : 'var(--border-default)',
                          color: policy.write ? 'var(--accent-strong)' : 'var(--text-subtle)',
                        }}
                      >
                        W
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${url}`}
                        title={`Remove ${url}`}
                        onClick={() => handleRemoveRelay(url)}
                        className="p-0.5 cursor-pointer hover:opacity-80"
                        style={{ color: 'var(--text-subtle)' }}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-1.5">
              <Input
                value={newRelayUrl}
                onChange={(e) => setNewRelayUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddRelay();
                  }
                }}
                placeholder="wss://relay.example.com"
                className="h-8 font-mono text-xs"
              />
              <Button variant="secondary" size="sm" onClick={handleAddRelay}>
                Add
              </Button>
            </div>
          </Card>

          {/* Connected Sites & Signing Policy */}
          <Card className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Shield className="h-3.5 w-3.5" style={{ color: 'var(--text-subtle)' }} />
                <h3
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Site Permissions
                </h3>
              </div>
              <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                {perms?.hosts.length ?? 0} sites
              </span>
            </div>

            {!perms || perms.hosts.length === 0 ? (
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
                No websites have been granted permissions for{' '}
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {activeNostrIdentity.name}
                </span>{' '}
                yet. Visit any Nostr web app and Mill will prompt you before signing.
              </p>
            ) : (
              <div className="space-y-2">
                {perms.hosts.map((hostEntry) => {
                  const relaxMinsLeft = hostEntry.relaxExpiresAt
                    ? Math.max(1, Math.ceil((hostEntry.relaxExpiresAt - Date.now()) / 60_000))
                    : null;
                  return (
                    <div
                      key={hostEntry.host}
                      className="rounded-xl border p-2.5 space-y-2"
                      style={{
                        backgroundColor: 'var(--surface-soft)',
                        borderColor: 'var(--border-default)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="truncate font-mono text-xs font-semibold"
                          style={{ color: 'var(--text-strong)' }}
                        >
                          {hostEntry.host}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${hostEntry.host}`}
                          onClick={() =>
                            void walletClient
                              .removeNostrHostPermission(activeNostrIdentity.pubkey, hostEntry.host)
                              .then(setPerms)
                          }
                          className="text-[11px] cursor-pointer hover:underline"
                          style={{ color: 'var(--danger-text)' }}
                        >
                          Remove
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Trust level for ${hostEntry.host}`}
                          value={hostEntry.level}
                          onChange={(e) =>
                            void walletClient
                              .setNostrHostTrust(
                                activeNostrIdentity.pubkey,
                                hostEntry.host,
                                e.target.value as NostrTrustLevel,
                              )
                              .then(setPerms)
                          }
                          className="flex-1 h-7 rounded-lg border px-2 text-[11px]"
                          style={{
                            backgroundColor: 'var(--surface-card)',
                            borderColor: 'var(--border-default)',
                            color: 'var(--text-strong)',
                          }}
                        >
                          {(Object.keys(TRUST_LEVEL_LABELS) as NostrTrustLevel[]).map((lvl) => (
                            <option key={lvl} value={lvl}>
                              {TRUST_LEVEL_LABELS[lvl]}
                            </option>
                          ))}
                        </select>

                        {relaxMinsLeft !== null ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              void walletClient
                                .clearNostrRelaxWindow(activeNostrIdentity.pubkey, hostEntry.host)
                                .then(setPerms)
                            }
                          >
                            <Clock className="h-3 w-3" />
                            <span>{relaxMinsLeft}m · Stop</span>
                          </Button>
                        ) : (
                          hostEntry.level !== 'blocked' && (
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                void walletClient
                                  .startNostrRelaxWindow(
                                    activeNostrIdentity.pubkey,
                                    hostEntry.host,
                                    15,
                                  )
                                  .then(setPerms)
                              }
                            >
                              <Clock className="h-3 w-3" />
                              <span>Relax 15m</span>
                            </Button>
                          )
                        )}
                      </div>

                      {hostEntry.allowedKinds.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                            Standing kinds:
                          </span>
                          {hostEntry.allowedKinds.map((kind) => (
                            <button
                              key={kind}
                              type="button"
                              onClick={() =>
                                void walletClient
                                  .revokeNostrStandingKind(
                                    activeNostrIdentity.pubkey,
                                    hostEntry.host,
                                    kind,
                                  )
                                  .then(setPerms)
                              }
                              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] border cursor-pointer"
                              style={{
                                backgroundColor: 'var(--surface-card)',
                                borderColor: 'var(--border-default)',
                                color: 'var(--text-secondary)',
                              }}
                              title={`Revoke standing grant for kind ${kind}`}
                            >
                              <span>kind {kind}</span>
                              <X className="h-2.5 w-2.5" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </>
      )}

      {/* What is Nostr / Why Mill Explainer */}
      <NostrExplainerCard defaultOpen={nostrIdentities.length === 0} />

      {/* Create Identity Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Nostr Identity"
        subtitle="Generates an independent secp256k1 keypair inside your encrypted Mill vault."
      >
        <form onSubmit={(e) => void handleCreateIdentity(e)} className="space-y-4">
          <Field
            label="Identity Name"
            htmlFor="mill-nostr-create-name"
            trailing={
              <span className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                Optional
              </span>
            }
          >
            <Input
              id="mill-nostr-create-name"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder={`Identity ${nostrIdentities.length + 1}`}
              autoFocus
            />
          </Field>
          <div className="flex gap-2 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" fullWidth loading={busy}>
              Create
            </Button>
          </div>
        </form>
      </Modal>

      {/* Import Identity Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Nostr Key"
        subtitle="Stored encrypted inside your Mill vault, separate from your Scruple wallet."
      >
        <form onSubmit={(e) => void handleImportIdentity(e)} className="space-y-4">
          <Field
            label="Identity Name"
            htmlFor="mill-nostr-import-name"
            trailing={
              <span className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                Optional
              </span>
            }
          >
            <Input
              id="mill-nostr-import-name"
              value={importName}
              onChange={(e) => setImportName(e.target.value)}
              placeholder={`Identity ${nostrIdentities.length + 1}`}
            />
          </Field>

          <Field
            label="Private Key"
            htmlFor="mill-nostr-import-secret"
            trailing={
              <button
                type="button"
                onClick={() => void openScannerTab('nostr-secret')}
                className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors hover:brightness-110"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent-strong)',
                }}
              >
                <ScanLine className="h-3 w-3 shrink-0" />
                <span>Scan QR</span>
              </button>
            }
            hint={
              <span className="inline-flex flex-wrap items-center gap-1.5 pt-0.5">
                <span>Supports</span>
                {(
                  [
                    { id: 'nsec', label: 'nsec1…' },
                    { id: 'ncryptsec', label: 'ncryptsec1…' },
                    { id: 'hex', label: '64-hex' },
                  ] as const
                ).map((fmt) => {
                  const matched = detectedImportFormat === fmt.id;
                  return (
                    <span
                      key={fmt.id}
                      className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] leading-none transition-colors"
                      style={{
                        backgroundColor: matched ? 'var(--accent-soft)' : 'var(--surface-soft)',
                        borderColor: matched ? 'var(--accent-border)' : 'var(--border-default)',
                        color: matched ? 'var(--accent-strong)' : 'var(--text-subtle)',
                      }}
                    >
                      {fmt.label}
                    </span>
                  );
                })}
              </span>
            }
          >
            <Textarea
              id="mill-nostr-import-secret"
              rows={3}
              value={importSecret}
              onChange={(e) => {
                setImportSecret(e.target.value);
                if (importError) setImportError(null);
              }}
              placeholder="Paste nsec1…, ncryptsec1…, or 64-char hex"
              className="font-mono text-xs break-all"
              hasError={Boolean(importError)}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          </Field>

          {isImportNip49 && (
            <div
              className="rounded-xl border p-3 space-y-2"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--accent-border)',
              }}
            >
              <Field
                label="NIP-49 Passphrase"
                htmlFor="mill-nostr-import-pass"
                hint="Required to decrypt this ncryptsec1 backup."
              >
                <Input
                  id="mill-nostr-import-pass"
                  type="password"
                  value={importNip49Pass}
                  onChange={(e) => setImportNip49Pass(e.target.value)}
                  placeholder="Enter NIP-49 passphrase"
                  autoFocus
                />
              </Field>
            </div>
          )}

          {importError && <ErrorText>{importError}</ErrorText>}

          <div className="flex gap-2 pt-1">
            <Button variant="secondary" fullWidth onClick={() => setImportOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" fullWidth loading={busy}>
              Import Key
            </Button>
          </div>
        </form>
      </Modal>

      {/* Rename Modal */}
      <Modal open={renameOpen} onClose={() => setRenameOpen(false)} title="Rename Identity">
        <form onSubmit={(e) => void handleRename(e)} className="space-y-4">
          <Field label="New Name" htmlFor="mill-nostr-rename">
            <Input
              id="mill-nostr-rename"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              autoFocus
            />
          </Field>
          <div className="flex gap-2">
            <Button variant="secondary" fullWidth onClick={() => setRenameOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" fullWidth loading={busy}>
              Save
            </Button>
          </div>
        </form>
      </Modal>

      {/* Public npub QR Modal */}
      <Modal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title={activeNostrIdentity?.name ?? 'Public Identity'}
        subtitle="Share your public npub so others can find and follow you."
      >
        {activeNostrIdentity && (
          <div className="space-y-3.5 text-center">
            <div
              className="mx-auto inline-flex rounded-2xl border p-4"
              style={{
                backgroundColor: 'var(--surface-card)',
                borderColor: 'var(--border-default)',
              }}
            >
              <QRCodeSVG
                value={activeNostrIdentity.npub}
                size={180}
                bgColor={qrColors.bg}
                fgColor={qrColors.fg}
              />
            </div>
            <p
              className="rounded-xl border px-3 py-2 break-all font-mono text-[11px] select-all"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-secondary)',
              }}
            >
              {activeNostrIdentity.npub}
            </p>
            <CopyButton
              value={activeNostrIdentity.npub}
              label="Copy npub"
              size="md"
              fullWidth
              onCopied={() => pushToast('npub copied', 'success')}
            />
          </div>
        )}
      </Modal>

      {/* Reveal nsec Modal (Password Gated) */}
      <Modal
        open={nsecOpen}
        onClose={() => {
          setRevealedNsec(null);
          setNsecPassword('');
          setNsecOpen(false);
        }}
        title="Reveal Plaintext nsec"
        subtitle="Vault password required to view raw secret material."
      >
        {!revealedNsec ? (
          <form onSubmit={(e) => void handleRevealNsec(e)} className="space-y-4">
            <div
              className="rounded-xl border p-3 text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--danger-soft)',
                borderColor: 'var(--danger-text)',
                color: 'var(--text-strong)',
              }}
            >
              Anyone with your <code className="font-mono">nsec1…</code> key has permanent control
              over your Nostr identity. Prefer encrypted NIP-49 backups when storing digitally.
            </div>
            <Field label="Mill Vault Password" htmlFor="mill-nsec-pass">
              <Input
                id="mill-nsec-pass"
                type="password"
                value={nsecPassword}
                onChange={(e) => setNsecPassword(e.target.value)}
                placeholder="Enter vault password"
                autoFocus
              />
            </Field>
            {nsecError && <ErrorText>{nsecError}</ErrorText>}
            <div className="flex gap-2">
              <Button variant="secondary" fullWidth onClick={() => setNsecOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="danger" fullWidth loading={busy}>
                Reveal nsec
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3.5">
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--warning-text)' }}>
              Auto-hides in 45 seconds. Never paste into untrusted websites.
            </p>
            <div
              className="rounded-xl border p-3 font-mono text-xs break-all select-all"
              style={{
                backgroundColor: 'var(--surface-input)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-strong)',
              }}
            >
              {revealedNsec}
            </div>
            <div className="flex gap-2">
              <CopyButton
                value={revealedNsec}
                label="Copy nsec"
                size="md"
                fullWidth
                onCopied={() => pushToast('nsec copied — clear clipboard after use', 'warning')}
              />
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  setRevealedNsec(null);
                  setNsecOpen(false);
                }}
              >
                Hide &amp; Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* NIP-49 Encrypted Export Modal */}
      <Modal
        open={nip49Open}
        onClose={() => {
          setExportedNip49(null);
          setNip49Open(false);
        }}
        title="Export NIP-49 Backup"
        subtitle="Encrypts your key as ncryptsec1… (scrypt + XChaCha20-Poly1305)."
      >
        {!exportedNip49 ? (
          <form onSubmit={(e) => void handleExportNip49(e)} className="space-y-4">
            <Field
              label="NIP-49 Passphrase"
              htmlFor="mill-nip49-pass"
              trailing={
                <span className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  8+ chars
                </span>
              }
            >
              <Input
                id="mill-nip49-pass"
                type="password"
                value={nip49Pass}
                onChange={(e) => setNip49Pass(e.target.value)}
                placeholder="Choose a strong passphrase"
                autoFocus
              />
            </Field>
            <Field label="Confirm Passphrase" htmlFor="mill-nip49-confirm">
              <Input
                id="mill-nip49-confirm"
                type="password"
                value={nip49Confirm}
                onChange={(e) => setNip49Confirm(e.target.value)}
                placeholder="Re-enter passphrase"
              />
            </Field>
            {nip49Error && <ErrorText>{nip49Error}</ErrorText>}
            <div className="flex gap-2">
              <Button variant="secondary" fullWidth onClick={() => setNip49Open(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" fullWidth loading={busy}>
                Encrypt Key
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-3.5">
            <div
              className="rounded-xl border p-3 font-mono text-[11px] break-all select-all"
              style={{
                backgroundColor: 'var(--surface-input)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-strong)',
              }}
            >
              {exportedNip49}
            </div>
            <div className="flex gap-2">
              <CopyButton
                value={exportedNip49}
                label="Copy ncryptsec"
                size="md"
                fullWidth
                onCopied={() => pushToast('ncryptsec1 copied to clipboard', 'success')}
              />
              <Button
                variant="secondary"
                fullWidth
                onClick={() => {
                  setExportedNip49(null);
                  setNip49Open(false);
                }}
              >
                Done
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Printable Paper PDF Backup Modal */}
      <Modal
        open={pdfOpen}
        onClose={() => setPdfOpen(false)}
        title="Printable Paper Backup"
        subtitle="Generates an offline vector PDF with scannable QR codes."
      >
        <form onSubmit={(e) => void handleDownloadPdf(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                { id: 'ncryptsec', label: 'Encrypted (NIP-49)' },
                { id: 'nsec', label: 'Plaintext (nsec)' },
              ] as const
            ).map((opt) => {
              const active = pdfMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPdfMode(opt.id);
                    setPdfPassword('');
                    setPdfError(null);
                  }}
                  className="h-9 rounded-xl border text-xs font-semibold cursor-pointer transition-colors"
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

          {pdfMode === 'ncryptsec' ? (
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
              Recommended: includes your public <code className="font-mono">npub</code> QR and a
              passphrase-encrypted NIP-49 <code className="font-mono">ncryptsec1</code> QR.
            </p>
          ) : (
            <div
              className="rounded-xl border p-2.5 text-[11px] leading-relaxed"
              style={{
                backgroundColor: 'var(--danger-soft)',
                borderColor: 'var(--danger-text)',
                color: 'var(--text-strong)',
              }}
            >
              Caution: exports an offline PDF containing your unencrypted{' '}
              <code className="font-mono">nsec1…</code> secret key and QR code.
            </div>
          )}

          <Field
            label={pdfMode === 'ncryptsec' ? 'NIP-49 Passphrase' : 'Mill Vault Password'}
            htmlFor="mill-nostr-pdf-pass"
            trailing={
              pdfMode === 'ncryptsec' ? (
                <span className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  8+ chars
                </span>
              ) : null
            }
          >
            <Input
              id="mill-nostr-pdf-pass"
              type="password"
              value={pdfPassword}
              onChange={(e) => setPdfPassword(e.target.value)}
              placeholder={
                pdfMode === 'ncryptsec' ? 'Choose encryption passphrase' : 'Enter vault password'
              }
              autoFocus
            />
          </Field>

          {pdfError && <ErrorText>{pdfError}</ErrorText>}

          <div className="flex gap-2">
            <Button variant="secondary" fullWidth onClick={() => setPdfOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" fullWidth loading={busy}>
              <FileDown className="h-3.5 w-3.5" />
              <span>Download PDF</span>
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Identity Confirm Modal */}
      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete Nostr Identity"
        subtitle="Removes this key and purges all connected-site permissions."
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Remove{' '}
            <span className="font-semibold" style={{ color: 'var(--text-strong)' }}>
              {activeNostrIdentity?.name}
            </span>{' '}
            from Mill? Make sure you have backed up your <code className="font-mono">nsec</code> or
            NIP-49 key first.
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" fullWidth onClick={() => setDeleteOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              fullWidth
              loading={busy}
              onClick={() => void handleDeleteIdentity()}
            >
              Delete Identity
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
