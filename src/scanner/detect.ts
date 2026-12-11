import jsQR from 'jsqr';

/**
 * QR detection with a fallback. The native `BarcodeDetector` decodes straight from a
 * video element, but it is missing in Firefox and in Chrome on Windows and Linux.
 * There we decode frames with jsQR, a pure-JS decoder (no WASM or workers, so the
 * extension's content security policy needs no change). jsQR needs pixels, so each
 * frame is drawn to an offscreen canvas first.
 *
 * Kept apart from scanner.ts, which touches the DOM and camera at load, so the
 * selection logic can be unit tested.
 */

interface NativeDetector {
  detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>>;
}

type NativeDetectorCtor = new (options: { formats: string[] }) => NativeDetector;

/**
 * Read the QR values visible in a video frame (empty when there are none). The native
 * detector returns several at once (for example both codes on a backup sheet), and so
 * does the fallback, by repeated decoding.
 */
export type Detect = (video: HTMLVideoElement) => Promise<string[]>;

type DetectorScope = { BarcodeDetector?: unknown };
const defaultScope = globalThis as DetectorScope;

interface Point {
  x: number;
  y: number;
}

export interface DecodedQr {
  data: string;
  location: {
    topLeftCorner: Point;
    topRightCorner: Point;
    bottomRightCorner: Point;
    bottomLeftCorner: Point;
  };
}

type Decoder = (data: Uint8ClampedArray, width: number, height: number) => DecodedQr | null;

const defaultDecoder: Decoder = (data, width, height) =>
  // attemptBoth also reads light-on-dark codes (e.g. a photo of a dark-mode screen).
  jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });

/** Most codes read from one frame or image; more than this is not a backup sheet. */
export const MAX_CODES_PER_FRAME = 4;

/**
 * Read every QR code on a canvas (up to `max`). jsQR returns one code per call, so
 * each code found is painted over, with a margin, and the canvas decoded again. This
 * is what lets a sheet carrying several codes (Mill's Nostr sheet has the npub and
 * the private key) yield the one that is wanted. Paints on the canvas it is given.
 */
export function decodeAllOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  decode: Decoder = defaultDecoder,
  max: number = MAX_CODES_PER_FRAME,
): string[] {
  const values: string[] = [];
  for (let i = 0; i < max; i += 1) {
    const code = decode(ctx.getImageData(0, 0, width, height).data, width, height);
    const value = code?.data.trim();
    if (!code || !value) break;
    values.push(value);
    const { topLeftCorner: a, topRightCorner: b, bottomRightCorner: c, bottomLeftCorner: d } =
      code.location;
    const cx = (a.x + b.x + c.x + d.x) / 4;
    const cy = (a.y + b.y + c.y + d.y) / 4;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    [a, b, c, d].forEach((p, idx) => {
      const x = cx + (p.x - cx) * 1.25;
      const y = cy + (p.y - cy) * 1.25;
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
    ctx.fill();
  }
  return values;
}

/** Longest frame edge handed to jsQR; larger frames are scaled down to keep scans fast. */
const MAX_FALLBACK_EDGE = 640;

export function hasNativeDetector(scope: DetectorScope = defaultScope): boolean {
  return typeof scope.BarcodeDetector === 'function';
}

export function createDetector(
  scope: DetectorScope = defaultScope,
  makeCanvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
  decode: Decoder = defaultDecoder,
): { kind: 'native' | 'fallback'; detect: Detect } {
  if (hasNativeDetector(scope)) {
    const detector = new (scope.BarcodeDetector as NativeDetectorCtor)({ formats: ['qr_code'] });
    return {
      kind: 'native',
      detect: async (video) =>
        (await detector.detect(video))
          .map((code) => code.rawValue?.trim())
          .filter((value): value is string => Boolean(value)),
    };
  }

  let canvas: HTMLCanvasElement | null = null;
  return {
    kind: 'fallback',
    detect: async (video) => {
      const { videoWidth, videoHeight } = video;
      if (!videoWidth || !videoHeight) return [];
      const scale = Math.min(1, MAX_FALLBACK_EDGE / Math.max(videoWidth, videoHeight));
      const width = Math.round(videoWidth * scale);
      const height = Math.round(videoHeight * scale);
      canvas ??= makeCanvas();
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return [];
      ctx.drawImage(video, 0, 0, width, height);
      return decodeAllOnCanvas(ctx, width, height, decode);
    },
  };
}
