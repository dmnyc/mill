import { describe, expect, it } from 'vitest';
import type { WalletHistoryExport } from '../engine/protocol';
import {
  buildHistoryCsv,
  csvField,
  grainsToXslString,
  historyCsvFilename,
  historyTimestampToIso,
} from './history-csv';

describe('history CSV export', () => {
  it('formats exact signed XSL amounts', () => {
    expect(grainsToXslString('100000000')).toBe('1.00000000');
    expect(grainsToXslString('-25001600')).toBe('-0.25001600');
    expect(grainsToXslString('1')).toBe('0.00000001');
    expect(grainsToXslString(123456789012345678n)).toBe('1234567890.12345678');
  });

  it('escapes fields and neutralizes formula injection', () => {
    expect(csvField('plain')).toBe('plain');
    expect(csvField('a,b')).toBe('"a,b"');
    expect(csvField('say "hi"')).toBe('"say ""hi"""');
    expect(csvField('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvField('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvField('-0.5', true)).toBe('-0.5');
    expect(csvField(null)).toBe('');
  });

  it('converts chain timestamps (seconds or ms) to ISO', () => {
    expect(historyTimestampToIso(1_700_000_100)).toBe('2023-11-14T22:15:00.000Z');
    expect(historyTimestampToIso(1_700_000_100_000)).toBe('2023-11-14T22:15:00.000Z');
    expect(historyTimestampToIso(null)).toBe('');
  });

  it('builds a CSV with a header row and one row per entry', () => {
    const exp: WalletHistoryExport = {
      walletId: 'w1',
      walletName: 'Primary, "Stash"',
      network: 'mainnet',
      exportedAt: Date.UTC(2026, 11, 10),
      truncated: false,
      entries: [
        {
          txid: 'bb'.repeat(32),
          direction: 'sent',
          amountGrains: '-25001600',
          feeGrains: '1600',
          blockHeight: null,
          timestamp: null,
          confirmations: 0,
          coinbase: false,
        },
        {
          txid: 'aa'.repeat(32),
          direction: 'received',
          amountGrains: '100000000',
          feeGrains: '1500',
          blockHeight: 100,
          timestamp: 1_700_000_100,
          confirmations: 151,
          coinbase: false,
        },
      ],
    };
    const csv = buildHistoryCsv(exp);
    expect(csv.startsWith('﻿Date (UTC),Type,Amount (XSL)')).toBe(true);
    const lines = csv.slice(1).trimEnd().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe(
      `,Sent,-0.25001600,-25001600,0.00001600,1600,Pending,,0,${'bb'.repeat(32)},"Primary, ""Stash""",mainnet`,
    );
    // Fees are only attributed to outgoing transactions.
    expect(lines[2]).toBe(
      `2023-11-14T22:15:00.000Z,Received,1.00000000,100000000,0.00000000,0,Confirmed,100,151,${'aa'.repeat(32)},"Primary, ""Stash""",mainnet`,
    );
  });

  it('builds a safe filename', () => {
    expect(historyCsvFilename('Primary Stash', Date.UTC(2026, 11, 10))).toBe(
      'mill-primary-stash-transactions-2026-12-10.csv',
    );
    expect(historyCsvFilename('🌾🌾', Date.UTC(2026, 11, 10))).toBe(
      'mill-wallet-transactions-2026-12-10.csv',
    );
  });
});
