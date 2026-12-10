import QRCode from 'qrcode';

export type PdfFontId = 'F1' | 'F2' | 'F3' | 'F4';

const PAGE_WIDTH = 612; // US Letter 8.5 in * 72 pt
const PAGE_HEIGHT = 792; // US Letter 11 in * 72 pt

const WINANSI_OCTAL: Record<string, string> = {
  '\u2026': '\\205', // ellipsis
  '\u2018': '\\221', // left single quote
  '\u2019': '\\222', // right single quote
  '\u201c': '\\223', // left double quote
  '\u201d': '\\224', // right double quote
  '\u2013': '\\226', // en-dash
  '\u2014': '\\227', // em-dash
  '\u00b7': '\\267', // middle dot
};

function sanitizePdfText(text: string): string {
  // Preserve ASCII and supported WinAnsi punctuation; replace unsupported code points cleanly.
  let out = text.replace(/\u2108/g, 'XSL');
  out = out.replace(/[^\x20-\x7E\u00b7\u2013\u2014\u2018\u2019\u201c\u201d\u2026]/g, ' ');
  return out;
}

function escapePdfString(text: string): string {
  const clean = sanitizePdfText(text);
  let out = '';
  for (const ch of clean) {
    if (ch === '\\') {
      out += '\\\\';
    } else if (ch === '(') {
      out += '\\(';
    } else if (ch === ')') {
      out += '\\)';
    } else if (ch in WINANSI_OCTAL) {
      out += WINANSI_OCTAL[ch]!;
    } else {
      out += ch;
    }
  }
  return out;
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

  /** Split text into lines the same way `wrappedText` draws it, so callers can size boxes first. */
  wrapLines(value: string, maxCharsPerLine: number, breakWords = false): string[] {
    const clean = sanitizePdfText(value);
    const lines: string[] = [];

    if (breakWords) {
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
    return lines;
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
    const lines = this.wrapLines(value, maxCharsPerLine, options?.breakWords);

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

  /**
   * Render the finalized Mill wordmark (`viewBox="0 0 229 128"`) as native PDF vector paths
   * (cubic Beziers + rectangles, crisp at any print DPI).
   * Returns the rendered width in points for convenient layout alignment.
   */
  millLogo(
    x: number,
    y: number,
    heightPt: number,
    wordmarkRgb: [number, number, number],
    stalkRgb: [number, number, number],
  ): number {
    const scale = heightPt / 128;
    const s = scale.toFixed(5);
    const [wr, wg, wb] = wordmarkRgb;
    const [sr, sg, sb] = stalkRgb;

    // Map SVG top-down viewBox (0..229, 0..128) cleanly into PDF bottom-up user space.
    this.commands.push(
      [
        'q',
        `${s} 0 0 -${s} ${fmt(x)} ${fmt(this.pdfY(y))} cm`,
        // Letter 'm'
        `${fmt(wr)} ${fmt(wg)} ${fmt(wb)} rg`,
        '12 44 m 25.2 44 l 25.2 53.6 l',
        '29.4 46.8 36.4 42.8 45.2 42.8 c',
        '54.8 42.8 61.6 46.9 65.4 54.4 c',
        '70.2 46.9 77.6 42.8 86.8 42.8 c',
        '102.6 42.8 112 52.6 112 69.2 c',
        '112 114 l 98 114 l 98 70.8 l',
        '98 60.6 92.6 55.2 83.4 55.2 c',
        '74.4 55.2 69 61 69 71.2 c',
        '69 114 l 55 114 l 55 70.8 l',
        '55 60.6 49.6 55.2 40.4 55.2 c',
        '31.4 55.2 26 61 26 71.2 c',
        '26 114 l 12 114 l 12 44 l h f',
        // Two 'l' bars
        '172 12 14 102 re 203 12 14 102 re f',
        // Letter 'i' (3-tier grain head + vertical stalk, translate(120.5, 6) scale(0.67))
        'q 0.67 0 0 0.67 120.5 6 cm',
        `${fmt(sr)} ${fmt(sg)} ${fmt(sb)} rg`,
        '32 6 m 43 14.5 43 32.5 32 42 c 21 32.5 21 14.5 32 6 c h f',
        '8 34 m 8 54 19.5 65 32 65 c 44.5 65 56 54 56 34 c 44.5 34 36.2 44.5 35.2 58.2 c 28.8 58.2 l 27.8 44.5 19.5 34 8 34 c h f',
        '8 61 m 8 81 19.5 92 32 92 c 44.5 92 56 81 56 61 c 44.5 61 36.2 71.5 35.2 85.2 c 28.8 85.2 l 27.8 71.5 19.5 61 8 61 c h f',
        '8 88 m 8 104.31 15.65 114.64 25.25 117.89 c 25.25 161.19 l 38.75 161.19 l 38.75 117.89 l 48.35 114.64 56 104.31 56 88 c 44.5 88 36.2 98.5 35.2 112.2 c 28.8 112.2 l 27.8 98.5 19.5 88 8 88 c h f',
        'Q',
        'Q',
      ].join(' '),
    );

    return 229 * scale;
  }

  build(): Uint8Array {
    const streamBody = `${this.commands.join('\n')}\n`;
    const encoder = new TextEncoder();
    const streamLen = encoder.encode(streamBody).byteLength;

    const objects: string[] = [
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >> >> /Contents 8 0 R >>\nendobj\n`,
      '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
      '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>\nendobj\n',
      '7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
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
