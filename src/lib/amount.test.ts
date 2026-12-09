import { describe, expect, it } from 'vitest';
import {
  formatHashrate,
  formatScruple,
  GRAINS_PER_XSL,
  parseScrupleToGrains,
} from './amount';

describe('Scruple exact BigInt formatting & parsing (1 ℈ = 100,000,000 grains)', () => {
  it('formats zero, single grain, whole XSL, and fractional XSL exactly', () => {
    expect(GRAINS_PER_XSL).toBe(100_000_000n);
    expect(formatScruple(0n)).toBe('℈ 0.00 XSL');
    expect(formatScruple(1n)).toBe('℈ 0.00000001 XSL');
    expect(formatScruple(100_000_000n)).toBe('℈ 1.00 XSL');
    expect(formatScruple(125_000_000n)).toBe('℈ 1.25 XSL');
    expect(formatScruple(1_234_567_890_123n)).toBe('℈ 12,345.67890123 XSL');
    expect(formatScruple(-50_000_000n)).toBe('-℈ 0.50 XSL');
    expect(formatScruple(50_000_000n, { showPlus: true })).toBe('+℈ 0.50 XSL');
  });

  it('formats grains unit with singular/plural labels and grouping', () => {
    expect(formatScruple(0n, { unit: 'grains' })).toBe('0 grains');
    expect(formatScruple(1n, { unit: 'grains' })).toBe('1 grain');
    expect(formatScruple(100_000_000n, { unit: 'grains' })).toBe('100,000,000 grains');
    expect(formatScruple('100000001', { unit: 'grains', showSymbol: false })).toBe('100,000,001');
  });

  it('preserves exact precision beyond Number.MAX_SAFE_INTEGER with zero float drift', () => {
    // 987,654,321.12345679 XSL -> 98,765,432,112,345,679 grains (> 2^53 - 1)
    const hugeGrains = 98_765_432_112_345_679n;
    const formatted = formatScruple(hugeGrains, { unit: 'xsl', showSymbol: false });
    expect(formatted).toBe('987,654,321.12345679');

    const reparsed = parseScrupleToGrains(formatted, 'xsl');
    expect(reparsed).toBe(hugeGrains);
  });

  it('parses XSL and grain strings strictly and rejects excess precision or invalid strings', () => {
    expect(parseScrupleToGrains('0')).toBe(0n);
    expect(parseScrupleToGrains('1')).toBe(100_000_000n);
    expect(parseScrupleToGrains('0.00000001')).toBe(1n);
    expect(parseScrupleToGrains('1,234.50')).toBe(123_450_000_000n);
    expect(parseScrupleToGrains('-0.25')).toBe(-25_000_000n);
    expect(parseScrupleToGrains('100,000,000', 'grains')).toBe(100_000_000n);

    // Rejects 9 decimal places (no silent float rounding)
    expect(() => parseScrupleToGrains('0.000000001')).toThrow(RangeError);
    expect(() => parseScrupleToGrains('')).toThrow(RangeError);
    expect(() => parseScrupleToGrains('1.2.3')).toThrow(RangeError);
    expect(() => parseScrupleToGrains('1.5', 'grains')).toThrow(RangeError);
  });

  it('formats hashrates across H/s, kH/s, and MH/s', () => {
    expect(formatHashrate(0)).toBe('0.0 H/s');
    expect(formatHashrate(425.4)).toBe('425.4 H/s');
    expect(formatHashrate(2_500)).toBe('2.50 kH/s');
    expect(formatHashrate(3_150_000)).toBe('3.15 MH/s');
  });
});
