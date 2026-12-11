import { describe, expect, it, vi } from 'vitest';
import { createDetector, hasNativeDetector } from './detect';

const video = (w: number, h: number) =>
  ({ videoWidth: w, videoHeight: h }) as unknown as HTMLVideoElement;

function fakeCanvas() {
  const ctx = {
    drawImage: vi.fn(),
    getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => ({
      data: new Uint8ClampedArray(w * h * 4),
    })),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    fillStyle: '',
  };
  const canvas = { width: 0, height: 0, getContext: vi.fn(() => ctx) };
  return { canvas: canvas as unknown as HTMLCanvasElement, ctx };
}

const code = (data: string) => ({
  data,
  location: {
    topLeftCorner: { x: 0, y: 0 },
    topRightCorner: { x: 10, y: 0 },
    bottomRightCorner: { x: 10, y: 10 },
    bottomLeftCorner: { x: 0, y: 10 },
  },
});

describe('QR detector selection', () => {
  it('uses the native BarcodeDetector when available', async () => {
    class FakeDetector {
      constructor(readonly options: { formats: string[] }) {}
      detect = vi.fn(async () => [{ rawValue: '  xsl1qexample ' }, { rawValue: 'nsec1x' }, { rawValue: '' }]);
    }
    const detector = createDetector({ BarcodeDetector: FakeDetector });
    expect(detector.kind).toBe('native');
    expect(await detector.detect(video(640, 480))).toEqual(['xsl1qexample', 'nsec1x']);
  });

  it('falls back to the JS decoder without BarcodeDetector and reads every code', async () => {
    const { canvas, ctx } = fakeCanvas();
    const decode = vi
      .fn()
      .mockReturnValueOnce(code(' npub1first '))
      .mockReturnValueOnce(code('nsec1second'))
      .mockReturnValue(null);
    const detector = createDetector({}, () => canvas, decode);
    expect(hasNativeDetector({})).toBe(false);
    expect(detector.kind).toBe('fallback');
    // Each code found is painted over so the next decode finds the other one.
    expect(await detector.detect(video(640, 480))).toEqual(['npub1first', 'nsec1second']);
    expect(ctx.drawImage).toHaveBeenCalledOnce();
    expect(ctx.fill).toHaveBeenCalledTimes(2);
  });

  it('scales large frames down before decoding', async () => {
    const { canvas } = fakeCanvas();
    const decode = vi.fn((_d: Uint8ClampedArray, _w: number, _h: number) => null);
    const detector = createDetector({}, () => canvas, decode);
    expect(await detector.detect(video(1920, 1080))).toEqual([]);
    expect(decode).toHaveBeenCalledWith(expect.any(Uint8ClampedArray), 640, 360);
  });

  it('returns nothing before the camera has produced a frame', async () => {
    const { canvas } = fakeCanvas();
    const decode = vi.fn();
    const detector = createDetector({}, () => canvas, decode);
    expect(await detector.detect(video(0, 0))).toEqual([]);
    expect(decode).not.toHaveBeenCalled();
  });
});
