import '../sidepanel/theme.css';
import { storageSessionSet } from '../lib/ext';

export const STORAGE_KEY_SCANNED_QR = 'mill:scanned_qr';

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

const SCRUPLE_PAYLOAD_RE = /^(xsl1[0-9a-z]+|txsl1[0-9a-z]+|dxsl1[0-9a-z]+|xsl[12]:[0-9a-f]{64}|scruple:.+)$/i;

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
  setStatus('Stopped');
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
            const validScruple = SCRUPLE_PAYLOAD_RE.test(first);
            setStatus(validScruple ? 'Scruple QR' : 'QR Detected');
            if (validScruple) {
              await storageSessionSet(STORAGE_KEY_SCANNED_QR, {
                payload: first,
                detectedAt: Date.now(),
              });
              setOutput(`${first} — handed off to Mill side panel`);
            } else {
              setOutput(first);
            }
            stopCamera();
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
