import { describe, expect, it } from 'vitest';
import {
  convertAmountText,
  formatCompactScruple,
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

  it('formats compact balances for mini bar without rounding up spendable funds', () => {
    expect(formatCompactScruple(0n, 'xsl')).toEqual({
      whole: '0',
      frac: '.00',
      suffix: null,
      text: '0.00',
      abbreviated: false,
    });
    expect(formatCompactScruple(1n, 'xsl')).toEqual({
      whole: '0',
      frac: '.00000001',
      suffix: null,
      text: '0.00000001',
      abbreviated: false,
    });
    expect(formatCompactScruple(800_515_863n, 'xsl')).toEqual({
      whole: '8',
      frac: '.0051',
      suffix: null,
      text: '8.0051',
      abbreviated: true,
    });
    expect(formatCompactScruple(123_499_999_999n, 'xsl')).toEqual({
      whole: '1,234',
      frac: '.99',
      suffix: null,
      text: '1,234.99',
      abbreviated: true,
    });
    expect(formatCompactScruple(42_069_000_515_863n, 'xsl')).toEqual({
      whole: '420',
      frac: '.69',
      suffix: 'K',
      text: '420.69K',
      abbreviated: true,
    });
    expect(formatCompactScruple(2_100_000_000_515_863n, 'xsl')).toEqual({
      whole: '21',
      frac: null,
      suffix: 'M',
      text: '21M',
      abbreviated: true,
    });
    expect(formatCompactScruple(1_234_567_800_515_863n, 'xsl')).toEqual({
      whole: '12',
      frac: '.34',
      suffix: 'M',
      text: '12.34M',
      abbreviated: true,
    });
    expect(formatCompactScruple(9_999n, 'grains')).toEqual({
      whole: '9,999',
      frac: null,
      suffix: null,
      text: '9,999',
      abbreviated: false,
    });
    expect(formatCompactScruple(800_515_863n, 'grains')).toEqual({
      whole: '800',
      frac: '.51',
      suffix: 'M',
      text: '800.51M',
      abbreviated: true,
    });
    expect(formatCompactScruple(2_100_000_000_515_863n, 'grains')).toEqual({
      whole: '2,100',
      frac: null,
      suffix: 'T',
      text: '2,100T',
      abbreviated: true,
    });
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

  it('converts a typed amount to the other unit without changing its value', () => {
    expect(convertAmountText('1,234.5', 'xsl', 'grains')).toBe('123450000000');
    expect(convertAmountText('100,000,000', 'grains', 'xsl')).toBe('1');
    expect(convertAmountText('1', 'grains', 'xsl')).toBe('0.00000001');
    for (const text of ['', '.', 'abc', '-1']) {
      expect(convertAmountText(text, 'xsl', 'grains')).toBe(text);
    }
  });
});
