import type { ScrupleNetwork } from '../keystore/migrations';
import { SimplePdfWriter } from './pdf-writer';

const UMBER_INK: [number, number, number] = [0.09, 0.08, 0.06];
const MUTED_INK: [number, number, number] = [0.38, 0.35, 0.29];
const OCHRE: [number, number, number] = [0.68, 0.48, 0.16];
const PARCHMENT_BG: [number, number, number] = [0.97, 0.96, 0.93];
const BORDER_RULE: [number, number, number] = [0.83, 0.8, 0.73];
const WARN_BG: [number, number, number] = [0.98, 0.93, 0.89];
const WARN_INK: [number, number, number] = [0.65, 0.24, 0.14];

function formatDateIso(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function truncateHeaderLabel(value: string, maxLen: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, maxLen - 1).trimEnd()}\u2026`;
}

/**
 * Warning panel sized to its wrapped body text. The body wraps to the panel's inner
 * width (Helvetica body text averages just under half an em per character), and the panel grows with
 * the line count so no line can spill past its border.
 */
function drawWarningBox(
  pdf: SimplePdfWriter,
  margin: number,
  contentWidth: number,
  top: number,
  title: string,
  body: string,
  lineHeight: number,
): number {
  const padX = 14;
  const bodySize = 8.5;
  const titleBaseline = top + 18;
  const bodyBaseline = titleBaseline + 14;
  const maxChars = Math.floor((contentWidth - padX * 2) / (bodySize * 0.49));
  const lines = pdf.wrapLines(body, maxChars);
  const bottom = bodyBaseline + (lines.length - 1) * lineHeight + 12;

  pdf.fillRect(margin, top, contentWidth, bottom - top, WARN_BG);
  pdf.strokeRect(margin, top, contentWidth, bottom - top, WARN_INK, 0.9);
  pdf.text(title, margin + padX, titleBaseline, { font: 'F2', size: 9.5, rgb: WARN_INK });
  pdf.wrappedText(body, margin + padX, bodyBaseline, maxChars, lineHeight, {
    font: 'F1',
    size: bodySize,
    rgb: UMBER_INK,
  });
  return bottom;
}

function drawHeaderBand(
  pdf: SimplePdfWriter,
  margin: number,
  contentWidth: number,
  title: string,
  titleSize: number,
  subtitle: string,
): void {
  const headerTop = 38;
  const headerHeight = 62;
  pdf.fillRect(margin, headerTop, contentWidth, headerHeight, PARCHMENT_BG);
  pdf.strokeRect(margin, headerTop, contentWidth, headerHeight, BORDER_RULE, 0.8);
  pdf.fillRect(margin, headerTop, 6, headerHeight, OCHRE);

  const logoHeight = 32;
  const logoWidth = (logoHeight * 229) / 128;
  const logoX = margin + contentWidth - logoWidth - 14;
  const logoY = headerTop + (headerHeight - logoHeight) / 2;
  pdf.millLogo(logoX, logoY, logoHeight, UMBER_INK, OCHRE);

  pdf.text(title, margin + 18, 62, {
    font: 'F2',
    size: titleSize,
    rgb: UMBER_INK,
  });
  pdf.text(subtitle, margin + 18, 82, {
    font: 'F1',
    size: 8,
    rgb: MUTED_INK,
  });
}

export interface ScruplePaperBackupInput {
  walletName: string;
  network: ScrupleNetwork;
  primaryAddress: string;
  recoveryWords: string[];
  createdAt?: number;
}

export function buildScruplePaperBackupPdf(input: ScruplePaperBackupInput): Uint8Array {
  const pdf = new SimplePdfWriter();
  const margin = 44;
  const contentWidth = pdf.width - margin * 2;
  const dateStr = formatDateIso(input.createdAt ?? Date.now());

  // Header band with vector Mill logo
  drawHeaderBand(
    pdf,
    margin,
    contentWidth,
    'MILL — SCRUPLE PAPER RECOVERY SHEET',
    13.5,
    `Wallet: ${truncateHeaderLabel(input.walletName, 26)}  |  Network: ${input.network.toUpperCase()}  |  Scheme: scruple-hd-v1 (SQIsign L1)  |  Date: ${dateStr}`,
  );

  // Direct Security Warning
  drawWarningBox(
    pdf,
    margin,
    contentWidth,
    114,
    'SECURITY WARNING — KEEP THIS SHEET OFFLINE AND PRIVATE',
    'Anyone who sees these 24 words can spend all Scruple (XSL) in this wallet forever. Print this sheet, then delete the PDF file. Never store it on cloud servers or send it by email or chat. Keep the printed copy in a locked physical location, and never photograph it or type the words into any website.',
    11,
  );

  // 24-Word Recovery Grid (3 columns x 8 rows)
  pdf.text('24-WORD BIP-39 RECOVERY PHRASE', margin, 197, {
    font: 'F2',
    size: 10.5,
    rgb: UMBER_INK,
  });

  const gridTop = 209;
  const cols = 3;
  const rows = 8;
  const colGap = 12;
  const rowHeight = 32;
  const cellWidth = (contentWidth - colGap * (cols - 1)) / cols;

  for (let i = 0; i < Math.min(24, input.recoveryWords.length); i += 1) {
    const col = Math.floor(i / rows);
    const row = i % rows;
    const x = margin + col * (cellWidth + colGap);
    const y = gridTop + row * (rowHeight + 6);
    pdf.fillRect(x, y, cellWidth, rowHeight, PARCHMENT_BG);
    pdf.strokeRect(x, y, cellWidth, rowHeight, BORDER_RULE, 0.7);
    pdf.text(`${String(i + 1).padStart(2, '0')}.`, x + 10, y + 20, {
      font: 'F3',
      size: 9.5,
      rgb: MUTED_INK,
    });
    pdf.text(input.recoveryWords[i] ?? '', x + 34, y + 20, {
      font: 'F4',
      size: 11,
      rgb: UMBER_INK,
    });
  }

  // Primary Receive Address + Vector QR
  const addrSectionTop = 532;
  pdf.line(margin, addrSectionTop - 12, margin + contentWidth, addrSectionTop - 12, BORDER_RULE, 0.8);
  pdf.text('PRIMARY RECEIVE ADDRESS (INDEX #0 — PUBLIC)', margin, addrSectionTop + 4, {
    font: 'F2',
    size: 10,
    rgb: UMBER_INK,
  });

  const qrSize = 112;
  pdf.qrCode(input.primaryAddress, margin, addrSectionTop + 16, qrSize);
  pdf.text('Public Bech32m Address:', margin + qrSize + 18, addrSectionTop + 34, {
    font: 'F2',
    size: 9,
    rgb: MUTED_INK,
  });
  pdf.wrappedText(input.primaryAddress, margin + qrSize + 18, addrSectionTop + 50, 46, 13, {
    font: 'F3',
    size: 9.5,
    rgb: UMBER_INK,
    breakWords: true,
  });
  pdf.wrappedText(
    'This address is safe to share for receiving XSL. It is cryptographically independent from any Nostr identity stored in Mill.',
    margin + qrSize + 18,
    addrSectionTop + 96,
    62,
    12,
    { font: 'F1', size: 8.5, rgb: MUTED_INK },
  );

  // Footer
  pdf.line(margin, 742, margin + contentWidth, 742, BORDER_RULE, 0.7);
  pdf.text(
    'Generated locally by Mill (github.com/dmnyc/mill) — Zero external network requests',
    margin,
    758,
    { font: 'F1', size: 8, rgb: MUTED_INK },
  );

  return pdf.build();
}

export interface NostrPaperBackupInput {
  identityName: string;
  npub: string;
  secret: string;
  secretKind: 'nsec' | 'ncryptsec';
  createdAt?: number;
}

export function buildNostrPaperBackupPdf(input: NostrPaperBackupInput): Uint8Array {
  const pdf = new SimplePdfWriter();
  const margin = 44;
  const contentWidth = pdf.width - margin * 2;
  const dateStr = formatDateIso(input.createdAt ?? Date.now());
  const isEncrypted = input.secretKind === 'ncryptsec';

  // Header band with vector Mill logo
  drawHeaderBand(
    pdf,
    margin,
    contentWidth,
    isEncrypted
      ? 'MILL — NOSTR ENCRYPTED PAPER BACKUP (NIP-49)'
      : 'MILL — NOSTR PLAINTEXT PAPER BACKUP (NSEC)',
    12.5,
    `Identity: ${truncateHeaderLabel(input.identityName, 36)}  |  Curve: secp256k1 (independent of Scruple)  |  Date: ${dateStr}`,
  );

  // Security Warning
  drawWarningBox(
    pdf,
    margin,
    contentWidth,
    114,
    isEncrypted
      ? 'ENCRYPTED KEY (NIP-49) — PASSWORD REQUIRED TO RESTORE'
      : 'PLAINTEXT SECRET KEY (NSEC) — TREAT LIKE CASH',
    isEncrypted
      ? 'This ncryptsec1 key is encrypted with your NIP-49 passphrase (scrypt + XChaCha20-Poly1305). You MUST remember or separately store that passphrase; without it, this key cannot be decrypted. Print this sheet, then delete the PDF file. Never store it on cloud servers or send it by email or chat.'
      : 'This nsec1 key is UNENCRYPTED. Anyone who scans this QR code or copies the text below gains permanent control over your Nostr identity and DMs. Print this sheet, then delete the PDF file. Never store it on cloud servers or send it by email or chat. Keep the printed copy in a locked physical location and never photograph it.',
    11.5,
  );

  // Public Key Section (npub)
  const pubTop = 202;
  pdf.text('PUBLIC IDENTITY (NPUB — SAFE TO SHARE)', margin, pubTop, {
    font: 'F2',
    size: 10.5,
    rgb: UMBER_INK,
  });
  const pubQrSize = 132;
  pdf.qrCode(input.npub, margin, pubTop + 12, pubQrSize);
  pdf.text('NIP-19 Public Key:', margin + pubQrSize + 20, pubTop + 30, {
    font: 'F2',
    size: 9,
    rgb: MUTED_INK,
  });
  pdf.wrappedText(input.npub, margin + pubQrSize + 20, pubTop + 48, 44, 14, {
    font: 'F3',
    size: 9.5,
    rgb: UMBER_INK,
    breakWords: true,
  });

  // Secret Key Section (nsec or ncryptsec)
  const secTop = 382;
  pdf.line(margin, secTop - 16, margin + contentWidth, secTop - 16, BORDER_RULE, 0.8);
  pdf.text(
    isEncrypted
      ? 'ENCRYPTED PRIVATE KEY (NIP-49 NCRYPTSEC1)'
      : 'PRIVATE SIGNING KEY (NIP-19 NSEC1 — KEEP SECRET)',
    margin,
    secTop,
    { font: 'F2', size: 10.5, rgb: WARN_INK },
  );

  const secQrSize = 186;
  pdf.qrCode(input.secret, margin, secTop + 14, secQrSize);

  const textColX = margin + secQrSize + 20;
  pdf.text(isEncrypted ? 'ncryptsec1 payload:' : 'nsec1 secret:', textColX, secTop + 30, {
    font: 'F2',
    size: 9,
    rgb: MUTED_INK,
  });
  pdf.wrappedText(input.secret, textColX, secTop + 48, 36, 13, {
    font: 'F4',
    size: 9,
    rgb: UMBER_INK,
    breakWords: true,
  });

  // Restore notes box
  const notesTop = 612;
  pdf.fillRect(margin, notesTop, contentWidth, 92, PARCHMENT_BG);
  pdf.strokeRect(margin, notesTop, contentWidth, 92, BORDER_RULE, 0.7);
  pdf.text('HOW TO RESTORE IN MILL OR ANY COMPATIBLE NOSTR CLIENT', margin + 14, notesTop + 20, {
    font: 'F2',
    size: 9,
    rgb: UMBER_INK,
  });
  pdf.wrappedText(
    isEncrypted
      ? '1. Open Mill -> Nostr -> Import Identity. 2. Paste or scan the ncryptsec1 string above. 3. Enter your NIP-49 decryption password. Because this key is independent of your Scruple wallets, importing it will never overwrite your XSL seeds.'
      : '1. Open Mill -> Nostr -> Import Identity. 2. Paste or scan the nsec1 string above. Because this key is independent of your Scruple wallets, importing it will never overwrite your XSL seeds.',
    margin + 14,
    notesTop + 36,
    92,
    12,
    { font: 'F1', size: 8.5, rgb: MUTED_INK },
  );

  // Footer
  pdf.line(margin, 742, margin + contentWidth, 742, BORDER_RULE, 0.7);
  pdf.text(
    'Generated locally by Mill (github.com/dmnyc/mill) — Vector PDF 1.4 with crisp QR modules',
    margin,
    758,
    { font: 'F1', size: 8, rgb: MUTED_INK },
  );

  return pdf.build();
}
