/**
 * Read a Nostr private key (nsec or NIP-49 ncryptsec) out of scanned QR text or a
 * Mill paper-backup PDF. These only find and normalize the key; the import form still
 * validates it (and decrypts an ncryptsec) exactly as if it had been typed.
 */

/** bech32 lengths: an nsec holds 32 bytes, a NIP-49 ncryptsec holds 91. */
export const NSEC_LENGTH = 63;
export const NCRYPTSEC_LENGTH = 162;

const SECRET_IN_TEXT_RE = /(?:nostr:)?((?:nsec|ncryptsec)1[02-9ac-hj-np-z]{20,})/i;

/** Find an nsec or ncryptsec in decoded QR text, tolerating a `nostr:` prefix. */
export function extractNostrSecretFromText(text: string): string | null {
  const match = SECRET_IN_TEXT_RE.exec(text.trim());
  return match ? match[1]!.toLowerCase() : null;
}

/** Every `(...) Tj` string in a PDF content stream, with PDF escapes undone. */
function pdfTextRuns(content: string): string[] {
  const runs: string[] = [];
  const re = /\(((?:\\[\s\S]|[^\\)])*)\)\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(content))) {
    runs.push(match[1]!.replace(/\\([()\\])/g, '$1'));
  }
  return runs;
}

/**
 * Find a key in PDF content-stream text. Mill's backup sheet prints the key as real
 * text (which is what makes it selectable), wrapped over several lines, each its own
 * text run. So when a run starts a key, keep appending the runs that follow, as long
 * as they are nothing but key characters, until the key reaches its fixed length.
 * Bounded by that length, so a caption that follows can't be swallowed.
 */
export function extractNostrSecretFromPdfText(content: string): string | null {
  const runs = pdfTextRuns(content);
  for (let i = 0; i < runs.length; i += 1) {
    const head = /(?:nostr:)?((?:nsec|ncryptsec)1[0-9a-z]*)$/i.exec(runs[i]!.trim());
    if (!head) continue;
    let key = head[1]!.toLowerCase();
    const want = key.startsWith('ncryptsec1') ? NCRYPTSEC_LENGTH : NSEC_LENGTH;
    for (let j = i + 1; j < runs.length && key.length < want; j += 1) {
      const next = runs[j]!.trim();
      if (!/^[0-9a-z]+$/i.test(next)) break;
      key += next.toLowerCase();
    }
    if (key.length >= want) return key.slice(0, want);
  }
  return null;
}

function bytesToLatin1(bytes: Uint8Array): string {
  let out = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return out;
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Find a key in a PDF file. Mill's own sheets are uncompressed, so the key is usually
 * found directly; a sheet re-saved by another tool may have Flate-compressed streams,
 * so each stream is inflated and searched too.
 */
export async function extractNostrSecretFromPdf(bytes: Uint8Array): Promise<string | null> {
  const raw = bytesToLatin1(bytes);
  const direct = extractNostrSecretFromPdfText(raw);
  if (direct) return direct;
  if (typeof DecompressionStream !== 'function') return null;

  const streamRe = /stream\r?\n/g;
  let match: RegExpExecArray | null;
  while ((match = streamRe.exec(raw))) {
    const start = match.index + match[0].length;
    let end = raw.indexOf('endstream', start);
    if (end === -1) continue;
    // Trailing EOL bytes before `endstream` make the inflate fail, so trim them.
    while (end > start && (bytes[end - 1] === 0x0a || bytes[end - 1] === 0x0d)) end -= 1;
    try {
      const found = extractNostrSecretFromPdfText(bytesToLatin1(await inflate(bytes.subarray(start, end))));
      if (found) return found;
    } catch {
      // Not a Flate stream (or truncated); try the next one.
    }
  }
  return null;
}
