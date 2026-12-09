import '../sidepanel/theme.css';
import { storageSessionSet, type ScannerPurpose } from '../lib/ext';

export const STORAGE_KEY_SCANNED_QR = 'mill:scanned_qr';

export interface ScannedQrRecord {
  payload: string;
  purpose: ScannerPurpose;
  detectedAt: number;
}

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

const SCRUPLE_PAYLOAD_RE =
  /^(xsl1[0-9a-z]+|txsl1[0-9a-z]+|dxsl1[0-9a-z]+|xsl[12]:[0-9a-f]{64}|scruple:.+)$/i;
const NOSTR_SECRET_RE = /^(nsec1[0-9a-z]+|ncryptsec1[0-9a-z]+|[0-9a-f]{64})$/i;

const rawPurpose = new URLSearchParams(window.location.search).get('purpose');
const purpose: ScannerPurpose = rawPurpose === 'nostr-secret' ? 'nostr-secret' : 'scruple-address';

const videoEl = document.getElementById('scanner-video') as HTMLVideoElement | null;
const placeholderEl = document.getElementById('scanner-placeholder') as HTMLElement | null;
const statusEl = document.getElementById('scanner-status') as HTMLElement | null;
const toggleBtn = document.getElementById('scanner-toggle') as HTMLButtonElement | null;
const closeBtn = document.getElementById('scanner-close') as HTMLButtonElement | null;
const outputEl = document.getElementById('scanner-output') as HTMLElement | null;

let activeStream: MediaStream | null = null;
let scanFrameId: number | null = null;

function setStatus(label: string): void {
  if (statusEl) statusEl.textContent = label;
}

function setOutput(text: string): void {
  if (outputEl) outputEl.textContent = text;
}

setStatus(purpose === 'nostr-secret' ? 'Nostr Key Mode' : 'Scruple Address Mode');
setOutput(
  purpose === 'nostr-secret'
    ? 'Ready to scan a Nostr nsec1… or NIP-49 ncryptsec1… backup QR code.'
    : 'Ready to scan a public Scruple address QR code (xsl1… / txsl1… / dxsl1…).',
);

function stopCamera(): void {
  if (scanFrameId !== null) {
    cancelAnimationFrame(scanFrameId);
    scanFrameId = null;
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

async function handleDetectedValue(raw: string): Promise<void> {
  const cleaned = raw.trim();
  if (purpose === 'scruple-address') {
    // Domain safety: explicitly reject Nostr secret keys in Scruple payment mode!
    if (/^(nsec1|ncryptsec1)/i.test(cleaned)) {
      setStatus('Rejected (Secret Key)');
      setOutput(
        'Security block: You scanned a Nostr private key while scanning for a Scruple recipient address. Secret keys are never accepted in Send mode.',
      );
      stopCamera();
      return;
    }

    if (SCRUPLE_PAYLOAD_RE.test(cleaned)) {
      const record: ScannedQrRecord = {
        payload: cleaned,
        purpose: 'scruple-address',
        detectedAt: Date.now(),
      };
      await storageSessionSet(STORAGE_KEY_SCANNED_QR, record);
      setStatus('Scruple QR');
      setOutput(`${cleaned} — handed off to Mill side panel`);
    } else {
      setStatus('Unrecognized QR');
      setOutput('Not a valid Scruple address QR code.');
    }
    stopCamera();
    return;
  }

  // purpose === 'nostr-secret'
  if (SCRUPLE_PAYLOAD_RE.test(cleaned)) {
    setStatus('Rejected (Scruple Addr)');
    setOutput(
      'That is a Scruple address, not a Nostr key. Scan an nsec1… or ncryptsec1… QR code instead.',
    );
    stopCamera();
    return;
  }

  if (NOSTR_SECRET_RE.test(cleaned)) {
    const record: ScannedQrRecord = {
      payload: cleaned,
      purpose: 'nostr-secret',
      detectedAt: Date.now(),
    };
    await storageSessionSet(STORAGE_KEY_SCANNED_QR, record);
    setStatus('Nostr Key Captured');
    setOutput('Nostr key securely handed off to Mill side panel (hidden from screen).');
  } else {
    setStatus('Unrecognized QR');
    setOutput('Expected an nsec1…, ncryptsec1…, or 64-character hex Nostr secret key.');
  }
  stopCamera();
}

async function startCamera(): Promise<void> {
  if (!navigator.mediaDevices?.getUserMedia) {
    setStatus('Unavailable');
    setOutput('Camera API is not available in this browser context.');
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

    if (typeof window.BarcodeDetector === 'function' && videoEl) {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const tick = async () => {
        if (!activeStream || !videoEl) return;
        try {
          const codes = await detector.detect(videoEl);
          const first = codes[0]?.rawValue?.trim();
          if (first) {
            await handleDetectedValue(first);
            return;
          }
        } catch {
          // Continue scanning on transient frame errors.
        }
        scanFrameId = requestAnimationFrame(() => {
          void tick();
        });
      };
      scanFrameId = requestAnimationFrame(() => {
        void tick();
      });
    } else {
      setOutput('Camera active. Native BarcodeDetector is unavailable in this browser.');
    }
  } catch (err) {
    setStatus('Denied');
    setOutput(err instanceof Error ? err.message : 'Camera permission denied.');
    stopCamera();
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
