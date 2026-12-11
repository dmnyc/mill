import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Maximize2, Minimize2, QrCode as QrCodeIcon, Sun } from 'lucide-react';
import { IconButton, Segmented } from './ui';

/**
 * Mill's QR code. Always black on white whatever the theme: scanners read dark
 * modules on a light ground most reliably, and a light-on-dark code fails on many
 * hardware-wallet and phone cameras.
 *
 * - `logo` puts the Mill grain mark in the center. Only for public values
 *   (addresses, npubs): a secret's QR stays plain, so nothing about it is styled
 *   for sharing. The code is raised to level H so the covered modules are recoverable.
 * - The brightness control dims the white, which cuts glare when a camera
 *   reads the code straight off a bright screen.
 * - Enlarge grows the code to the full width of its container for distant or
 *   low-resolution cameras.
 */

const BRIGHTNESS_KEY = 'mill:qr-brightness';
const MIN_BRIGHTNESS = 55;
const MAX_BRIGHTNESS = 100;

/** Grain mark on a white rounded pad, sized for the center of a level-H code. */
const LOGO_SRC = '/icons/qr-logo.svg';

type Rgb = [number, number, number];

/** Read a `#rrggbb` theme token as RGB channels. */
function readRgbToken(token: string, fallback: Rgb): Rgb {
  if (typeof window === 'undefined') return fallback;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(raw);
  if (!match) return fallback;
  return [parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16)];
}

const rgb = ([r, g, b]: Rgb) => `rgb(${r}, ${g}, ${b})`;

function readBrightness(): number {
  try {
    const stored = Number(window.localStorage.getItem(BRIGHTNESS_KEY));
    if (stored >= MIN_BRIGHTNESS && stored <= MAX_BRIGHTNESS) return stored;
  } catch {
    // Storage unavailable: use full brightness.
  }
  return MAX_BRIGHTNESS;
}



export interface QrDisplayProps {
  value: string;
  /** Rendered edge in px at normal size. */
  size?: number;
  /** Center Mill logo. Public values only. */
  logo?: boolean;
  /** Accessible name, e.g. "Receive address QR code". */
  label: string;
  /** Show the brightness and enlarge controls. */
  controls?: boolean;
}

const ENLARGED_SIZE = 296;

export function QrDisplay({
  value,
  size = 168,
  logo = false,
  label,
  controls = true,
}: QrDisplayProps) {
  const [brightness, setBrightness] = useState(readBrightness);
  const [enlarged, setEnlarged] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(BRIGHTNESS_KEY, String(brightness));
    } catch {
      // Not persisted; the setting still applies for this view.
    }
  }, [brightness]);

  // Theme-independent by design (see --qr-ink in theme.css); read once per mount.
  const [colors] = useState(() => ({
    ink: rgb(readRgbToken('--qr-ink', [0, 0, 0])),
    paper: rgb(readRgbToken('--qr-paper', [255, 255, 255])),
  }));
  const edge = enlarged ? ENLARGED_SIZE : size;
  const logoEdge = Math.round(edge * 0.22);

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div
        className="rounded-[var(--radius-inset)] p-3 transition-[filter] duration-150"
        style={{
          backgroundColor: colors.paper,
          // Dims paper and logo pad alike; the black modules stay black.
          filter: brightness < MAX_BRIGHTNESS ? `brightness(${brightness}%)` : undefined,
          boxShadow: '0 0 0 1px var(--border-default)',
        }}
        role="img"
        aria-label={label}
      >
        <QRCodeSVG
          value={value}
          size={edge}
          bgColor={colors.paper}
          fgColor={colors.ink}
          level={logo ? 'H' : 'M'}
          marginSize={0}
          imageSettings={
            logo
              ? {
                  src: LOGO_SRC,
                  height: logoEdge,
                  width: logoEdge,
                  excavate: true,
                }
              : undefined
          }
        />
      </div>
      {controls ? (
        <div className="flex w-full max-w-[220px] items-center gap-2">
          <Sun
            className="h-3.5 w-3.5 shrink-0"
            style={{ color: 'var(--text-subtle)' }}
            aria-hidden
          />
          <input
            type="range"
            min={MIN_BRIGHTNESS}
            max={MAX_BRIGHTNESS}
            step={5}
            value={brightness}
            onChange={(e) => setBrightness(Number(e.target.value))}
            aria-label="QR code brightness"
            className="min-w-0 flex-1 cursor-pointer accent-[var(--accent)]"
          />
          <IconButton
            label={enlarged ? 'Shrink QR code' : 'Enlarge QR code'}
            quiet
            onClick={() => setEnlarged((v) => !v)}
          >
            {enlarged ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
          </IconButton>
        </div>
      ) : null}
    </div>
  );
}

export interface SecretQrFormat {
  id: string;
  label: string;
  value: string;
}

/**
 * A secret's QR code, hidden until asked for: a code on screen can be read from across
 * a room, or by any camera pointed at it. Never carries the logo.
 *
 * Pass `formats` to offer a choice of encodings (SeedQR or plain text for a recovery
 * phrase); `autoHideSeconds` hides the code again after that long.
 */
export function SecretQr({
  value,
  formats,
  label,
  note,
  autoHideSeconds,
}: {
  value?: string;
  formats?: SecretQrFormat[];
  label: string;
  note?: string;
  autoHideSeconds?: number;
}) {
  const [shown, setShown] = useState(false);
  const [formatId, setFormatId] = useState(formats?.[0]?.id ?? '');
  const [secondsLeft, setSecondsLeft] = useState(autoHideSeconds ?? 0);

  useEffect(() => {
    if (!shown || !autoHideSeconds) return;
    const hideAt = Date.now() + autoHideSeconds * 1000;
    setSecondsLeft(autoHideSeconds);
    const tick = window.setInterval(() => {
      const left = Math.max(0, Math.ceil((hideAt - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) setShown(false);
    }, 250);
    return () => window.clearInterval(tick);
  }, [shown, autoHideSeconds]);

  const format = formats?.find((f) => f.id === formatId) ?? formats?.[0];
  const payload = format?.value ?? value ?? '';

  if (!shown) {
    return (
      <button
        type="button"
        onClick={() => setShown(true)}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-[var(--radius-control)] border py-2 text-xs font-semibold cursor-pointer transition-colors"
        style={{
          backgroundColor: 'var(--surface-soft)',
          borderColor: 'var(--border-default)',
          color: 'var(--text-secondary)',
        }}
      >
        <QrCodeIcon className="h-3.5 w-3.5" />
        <span>Show QR code</span>
      </button>
    );
  }
  return (
    <div className="space-y-2">
      {formats && formats.length > 1 ? (
        <Segmented
          label="QR code format"
          value={format?.id ?? ''}
          onChange={setFormatId}
          options={formats.map((f) => ({ value: f.id, label: f.label }))}
        />
      ) : null}
      <QrDisplay value={payload} label={label} size={196} />
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] leading-snug" style={{ color: 'var(--text-subtle)' }}>
          {note ?? 'Only scan this into a device you trust.'}
          {autoHideSeconds ? (
            <>
              {' '}
              Hides in <span className="tabular-nums">{secondsLeft}</span>s.
            </>
          ) : null}
        </p>
        <button
          type="button"
          onClick={() => setShown(false)}
          className="shrink-0 text-[11px] font-medium underline-offset-2 hover:underline cursor-pointer"
          style={{ color: 'var(--text-subtle)' }}
        >
          Hide QR
        </button>
      </div>
    </div>
  );
}
