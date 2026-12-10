import type { WalletHistoryExport, WalletHistoryRecord } from '../engine/protocol';
import { GRAINS_PER_XSL } from './amount';

export const HISTORY_CSV_COLUMNS = [
  'Date (UTC)',
  'Type',
  'Amount (XSL)',
  'Amount (grains)',
  'Fee (XSL)',
  'Fee (grains)',
  'Status',
  'Block height',
  'Confirmations',
  'Txid',
  'Wallet',
  'Network',
] as const;

const TYPE_LABELS: Record<WalletHistoryRecord['direction'], string> = {
  received: 'Received',
  sent: 'Sent',
  mined: 'Mined',
  self: 'Self-transfer',
};

/** Exact signed decimal XSL string with all 8 places (no float rounding, no grouping). */
export function grainsToXslString(grains: string | bigint): string {
  const value = typeof grains === 'bigint' ? grains : BigInt(grains);
  const sign = value < 0n ? '-' : '';
  const abs = value < 0n ? -value : value;
  const whole = abs / GRAINS_PER_XSL;
  const frac = (abs % GRAINS_PER_XSL).toString().padStart(8, '0');
  return `${sign}${whole}.${frac}`;
}

/** Chain timestamps are Unix seconds; tolerate milliseconds too. */
export function historyTimestampToIso(timestamp: number | null): string {
  if (timestamp === null || !Number.isFinite(timestamp) || timestamp <= 0) return '';
  const ms = timestamp < 1e12 ? timestamp * 1000 : timestamp;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

/**
 * RFC 4180 field escaping. Also neutralizes spreadsheet formula injection: a text field
 * starting with =, +, -, @, tab or CR is prefixed with an apostrophe. Numeric amounts are
 * passed with `numeric` so a leading minus stays a number.
 */
export function csvField(value: string | number | null | undefined, numeric = false): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (!numeric && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function statusLabel(entry: WalletHistoryRecord): string {
  return entry.blockHeight === null ? 'Pending' : 'Confirmed';
}

export function buildHistoryCsv(exp: WalletHistoryExport): string {
  const rows = [HISTORY_CSV_COLUMNS.map((c) => csvField(c)).join(',')];
  for (const entry of exp.entries) {
    const fee = entry.direction === 'sent' || entry.direction === 'self' ? entry.feeGrains : '0';
    rows.push(
      [
        csvField(historyTimestampToIso(entry.timestamp)),
        csvField(TYPE_LABELS[entry.direction] ?? entry.direction),
        csvField(grainsToXslString(entry.amountGrains), true),
        csvField(BigInt(entry.amountGrains).toString(), true),
        csvField(grainsToXslString(fee), true),
        csvField(BigInt(fee).toString(), true),
        csvField(statusLabel(entry)),
        csvField(entry.blockHeight ?? '', true),
        csvField(entry.confirmations, true),
        csvField(entry.txid),
        csvField(exp.walletName),
        csvField(exp.network),
      ].join(','),
    );
  }
  // Trailing CRLF per RFC 4180; BOM so Excel opens UTF-8 wallet names correctly.
  return `﻿${rows.join('\r\n')}\r\n`;
}

/** `mill-primary-stash-transactions-2026-12-10.csv` */
export function historyCsvFilename(walletName: string, exportedAt: number): string {
  const slug =
    walletName
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'wallet';
  const day = new Date(exportedAt).toISOString().slice(0, 10);
  return `mill-${slug}-transactions-${day}.csv`;
}
