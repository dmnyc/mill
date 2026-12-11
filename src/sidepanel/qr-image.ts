import { decodeAllOnCanvas } from '../scanner/detect';
import { decodeScannedSeedPhrase } from '../lib/seed-qr';
import { extractNostrSecretFromPdf, extractNostrSecretFromText } from '../lib/nostr-secret-import';

/**
 * Decode a QR code from an image file (a photo or scan of a backup sheet, or a
 * screenshot), entirely in the side panel: the image may show a secret, so it never
 * leaves the extension.
 *
 * `pick` turns decoded text into the wanted value, or null when the code holds
 * something else. Every code in the image is read, so a sheet carrying several (Mill's
 * Nostr sheet has the npub and the private key) still yields the wanted one.
 */

/** Ascending sizes: small is fast for a tight crop; larger rescues a whole-page photo. */
const DECODE_EDGES = [1400, 2400, 4000];

export type QrImageResult<T> =
  | { status: 'found'; value: T }
  | { status: 'other' } // found QR code(s), none of them the wanted kind
  | { status: 'none' }; // no QR code found at all

function decodeAtEdge<T>(
  bitmap: ImageBitmap,
  maxEdge: number,
  pick: (text: string) => T | null,
): QrImageResult<T> {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { status: 'none' };
  ctx.drawImage(bitmap, 0, 0, width, height);
  const values = decodeAllOnCanvas(ctx, width, height);
  for (const text of values) {
    const value = pick(text);
    if (value !== null) return { status: 'found', value };
  }
  return values.length > 0 ? { status: 'other' } : { status: 'none' };
}

export async function decodeQrFromImageFile<T>(
  file: Blob,
  pick: (text: string) => T | null,
): Promise<QrImageResult<T>> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Couldn't read that image.");
  }
  try {
    let sawOther = false;
    for (const edge of DECODE_EDGES) {
      const result = decodeAtEdge(bitmap, edge, pick);
      if (result.status === 'found') return result;
      if (result.status === 'other') sawOther = true;
      // Stop scaling up once the whole image fits; larger passes would repeat this one.
      if (Math.max(bitmap.width, bitmap.height) <= edge) break;
    }
    return sawOther ? { status: 'other' } : { status: 'none' };
  } finally {
    bitmap.close();
  }
}

export function isPdfFile(file: File): boolean {
  return /pdf/i.test(file.type) || /\.pdf$/i.test(file.name);
}

export type FileImportResult = { ok: true; value: string } | { ok: false; error: string };

async function safely(run: () => Promise<FileImportResult>): Promise<FileImportResult> {
  try {
    return await run();
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Couldn't read that file.",
    };
  }
}

const HEX_SECRET_RE = /^[0-9a-f]{64}$/i;

function pickNostrSecret(text: string): string | null {
  const trimmed = text.trim();
  return (
    extractNostrSecretFromText(trimmed) ??
    (HEX_SECRET_RE.test(trimmed) ? trimmed.toLowerCase() : null)
  );
}

/** A Nostr private key from a Mill backup PDF, or from a photo or screenshot of its QR code. */
export function readNostrSecretFromFile(file: File): Promise<FileImportResult> {
  return safely(async () => {
    if (isPdfFile(file)) {
      const secret = await extractNostrSecretFromPdf(new Uint8Array(await file.arrayBuffer()));
      return secret
        ? { ok: true, value: secret }
        : {
            ok: false,
            error: 'No Nostr private key found in that PDF. Use a Mill Nostr backup sheet.',
          };
    }
    const result = await decodeQrFromImageFile(file, pickNostrSecret);
    if (result.status === 'found') return { ok: true, value: result.value };
    return {
      ok: false,
      error:
        result.status === 'other'
          ? 'That image has a QR code, but not an nsec or ncryptsec.'
          : 'No QR code found in that image. Try a sharper, closer photo.',
    };
  });
}

/** A 24-word recovery phrase from a photo or screenshot of a SeedQR or text QR code. */
export function readSeedPhraseFromImage(file: File): Promise<FileImportResult> {
  return safely(async () => {
    let lastError: string | null = null;
    const result = await decodeQrFromImageFile(file, (text) => {
      try {
        return decodeScannedSeedPhrase(text);
      } catch (err) {
        lastError = err instanceof Error ? err.message : null;
        return null;
      }
    });
    if (result.status === 'found') return { ok: true, value: result.value };
    if (result.status === 'other') {
      return {
        ok: false,
        error: lastError ?? 'That QR code is not a recovery phrase.',
      };
    }
    return {
      ok: false,
      error: 'No QR code found in that image. Try a sharper, closer photo.',
    };
  });
}
