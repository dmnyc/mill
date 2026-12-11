import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { buildNostrPaperBackupPdf } from '../backup/paper-backup';
import { generateNostrKeypair } from '../nostr/crypto';
import { nip49Encrypt } from '../nostr/nip49';
import {
  extractNostrSecretFromPdf,
  extractNostrSecretFromPdfText,
  extractNostrSecretFromText,
  NCRYPTSEC_LENGTH,
  NSEC_LENGTH,
} from './nostr-secret-import';

describe('Nostr secret import', () => {
  const kp = generateNostrKeypair();

  it('finds a key in scanned QR text, with or without nostr:', () => {
    expect(extractNostrSecretFromText(kp.nsec)).toBe(kp.nsec);
    expect(extractNostrSecretFromText(`nostr:${kp.nsec.toUpperCase()}`)).toBe(kp.nsec);
    expect(extractNostrSecretFromText(kp.npub)).toBeNull();
    expect(extractNostrSecretFromText('xsl1qexample')).toBeNull();
  });

  it('reads the nsec back out of a Mill plaintext backup PDF', async () => {
    expect(kp.nsec).toHaveLength(NSEC_LENGTH);
    const pdf = buildNostrPaperBackupPdf({
      identityName: 'Test',
      npub: kp.npub,
      secret: kp.nsec,
      secretKind: 'nsec',
    });
    expect(await extractNostrSecretFromPdf(pdf)).toBe(kp.nsec);
  });

  it('reads a wrapped ncryptsec back out of a Mill encrypted backup PDF', async () => {
    const ncryptsec = await nip49Encrypt(kp.privkeyHex, 'paper-pass-49', { logN: 12 });
    expect(ncryptsec).toHaveLength(NCRYPTSEC_LENGTH);
    const pdf = buildNostrPaperBackupPdf({
      identityName: 'Test',
      npub: kp.npub,
      secret: ncryptsec,
      secretKind: 'ncryptsec',
    });
    expect(await extractNostrSecretFromPdf(pdf)).toBe(ncryptsec);
  });

  it('finds a key in a Flate-compressed content stream', async () => {
    const content = `BT (${kp.nsec.slice(0, 36)}) Tj ET BT (${kp.nsec.slice(36)}) Tj ET`;
    const compressed = deflateSync(Buffer.from(content, 'latin1'));
    const head = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Filter /FlateDecode >>\nstream\n', 'latin1');
    const tail = Buffer.from('\nendstream\nendobj\n%%EOF', 'latin1');
    const pdf = new Uint8Array(Buffer.concat([head, compressed, tail]));
    expect(await extractNostrSecretFromPdf(pdf)).toBe(kp.nsec);
  });

  it('stops joining lines at the key length and at non-key text', () => {
    const content = `(${kp.nsec.slice(0, 40)}) Tj (${kp.nsec.slice(40)}) Tj (extra) Tj`;
    expect(extractNostrSecretFromPdfText(content)).toBe(kp.nsec);
    const broken = `(${kp.nsec.slice(0, 40)}) Tj (Keep this safe.) Tj`;
    expect(extractNostrSecretFromPdfText(broken)).toBeNull();
  });

  it('returns null for a PDF without a key', async () => {
    expect(await extractNostrSecretFromPdf(new TextEncoder().encode('%PDF-1.4\n(hello) Tj'))).toBeNull();
  });
});
