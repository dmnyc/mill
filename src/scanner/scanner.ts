import '../sidepanel/theme.css';
import { storageSessionSet, type ScannerPurpose } from '../lib/ext';
import { decodeScannedSeedPhrase } from '../lib/seed-qr';
import { extractNostrSecretFromText } from '../lib/nostr-secret-import';
import { parkScannedSecret } from '../lib/scanned-secret';
import { looksLikeScashToken, normalizeTokenInput } from '../ecash/token';
import { createDetector } from './detect';

export const STORAGE_KEY_SCANNED_QR = 'mill:scanned_qr';

/** Public (non-secret) scans: addresses. Secrets go through `parkScannedSecret`. */
export interface ScannedQrRecord {
  payload: string;
  purpose: ScannerPurpose;
  detectedAt: number;
}

const SCRUPLE_PAYLOAD_RE =
  /^(xsl1[0-9a-z]+|txsl1[0-9a-z]+|dxsl1[0-9a-z]+|xsl[12]:[0-9a-f]{64}|scruple:.+)$/i;
const HEX_SECRET_RE = /^[0-9a-f]{64}$/i;
const NOSTR_SECRET_PREFIX_RE = /^(nostr:)?(nsec1|ncryptsec1)/i;

/**
 * What a scan produced: a value to hand off, a code to refuse outright (the camera
 * stops), or a code that is the wrong kind (a hint is shown and scanning continues,
 * so the user can point the camera at the right code on the same sheet).
 */
type Verdict =
  | { kind: 'accept'; payload: string }
  | { kind: 'refuse'; status: string; message: string }
  | { kind: 'hint'; message: string };

interface PurposeCopy {
  title: string;
  subtitle: string;
  mode: string;
  ready: string;
  done: string;
  doneMessage: string;
}

const COPY: Record<ScannerPurpose, PurposeCopy> = {
  'scruple-address': {
    title: 'Scan an Address',
    subtitle: 'A Scruple address or multisig QR code',
    mode: 'Address',
    ready: 'Ready to scan a Scruple address QR code (xsl1… / txsl1… / dxsl1…).',
    done: 'Address Captured',
    doneMessage: 'Address handed off to the Mill side panel.',
  },
  'nostr-secret': {
    title: 'Scan a Nostr Key',
    subtitle: 'An nsec or encrypted ncryptsec QR code',
    mode: 'Nostr Key',
    ready: 'Ready to scan an nsec1… or NIP-49 ncryptsec1… QR code from a backup sheet.',
    done: 'Key Captured',
    doneMessage:
      'Key handed off to the Mill side panel. It is not shown here. Return to the side panel to finish importing.',
  },
  'seed-phrase': {
    title: 'Scan a Recovery Phrase',
    subtitle: 'A SeedQR or plain-text 24-word QR code',
    mode: 'Recovery Phrase',
    ready: 'Ready to scan a SeedQR or a QR code holding a 24-word recovery phrase.',
    done: 'Phrase Captured',
    doneMessage:
      'Recovery phrase handed off to the Mill side panel. It is not shown here. Return to the side panel to finish restoring.',
  },
  'ecash-token': {
    title: 'Scan an eCash Token',
    subtitle: 'A QR code holding a scashA token',
    mode: 'eCash Token',
    ready: 'Ready to scan an eCash token (scashA…).',
    done: 'Token Captured',
    doneMessage:
      'Token handed off to the Mill side panel. It is not shown here. Return to the side panel to claim it.',
  },
};

function parsePurpose(raw: string | null): ScannerPurpose {
  return raw === 'nostr-secret' || raw === 'seed-phrase' || raw === 'ecash-token'
    ? raw
    : 'scruple-address';
}

const purpose = parsePurpose(new URLSearchParams(window.location.search).get('purpose'));
const copy = COPY[purpose];

/** Pick the wanted code from everything in view. */
function judge(values: string[]): Verdict | null {
  if (values.length === 0) return null;

  if (purpose === 'scruple-address') {
    const address = values.find((v) => SCRUPLE_PAYLOAD_RE.test(v));
    if (address) return { kind: 'accept', payload: address };
    if (values.some((v) => NOSTR_SECRET_PREFIX_RE.test(v))) {
      return {
        kind: 'refuse',
        status: 'Rejected (Secret Key)',
        message:
          'That is a Nostr private key, not an address. Secret keys are never accepted when sending. Keep that sheet private.',
      };
    }
    return { kind: 'hint', message: 'That QR code is not a Scruple address.' };
  }

  if (purpose === 'nostr-secret') {
    for (const v of values) {
      const secret =
        extractNostrSecretFromText(v) ?? (HEX_SECRET_RE.test(v) ? v.toLowerCase() : null);
      if (secret) return { kind: 'accept', payload: secret };
    }
    if (values.some((v) => /^(nostr:)?npub1/i.test(v))) {
      return {
        kind: 'hint',
        message:
          'That is a public key (npub). Scan the private key QR code (nsec or ncryptsec) instead.',
      };
    }
    return {
      kind: 'hint',
      message: 'Expected an nsec1…, ncryptsec1… or 64-character hex Nostr key.',
    };
  }

  if (purpose === 'ecash-token') {
    const token = values.find(looksLikeScashToken);
    if (token) return { kind: 'accept', payload: normalizeTokenInput(token) };
    return { kind: 'hint', message: 'That QR code is not an eCash token.' };
  }

  // seed-phrase
  let error: string | null = null;
  for (const v of values) {
    try {
      return { kind: 'accept', payload: decodeScannedSeedPhrase(v) };
    } catch (err) {
      // Only worth reporting when the code looks like a phrase at all.
      if (/^[0-9]+$/.test(v) || /^[a-z]+(\s+[a-z]+){5,}$/i.test(v)) {
        error = err instanceof Error ? err.message : 'That QR code is not a valid recovery phrase.';
      }
    }
  }
  return {
    kind: 'hint',
    message: error ?? 'That QR code is not a recovery phrase.',
  };
}

