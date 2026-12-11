import type { SVGProps } from 'react';

export interface MillLogoProps extends SVGProps<SVGSVGElement> {
  /** Highlight the central grain stalk (`i`) with the harvest-ochre accent token. */
  accentStalk?: boolean;
}

/**
 * Finalized Mill wordmark (exact Option A SVG geometry).
 * Uses `currentColor` for the wordmark and optionally tints `[data-part="stalk"]` with `var(--accent)`.
 */
export function MillLogo({
  accentStalk = true,
  className = 'h-7 w-auto',
  style,
  ...rest
}: MillLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 229 128"
      fill="none"
      role="img"
      aria-label="mill"
      className={className}
      style={{ color: 'var(--text-strong)', ...style }}
      {...rest}
    >
      {/* m */}
      <path
        fill="currentColor"
        d="M12 44 H25.2 V53.6 C29.4 46.8 36.4 42.8 45.2 42.8 C54.8 42.8 61.6 46.9 65.4 54.4 C70.2 46.9 77.6 42.8 86.8 42.8 C102.6 42.8 112 52.6 112 69.2 V114 H98 V70.8 C98 60.6 92.6 55.2 83.4 55.2 C74.4 55.2 69 61 69 71.2 V114 H55 V70.8 C55 60.6 49.6 55.2 40.4 55.2 C31.4 55.2 26 61 26 71.2 V114 H12 V44 Z"
      />

      {/* i (3-tier grain head + vertical stalk) */}
      <g
        data-part="stalk"
        fill={accentStalk ? 'var(--accent)' : 'currentColor'}
      >
        <g transform="translate(120.5, 6) scale(0.67)">
          <path d="M32 6 C43 14.5 43 32.5 32 42 C21 32.5 21 14.5 32 6 Z" />
          <path d="M8 34 C8 54 19.5 65 32 65 C44.5 65 56 54 56 34 C44.5 34 36.2 44.5 35.2 58.2 L28.8 58.2 C27.8 44.5 19.5 34 8 34 Z" />
          <path d="M8 61 C8 81 19.5 92 32 92 C44.5 92 56 81 56 61 C44.5 61 36.2 71.5 35.2 85.2 L28.8 85.2 C27.8 71.5 19.5 61 8 61 Z" />
          <path d="M8 88 C8 104.31 15.65 114.64 25.25 117.89 V161.19 H38.75 V117.89 C48.35 114.64 56 104.31 56 88 C44.5 88 36.2 98.5 35.2 112.2 L28.8 112.2 C27.8 98.5 19.5 88 8 88 Z" />
        </g>
      </g>

      {/* l */}
      <rect fill="currentColor" x="172" y="12" width="14" height="102" />
      {/* l */}
      <rect fill="currentColor" x="203" y="12" width="14" height="102" />
    </svg>
  );
}

/**
 * Finalized Mill grain stalk symbol (exact Option A SVG geometry).
 */
export function MillSymbol({
  className = 'h-5 w-auto',
  ...rest
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 168"
      fill="none"
      role="img"
      aria-label="Mill symbol"
      className={className}
      {...rest}
    >
      <g fill="currentColor">
        <path d="M32 6 C43 14.5 43 32.5 32 42 C21 32.5 21 14.5 32 6 Z" />
        <path d="M8 34 C8 54 19.5 65 32 65 C44.5 65 56 54 56 34 C44.5 34 36.2 44.5 35.2 58.2 L28.8 58.2 C27.8 44.5 19.5 34 8 34 Z" />
        <path d="M8 61 C8 81 19.5 92 32 92 C44.5 92 56 81 56 61 C44.5 61 36.2 71.5 35.2 85.2 L28.8 85.2 C27.8 71.5 19.5 61 8 61 Z" />
        <path d="M8 88 C8 104.31 15.65 114.64 25.25 117.89 V161 H38.75 V117.89 C48.35 114.64 56 104.31 56 88 C44.5 88 36.2 98.5 35.2 112.2 L28.8 112.2 C27.8 98.5 19.5 88 8 88 Z" />
      </g>
    </svg>
  );
}

/**
 * Compact Mill mark (the app icon's grain): the center kernel and one leaf pair,
 * about 1:1. Use this wherever the grain symbol stands alone; keep the full
 * stalk (MillSymbol) for the wordmark.
 */
export function MillMark({
  className = 'h-5 w-auto',
  ...rest
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="8 6 48 59"
      fill="none"
      role="img"
      aria-label="Mill mark"
      className={className}
      {...rest}
    >
      <g fill="currentColor">
        <path d="M32 6 C43 14.5 43 32.5 32 42 C21 32.5 21 14.5 32 6 Z" />
        <path d="M8 34 C8 54 19.5 65 32 65 C44.5 65 56 54 56 34 C44.5 34 36.2 44.5 35.2 58.2 L28.8 58.2 C27.8 44.5 19.5 34 8 34 Z" />
      </g>
    </svg>
  );
}

/**
 * Single Mill grain kernel glyph (the top kernel of the grain stalk).
 * Used for compact privacy masks and inline grain indicators.
 */
export function MillGrain({
  className = 'h-3.5 w-auto',
  ...rest
}: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="22 4 20 40"
      fill="none"
      role="img"
      aria-label="Mill grain"
      className={className}
      {...rest}
    >
      <path
        fill="currentColor"
        d="M32 6 C43 14.5 43 32.5 32 42 C21 32.5 21 14.5 32 6 Z"
      />
    </svg>
  );
}
