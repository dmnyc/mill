import { wordlist as BIP39_ENGLISH } from '@scure/bip39/wordlists/english.js';

/**
 * Standard SeedQR: a BIP-39 mnemonic written as digits, one zero-padded 4-digit
 * wordlist index per word (so 24 words -> 96 digits). It is the format hardware
 * signers such as SeedSigner and Jade read natively, and digits pack into a smaller
 * QR code than words do.
 * Spec: https://github.com/SeedSigner/seedsigner/blob/dev/docs/seed_qr/README.md
 *
 * Errors report a word's position, never its value: this runs on live seed material
 * and error messages can end up in logs.
 */

const WORD_INDEX = new Map<string, number>(BIP39_ENGLISH.map((word, index) => [word, index]));

/** Mill wallets use 24-word phrases. */
export const SEED_WORD_COUNT = 24;

function normalizeWords(mnemonic: string): string[] {
  return mnemonic.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** Encode a mnemonic as a Standard SeedQR digit string. */
export function encodeStandardSeedQr(mnemonic: string): string {
  return normalizeWords(mnemonic)
    .map((word, position) => {
      const index = WORD_INDEX.get(word);
      if (index === undefined) {
        throw new Error(`Word ${position + 1} is not in the BIP-39 English wordlist.`);
      }
      return index.toString().padStart(4, '0');
    })
    .join('');
}

/** Decode a Standard SeedQR digit string into a space-separated mnemonic. */
export function decodeStandardSeedQr(digits: string): string {
  if (!/^[0-9]+$/.test(digits)) {
    throw new Error('Not a Standard SeedQR code.');
  }
  if (digits.length % 4 !== 0) {
    throw new Error('This SeedQR is malformed: it must hold one 4-digit number per word.');
  }
  const words: string[] = [];
  for (let position = 0; position < digits.length; position += 4) {
    const index = Number.parseInt(digits.slice(position, position + 4), 10);
    const word = BIP39_ENGLISH[index];
    if (word === undefined) {
      throw new Error(`Word ${position / 4 + 1} in this SeedQR is outside the BIP-39 wordlist.`);
    }
    words.push(word);
  }
  return words.join(' ');
}

/**
 * Read a scanned recovery-phrase QR, accepting either a Standard SeedQR digit string
 * or plain words, and return the normalized space-separated phrase. Throws when the
 * payload is not a 24-word phrase made of BIP-39 English words. The engine still
 * runs its full checksum validation when the phrase is imported.
 */
export function decodeScannedSeedPhrase(payload: string): string {
  const trimmed = payload.trim();
  const phrase = /^[0-9]+$/.test(trimmed) ? decodeStandardSeedQr(trimmed) : trimmed;
  const words = normalizeWords(phrase);
  if (words.length !== SEED_WORD_COUNT) {
    throw new Error(
      `That QR holds ${words.length} word${words.length === 1 ? '' : 's'}; Mill restores 24-word recovery phrases.`,
    );
  }
  words.forEach((word, position) => {
    if (!WORD_INDEX.has(word)) {
      throw new Error(`Word ${position + 1} is not in the BIP-39 English wordlist.`);
    }
  });
  return words.join(' ');
}
