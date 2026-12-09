import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Compass,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  Globe,
  HelpCircle,
  Info,
  KeyRound,
  Lock,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Send,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserPen,
  X,
  Zap,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import type {
  EngineResponseMap,
  EngineStatusSnapshot,
  IdentityPermissionsSnapshot,
  NostrProfileMetadata,
  NostrRelayMap,
  NostrTrustLevel,
} from '../../engine/protocol';
import { openScannerTab, storageSessionGet, storageSessionRemove } from '../../lib/ext';
import {
  normalizeRelayUrl,
  starterRelayMapFor,
  SUGGESTED_RELAYS,
  type SuggestedRelayInfo,
} from '../../nostr/relays';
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
  Spinner,
  Textarea,
} from '../components/ui';
import { walletClient } from '../wallet-client';

const STORAGE_KEY_SCANNED_QR = 'mill:scanned_qr';

interface ScannedQrRecord {
  payload: string;
  purpose?: string;
  detectedAt: number;
}

export type NostrTabSubview = 'main' | 'security';
export type NostrKeyPreviewResult = EngineResponseMap['NOSTR_PREVIEW_KEY'];

export interface NostrTabProps {
  status: EngineStatusSnapshot;
  onStatusChange: (next: EngineStatusSnapshot) => void;
  /** Optional initial state for the Add/Import Nostr Key modal (used by the Design Board). */
  initialImportOpen?: boolean;
  /** Optional prefilled key for the Design Board Import preview. */
  initialImportSecret?: string;
  /** Optional preloaded kind:0 preview for the Design Board Import artboard. */
  initialImportPreview?: NostrKeyPreviewResult;
  /** Optional initial subview ('main' or 'security') for the Design Board. */
  initialSubview?: NostrTabSubview;
  /** Optional initial state for the Kind 0 profile editor modal (used by the Design Board). */
  initialEditProfileOpen?: boolean;
}

function readComputedToken(token: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return val || fallback;
}

function shortenKey(key: string, lead = 12, tail = 8): string {
  if (key.length <= lead + tail + 3) return key;
  return `${key.slice(0, lead)}\u2026${key.slice(-tail)}`;
}

function stripNostrUriPrefix(raw: string): string {
  return raw.trim().replace(/^nostr:/i, '');
}

function detectNostrSecretFormat(raw: string): 'nsec' | 'ncryptsec' | 'hex' | null {
  const trimmed = stripNostrUriPrefix(raw).toLowerCase();
  if (!trimmed) return null;
  if (trimmed.startsWith('nsec1')) return 'nsec';
  if (trimmed.startsWith('ncryptsec1')) return 'ncryptsec';
  if (/^[0-9a-f]{64}$/.test(trimmed)) return 'hex';
  return null;
}

function isCompletePlaintextNostrSecret(raw: string): boolean {
  const trimmed = stripNostrUriPrefix(raw);
  return (
    /^nsec1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{58}$/i.test(trimmed) ||
    /^[0-9a-f]{64}$/i.test(trimmed)
  );
}

function isCompleteNip49Secret(raw: string): boolean {
  const trimmed = stripNostrUriPrefix(raw);
  return /^ncryptsec1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{140,}$/i.test(trimmed);
}

function formatWebsiteHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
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

const BLOSSOM_ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const BLOSSOM_MAX_BYTES = 10 * 1024 * 1024;

