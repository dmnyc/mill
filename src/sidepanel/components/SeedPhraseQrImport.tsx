import { useEffect, useRef, useState } from 'react';
import { ImageUp, ScanLine } from 'lucide-react';
import { openScannerTab } from '../../lib/ext';
import { claimScannedSecret } from '../../lib/scanned-secret';
import { readSeedPhraseFromImage } from '../qr-image';
import { Button } from './ui';

/**
 * Restore from a recovery-phrase QR code (SeedQR or plain text): scan it with the
 * computer's camera, or open a photo or screenshot of it. Either way the phrase is
 * read inside the extension and handed to `onPhrase`; nothing is uploaded.
 *
 * The camera runs in its own tab, which parks the phrase for a one-time claim; it is
 * picked up when the side panel regains focus.
 */
export function SeedPhraseQrImport({
  onPhrase,
  onError,
  disabled = false,
}: {
  onPhrase: (phrase: string) => void;
  onError: (message: string | null) => void;
  disabled?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  // Latest callbacks, so the focus listener below is attached once, not every render.
  const handlers = useRef({ onPhrase, onError });
  handlers.current = { onPhrase, onError };

  useEffect(() => {
    const claim = async () => {
      try {
        const phrase = await claimScannedSecret('seed-phrase');
        if (phrase) {
          handlers.current.onError(null);
          handlers.current.onPhrase(phrase);
        }
      } catch {
        // Ignore transient storage errors; the next focus retries.
      }
    };
    void claim();
    const onFocus = () => void claim();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  async function readImage(file: File) {
    setBusy(true);
    onError(null);
    try {
      const result = await readSeedPhraseFromImage(file);
      if (result.ok) onPhrase(result.value);
      else onError(result.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid grid-cols-2 gap-2">
      <Button
        variant="secondary"
        size="sm"
        fullWidth
        disabled={disabled}
        onClick={() => void openScannerTab('seed-phrase')}
      >
        <ScanLine className="h-3.5 w-3.5" />
        <span>Scan QR</span>
      </Button>
      <Button
        variant="secondary"
        size="sm"
        fullWidth
        disabled={disabled || busy}
        loading={busy}
        onClick={() => fileRef.current?.click()}
        title="Open a photo or screenshot of a SeedQR or recovery-phrase QR code"
      >
        <ImageUp className="h-3.5 w-3.5" />
        <span>Open Image</span>
      </Button>
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void readImage(file);
        }}
      />
    </div>
  );
}