async function handOff(payload: string): Promise<void> {
  if (purpose === 'scruple-address') {
    const record: ScannedQrRecord = {
      payload,
      purpose,
      detectedAt: Date.now(),
    };
    await storageSessionSet(STORAGE_KEY_SCANNED_QR, record);
    return;
  }
  await parkScannedSecret(purpose, payload);
}

const titleEl = document.getElementById('scanner-title');
const subtitleEl = document.getElementById('scanner-subtitle');
const videoEl = document.getElementById('scanner-video') as HTMLVideoElement | null;
const placeholderEl = document.getElementById('scanner-placeholder') as HTMLElement | null;
const statusEl = document.getElementById('scanner-status') as HTMLElement | null;
const toggleBtn = document.getElementById('scanner-toggle') as HTMLButtonElement | null;
const closeBtn = document.getElementById('scanner-close') as HTMLButtonElement | null;
const outputEl = document.getElementById('scanner-output') as HTMLElement | null;

let activeStream: MediaStream | null = null;
let scanTimer: number | null = null;

function setStatus(label: string): void {
  if (statusEl) statusEl.textContent = label;
}

function setOutput(text: string): void {
  if (outputEl) outputEl.textContent = text;
}

document.title = `Mill · ${copy.title}`;
if (titleEl) titleEl.textContent = copy.title;
if (subtitleEl) subtitleEl.textContent = copy.subtitle;
setStatus(copy.mode);
setOutput(copy.ready);

function stopCamera(): void {
  if (scanTimer !== null) {
    clearTimeout(scanTimer);
    scanTimer = null;
  }
  if (activeStream) {
    for (const track of activeStream.getTracks()) {
      track.stop();
    }
    activeStream = null;
  }
  if (videoEl) {
    videoEl.srcObject = null;
    videoEl.classList.add('hidden');
  }
  placeholderEl?.classList.remove('hidden');
  if (toggleBtn) toggleBtn.textContent = 'Enable Camera';
}

/** Pause between decode attempts: the JS fallback is too heavy to run on every frame. */
const SCAN_INTERVAL_MS = 150;

async function startCamera(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus('Unavailable');
    setOutput('Camera access is not available in this browser.');
    return;
  }

  try {
    setStatus('Requesting…');
    activeStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    });

    if (videoEl) {
      videoEl.srcObject = activeStream;
      await videoEl.play();
      videoEl.classList.remove('hidden');
    }
    placeholderEl?.classList.add('hidden');
    if (toggleBtn) toggleBtn.textContent = 'Stop Camera';
    setStatus('Scanning');
    setOutput(copy.ready);

    if (!videoEl) return;
    const detector = createDetector();
    const tick = async () => {
      if (!activeStream) return;
      try {
        const verdict = judge(await detector.detect(videoEl));
        if (verdict?.kind === 'accept') {
          await handOff(verdict.payload);
          stopCamera();
          setStatus(copy.done);
          // Never echo a secret back onto the screen.
          setOutput(
            purpose === 'scruple-address'
              ? `${verdict.payload}\n${copy.doneMessage}`
              : copy.doneMessage,
          );
          return;
        }
        if (verdict?.kind === 'refuse') {
          stopCamera();
          setStatus(verdict.status);
          setOutput(verdict.message);
          return;
        }
        if (verdict?.kind === 'hint') setOutput(verdict.message);
      } catch {
        // Keep scanning through transient frame errors.
      }
      if (activeStream) {
        scanTimer = window.setTimeout(() => void tick(), SCAN_INTERVAL_MS);
      }
    };
    void tick();
  } catch (err) {
    stopCamera();
    setStatus('Denied');
    setOutput(err instanceof Error ? err.message : 'Camera permission denied.');
  }
}

toggleBtn?.addEventListener('click', () => {
  if (activeStream) {
    stopCamera();
    setStatus('Stopped');
  } else {
    void startCamera();
  }
});

closeBtn?.addEventListener('click', () => {
  stopCamera();
  window.close();
});

window.addEventListener('beforeunload', () => {
  stopCamera();
});
