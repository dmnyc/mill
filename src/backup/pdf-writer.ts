import QRCode from 'qrcode';

export type PdfFontId = 'F1' | 'F2' | 'F3' | 'F4';

const PAGE_WIDTH = 612; // US Letter 8.5 in * 72 pt
const PAGE_HEIGHT = 792; // US Letter 11 in * 72 pt

function sanitizePdfAscii(text: string): string {
  // Replace common Unicode typography with clean PDF WinAnsi/ASCII equivalents so standard Type 1 fonts render reliably.
  return text
    .replace(/\u2014/g, '--')
    .replace(/\u2013/g, '-')
    .replace(/\u2018|\u2019/g, "'")
    .replace(/\u201c|\u201d/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/\u00b7/g, ' - ')
    .replace(/\u2108/g, 'XSL')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfString(text: string): string {
  return sanitizePdfAscii(text)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * Hand-rolled zero-dependency PDF 1.4 vector writer (US Letter, 612x792 pt).
 * Uses top-down Y coordinates (y=0 at top edge) and converts cleanly to PDF bottom-up coordinates.
 * Fonts:
 * - F1: Helvetica
 * - F2: Helvetica-Bold
 * - F3: Courier
 * - F4: Courier-Bold
 */
export class SimplePdfWriter {
  private readonly commands: string[] = [];
  readonly width = PAGE_WIDTH;
  readonly height = PAGE_HEIGHT;

  private pdfY(topY: number): number {
    return PAGE_HEIGHT - topY;
  }

  fillRect(x: number, y: number, w: number, h: number, rgb: [number, number, number]): void {
    const [r, g, b] = rgb;
    this.commands.push(
      `${fmt(r)} ${fmt(g)} ${fmt(b)} rg ${fmt(x)} ${fmt(this.pdfY(y + h))} ${fmt(w)} ${fmt(h)} re f`,
    );
  }

  strokeRect(
    x: number,
    y: number,
    w: number,
    h: number,
    rgb: [number, number, number],
    lineWidth = 0.75,
  ): void {
    const [r, g, b] = rgb;
    this.commands.push(
      `${fmt(lineWidth)} w ${fmt(r)} ${fmt(g)} ${fmt(b)} RG ${fmt(x)} ${fmt(this.pdfY(y + h))} ${fmt(w)} ${fmt(h)} re S`,
    );
  }

  line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rgb: [number, number, number],
    lineWidth = 0.75,
  ): void {
    const [r, g, b] = rgb;
    this.commands.push(
      `${fmt(lineWidth)} w ${fmt(r)} ${fmt(g)} ${fmt(b)} RG ${fmt(x1)} ${fmt(this.pdfY(y1))} m ${fmt(x2)} ${fmt(this.pdfY(y2))} l S`,
    );
  }

  text(
    value: string,
    x: number,
    y: number,
    options?: {
      font?: PdfFontId;
      size?: number;
      rgb?: [number, number, number];
    },
  ): void {
    const font = options?.font ?? 'F1';
    const size = options?.size ?? 10;
    const [r, g, b] = options?.rgb ?? [0.1, 0.09, 0.07];
    this.commands.push(
      `BT /${font} ${fmt(size)} Tf ${fmt(r)} ${fmt(g)} ${fmt(b)} rg ${fmt(x)} ${fmt(this.pdfY(y))} Td (${escapePdfString(value)}) Tj ET`,
    );
  }

  wrappedText(
    value: string,
    x: number,
    y: number,
    maxCharsPerLine: number,
    lineHeight: number,
    options?: {
      font?: PdfFontId;
      size?: number;
      rgb?: [number, number, number];
      breakWords?: boolean;
    },
  ): number {
    const clean = sanitizePdfAscii(value);
    const lines: string[] = [];

    if (options?.breakWords) {
      for (let i = 0; i < clean.length; i += maxCharsPerLine) {
        lines.push(clean.slice(i, i + maxCharsPerLine));
      }
    } else {
      const words = clean.split(/\s+/).filter(Boolean);
      let current = '';
      for (const word of words) {
        if (!current) {
          current = word;
        } else if (current.length + 1 + word.length <= maxCharsPerLine) {
          current = `${current} ${word}`;
        } else {
          lines.push(current);
          current = word;
        }
      }
      if (current) lines.push(current);
    }

    let cursorY = y;
    for (const line of lines) {
      this.text(line, x, cursorY, options);
      cursorY += lineHeight;
    }
    return cursorY;
  }

  /**
   * Render a crisp vector QR code (every dark module drawn as a vector PDF rectangle, sharp at any DPI).
   */
  qrCode(data: string, x: number, y: number, sizePt: number): void {
    const qr = QRCode.create(data, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const quiet = 2;
    const totalModules = count + quiet * 2;
    const moduleSize = sizePt / totalModules;

    // White quiet-zone background + subtle hairline frame
    this.fillRect(x, y, sizePt, sizePt, [1, 1, 1]);
    this.strokeRect(x, y, sizePt, sizePt, [0.82, 0.79, 0.72], 0.6);

    const rects: string[] = ['0.07 0.06 0.04 rg'];
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.modules.get(row, col)) {
          const rx = x + (col + quiet) * moduleSize;
          const ry = y + (row + quiet) * moduleSize;
          rects.push(
            `${fmt(rx)} ${fmt(this.pdfY(ry + moduleSize))} ${fmt(moduleSize)} ${fmt(moduleSize)} re`,
          );
        }
      }
    }
    rects.push('f');
    this.commands.push(rects.join(' '));
  }

  build(): Uint8Array {
    const streamBody = `${this.commands.join('\n')}\n`;
    const encoder = new TextEncoder();
    const streamLen = encoder.encode(streamBody).byteLength;

    const objects: string[] = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >> >> /Contents 8 0 R >>\nendobj\n`,
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
      '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>\nendobj\n',
      '7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n',
      `8 0 obj\n<< /Length ${streamLen} >>\nstream\n${streamBody}endstream\nendobj\n`,
    ];

    const header = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const chunks: Uint8Array[] = [encoder.encode(header)];
    let offset = chunks[0]!.byteLength;
    const offsets: number[] = [0];

    for (const obj of objects) {
      offsets.push(offset);
      const bytes = encoder.encode(obj);
      chunks.push(bytes);
      offset += bytes.byteLength;
    }

    const xrefStart = offset;
    const xrefLines = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n'];
    for (let i = 1; i < offsets.length; i += 1) {
      xrefLines.push(`${String(offsets[i]!).padStart(10, '0')} 00000 n \n`);
    }
    xrefLines.push(
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`,
    );
    chunks.push(encoder.encode(xrefLines.join('')));

    const totalLen = chunks.reduce((sum, c) => sum + c.byteLength, 0);
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const chunk of chunks) {
      out.set(chunk, pos);
      pos += chunk.byteLength;
    }
    return out;
  }
}
