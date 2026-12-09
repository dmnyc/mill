export const GRAINS_PER_XSL = 100_000_000n;
export const XSL_DECIMALS = 8;
export const XSL_GLYPH = '℈';
export const XSL_TICKER = 'XSL';

export type DisplayUnit = 'xsl' | 'grains';

export interface FormatOptions {
  unit?: DisplayUnit;
  /** Minimum fractional digits when formatting XSL (default 2, up to 8). */
  minDecimals?: number;
  /** Maximum fractional digits when formatting XSL (default 8). */
  maxDecimals?: number;
  /** Include unit label (`℈` / `XSL` / `grains`). Default true. */
  showSymbol?: boolean;
  /** Show leading `+` for strictly positive values. */
  showPlus?: boolean;
}

function addGrouping(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Coerce a grain string or bigint into a validated `bigint`.
 * Never uses floating-point arithmetic.
 */
export function toGrainsBigInt(value: bigint | string): bigint {
  if (typeof value === 'bigint') return value;
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new RangeError(`Invalid integer grain amount: "${value}"`);
  }
  return BigInt(trimmed);
}

/**
 * Format an exact integer grain amount (`1 ℈ = 100,000,000 grains`)
 * into `℈ XSL` or `grains` with zero floating-point drift.
 */
export function formatScruple(
  grainsInput: bigint | string,
  options: FormatOptions = {},
): string {
  const {
    unit = 'xsl',
    minDecimals = 2,
    maxDecimals = XSL_DECIMALS,
    showSymbol = true,
    showPlus = false,
  } = options;

  const grains = toGrainsBigInt(grainsInput);
  const negative = grains < 0n;
  const abs = negative ? -grains : grains;
  const sign = negative ? '-' : showPlus && grains > 0n ? '+' : '';

  if (unit === 'grains') {
    const grouped = addGrouping(abs.toString());
    if (!showSymbol) return `${sign}${grouped}`;
    const label = abs === 1n ? 'grain' : 'grains';
    return `${sign}${grouped} ${label}`;
  }

  const clampedMax = Math.max(0, Math.min(XSL_DECIMALS, maxDecimals));
  const clampedMin = Math.max(0, Math.min(clampedMax, minDecimals));

  const whole = abs / GRAINS_PER_XSL;
  const rem = abs % GRAINS_PER_XSL;

  let frac = rem.toString().padStart(XSL_DECIMALS, '0');
  if (clampedMax < XSL_DECIMALS) {
    frac = frac.slice(0, clampedMax);
  }

  // Trim trailing zeros while preserving `clampedMin` decimal places.
  let end = frac.length;
  while (end > clampedMin && frac[end - 1] === '0') {
    end -= 1;
  }
  frac = frac.slice(0, end);

  const wholeFormatted = addGrouping(whole.toString());
  const numberPart = frac.length > 0 ? `${wholeFormatted}.${frac}` : wholeFormatted;

  if (!showSymbol) {
    return `${sign}${numberPart}`;
  }
  return `${sign}${XSL_GLYPH} ${numberPart} ${XSL_TICKER}`;
}

/**
 * Parse a decimal XSL string (e.g. `"1.25"`, `"0.00000001"`, `"1,000.5"`)
 * or integer grain string into an exact `bigint` grain amount.
 * Rejects precision beyond 8 decimal places (no silent rounding).
 */
export function parseScrupleToGrains(input: string, unit: DisplayUnit = 'xsl'): bigint {
  const cleaned = input.trim().replace(/,/g, '').replace(/_/g, '');
  if (!cleaned) {
    throw new RangeError('Amount cannot be empty');
  }

  if (unit === 'grains') {
    if (!/^-?\d+$/.test(cleaned)) {
      throw new RangeError(`Invalid grains amount: "${input}"`);
    }
    return BigInt(cleaned);
  }

  const match = /^([+-])?(\d+)(?:\.(\d*))?$/.exec(cleaned);
  if (!match) {
    throw new RangeError(`Invalid XSL amount: "${input}"`);
  }

  const signStr = match[1] ?? '';
  const wholePart = match[2] ?? '0';
  const fracPart = match[3] ?? '';

  if (fracPart.length > XSL_DECIMALS) {
    throw new RangeError(
      `Scruple supports at most ${XSL_DECIMALS} decimal places (1 ${XSL_GLYPH} = 100,000,000 grains)`,
    );
  }

  const paddedFrac = fracPart.padEnd(XSL_DECIMALS, '0');
  const total = BigInt(wholePart) * GRAINS_PER_XSL + BigInt(paddedFrac || '0');
  return signStr === '-' ? -total : total;
}

export function formatHashrate(hashesPerSecond: number): string {
  if (!Number.isFinite(hashesPerSecond) || hashesPerSecond <= 0) {
    return '0.0 H/s';
  }
  if (hashesPerSecond >= 1_000_000) {
    return `${(hashesPerSecond / 1_000_000).toFixed(2)} MH/s`;
  }
  if (hashesPerSecond >= 1_000) {
    return `${(hashesPerSecond / 1_000).toFixed(2)} kH/s`;
  }
  return `${hashesPerSecond.toFixed(1)} H/s`;
}
