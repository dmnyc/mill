import { useMemo } from 'react';

export interface NostrAvatarProps {
  pubkey: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<NostrAvatarProps['size']>, string> = {
  xs: 'h-6 w-6',
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-11 w-11',
};

const TONES = [
  {
    bg: 'var(--accent-soft)',
    border: 'var(--accent-border)',
    fg: 'var(--accent-strong)',
    secondary: 'var(--accent)',
  },
  {
    bg: 'var(--earth-soft)',
    border: 'var(--border-default)',
    fg: 'var(--accent-earth)',
    secondary: 'var(--accent-strong)',
  },
  {
    bg: 'var(--success-soft)',
    border: 'var(--border-default)',
    fg: 'var(--success-text)',
    secondary: 'var(--accent-strong)',
  },
] as const;

function parseSeedBytes(pubkey: string): number[] {
  const clean = pubkey.trim().toLowerCase();
  const bytes: number[] = [];
  if (/^[0-9a-f]{16,}$/.test(clean)) {
    for (let i = 0; i < 12; i += 1) {
      const slice = clean.slice((i * 2) % clean.length, ((i * 2) % clean.length) + 2);
      bytes.push(Number.parseInt(slice, 16) || 0);
    }
    return bytes;
  }
  let h = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  for (let i = 0; i < 12; i += 1) {
    h ^= i + 0x9e3779b9;
    h = Math.imul(h, 16777619);
    bytes.push((h >>> 0) & 0xff);
  }
  return bytes;
}

/**
 * Deterministic pure-SVG botanical/geometric seal derived from a Nostr pubkey.
 * Uses only semantic theme tokens and opacity (zero hardcoded hex literals).
 */
export function NostrAvatar({ pubkey, size = 'md', className = '' }: NostrAvatarProps) {
  const seal = useMemo(() => {
    const b = parseSeedBytes(pubkey);
    const tone = TONES[b[0]! % TONES.length]!;
    const petalCounts = [4, 6, 8] as const;
    const petalCount = petalCounts[b[1]! % petalCounts.length]!;
    const rotation = (b[2]! % 8) * (45 / (petalCount === 8 ? 2 : 1));
    const innerRingStyle = b[3]! % 3; // 0: circle, 1: dashed, 2: diamond/octagon
    const petalShape = b[4]! % 2; // 0: Mill kernel petal, 1: faceted spear
    const hasOuterDots = (b[5]! & 1) === 1;
    const centerStyle = b[6]! % 3; // 0: solid dot, 1: ring, 2: diamond
    const secondaryCount = petalCount === 4 ? 4 : petalCount === 6 ? 3 : 4;
    const secondaryOffset = 180 / petalCount;

    return {
      tone,
      petalCount,
      rotation,
      innerRingStyle,
      petalShape,
      hasOuterDots,
      centerStyle,
      secondaryCount,
      secondaryOffset,
    };
  }, [pubkey]);

  const angles = Array.from({ length: seal.petalCount }, (_, i) => (360 / seal.petalCount) * i);
  const secondaryAngles = Array.from(
    { length: seal.secondaryCount },
    (_, i) => (360 / seal.secondaryCount) * i + seal.secondaryOffset,
  );

  return (
    <span
      aria-hidden="true"
      className={[
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-inset)] border',
        SIZE_CLASSES[size],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        backgroundColor: seal.tone.bg,
        borderColor: seal.tone.border,
        color: seal.tone.fg,
      }}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 40 40"
        fill="none"
        className="h-full w-full"
      >
        {/* Subtle outer guide ring */}
        <circle
          cx="20"
          cy="20"
          r="16.5"
          stroke="currentColor"
          strokeOpacity="0.22"
          strokeWidth="0.9"
          strokeDasharray={seal.innerRingStyle === 1 ? '2.5 2.5' : undefined}
        />

        {/* Botanical radial petals */}
        <g transform={`rotate(${seal.rotation} 20 20)`}>
          {angles.map((angle) => (
            <g key={angle} transform={`rotate(${angle} 20 20)`}>
              {seal.petalShape === 0 ? (
                <path
                  d="M20 5.5 C23.2 9.4 23.2 14.6 20 17.4 C16.8 14.6 16.8 9.4 20 5.5 Z"
                  fill="currentColor"
                  fillOpacity="0.82"
                />
              ) : (
                <path
                  d="M20 5.8 L22.6 11.8 L20 17.2 L17.4 11.8 Z"
                  fill="currentColor"
                  fillOpacity="0.78"
                />
              )}
            </g>
          ))}

          {/* Secondary subtle geometric accents */}
          {secondaryAngles.map((angle) => (
            <g key={`sec-${angle}`} transform={`rotate(${angle} 20 20)`}>
              {seal.hasOuterDots ? (
                <circle cx="20" cy="7.5" r="1.25" fill={seal.tone.secondary} fillOpacity="0.65" />
              ) : (
                <line
                  x1="20"
                  y1="7"
                  x2="20"
                  y2="11.5"
                  stroke={seal.tone.secondary}
                  strokeOpacity="0.5"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                />
              )}
            </g>
          ))}
        </g>

        {/* Inner frame */}
        {seal.innerRingStyle === 2 ? (
          <rect
            x="14.7"
            y="14.7"
            width="10.6"
            height="10.6"
            rx="1.5"
            transform="rotate(45 20 20)"
            stroke="currentColor"
            strokeOpacity="0.4"
            strokeWidth="1"
          />
        ) : (
          <circle
            cx="20"
            cy="20"
            r="6.2"
            stroke="currentColor"
            strokeOpacity="0.32"
            strokeWidth="1"
          />
        )}

        {/* Center seed */}
        {seal.centerStyle === 0 ? (
          <circle cx="20" cy="20" r="2.8" fill="currentColor" />
        ) : seal.centerStyle === 1 ? (
          <circle
            cx="20"
            cy="20"
            r="3"
            stroke="currentColor"
            strokeWidth="1.6"
            fill="none"
          />
        ) : (
          <path d="M20 16.6 L23.4 20 L20 23.4 L16.6 20 Z" fill="currentColor" />
        )}
      </svg>
    </span>
  );
}
