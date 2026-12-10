import { describe, expect, it } from 'vitest';
import {
  decodeScannedSeedPhrase,
  decodeStandardSeedQr,
  encodeStandardSeedQr,
} from './seed-qr';

// 24-word test vector from the Standard SeedQR specification.
const SPEC_PHRASE =
  'attack pizza motion avocado network gather crop fresh patrol unusual wild holiday candy pony ranch winter theme error hybrid van cereal salon goddess expire';
const SPEC_DIGITS =
  '011513251154012711900771041507421289190620080870026613431420201617920614089619290300152408010643';

describe('Standard SeedQR', () => {
  it('encodes the specification test vector', () => {
    expect(encodeStandardSeedQr(SPEC_PHRASE)).toBe(SPEC_DIGITS);
  });

  it('decodes the specification test vector', () => {
    expect(decodeStandardSeedQr(SPEC_DIGITS)).toBe(SPEC_PHRASE);
  });

  it('covers both ends of the wordlist and ignores case and extra spaces', () => {
    expect(encodeStandardSeedQr('  Abandon   ZOO ')).toBe('00002047');
    expect(decodeStandardSeedQr('00002047')).toBe('abandon zoo');
  });

  it('reports the position, not the value, of an unknown word', () => {
    expect(() => encodeStandardSeedQr('abandon notaword zoo')).toThrow(/^Word 2 /);
    expect(() => encodeStandardSeedQr('abandon notaword zoo')).not.toThrow(/notaword/);
  });

  it('rejects malformed digit strings', () => {
    expect(() => decodeStandardSeedQr('12a4')).toThrow(/Not a Standard SeedQR/);
    expect(() => decodeStandardSeedQr('00001')).toThrow(/4-digit/);
    expect(() => decodeStandardSeedQr('00002048')).toThrow(/Word 2 .*outside/);
  });
});

describe('decodeScannedSeedPhrase', () => {
  it('accepts a SeedQR digit string', () => {
    expect(decodeScannedSeedPhrase(SPEC_DIGITS)).toBe(SPEC_PHRASE);
  });

  it('accepts plain words and normalizes case and whitespace', () => {
    const messy = SPEC_PHRASE.toUpperCase().split(' ').join('  \n');
    expect(decodeScannedSeedPhrase(messy)).toBe(SPEC_PHRASE);
  });

  it('only accepts 24-word phrases', () => {
    const twelve = SPEC_PHRASE.split(' ').slice(0, 12).join(' ');
    expect(() => decodeScannedSeedPhrase(twelve)).toThrow(/holds 12 words.*24-word/);
    expect(() => decodeScannedSeedPhrase(encodeStandardSeedQr(twelve))).toThrow(/holds 12 words/);
  });

  it('rejects words outside the BIP-39 list without echoing them', () => {
    const words = SPEC_PHRASE.split(' ');
    words[4] = 'bitcoin1';
    expect(() => decodeScannedSeedPhrase(words.join(' '))).toThrow(/^Word 5 /);
    expect(() => decodeScannedSeedPhrase(words.join(' '))).not.toThrow(/bitcoin1/);
  });

  it('rejects things that are not recovery phrases', () => {
    expect(() => decodeScannedSeedPhrase('xsl1qexampleaddress')).toThrow(/holds 1 word/);
  });
});