interface PendingBlossomUpload {
  purpose: 'avatar' | 'banner';
  fileName: string;
  fileBase64: string;
  mimeType: string;
  sizeBytes: number;
  previewDataUrl: string;
  strippedExif: boolean;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode selected image file.'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

async function prepareImageForBlossom(
  file: File,
  purpose: 'avatar' | 'banner',
): Promise<PendingBlossomUpload> {
  const rawMime = file.type.toLowerCase();
  if (!BLOSSOM_ALLOWED_MIME_TYPES.has(rawMime)) {
    throw new Error('Choose a JPEG, PNG, WebP, or GIF image.');
  }

  // Keep GIFs raw to preserve animation frames
  if (rawMime === 'image/gif') {
    if (file.size > BLOSSOM_MAX_BYTES) {
      throw new Error('GIF exceeds the 10 MB upload limit.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const fileBase64 = bytesToBase64(bytes);
    return {
      purpose,
      fileName: file.name || `${purpose}.gif`,
      fileBase64,
      mimeType: 'image/gif',
      sizeBytes: bytes.byteLength,
      previewDataUrl: `data:image/gif;base64,${fileBase64}`,
      strippedExif: false,
    };
  }

  // Re-encode static images through canvas to strip EXIF/GPS metadata (required by nostr.build)
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const maxW = purpose === 'avatar' ? 512 : 1500;
    const maxH = purpose === 'avatar' ? 512 : 600;
    const scale = Math.min(1, maxW / (img.naturalWidth || maxW), maxH / (img.naturalHeight || maxH));
    const width = Math.max(1, Math.round((img.naturalWidth || maxW) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || maxH) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const preferredMime = rawMime === 'image/png' ? 'image/png' : 'image/webp';
    let blob = await canvasToBlob(canvas, preferredMime, 0.88);
    if (!blob || !BLOSSOM_ALLOWED_MIME_TYPES.has(blob.type)) {
      blob = await canvasToBlob(canvas, 'image/jpeg', 0.88);
    }
    if (!blob) {
      throw new Error('Failed to encode image for upload.');
    }
    if (blob.size > BLOSSOM_MAX_BYTES) {
      throw new Error('Prepared image exceeds the 10 MB upload limit.');
    }

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mimeType = BLOSSOM_ALLOWED_MIME_TYPES.has(blob.type) ? blob.type : 'image/jpeg';
    const fileBase64 = bytesToBase64(bytes);
    return {
      purpose,
      fileName: file.name || `${purpose}.${mimeType.split('/')[1] || 'jpg'}`,
      fileBase64,
      mimeType,
      sizeBytes: bytes.byteLength,
      previewDataUrl: `data:${mimeType};base64,${fileBase64}`,
      strippedExif: true,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function IdentityAvatar({
  picture,
  label,
  size = 'md',
}: {
  picture?: string;
  label: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [picture]);

  const dims =
    size === 'sm'
      ? 'h-7 w-7 text-[11px]'
      : size === 'lg'
        ? 'h-12 w-12 text-base'
        : 'h-10 w-10 text-sm';

  const initial = (label.trim().charAt(0) || 'N').toUpperCase();
  const safeSrc = picture && picture.startsWith('https://') && !imgFailed ? picture : null;

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border font-semibold ${dims}`}
      style={{
        backgroundColor: 'var(--accent-soft)',
        borderColor: 'var(--accent-border)',
        color: 'var(--accent-strong)',
      }}
    >
      {safeSrc ? (
        <img
          src={safeSrc}
          alt={label}
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span>{initial}</span>
      )}
    </div>
  );
}

function ProfileBannerImage({ banner, alt }: { banner?: string; alt: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [banner]);

  if (!banner || !banner.startsWith('https://') || failed) return null;

  return (
    <div
      className="-mx-4 -mt-4 mb-2.5 h-20 overflow-hidden rounded-t-[13px] border-b"
      style={{ borderColor: 'var(--border-default)', backgroundColor: 'var(--surface-soft)' }}
    >
      <img
        src={banner}
        alt={alt}
        className="h-full w-full object-cover"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    </div>
  );
}

function StepIndicator({ step, total = 2 }: { step: 1 | 2; total?: number }) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="rounded-md border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider"
        style={{
          backgroundColor: 'var(--accent-soft)',
          borderColor: 'var(--accent-border)',
          color: 'var(--accent-strong)',
        }}
      >
        Step {step} of {total}
      </span>
      <div className="flex flex-1 gap-1.5">
        {Array.from({ length: total }, (_, idx) => {
          const filled = idx < step;
          return (
            <span
              key={idx}
              className="h-1 flex-1 rounded-full transition-colors"
              style={{
                backgroundColor: filled ? 'var(--accent-strong)' : 'var(--border-default)',
              }}
            />
          );
        })}
      </div>
    </div>
  );
}

function RelayCurationInfo({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div
      className="rounded-xl border p-2.5 space-y-2"
      style={{
        backgroundColor: 'var(--surface-soft)',
        borderColor: 'var(--border-default)',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Info className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-strong)' }} />
          <span className="text-[11px] font-semibold" style={{ color: 'var(--text-strong)' }}>
            Why curate your own relays?
          </span>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--text-subtle)' }}
        />
      </button>

      {open ? (
        <div
          className="space-y-2 pt-1 border-t text-[11px] leading-relaxed text-pretty"
          style={{
            borderColor: 'var(--border-default)',
            color: 'var(--text-secondary)',
          }}
        >
          <p>
            <strong style={{ color: 'var(--text-strong)' }}>Defaults are only a starting point.</strong>{' '}
            No single public relay stays reliable forever. Crowded mega-hubs rate-limit traffic or
            drop events, while smaller free relays can go offline without notice.
          </p>
          <p>
            <strong style={{ color: 'var(--text-strong)' }}>Balanced starter selection.</strong>{' '}
            Following Sidecar&apos;s relay policy, Mill assigns new keys a deterministic 3-relay
            starter set across open relays rather than piling every user onto one mega-hub.
          </p>
          <p>
            <strong style={{ color: 'var(--text-strong)' }}>
              Pick 3 to 5 relays you actually trust.
            </strong>{' '}
            Combining a paid or community relay, your own relay, and one or two open reach relays
            improves delivery, cuts spam, protects privacy, and prevents censorship. Publish your
            NIP-65 list (<code className="font-mono">kind:10002</code>) after editing so other
            Nostr apps know where to find you.
          </p>
        </div>
      ) : null}
    </div>
  );
}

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
            <code className="font-mono">nsec</code> private key) that works across any Nostr app, so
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
              <Globe
                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--accent-strong)' }}
              />
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Curate your own relay set
                </p>
                <p
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  Relays store and forward your profile and notes. Curating 3 to 5 reliable relays
                  of your own keeps your account reachable, avoids mega-hub throttling, and lets you
                  leave any relay that censors or breaks.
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
  initialImportSecret = '',
  initialImportPreview,
  initialSubview = 'main',
  initialEditProfileOpen = false,
}: NostrTabProps) {
  const { pushToast } = useToast();
  const { nostrIdentities, activeNostrIdentity, metadata } = status;

  const [subview, setSubview] = useState<NostrTabSubview>(initialSubview);
  const [perms, setPerms] = useState<IdentityPermissionsSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [refreshingProfile, setRefreshingProfile] = useState(false);
  const [publishingRelays, setPublishingRelays] = useState(false);

  // Unified Add / Import Identity modal
  const [addOpen, setAddOpen] = useState(initialImportOpen);
  const [addMode, setAddMode] = useState<'create' | 'import'>(
    initialImportOpen ? 'import' : 'create',
  );
  const [createName, setCreateName] = useState('');
  const [importName, setImportName] = useState('');
  const [importSecret, setImportSecret] = useState(initialImportSecret);
  const [showImportSecret, setShowImportSecret] = useState(false);
  const [importNip49Pass, setImportNip49Pass] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importPreviewState, setImportPreviewState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >(initialImportPreview ? 'ready' : 'idle');
  const [importPreview, setImportPreview] = useState<NostrKeyPreviewResult | null>(
    initialImportPreview ?? null,
  );
  const [importPreviewError, setImportPreviewError] = useState<string | null>(null);
  const [previewedKeySig, setPreviewedKeySig] = useState<string | null>(
    initialImportPreview && initialImportSecret ? stripNostrUriPrefix(initialImportSecret) : null,
  );
  const previewReqIdRef = useRef(0);

  // Profile editor modal
  const [editProfileOpen, setEditProfileOpen] = useState(initialEditProfileOpen);
  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileAbout, setProfileAbout] = useState('');
  const [profilePicture, setProfilePicture] = useState('');
  const [profileBanner, setProfileBanner] = useState('');
  const [profileNip05, setProfileNip05] = useState('');
  const [profileLud16, setProfileLud16] = useState('');
  const [profileWebsite, setProfileWebsite] = useState('');
  const [profilePublish, setProfilePublish] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [moreProfileOpen, setMoreProfileOpen] = useState(false);
  const [pendingBlossomUpload, setPendingBlossomUpload] = useState<PendingBlossomUpload | null>(
    null,
  );
  const [preparingBlossom, setPreparingBlossom] = useState(false);
  const [uploadingBlossom, setUploadingBlossom] = useState(false);
  const [blossomError, setBlossomError] = useState<string | null>(null);
  const [editBannerFailed, setEditBannerFailed] = useState(false);
  const [editAvatarFailed, setEditAvatarFailed] = useState(false);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // Rename local label modal (inside Manage Key subview)
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');

  // QR modal
  const [qrOpen, setQrOpen] = useState(false);

  // Double-confirm: Reveal nsec modal
  const [nsecOpen, setNsecOpen] = useState(false);
  const [nsecStep, setNsecStep] = useState<1 | 2>(1);
  const [nsecAck, setNsecAck] = useState(false);
  const [nsecPassword, setNsecPassword] = useState('');
  const [revealedNsec, setRevealedNsec] = useState<string | null>(null);
  const [nsecError, setNsecError] = useState<string | null>(null);

  // Double-confirm: NIP-49 export modal
  const [nip49Open, setNip49Open] = useState(false);
  const [nip49Step, setNip49Step] = useState<1 | 2>(1);
  const [nip49Ack, setNip49Ack] = useState(false);
  const [nip49Pass, setNip49Pass] = useState('');
  const [nip49Confirm, setNip49Confirm] = useState('');
  const [exportedNip49, setExportedNip49] = useState<string | null>(null);
  const [nip49Error, setNip49Error] = useState<string | null>(null);

  // Double-confirm: Paper PDF modal
  const [pdfOpen, setPdfOpen] = useState(false);
  const [pdfStep, setPdfStep] = useState<1 | 2>(1);
  const [pdfAck, setPdfAck] = useState(false);
  const [pdfMode, setPdfMode] = useState<'ncryptsec' | 'nsec'>('ncryptsec');
  const [pdfPassword, setPdfPassword] = useState('');
  const [pdfError, setPdfError] = useState<string | null>(null);

  // Double-confirm: Delete identity modal
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteStep, setDeleteStep] = useState<1 | 2>(1);
  const [deleteAck, setDeleteAck] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');

  // Relay editor state
  const [relayDraft, setRelayDraft] = useState<NostrRelayMap>({});
  const [newRelayUrl, setNewRelayUrl] = useState('');
  const [relaysDirty, setRelaysDirty] = useState(false);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);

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
      setSubview('main');
    }
  }, [activeNostrIdentity]);

  useEffect(() => {
    setEditBannerFailed(false);
  }, [profileBanner]);

  useEffect(() => {
    setEditAvatarFailed(false);
  }, [profilePicture]);

  // Populate profile editor fields whenever it opens
  const openProfileEditor = useCallback(() => {
    if (!activeNostrIdentity) return;
    const p = activeNostrIdentity.profile;
    setProfileDisplayName(p?.displayName ?? activeNostrIdentity.name ?? '');
    setProfileName(p?.name ?? '');
    setProfileAbout(p?.about ?? '');
    setProfilePicture(p?.picture ?? '');
    setProfileBanner(p?.banner ?? '');
    setProfileNip05(p?.nip05 ?? '');
    setProfileLud16(p?.lud16 ?? '');
    setProfileWebsite(p?.website ?? '');
    setProfilePublish(true);
    setProfileError(null);
    setMoreProfileOpen(false);
    setPendingBlossomUpload(null);
    setBlossomError(null);
    setEditProfileOpen(true);
  }, [activeNostrIdentity]);

  useEffect(() => {
    if (initialEditProfileOpen && activeNostrIdentity) {
      openProfileEditor();
    }
  }, [initialEditProfileOpen, activeNostrIdentity, openProfileEditor]);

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
      setAddMode('import');
      setAddOpen(true);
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

  const resetImportPreview = useCallback(() => {
    previewReqIdRef.current += 1;
    setImportPreviewState('idle');
    setImportPreview(null);
    setImportPreviewError(null);
    setPreviewedKeySig(null);
  }, []);

  const runImportKeyPreview = useCallback(async (secret: string, nip49Password?: string) => {
    const cleaned = stripNostrUriPrefix(secret);
    const sig = nip49Password ? `${cleaned}::${nip49Password}` : cleaned;
    const reqId = ++previewReqIdRef.current;
    setImportPreviewState('loading');
    setImportPreviewError(null);
    setImportError(null);
    try {
      const res = await walletClient.previewNostrKey({
        secret: cleaned,
        nip49Password,
      });
      if (reqId !== previewReqIdRef.current) return;
      setImportPreview(res);
      setImportPreviewState('ready');
      setPreviewedKeySig(sig);
    } catch (err) {
      if (reqId !== previewReqIdRef.current) return;
      setImportPreview(null);
      setImportPreviewState('error');
      setImportPreviewError(err instanceof Error ? err.message : 'Unable to decode Nostr key');
      setPreviewedKeySig(null);
    }
  }, []);

  // Automatically read kind:0 & NIP-65 relays as soon as a complete nsec1 or 64-hex key is pasted.
  useEffect(() => {
    if (!addOpen || addMode !== 'import') return;
    const cleaned = stripNostrUriPrefix(importSecret);
    if (!cleaned) {
      resetImportPreview();
      return;
    }
    if (cleaned === previewedKeySig && importPreviewState === 'ready') {
      return;
    }
    if (!isCompletePlaintextNostrSecret(cleaned)) {
      if (importPreviewState !== 'idle' && !isCompleteNip49Secret(cleaned)) {
        resetImportPreview();
      }
      return;
    }
    const timer = setTimeout(() => {
      void runImportKeyPreview(cleaned);
    }, 80);
    return () => clearTimeout(timer);
  }, [
    addOpen,
    addMode,
    importSecret,
    previewedKeySig,
    importPreviewState,
    resetImportPreview,
    runImportKeyPreview,
  ]);

  function openAddModal(mode: 'create' | 'import') {
    setAddMode(mode);
    setImportError(null);
    setShowImportSecret(false);
    if (mode === 'import' && !importSecret.trim()) {
      resetImportPreview();
    }
    setAddOpen(true);
  }

  async function handleCreateIdentity(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await walletClient.createNostrIdentity(createName.trim() || undefined);
      onStatusChange(res.status);
      setCreateName('');
      setAddOpen(false);
      setSubview('main');
      pushToast(`Created "${res.identity.name}" with starter relays`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to create identity', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handleImportIdentity(e: FormEvent) {
    e.preventDefault();
    const cleaned = stripNostrUriPrefix(importSecret);
    if (!cleaned) {
      setImportError('Paste an nsec1\u2026, ncryptsec1\u2026, or 64-character hex private key.');
      return;
    }
    const needsPass = cleaned.toLowerCase().startsWith('ncryptsec1');
    if (needsPass && !importNip49Pass) {
      setImportError('Enter the NIP-49 passphrase to decrypt this ncryptsec1 key.');
      return;
    }
    const currentSig = needsPass ? `${cleaned}::${importNip49Pass}` : cleaned;
    const hasMatchingPreview =
      importPreviewState === 'ready' && importPreview && previewedKeySig === currentSig;
    if (hasMatchingPreview && importPreview.alreadyImported) {
      setImportError('This Nostr identity is already in your vault.');
      return;
    }

    setBusy(true);
    setImportError(null);
    try {
      const res = await walletClient.importNostrIdentity({
        name: importName.trim() || undefined,
        secret: cleaned,
        nip49Password: needsPass ? importNip49Pass : undefined,
        ...(hasMatchingPreview
          ? {
              skipProfileFetch: true,
              prefetchedProfile: importPreview.profile ?? undefined,
              prefetchedRelays: importPreview.relays ?? undefined,
            }
          : {}),
      });
      onStatusChange(res.status);
      setImportName('');
      setImportSecret('');
      setImportNip49Pass('');
      setShowImportSecret(false);
      resetImportPreview();
      setAddOpen(false);
      setSubview('main');
      if (res.profileFound && res.relaysFound) {
        pushToast(`Imported "${res.identity.name}" with kind:0 profile & NIP-65 relays`, 'success');
      } else if (res.profileFound) {
        pushToast(`Imported "${res.identity.name}" with kind:0 profile`, 'success');
      } else if (res.relaysFound) {
        pushToast(`Imported "${res.identity.name}" with NIP-65 relays`, 'success');
      } else {
        pushToast(`Imported "${res.identity.name}" (no kind:0 profile found yet)`, 'success');
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import Nostr key');
    } finally {
      setBusy(false);
    }
  }

  async function handleRefreshProfile() {
    if (!activeNostrIdentity) return;
    setRefreshingProfile(true);
    try {
      const res = await walletClient.fetchNostrProfile({
        identityId: activeNostrIdentity.id,
        applyRelays: false,
        autoName: true,
      });
      onStatusChange(res.status);
      if (res.foundProfile) {
        pushToast(
          `Synced kind:0 profile (${res.respondedRelays.length} relays checked)`,
          'success',
        );
      } else if (res.respondedRelays.length > 0) {
        pushToast('No kind:0 profile event found on relays yet', 'warning');
      } else {
        pushToast('Could not reach Nostr relays right now', 'warning');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Profile refresh failed', 'danger');
    } finally {
      setRefreshingProfile(false);
    }
  }

  async function handlePickProfileImage(
    purpose: 'avatar' | 'banner',
    e: ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    // Reset input value so selecting the same file again still triggers onChange
    e.target.value = '';
    if (!file) return;

    setPreparingBlossom(true);
    setBlossomError(null);
    setProfileError(null);
    try {
      const prepared = await prepareImageForBlossom(file, purpose);
      setPendingBlossomUpload(prepared);
    } catch (err) {
      setPendingBlossomUpload(null);
      setBlossomError(err instanceof Error ? err.message : 'Unable to prepare selected image.');
    } finally {
      setPreparingBlossom(false);
    }
  }

  async function handleApproveBlossomUpload() {
    if (!activeNostrIdentity || !pendingBlossomUpload) return;
    setUploadingBlossom(true);
    setBlossomError(null);
    try {
      const res = await walletClient.uploadNostrBlossomImage({
        identityId: activeNostrIdentity.id,
        purpose: pendingBlossomUpload.purpose,
        fileBase64: pendingBlossomUpload.fileBase64,
        mimeType: pendingBlossomUpload.mimeType,
        approved: true,
      });
      if (pendingBlossomUpload.purpose === 'avatar') {
        setProfilePicture(res.url);
      } else {
        setProfileBanner(res.url);
      }
      const label = pendingBlossomUpload.purpose === 'avatar' ? 'Profile photo' : 'Banner';
      setPendingBlossomUpload(null);
      pushToast(`${label} uploaded to nostr.build`, 'success');
    } catch (err) {
      setBlossomError(
        err instanceof Error ? err.message : 'Upload to blossom.nostr.build failed.',
      );
    } finally {
      setUploadingBlossom(false);
    }
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!activeNostrIdentity) return;

    const picTrim = profilePicture.trim();
    if (picTrim && !picTrim.startsWith('https://')) {
      setMoreProfileOpen(true);
      setProfileError('Avatar URL must start with https://');
      return;
    }
    const bannerTrim = profileBanner.trim();
    if (bannerTrim && !bannerTrim.startsWith('https://')) {
      setMoreProfileOpen(true);
      setProfileError('Banner URL must start with https://');
      return;
    }
    const webTrim = profileWebsite.trim();
    if (webTrim && !webTrim.startsWith('https://')) {
      setMoreProfileOpen(true);
      setProfileError('Website URL must start with https://');
      return;
    }

    setBusy(true);
    setProfileError(null);
    try {
      const nextProfile: NostrProfileMetadata = {
        displayName: profileDisplayName.trim() || undefined,
        name: profileName.trim() || undefined,
        about: profileAbout.trim() || undefined,
        picture: picTrim || undefined,
        banner: bannerTrim || undefined,
        nip05: profileNip05.trim() || undefined,
        lud16: profileLud16.trim() || undefined,
        website: webTrim || undefined,
      };
      const res = await walletClient.updateNostrProfile({
        identityId: activeNostrIdentity.id,
        profile: nextProfile,
        publish: profilePublish,
        syncLabel: true,
      });
      onStatusChange(res.status);
      setPendingBlossomUpload(null);
      setBlossomError(null);
      setEditProfileOpen(false);
      if (!profilePublish) {
        pushToast('Profile saved locally in Mill', 'success');
      } else if (res.okRelays.length > 0) {
        pushToast(
          `Profile published to ${res.okRelays.length} relay${res.okRelays.length === 1 ? '' : 's'}`,
          'success',
        );
      } else {
        pushToast('Profile saved locally, but relays did not confirm publish', 'warning');
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Failed to save profile');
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
      pushToast('Identity label updated', 'success');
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

  async function handleDeleteIdentity(e: FormEvent) {
    e.preventDefault();
    if (!activeNostrIdentity) return;
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') return;
    setBusy(true);
    try {
      const name = activeNostrIdentity.name;
      const next = await walletClient.deleteNostrIdentity(activeNostrIdentity.id);
      onStatusChange(next);
      setDeleteOpen(false);
      setDeleteStep(1);
      setDeleteAck(false);
      setDeleteConfirmText('');
      setSubview('main');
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

  function handleNip49Step1(e: FormEvent) {
    e.preventDefault();
    if (nip49Pass.length < 8) {
      setNip49Error('Passphrase must be at least 8 characters.');
      return;
    }
    if (nip49Pass !== nip49Confirm) {
      setNip49Error('Passphrases do not match.');
      return;
    }
    setNip49Error(null);
    setNip49Ack(false);
    setNip49Step(2);
  }

  async function handleExportNip49(e: FormEvent) {
    e.preventDefault();
    if (!activeNostrIdentity || !nip49Ack) return;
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

  function handlePdfStep1(e: FormEvent) {
    e.preventDefault();
    if (!pdfPassword) {
      setPdfError(
        pdfMode === 'ncryptsec'
          ? 'Enter a passphrase (8+ characters) to encrypt the NIP-49 QR.'
          : 'Enter your Mill vault password to authorize plaintext nsec export.',
      );
      return;
    }
    if (pdfMode === 'ncryptsec' && pdfPassword.length < 8) {
      setPdfError('NIP-49 passphrase must be at least 8 characters.');
      return;
    }
    setPdfError(null);
    setPdfAck(false);
    setPdfStep(2);
  }

  async function handleDownloadPdf(e: FormEvent) {
    e.preventDefault();
    if (!activeNostrIdentity || !pdfAck) return;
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
      setPdfStep(1);
      setPdfAck(false);
      setPdfOpen(false);
      pushToast(`Downloaded ${res.filename}`, 'success');
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Failed to generate PDF');
    } finally {
      setBusy(false);
    }
  }

  function handleAddRelay() {
    const normalized = normalizeRelayUrl(newRelayUrl);
    if (!normalized) {
      pushToast('Relay URL must start with wss:// or ws://', 'warning');
      return;
    }
    setRelayDraft((prev) => ({ ...prev, [normalized]: { read: true, write: true } }));
    setNewRelayUrl('');
    setRelaysDirty(true);
  }

  function handleAddSuggestedRelay(item: SuggestedRelayInfo) {
    setRelayDraft((prev) => ({ ...prev, [item.url]: { ...item.policy } }));
    setRelaysDirty(true);
  }

  function handleResetStarterRelays() {
    if (!activeNostrIdentity) return;
    setRelayDraft(starterRelayMapFor(activeNostrIdentity.pubkey));
    setRelaysDirty(true);
    pushToast('Loaded Sidecar starter relay set. Save or publish to apply.', 'success');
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
      pushToast('Relay preferences saved locally', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to save relays', 'danger');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishRelays() {
    if (!activeNostrIdentity) return;
    setPublishingRelays(true);
    try {
      const res = await walletClient.publishNostrRelays({
        identityId: activeNostrIdentity.id,
        relays: relayDraft,
      });
      onStatusChange(res.status);
      setRelaysDirty(false);
      if (res.okRelays.length > 0) {
        pushToast(
          `Published NIP-65 relay list to ${res.okRelays.length} relay${res.okRelays.length === 1 ? '' : 's'}`,
          'success',
        );
      } else {
        pushToast('Relays saved locally, but no relay confirmed NIP-65 publish', 'warning');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to publish relay list', 'danger');
    } finally {
      setPublishingRelays(false);
    }
  }

  const detectedImportFormat = detectNostrSecretFormat(importSecret);
  const isImportNip49 = detectedImportFormat === 'ncryptsec';
  const relayEntries = Object.entries(relayDraft);

  const normalizedDraftSet = useMemo(() => {
    const set = new Set<string>();
    for (const url of Object.keys(relayDraft)) {
      const norm = normalizeRelayUrl(url) ?? url;
      set.add(norm);
    }
    return set;
  }, [relayDraft]);

  const availableSuggestions = useMemo(
    () => SUGGESTED_RELAYS.filter((item) => !normalizedDraftSet.has(item.url)),
    [normalizedDraftSet],
  );

  const activeProfile = activeNostrIdentity?.profile;
  const activeDisplayTitle =
    activeProfile?.displayName || activeProfile?.name || activeNostrIdentity?.name || '';
  const activeHandle =
    activeProfile?.name && activeProfile.name !== activeDisplayTitle
      ? `@${activeProfile.name}`
      : null;

  // =========================================================================
  // SECOND VIEW: Key Backups & Danger Zone (double-confirmed sensitive ops)
  // =========================================================================
  if (subview === 'security' && activeNostrIdentity) {
    return (
      <div className="space-y-3">
        {/* Subview Navigation Bar */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSubview('main')}
            className="inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold cursor-pointer transition-colors hover:brightness-110"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-strong)',
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" />
            <span>Back to Nostr</span>
          </button>
          <span
            className="truncate font-mono text-[10px]"
            style={{ color: 'var(--text-subtle)' }}
          >
            {shortenKey(activeNostrIdentity.npub, 10, 6)}
          </span>
        </div>

        {/* Identity Context & Warning Header */}
        <Card className="space-y-3">
          <div className="flex items-center gap-2.5">
            <IdentityAvatar
              picture={activeProfile?.picture}
              label={activeDisplayTitle}
              size="md"
            />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p
                className="truncate text-sm font-semibold leading-snug"
                style={{ color: 'var(--text-strong)' }}
              >
                {activeDisplayTitle}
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
            <IconButton
              label="Rename local label"
              onClick={() => {
                setRenameValue(activeNostrIdentity.name);
                setRenameOpen(true);
              }}
            >
              <Edit3 className="h-3.5 w-3.5" />
            </IconButton>
          </div>

          <div
            className="flex items-start gap-2 rounded-xl border p-2.5"
            style={{
              backgroundColor: 'var(--warning-soft)',
              borderColor: 'var(--warning-border)',
            }}
          >
            <ShieldAlert
              className="mt-0.5 h-4 w-4 shrink-0"
              style={{ color: 'var(--warning-text)' }}
            />
            <p
              className="text-[11px] leading-relaxed text-pretty"
              style={{ color: 'var(--warning-text)' }}
            >
              Private keys grant full control of this Nostr identity across all clients. Every
              export and delete action below uses a two-step confirmation.
            </p>
          </div>
        </Card>

        {/* Backups & Export */}
        <Card className="space-y-2.5">
          <div className="flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5" style={{ color: 'var(--accent-strong)' }} />
            <h3
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--text-secondary)' }}
            >
              Backups &amp; Export
            </h3>
          </div>

          <div className="space-y-2">
            <div
              className="rounded-xl border p-3 space-y-2"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <div className="space-y-0.5">
                <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Encrypted Key (NIP-49 ncryptsec)
                </p>
                <p
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  Recommended for portable backups. Protects your key with a separate scrypt
                  passphrase.
                </p>
              </div>
              <Button
                variant="secondary"
                size="md"
                fullWidth
                onClick={() => {
                  setExportedNip49(null);
                  setNip49Pass('');
                  setNip49Confirm('');
                  setNip49Step(1);
                  setNip49Ack(false);
                  setNip49Error(null);
                  setNip49Open(true);
                }}
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                <span>Export NIP-49 (ncryptsec)</span>
              </Button>
            </div>

            <div
              className="rounded-xl border p-3 space-y-2"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <div className="space-y-0.5">
                <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Paper Backup (PDF)
                </p>
                <p
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  Printable offline backup sheet with scannable QR codes for your npub and secret
                  key.
                </p>
              </div>
              <Button
                variant="secondary"
                size="md"
                fullWidth
                onClick={() => {
                  setPdfMode('ncryptsec');
                  setPdfPassword('');
                  setPdfStep(1);
                  setPdfAck(false);
                  setPdfError(null);
                  setPdfOpen(true);
                }}
              >
                <FileDown className="h-3.5 w-3.5 shrink-0" />
                <span>Create Paper Backup PDF</span>
              </Button>
            </div>

            <div
              className="rounded-xl border p-3 space-y-2"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <div className="space-y-0.5">
                <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Raw Private Key (nsec)
                </p>
                <p
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  Unencrypted secret key. Only reveal in private when migrating to another signer.
                </p>
              </div>
              <Button
                variant="secondary"
                size="md"
                fullWidth
                onClick={() => {
                  setRevealedNsec(null);
                  setNsecPassword('');
                  setNsecStep(1);
                  setNsecAck(false);
                  setNsecError(null);
                  setNsecOpen(true);
                }}
              >
                <Eye className="h-3.5 w-3.5 shrink-0" />
                <span>Reveal Plaintext nsec</span>
              </Button>
            </div>
          </div>
        </Card>

        {/* Remove Identity */}
        <Card
          className="space-y-2.5"
          style={{
            borderColor: 'var(--danger-border)',
          }}
        >
          <div className="flex items-center gap-1.5">
            <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--danger-text)' }} />
            <h3
              className="text-[11px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--danger-text)' }}
            >
              Remove Identity
            </h3>
          </div>
          <p
            className="text-[11px] leading-relaxed text-pretty"
            style={{ color: 'var(--text-subtle)' }}
          >
            Deleting permanently removes{' '}
            <strong style={{ color: 'var(--text-strong)' }}>{activeDisplayTitle}</strong> from your
            Mill vault and clears all site signing grants. Make sure you have a verified backup
            first.
          </p>
          <Button
            variant="danger"
            size="md"
            fullWidth
            onClick={() => {
              setDeleteStep(1);
              setDeleteAck(false);
              setDeleteConfirmText('');
              setDeleteOpen(true);
            }}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span>Delete Identity</span>
          </Button>
        </Card>

        {/* Modals needed in Security subview */}
        {/* Rename Local Label Modal */}
        <Modal
          open={renameOpen}
          onClose={() => setRenameOpen(false)}
          title="Rename Local Label"
          subtitle="Updates how this key appears in Mill. Use Edit Profile to publish your public kind:0 name."
        >
          <form onSubmit={(e) => void handleRename(e)} className="space-y-4">
            <Field label="Local Label" htmlFor="mill-nostr-rename">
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

        {/* Reveal nsec Modal (2-step double confirm) */}
        <Modal
          open={nsecOpen}
          onClose={() => {
            setNsecOpen(false);
            setRevealedNsec(null);
            setNsecPassword('');
            setNsecStep(1);
            setNsecAck(false);
          }}
          title="Reveal Plaintext nsec"
          subtitle="Two-step authorization required before showing your unencrypted private key."
        >
          {revealedNsec ? (
            <div className="space-y-3">
              <div
                className="rounded-xl border p-3 space-y-2"
                style={{
                  backgroundColor: 'var(--danger-soft)',
                  borderColor: 'var(--danger-border)',
                }}
              >
                <p
                  className="text-[11px] font-medium leading-relaxed text-pretty"
                  style={{ color: 'var(--danger-text)' }}
                >
                  Anyone who sees this nsec controls your Nostr identity permanently. Auto-hides in
                  45 seconds.
                </p>
                <code
                  className="block break-all rounded-lg border px-2.5 py-2 font-mono text-[11px]"
                  style={{
                    backgroundColor: 'var(--surface-card)',
                    borderColor: 'var(--border-default)',
                    color: 'var(--text-strong)',
                  }}
                >
                  {revealedNsec}
                </code>
              </div>
              <div className="flex gap-2">
                <CopyButton
                  value={revealedNsec}
                  label="Copy nsec"
                  onCopied={() => pushToast('nsec copied to clipboard', 'warning')}
                />
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    setRevealedNsec(null);
                    setNsecOpen(false);
                    setNsecStep(1);
                    setNsecAck(false);
                  }}
                >
                  Hide &amp; Close
                </Button>
              </div>
            </div>
          ) : nsecStep === 1 ? (
            <div className="space-y-4">
              <StepIndicator step={1} />
              <div
                className="rounded-xl border p-3 space-y-1.5"
                style={{
                  backgroundColor: 'var(--danger-soft)',
                  borderColor: 'var(--danger-border)',
                }}
              >
                <p className="text-xs font-semibold" style={{ color: 'var(--danger-text)' }}>
                  High-risk plaintext export
                </p>
                <p
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--danger-text)' }}
                >
                  Plaintext <code className="font-mono">nsec</code> keys have no password
                  protection. Never paste them into websites or share screenshots. Prefer NIP-49
                  encrypted backups when possible.
                </p>
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={nsecAck}
                  onChange={(e) => setNsecAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  I am in a private space and understand anyone with this nsec permanently controls
                  my Nostr identity.
                </span>
              </label>
              <div className="flex gap-2">
                <Button variant="secondary" fullWidth onClick={() => setNsecOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  fullWidth
                  disabled={!nsecAck}
                  onClick={() => setNsecStep(2)}
                >
                  Continue
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleRevealNsec(e)} className="space-y-4">
              <StepIndicator step={2} />
              <Field label="Vault Password" htmlFor="mill-nostr-nsec-pass">
                <Input
                  id="mill-nostr-nsec-pass"
                  type="password"
                  value={nsecPassword}
                  onChange={(e) => setNsecPassword(e.target.value)}
                  placeholder="Enter your Mill vault password"
                  hasError={Boolean(nsecError)}
                  autoFocus
                />
              </Field>
              {nsecError && <ErrorText>{nsecError}</ErrorText>}
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    setNsecStep(1);
                    setNsecError(null);
                  }}
                >
                  Back
                </Button>
                <Button type="submit" variant="danger" fullWidth loading={busy}>
                  Reveal nsec
                </Button>
              </div>
            </form>
          )}
        </Modal>

        {/* NIP-49 Export Modal (2-step double confirm) */}
        <Modal
          open={nip49Open}
          onClose={() => {
            setNip49Open(false);
            setExportedNip49(null);
            setNip49Pass('');
            setNip49Confirm('');
            setNip49Step(1);
            setNip49Ack(false);
          }}
          title="Export NIP-49 (ncryptsec)"
          subtitle="Encrypts this Nostr key using NIP-49 scrypt + XChaCha20-Poly1305."
        >
          {exportedNip49 ? (
            <div className="space-y-3">
              <code
                className="block break-all rounded-xl border px-3 py-2.5 font-mono text-[11px]"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-strong)',
                }}
              >
                {exportedNip49}
              </code>
              <div className="flex gap-2">
                <CopyButton
                  value={exportedNip49}
                  label="Copy ncryptsec"
                  onCopied={() => pushToast('ncryptsec copied to clipboard', 'success')}
                />
                <Button
                  variant="primary"
                  fullWidth
                  onClick={() => {
                    setExportedNip49(null);
                    setNip49Open(false);
                    setNip49Step(1);
                    setNip49Ack(false);
                  }}
                >
                  Done
                </Button>
              </div>
            </div>
          ) : nip49Step === 1 ? (
            <form onSubmit={handleNip49Step1} className="space-y-4">
              <StepIndicator step={1} />
              <Field
                label="Backup Passphrase"
                htmlFor="mill-nostr-nip49-pass"
                hint="Choose at least 8 characters. Keep this passphrase separate from the backup string."
              >
                <Input
                  id="mill-nostr-nip49-pass"
                  type="password"
                  value={nip49Pass}
                  onChange={(e) => {
                    setNip49Pass(e.target.value);
                    if (nip49Error) setNip49Error(null);
                  }}
                  placeholder="At least 8 characters"
                  hasError={Boolean(nip49Error)}
                  autoFocus
                />
              </Field>
              <Field label="Confirm Passphrase" htmlFor="mill-nostr-nip49-confirm">
                <Input
                  id="mill-nostr-nip49-confirm"
                  type="password"
                  value={nip49Confirm}
                  onChange={(e) => {
                    setNip49Confirm(e.target.value);
                    if (nip49Error) setNip49Error(null);
                  }}
                  placeholder="Re-enter passphrase"
                  hasError={Boolean(nip49Error)}
                />
              </Field>
              {nip49Error && <ErrorText>{nip49Error}</ErrorText>}
              <div className="flex gap-2">
                <Button variant="secondary" fullWidth onClick={() => setNip49Open(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" fullWidth>
                  Review Export
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleExportNip49(e)} className="space-y-4">
              <StepIndicator step={2} />
              <div
                className="rounded-xl border p-3 space-y-1.5 text-[11px]"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-secondary)',
                }}
              >
                <p className="font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Confirm encrypted export
                </p>
                <p>
                  Identity: <strong style={{ color: 'var(--text-strong)' }}>{activeDisplayTitle}</strong>
                </p>
                <p className="font-mono text-[10px]">
                  {shortenKey(activeNostrIdentity.npub, 16, 10)}
                </p>
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={nip49Ack}
                  onChange={(e) => setNip49Ack(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
                />
                <span
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  I have stored this passphrase separately and understand that losing it makes the
                  encrypted backup unrecoverable.
                </span>
              </label>
              {nip49Error && <ErrorText>{nip49Error}</ErrorText>}
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    setNip49Step(1);
                    setNip49Error(null);
                  }}
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  disabled={!nip49Ack}
                  loading={busy}
                >
                  Encrypt &amp; Export
                </Button>
              </div>
            </form>
          )}
        </Modal>

        {/* Paper Backup PDF Modal (2-step double confirm) */}
        <Modal
          open={pdfOpen}
          onClose={() => {
            setPdfOpen(false);
            setPdfPassword('');
            setPdfStep(1);
            setPdfAck(false);
            setPdfError(null);
          }}
          title="Nostr Paper Backup PDF"
          subtitle="Generates a printable offline backup sheet with scannable QR codes."
        >
          {pdfStep === 1 ? (
            <form onSubmit={handlePdfStep1} className="space-y-4">
              <StepIndicator step={1} />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPdfMode('ncryptsec');
                    setPdfPassword('');
                    setPdfError(null);
                  }}
                  className="rounded-xl border p-2.5 text-left cursor-pointer"
                  style={{
                    backgroundColor:
                      pdfMode === 'ncryptsec' ? 'var(--accent-soft)' : 'var(--surface-soft)',
                    borderColor:
                      pdfMode === 'ncryptsec' ? 'var(--accent-border)' : 'var(--border-default)',
                  }}
                >
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                    Encrypted (NIP-49)
                  </p>
                  <p className="text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                    Recommended · passphrase QR
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPdfMode('nsec');
                    setPdfPassword('');
                    setPdfError(null);
                  }}
                  className="rounded-xl border p-2.5 text-left cursor-pointer"
                  style={{
                    backgroundColor:
                      pdfMode === 'nsec' ? 'var(--danger-soft)' : 'var(--surface-soft)',
                    borderColor:
                      pdfMode === 'nsec' ? 'var(--danger-border)' : 'var(--border-default)',
                  }}
                >
                  <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                    Plaintext (nsec)
                  </p>
                  <p className="text-[10px]" style={{ color: 'var(--danger-text)' }}>
                    Unencrypted · high risk
                  </p>
                </button>
              </div>

              <Field
                label={pdfMode === 'ncryptsec' ? 'NIP-49 Passphrase' : 'Vault Password'}
                htmlFor="mill-nostr-pdf-pass"
                hint={
                  pdfMode === 'ncryptsec'
                    ? 'Write this passphrase separately from the printed page.'
                    : 'Required to authorize printing a plaintext nsec QR.'
                }
              >
                <Input
                  id="mill-nostr-pdf-pass"
                  type="password"
                  value={pdfPassword}
                  onChange={(e) => {
                    setPdfPassword(e.target.value);
                    if (pdfError) setPdfError(null);
                  }}
                  placeholder={
                    pdfMode === 'ncryptsec' ? 'At least 8 characters' : 'Your Mill vault password'
                  }
                  hasError={Boolean(pdfError)}
                />
              </Field>
              {pdfError && <ErrorText>{pdfError}</ErrorText>}
              <div className="flex gap-2">
                <Button variant="secondary" fullWidth onClick={() => setPdfOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" fullWidth>
                  Review PDF
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleDownloadPdf(e)} className="space-y-4">
              <StepIndicator step={2} />
              <div
                className="rounded-xl border p-3 space-y-1.5 text-[11px]"
                style={{
                  backgroundColor:
                    pdfMode === 'nsec' ? 'var(--danger-soft)' : 'var(--surface-soft)',
                  borderColor:
                    pdfMode === 'nsec' ? 'var(--danger-border)' : 'var(--border-default)',
                  color: pdfMode === 'nsec' ? 'var(--danger-text)' : 'var(--text-secondary)',
                }}
              >
                <p
                  className="font-semibold"
                  style={{
                    color: pdfMode === 'nsec' ? 'var(--danger-text)' : 'var(--text-strong)',
                  }}
                >
                  {pdfMode === 'ncryptsec'
                    ? 'Ready to generate encrypted NIP-49 PDF'
                    : 'Ready to generate plaintext nsec PDF'}
                </p>
                <p>
                  Identity: <strong>{activeDisplayTitle}</strong>
                </p>
                <p className="text-pretty">
                  {pdfMode === 'ncryptsec'
                    ? 'The PDF will contain your npub and scrypt-encrypted ncryptsec QR code.'
                    : 'Anyone holding this printed page or file can take full control of your Nostr identity.'}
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
                  I will print or store this PDF offline and delete the temporary browser download
                  immediately after.
                </span>
              </label>
              {pdfError && <ErrorText>{pdfError}</ErrorText>}
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    setPdfStep(1);
                    setPdfError(null);
                  }}
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  variant={pdfMode === 'nsec' ? 'danger' : 'primary'}
                  fullWidth
                  disabled={!pdfAck}
                  loading={busy}
                >
                  Download PDF
                </Button>
              </div>
            </form>
          )}
        </Modal>

        {/* Delete Confirm Modal (2-step double confirm) */}
        <Modal
          open={deleteOpen}
          onClose={() => {
            setDeleteOpen(false);
            setDeleteStep(1);
            setDeleteAck(false);
            setDeleteConfirmText('');
          }}
          title="Delete Nostr Identity"
          subtitle="Two-step confirmation required. This permanently deletes the key from your Mill vault."
        >
          {deleteStep === 1 ? (
            <div className="space-y-4">
              <StepIndicator step={1} />
              <div
                className="rounded-xl border p-3 space-y-1.5"
                style={{
                  backgroundColor: 'var(--danger-soft)',
                  borderColor: 'var(--danger-border)',
                }}
              >
                <p className="text-xs font-semibold" style={{ color: 'var(--danger-text)' }}>
                  You are about to remove &ldquo;{activeDisplayTitle}&rdquo;
                </p>
                <p
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--danger-text)' }}
                >
                  All site signing permissions for this key will be purged. Without an exported
                  nsec or ncryptsec backup, this identity can never be recovered.
                </p>
              </div>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteAck}
                  onChange={(e) => setDeleteAck(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--danger-text)]"
                />
                <span
                  className="text-[11px] leading-relaxed text-pretty"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  I have verified my backup (or no longer need this key) and understand deletion
                  cannot be undone.
                </span>
              </label>
              <div className="flex gap-2">
                <Button variant="secondary" fullWidth onClick={() => setDeleteOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="danger"
                  fullWidth
                  disabled={!deleteAck}
                  onClick={() => setDeleteStep(2)}
                >
                  Continue
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleDeleteIdentity(e)} className="space-y-4">
              <StepIndicator step={2} />
              <Field
                label="Type DELETE to confirm"
                htmlFor="mill-nostr-delete-confirm"
                hint={`Permanently deletes "${activeDisplayTitle}" (${shortenKey(activeNostrIdentity.npub, 10, 6)}).`}
              >
                <Input
                  id="mill-nostr-delete-confirm"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="DELETE"
                  autoComplete="off"
                  autoFocus
                />
              </Field>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  fullWidth
                  onClick={() => {
                    setDeleteStep(1);
                    setDeleteConfirmText('');
                  }}
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  fullWidth
                  disabled={deleteConfirmText.trim().toUpperCase() !== 'DELETE'}
                  loading={busy}
                >
                  Delete Forever
                </Button>
              </div>
            </form>
          )}
        </Modal>
      </div>
    );
  }

  // =========================================================================
  // MAIN VIEW: Identities, Kind 0 Profile, Sidecar Relays, Site Permissions
  // =========================================================================
  return (
    <div className="space-y-3">
      {/* Uncramped Header & Identity Switcher */}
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
            <span
              className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] leading-none"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-subtle)',
              }}
            >
              {nostrIdentities.length} {nostrIdentities.length === 1 ? 'key' : 'keys'}
            </span>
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
                / NIP-49 key to automatically sync your <code className="font-mono">kind:0</code>{' '}
                profile.
              </p>
            </div>
            <div className="flex flex-col gap-2 pt-1">
              <Button variant="primary" size="md" fullWidth onClick={() => openAddModal('create')}>
                <Plus className="h-4 w-4 shrink-0" />
                <span>Create Identity</span>
              </Button>
              <Button
                variant="secondary"
                size="md"
                fullWidth
                onClick={() => openAddModal('import')}
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>Import Key</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="space-y-1.5">
              {nostrIdentities.map((idItem, index) => {
                const selected = idItem.id === activeNostrIdentity?.id;
                const rowLabel =
                  idItem.profile?.displayName || idItem.profile?.name || idItem.name;
                return (
                  <div
                    key={idItem.id}
                    className="flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 transition-colors"
                    style={{
                      backgroundColor: selected ? 'var(--accent-soft)' : 'var(--surface-soft)',
                      borderColor: selected ? 'var(--accent-border)' : 'var(--border-default)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => void handleSelectIdentity(idItem.id)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left cursor-pointer"
                    >
                      <IdentityAvatar
                        picture={idItem.profile?.picture}
                        label={rowLabel}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="truncate text-xs font-semibold"
                            style={{ color: 'var(--text-strong)' }}
                          >
                            {rowLabel}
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
                          {idItem.profile?.nip05 || shortenKey(idItem.npub, 12, 8)}
                        </p>
                      </div>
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

            <Button
              variant="secondary"
              size="sm"
              fullWidth
              onClick={() => openAddModal('create')}
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Add or Import Identity</span>
            </Button>
          </div>
        )}
      </Card>

      {/* Active Identity Profile Card */}
      {activeNostrIdentity && (
        <>
          <Card className="space-y-3 overflow-hidden">
            <ProfileBannerImage
              banner={activeProfile?.banner}
              alt={`${activeDisplayTitle} banner`}
            />
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex min-w-0 items-start gap-2.5">
                <IdentityAvatar
                  picture={activeProfile?.picture}
                  label={activeDisplayTitle}
                  size="md"
                />
                <div className="min-w-0 space-y-1">
                  <p
                    className="truncate text-sm font-semibold leading-snug"
                    style={{ color: 'var(--text-strong)' }}
                  >
                    {activeDisplayTitle}
                  </p>
                  {activeHandle || activeProfile?.nip05 ? (
                    <p
                      className="truncate font-mono text-[10px]"
                      style={{ color: 'var(--text-subtle)' }}
                    >
                      {[activeHandle, activeProfile?.nip05].filter(Boolean).join(' \u00b7 ')}
                    </p>
                  ) : null}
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
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <IconButton
                  label="Refresh profile from relays"
                  disabled={refreshingProfile}
                  onClick={() => void handleRefreshProfile()}
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshingProfile ? 'animate-spin' : ''}`}
                  />
                </IconButton>
                <IconButton label="Show npub QR code" onClick={() => setQrOpen(true)}>
                  <QrCode className="h-3.5 w-3.5" />
                </IconButton>
              </div>
            </div>

            {activeProfile?.about ? (
              <p
                className="text-[11px] leading-relaxed text-pretty"
                style={{ color: 'var(--text-secondary)' }}
              >
                {activeProfile.about}
              </p>
            ) : (
              <p
                className="text-[11px] leading-relaxed text-pretty"
                style={{ color: 'var(--text-subtle)' }}
              >
                No profile details set yet. Edit your profile to publish a name, bio, and photo to
                your relays.
              </p>
            )}

            {(activeProfile?.lud16 || activeProfile?.website) && (
              <div className="flex flex-wrap items-center gap-1.5">
                {activeProfile.lud16 && (
                  <span
                    className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px]"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Zap className="h-2.5 w-2.5 shrink-0" style={{ color: 'var(--accent-strong)' }} />
                    <span className="truncate max-w-[180px]">{activeProfile.lud16}</span>
                  </span>
                )}
                {activeProfile.website && (
                  <a
                    href={activeProfile.website}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] hover:underline"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                    <span className="truncate max-w-[160px]">
                      {formatWebsiteHost(activeProfile.website)}
                    </span>
                  </a>
                )}
              </div>
            )}

            {/* Public Key Row */}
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

            {/* Clean Stacked Actions: Edit Profile + Manage Key Second View */}
            <div className="flex flex-col gap-2">
              <Button variant="secondary" size="md" fullWidth onClick={openProfileEditor}>
                <UserPen className="h-3.5 w-3.5 shrink-0" />
                <span>Edit Profile</span>
              </Button>
              <button
                type="button"
                onClick={() => setSubview('security')}
                className="flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors cursor-pointer hover:brightness-110"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <KeyRound
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--text-secondary)' }}
                  />
                  <div className="min-w-0">
                    <p
                      className="text-xs font-semibold leading-snug"
                      style={{ color: 'var(--text-strong)' }}
                    >
                      Manage Key
                    </p>
                    <p
                      className="text-[10px] leading-snug"
                      style={{ color: 'var(--text-subtle)' }}
                    >
                      Backups, export, and removal
                    </p>
                  </div>
                </div>
                <ChevronRight
                  className="h-4 w-4 shrink-0"
                  style={{ color: 'var(--text-subtle)' }}
                />
              </button>
            </div>
          </Card>

          {/* Relay Preferences (Sidecar-aligned + Suggestions + Curation Info) */}
          <Card className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Globe className="h-3.5 w-3.5" style={{ color: 'var(--text-subtle)' }} />
                <h3
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Relays
                </h3>
              </div>
              <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                {relayEntries.length} configured
              </span>
            </div>

            {relayEntries.length === 0 ? (
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
                No relays configured yet. Pick from suggested relays below or enter a custom{' '}
                <code className="font-mono">wss://</code> relay URL.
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

            {/* Add custom relay */}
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

            {/* Save & Publish Relay List actions (stacked cleanly) */}
            <div className="flex flex-col gap-2">
              {relaysDirty && (
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  loading={busy}
                  onClick={() => void handleSaveRelays()}
                >
                  <Check className="h-3.5 w-3.5 shrink-0" />
                  <span>Save Relays Locally</span>
                </Button>
              )}
              <Button
                variant="secondary"
                size="md"
                fullWidth
                loading={publishingRelays}
                disabled={relayEntries.length === 0}
                onClick={() => void handlePublishRelays()}
              >
                <Send className="h-3.5 w-3.5 shrink-0" />
                <span>Publish Relay List (NIP-65)</span>
              </Button>
            </div>

            {/* Suggested Relays (Sidecar Pool) */}
            <div
              className="rounded-xl border p-2.5 space-y-2"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <button
                type="button"
                onClick={() => setSuggestionsOpen((v) => !v)}
                aria-expanded={suggestionsOpen}
                className="flex w-full items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <Compass
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--accent-strong)' }}
                  />
                  <span
                    className="text-[11px] font-semibold"
                    style={{ color: 'var(--text-strong)' }}
                  >
                    Suggested Relays ({availableSuggestions.length} more)
                  </span>
                </div>
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${suggestionsOpen ? 'rotate-180' : ''}`}
                  style={{ color: 'var(--text-subtle)' }}
                />
              </button>

              {suggestionsOpen ? (
                <div
                  className="space-y-2 pt-1.5 border-t"
                  style={{ borderColor: 'var(--border-default)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                      Curated from Sidecar&apos;s tested open relay pool
                    </span>
                    <button
                      type="button"
                      onClick={handleResetStarterRelays}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold cursor-pointer hover:underline shrink-0"
                      style={{ color: 'var(--accent-strong)' }}
                    >
                      <RotateCcw className="h-2.5 w-2.5" />
                      <span>Starter set</span>
                    </button>
                  </div>

                  {availableSuggestions.length === 0 ? (
                    <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                      All suggested relays are already in your list.
                    </p>
                  ) : (
                    <div className="space-y-1.5">
                      {availableSuggestions.map((item) => (
                        <div
                          key={item.url}
                          className="flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2"
                          style={{
                            backgroundColor: 'var(--surface-card)',
                            borderColor: 'var(--border-default)',
                          }}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className="truncate font-mono text-[11px] font-semibold"
                                style={{ color: 'var(--text-strong)' }}
                              >
                                {item.url.replace(/^wss:\/\//, '')}
                              </span>
                              <span
                                className="rounded px-1.5 py-0.5 text-[9px] font-semibold uppercase leading-none border"
                                style={{
                                  backgroundColor:
                                    item.tier === 'starter' || item.tier === 'reach'
                                      ? 'var(--accent-soft)'
                                      : 'var(--surface-soft)',
                                  borderColor:
                                    item.tier === 'starter' || item.tier === 'reach'
                                      ? 'var(--accent-border)'
                                      : 'var(--border-default)',
                                  color:
                                    item.tier === 'starter' || item.tier === 'reach'
                                      ? 'var(--accent-strong)'
                                      : 'var(--text-subtle)',
                                }}
                              >
                                {item.tierLabel}
                              </span>
                            </div>
                            <p
                              className="text-[10px] leading-snug text-pretty"
                              style={{ color: 'var(--text-subtle)' }}
                            >
                              {item.description}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleAddSuggestedRelay(item)}
                            className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold shrink-0 cursor-pointer hover:brightness-110"
                            style={{
                              backgroundColor: 'var(--surface-soft)',
                              borderColor: 'var(--border-default)',
                              color: 'var(--text-strong)',
                            }}
                          >
                            <Plus className="h-3 w-3" />
                            <span>Add</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : null}
            </div>

            {/* Relay Curation Explainer */}
            <RelayCurationInfo />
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
              <p
                className="text-[11px] leading-relaxed text-pretty"
                style={{ color: 'var(--text-subtle)' }}
              >
                No websites have been granted permissions for{' '}
                <span className="font-semibold" style={{ color: 'var(--text-secondary)' }}>
                  {activeDisplayTitle}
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

      {/* What is Nostr / Why Mill / Relay Curation Explainer */}
      <NostrExplainerCard defaultOpen={nostrIdentities.length === 0} />

      {/* Unified Add / Import Identity Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={addMode === 'create' ? 'Create Nostr Identity' : 'Import Nostr Key'}
        subtitle={
          addMode === 'create'
            ? 'Generates a new secp256k1 keypair with a balanced 3-relay starter set.'
            : 'Imports your key into the Mill vault and fetches kind:0 profile and NIP-65 relays.'
        }
      >
        <div className="space-y-4">
          {/* Clean Segmented Mode Switcher */}
          <div
            className="grid grid-cols-2 gap-1 rounded-xl border p-1"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setAddMode('create');
                setImportError(null);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: addMode === 'create' ? 'var(--surface-card)' : 'transparent',
                color: addMode === 'create' ? 'var(--accent-strong)' : 'var(--text-secondary)',
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New Keypair</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setAddMode('import');
                setImportError(null);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: addMode === 'import' ? 'var(--surface-card)' : 'transparent',
                color: addMode === 'import' ? 'var(--accent-strong)' : 'var(--text-secondary)',
              }}
            >
              <Download className="h-3.5 w-3.5" />
              <span>Import Key</span>
            </button>
          </div>

          {addMode === 'create' ? (
            <form onSubmit={(e) => void handleCreateIdentity(e)} className="space-y-4">
              <Field
                label="Identity Name"
                htmlFor="mill-nostr-create-name"
                trailing={
                  <span className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                    Optional
                  </span>
                }
                hint="You can edit and publish your full kind:0 profile right after creating."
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
                <Button variant="secondary" fullWidth onClick={() => setAddOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" fullWidth loading={busy}>
                  Create Identity
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={(e) => void handleImportIdentity(e)} className="space-y-3.5">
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
                  <span className="inline-flex flex-wrap items-center gap-1.5">
                    <span>Supports</span>
                    {(
                      [
                        { id: 'nsec', label: 'nsec1\u2026' },
                        { id: 'ncryptsec', label: 'ncryptsec1\u2026' },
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
                <div className="relative">
                  <Input
                    id="mill-nostr-import-secret"
                    type={showImportSecret ? 'text' : 'password'}
                    value={importSecret}
                    onChange={(e) => {
                      setImportSecret(e.target.value);
                      if (importError) setImportError(null);
                    }}
                    placeholder="Paste nsec1\u2026, ncryptsec1\u2026, or 64-hex"
                    className="h-9 pr-9 font-mono text-xs"
                    hasError={Boolean(importError || importPreviewState === 'error')}
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    autoFocus
                  />
                  <button
                    type="button"
                    aria-label={showImportSecret ? 'Hide private key' : 'Show private key'}
                    title={showImportSecret ? 'Hide key' : 'Show key'}
                    onClick={() => setShowImportSecret((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md cursor-pointer transition-opacity hover:opacity-80"
                    style={{ color: 'var(--text-subtle)' }}
                  >
                    {showImportSecret ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </Field>

              {isImportNip49 && (
                <Field label="NIP-49 Passphrase" htmlFor="mill-nostr-import-pass">
                  <div className="flex gap-1.5">
                    <Input
                      id="mill-nostr-import-pass"
                      type="password"
                      value={importNip49Pass}
                      onChange={(e) => {
                        setImportNip49Pass(e.target.value);
                        if (importError) setImportError(null);
                      }}
                      placeholder="Enter decryption passphrase"
                      className="h-9 text-xs"
                      hasError={Boolean(importError || importPreviewState === 'error')}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!importNip49Pass || importPreviewState === 'loading'}
                      onClick={() => void runImportKeyPreview(importSecret, importNip49Pass)}
                    >
                      Preview
                    </Button>
                  </div>
                </Field>
              )}

              {/* Live kind:0 Profile Preview (auto-read on key paste) */}
              {importPreviewState === 'loading' && (
                <div
                  className="flex items-center gap-2.5 rounded-xl border px-3 py-2.5"
                  style={{
                    backgroundColor: 'var(--surface-soft)',
                    borderColor: 'var(--border-default)',
                  }}
                >
                  <Spinner size="sm" />
                  <div className="min-w-0">
                    <p
                      className="text-xs font-semibold leading-snug"
                      style={{ color: 'var(--text-strong)' }}
                    >
                      Reading kind:0 profile from relays&hellip;
                    </p>
                    <p className="text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                      Checking profile metadata and NIP-65 relay list
                    </p>
                  </div>
                </div>
              )}

              {importPreviewState === 'error' && importPreviewError && (
                <div
                  className="rounded-xl border px-3 py-2 text-[11px] leading-relaxed"
                  style={{
                    backgroundColor: 'var(--danger-soft)',
                    borderColor: 'var(--danger-border)',
                    color: 'var(--danger-text)',
                  }}
                >
                  {importPreviewError}
                </div>
              )}

              {importPreviewState === 'ready' && importPreview && (
                <div
                  className="rounded-xl border p-3 space-y-2"
                  style={{
                    backgroundColor: importPreview.alreadyImported
                      ? 'var(--warning-soft)'
                      : 'var(--surface-soft)',
                    borderColor: importPreview.alreadyImported
                      ? 'var(--warning-border)'
                      : 'var(--accent-border)',
                  }}
                >
                  {(() => {
                    const p = importPreview.profile;
                    const title = p?.displayName || p?.name || 'No kind:0 profile found yet';
                    const handle =
                      p?.name && p.name !== title ? `@${p.name}` : null;
                    const subline = [handle, p?.nip05].filter(Boolean).join(' \u00b7 ');
                    const relayCount = importPreview.relays
                      ? Object.keys(importPreview.relays).length
                      : 0;
                    return (
                      <>
                        <div className="flex items-start gap-2.5">
                          <IdentityAvatar
                            picture={p?.picture}
                            label={p?.displayName || p?.name || importPreview.npub.slice(4, 6)}
                            size="md"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center justify-between gap-1.5">
                              <p
                                className="truncate text-xs font-semibold leading-snug"
                                style={{ color: 'var(--text-strong)' }}
                              >
                                {title}
                              </p>
                              <span
                                className="shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase leading-none"
                                style={{
                                  backgroundColor: importPreview.alreadyImported
                                    ? 'var(--surface-card)'
                                    : p
                                      ? 'var(--accent-soft)'
                                      : 'var(--surface-card)',
                                  borderColor: importPreview.alreadyImported
                                    ? 'var(--warning-border)'
                                    : p
                                      ? 'var(--accent-border)'
                                      : 'var(--border-default)',
                                  color: importPreview.alreadyImported
                                    ? 'var(--warning-text)'
                                    : p
                                      ? 'var(--accent-strong)'
                                      : 'var(--text-subtle)',
                                }}
                              >
                                {importPreview.alreadyImported
                                  ? 'In vault'
                                  : p
                                    ? 'kind:0'
                                    : 'Valid key'}
                              </span>
                            </div>
                            {subline ? (
                              <p
                                className="truncate font-mono text-[10px]"
                                style={{ color: 'var(--text-subtle)' }}
                              >
                                {subline}
                              </p>
                            ) : null}
                            <p
                              className="truncate font-mono text-[10px]"
                              style={{ color: 'var(--text-subtle)' }}
                            >
                              {shortenKey(importPreview.npub, 12, 8)}
                            </p>
                          </div>
                        </div>

                        {p?.about ? (
                          <p
                            className="text-[11px] leading-relaxed line-clamp-2 text-pretty"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {p.about}
                          </p>
                        ) : !p ? (
                          <p
                            className="text-[10.5px] leading-relaxed text-pretty"
                            style={{ color: 'var(--text-subtle)' }}
                          >
                            No published profile found on indexers yet. You can edit and publish
                            your <code className="font-mono">kind:0</code> right after importing.
                          </p>
                        ) : null}

                        <div
                          className="flex flex-wrap items-center justify-between gap-1.5 pt-1 border-t"
                          style={{ borderColor: 'var(--border-default)' }}
                        >
                          <span
                            className="inline-flex items-center gap-1 font-mono text-[10px]"
                            style={{ color: 'var(--text-subtle)' }}
                          >
                            <Globe className="h-3 w-3 shrink-0" />
                            <span>
                              {relayCount > 0
                                ? `${relayCount} NIP-65 ${relayCount === 1 ? 'relay' : 'relays'} found`
                                : '3 Sidecar starter relays'}
                            </span>
                          </span>
                          {importPreview.alreadyImported ? (
                            <span
                              className="text-[10px] font-semibold"
                              style={{ color: 'var(--warning-text)' }}
                            >
                              Already imported
                            </span>
                          ) : p?.lud16 ? (
                            <span
                              className="inline-flex items-center gap-1 truncate max-w-[140px] font-mono text-[10px]"
                              style={{ color: 'var(--text-subtle)' }}
                            >
                              <Zap
                                className="h-2.5 w-2.5 shrink-0"
                                style={{ color: 'var(--accent-strong)' }}
                              />
                              <span className="truncate">{p.lud16}</span>
                            </span>
                          ) : null}
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}

              <Field
                label="Local Label"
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
                  className="h-9 text-xs"
                  placeholder={
                    importPreview?.profile?.displayName || importPreview?.profile?.name
                      ? `${importPreview.profile.displayName || importPreview.profile.name} (from kind:0)`
                      : 'Auto-filled from kind:0 profile'
                  }
                />
              </Field>

              {importError && <ErrorText>{importError}</ErrorText>}

              <div className="flex gap-2 pt-1">
                <Button variant="secondary" fullWidth onClick={() => setAddOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  loading={busy}
                  disabled={
                    Boolean(importPreview?.alreadyImported) || importPreviewState === 'error'
                  }
                >
                  {busy ? 'Importing\u2026' : 'Import Identity'}
                </Button>
              </div>
            </form>
          )}
        </div>
      </Modal>

      {/* Profile Editor Modal */}
      <Modal
        open={editProfileOpen}
        onClose={() => {
          if (uploadingBlossom) return;
          setPendingBlossomUpload(null);
          setBlossomError(null);
          setEditProfileOpen(false);
        }}
        title="Edit Profile"
        subtitle="Update your public Nostr profile and publish it to your relays."
      >
        <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-3">
          {/* Hidden file inputs for click-to-upload banner & profile photo */}
          <input
            ref={bannerInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => void handlePickProfileImage('banner', e)}
          />
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="hidden"
            onChange={(e) => void handlePickProfileImage('avatar', e)}
          />

          {/* Click-to-upload Banner + Overlapping Avatar Header */}
          {(() => {
            const bannerPreviewSrc =
              pendingBlossomUpload?.purpose === 'banner'
                ? pendingBlossomUpload.previewDataUrl
                : profileBanner.trim().startsWith('https://') && !editBannerFailed
                  ? profileBanner.trim()
                  : null;
            const avatarPreviewSrc =
              pendingBlossomUpload?.purpose === 'avatar'
                ? pendingBlossomUpload.previewDataUrl
                : profilePicture.trim().startsWith('https://') && !editAvatarFailed
                  ? profilePicture.trim()
                  : null;
            const previewTitle =
              profileDisplayName.trim() || profileName.trim() || activeDisplayTitle;
            const initial = (previewTitle.trim().charAt(0) || 'N').toUpperCase();

            return (
              <div className="space-y-1.5">
                <div className="relative">
                  <button
                    type="button"
                    disabled={preparingBlossom || uploadingBlossom}
                    onClick={() => bannerInputRef.current?.click()}
                    aria-label="Upload banner image"
                    className="group relative flex h-20 w-full items-center justify-center overflow-hidden rounded-xl border transition-colors cursor-pointer disabled:opacity-60"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      borderColor:
                        pendingBlossomUpload?.purpose === 'banner'
                          ? 'var(--accent-border)'
                          : 'var(--border-default)',
                    }}
                  >
                    {bannerPreviewSrc ? (
                      <img
                        src={bannerPreviewSrc}
                        alt="Profile banner preview"
                        className="h-full w-full object-cover"
                        referrerPolicy="no-referrer"
                        onError={() => setEditBannerFailed(true)}
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1 px-3 text-center">
                        <Camera
                          className="h-4 w-4"
                          style={{ color: 'var(--text-subtle)' }}
                        />
                        <span
                          className="text-[11px] font-medium"
                          style={{ color: 'var(--text-subtle)' }}
                        >
                          Add banner image
                        </span>
                      </div>
                    )}
                    <span
                      className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-opacity group-hover:opacity-100"
                      style={{
                        backgroundColor: 'var(--surface-card)',
                        borderColor: 'var(--border-default)',
                        color: 'var(--text-strong)',
                      }}
                    >
                      <Camera className="h-3 w-3 shrink-0" />
                      <span>{bannerPreviewSrc ? 'Change' : 'Upload'}</span>
                    </span>
                  </button>

                  {/* Overlapping clickable profile photo */}
                  <div className="relative z-10 flex items-end gap-2.5 px-2.5 -mt-7">
                    <button
                      type="button"
                      disabled={preparingBlossom || uploadingBlossom}
                      onClick={() => avatarInputRef.current?.click()}
                      aria-label="Upload profile picture"
                      className="group relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 font-semibold text-base cursor-pointer disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--accent-soft)',
                        borderColor:
                          pendingBlossomUpload?.purpose === 'avatar'
                            ? 'var(--accent)'
                            : 'var(--surface-card)',
                        color: 'var(--accent-strong)',
                      }}
                    >
                      <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full">
                        {avatarPreviewSrc ? (
                          <img
                            src={avatarPreviewSrc}
                            alt="Profile picture preview"
                            className="h-full w-full object-cover"
                            referrerPolicy="no-referrer"
                            onError={() => setEditAvatarFailed(true)}
                          />
                        ) : (
                          <span>{initial}</span>
                        )}
                      </span>
                      <span
                        className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border"
                        style={{
                          backgroundColor: 'var(--surface-card)',
                          borderColor: 'var(--border-hover)',
                          color: 'var(--text-strong)',
                        }}
                      >
                        <Camera className="h-2.5 w-2.5" />
                      </span>
                    </button>

                    <div className="min-w-0 flex-1 pb-0.5 pt-7">
                      <p
                        className="truncate text-xs font-semibold leading-snug"
                        style={{ color: 'var(--text-strong)' }}
                      >
                        {previewTitle}
                      </p>
                      <p
                        className="text-[10px] leading-snug"
                        style={{ color: 'var(--text-subtle)' }}
                      >
                        Click banner or photo to upload via nostr.build
                      </p>
                    </div>
                  </div>
                </div>

                {preparingBlossom ? (
                  <div
                    className="flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px]"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <Spinner size="sm" />
                    <span>Preparing image and stripping metadata&hellip;</span>
                  </div>
                ) : null}

                {/* Explicit Blossom Upload Approval Card */}
                {pendingBlossomUpload ? (
                  <div
                    className="rounded-xl border p-3 space-y-2.5"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      borderColor: 'var(--accent-border)',
                    }}
                  >
                    <div className="flex items-center gap-2.5">
                      <img
                        src={pendingBlossomUpload.previewDataUrl}
                        alt="Pending upload preview"
                        className={`shrink-0 border object-cover ${
                          pendingBlossomUpload.purpose === 'avatar'
                            ? 'h-10 w-10 rounded-full'
                            : 'h-10 w-16 rounded-lg'
                        }`}
                        style={{ borderColor: 'var(--border-default)' }}
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <Upload
                            className="h-3 w-3 shrink-0"
                            style={{ color: 'var(--accent-strong)' }}
                          />
                          <p
                            className="truncate text-xs font-semibold"
                            style={{ color: 'var(--text-strong)' }}
                          >
                            Approve{' '}
                            {pendingBlossomUpload.purpose === 'avatar' ? 'photo' : 'banner'} upload
                          </p>
                        </div>
                        <p
                          className="truncate font-mono text-[10px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {formatByteSize(pendingBlossomUpload.sizeBytes)} &middot;{' '}
                          {pendingBlossomUpload.mimeType.replace('image/', '').toUpperCase()}
                          {pendingBlossomUpload.strippedExif ? ' \u00b7 EXIF stripped' : ''}
                        </p>
                      </div>
                    </div>

                    <p
                      className="text-[11px] leading-relaxed text-pretty"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Mill will sign a one-time Blossom upload authorization with your active Nostr
                      key and publish this image publicly to{' '}
                      <code className="font-mono">blossom.nostr.build</code>.
                    </p>

                    {blossomError ? <ErrorText>{blossomError}</ErrorText> : null}

                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        fullWidth
                        disabled={uploadingBlossom}
                        onClick={() => {
                          setPendingBlossomUpload(null);
                          setBlossomError(null);
                        }}
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        fullWidth
                        loading={uploadingBlossom}
                        onClick={() => void handleApproveBlossomUpload()}
                      >
                        <Upload className="h-3.5 w-3.5 shrink-0" />
                        <span>Approve &amp; Upload</span>
                      </Button>
                    </div>
                  </div>
                ) : blossomError ? (
                  <ErrorText>{blossomError}</ErrorText>
                ) : null}
              </div>
            );
          })()}

          {/* Primary Profile Fields */}
          <Field label="Display Name" htmlFor="mill-nostr-prof-display">
            <Input
              id="mill-nostr-prof-display"
              value={profileDisplayName}
              onChange={(e) => setProfileDisplayName(e.target.value)}
              placeholder="e.g. Satoshi Nakamoto"
              maxLength={80}
              className="h-9 text-xs"
            />
          </Field>

          <Field label="Username" htmlFor="mill-nostr-prof-name">
            <Input
              id="mill-nostr-prof-name"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="e.g. satoshi"
              maxLength={80}
              className="h-9 text-xs"
            />
          </Field>

          <Field label="Bio" htmlFor="mill-nostr-prof-about">
            <Textarea
              id="mill-nostr-prof-about"
              rows={2}
              value={profileAbout}
              onChange={(e) => setProfileAbout(e.target.value)}
              placeholder="Tell people what you are working on"
              maxLength={600}
              className="text-xs"
            />
          </Field>

          {/* Folded Secondary Options: NIP-05, Lightning, Website, Image URLs */}
          {(() => {
            const populatedCount = [
              profileNip05,
              profileLud16,
              profileWebsite,
              profilePicture,
              profileBanner,
            ].filter((v) => v.trim().length > 0).length;

            return (
              <div
                className="rounded-xl border"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setMoreProfileOpen((v) => !v)}
                  aria-expanded={moreProfileOpen}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left cursor-pointer"
                >
                  <div className="min-w-0">
                    <p
                      className="text-xs font-semibold leading-snug"
                      style={{ color: 'var(--text-strong)' }}
                    >
                      More Details
                    </p>
                    <p
                      className="text-[10px] leading-snug"
                      style={{ color: 'var(--text-subtle)' }}
                    >
                      NIP-05, Lightning address, website, and image URLs
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {populatedCount > 0 ? (
                      <span
                        className="rounded-md border px-1.5 py-0.5 font-mono text-[10px] leading-none"
                        style={{
                          backgroundColor: 'var(--surface-card)',
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {populatedCount} set
                      </span>
                    ) : null}
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-150 ${
                        moreProfileOpen ? 'rotate-180' : ''
                      }`}
                      style={{ color: 'var(--text-subtle)' }}
                    />
                  </div>
                </button>

                {moreProfileOpen ? (
                  <div
                    className="space-y-3 border-t px-3 py-3"
                    style={{ borderColor: 'var(--border-default)' }}
                  >
                    <Field label="NIP-05 Verification" htmlFor="mill-nostr-prof-nip05">
                      <Input
                        id="mill-nostr-prof-nip05"
                        value={profileNip05}
                        onChange={(e) => setProfileNip05(e.target.value)}
                        placeholder="you@domain.com"
                        className="h-9 text-xs"
                      />
                    </Field>

                    <Field label="Lightning Address" htmlFor="mill-nostr-prof-lud16">
                      <Input
                        id="mill-nostr-prof-lud16"
                        value={profileLud16}
                        onChange={(e) => setProfileLud16(e.target.value)}
                        placeholder="you@getalby.com"
                        className="h-9 text-xs"
                      />
                    </Field>

                    <Field label="Website" htmlFor="mill-nostr-prof-website">
                      <Input
                        id="mill-nostr-prof-website"
                        value={profileWebsite}
                        onChange={(e) => {
                          setProfileWebsite(e.target.value);
                          if (profileError) setProfileError(null);
                        }}
                        placeholder="https://yoursite.com"
                        className="h-9 text-xs"
                      />
                    </Field>

                    <Field label="Avatar URL" htmlFor="mill-nostr-prof-picture">
                      <Input
                        id="mill-nostr-prof-picture"
                        value={profilePicture}
                        onChange={(e) => {
                          setProfilePicture(e.target.value);
                          if (profileError) setProfileError(null);
                        }}
                        placeholder="https://blossom.nostr.build/..."
                        className="h-9 font-mono text-xs"
                      />
                    </Field>

                    <Field label="Banner URL" htmlFor="mill-nostr-prof-banner">
                      <Input
                        id="mill-nostr-prof-banner"
                        value={profileBanner}
                        onChange={(e) => {
                          setProfileBanner(e.target.value);
                          if (profileError) setProfileError(null);
                        }}
                        placeholder="https://blossom.nostr.build/..."
                        className="h-9 font-mono text-xs"
                      />
                    </Field>
                  </div>
                ) : null}
              </div>
            );
          })()}

          <label className="flex items-start gap-2.5 pt-0.5 cursor-pointer">
            <input
              type="checkbox"
              checked={profilePublish}
              onChange={(e) => setProfilePublish(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
            <span
              className="text-[11px] leading-relaxed text-pretty"
              style={{ color: 'var(--text-secondary)' }}
            >
              Publish profile update to my write relays and indexers
            </span>
          </label>

          {profileError && <ErrorText>{profileError}</ErrorText>}

          <div className="flex flex-col gap-2 pt-1">
            <Button
              type="submit"
              variant="primary"
              size="md"
              fullWidth
              loading={busy}
              disabled={uploadingBlossom}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span>{profilePublish ? 'Save & Publish Profile' : 'Save Profile Locally'}</span>
            </Button>
            <Button
              variant="secondary"
              size="md"
              fullWidth
              disabled={uploadingBlossom}
              onClick={() => {
                setPendingBlossomUpload(null);
                setBlossomError(null);
                setEditProfileOpen(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      </Modal>

      {/* npub QR Modal */}
      <Modal
        open={qrOpen}
        onClose={() => setQrOpen(false)}
        title="Public Key (npub)"
        subtitle="Safe to share so others can find and follow your Nostr identity."
      >
        {activeNostrIdentity && (
          <div className="flex flex-col items-center gap-3">
            <div
              className="rounded-xl border p-3"
              style={{
                backgroundColor: 'var(--surface-card)',
                borderColor: 'var(--border-default)',
              }}
            >
              <QRCodeSVG
                value={`nostr:${activeNostrIdentity.npub}`}
                size={180}
                bgColor={qrColors.bg}
                fgColor={qrColors.fg}
              />
            </div>
            <code
              className="w-full break-all rounded-lg border px-2.5 py-2 font-mono text-[10px]"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-strong)',
              }}
            >
              {activeNostrIdentity.npub}
            </code>
            <CopyButton
              value={activeNostrIdentity.npub}
              label="Copy npub"
              onCopied={() => pushToast('npub copied to clipboard', 'success')}
            />
          </div>
        )}
      </Modal>
    </div>
  );
}
