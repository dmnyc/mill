import { hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { bech32 } from '@scure/base';
import { describe, expect, it } from 'vitest';
import {
  decodeNostrEntity,
  extractMentionedPubkeys,
  formatProfileMentionLabel,
  parseNostrBio,
} from './bio';

function encodeNprofile(pubkeyHex: string, relays: string[]): string {
  const pubBytes = hexToBytes(pubkeyHex);
  const parts: number[] = [0, 32, ...pubBytes];
  for (const relay of relays) {
    const rBytes = utf8ToBytes(relay);
    parts.push(1, rBytes.length, ...rBytes);
  }
  return bech32.encode('nprofile', bech32.toWords(new Uint8Array(parts)), 1500);
}

describe('Nostr bio parser', () => {
  const samplePubkey = 'e469138e6d53c59573b3a6f7f1614c98e2524c2838c569dc41c1343e1b448b84';
  const sampleNpub = bech32.encode('npub', bech32.toWords(hexToBytes(samplePubkey)));

  it('preserves newlines and normalizes CRLF', () => {
    const tokens = parseNostrBio('Line one\r\nLine two\n\nLine three');
    expect(tokens).toEqual([{ type: 'text', value: 'Line one\nLine two\n\nLine three' }]);
  });

  it('parses URLs, strips trailing punctuation, and formats display hosts cleanly', () => {
    const tokens = parseNostrBio(
      'Sidecar mixologist. https://sidecar.top.\nCheck (https://zap.cooking/)!',
    );
    expect(tokens).toEqual([
      { type: 'text', value: 'Sidecar mixologist. ' },
      { type: 'url', href: 'https://sidecar.top/', display: 'sidecar.top' },
      { type: 'text', value: '.\nCheck (' },
      { type: 'url', href: 'https://zap.cooking/', display: 'zap.cooking' },
      { type: 'text', value: ')!' },
    ]);
  });

  it('decodes NIP-21 nostr:npub and nostr:nprofile entities with TLV relay hints', () => {
    const nprofile = encodeNprofile(samplePubkey, ['wss://relay.primal.net']);
    const tokens = parseNostrBio(`Design at nostr:${sampleNpub} and nostr:${nprofile}`);

    const nostrTokens = tokens.filter((t) => t.type === 'nostr');
    expect(nostrTokens).toHaveLength(2);
    expect(nostrTokens[0]).toMatchObject({
      type: 'nostr',
      kind: 'npub',
      entity: sampleNpub,
      pubkeyHex: samplePubkey,
      href: `https://njump.me/${sampleNpub}`,
    });
    expect(nostrTokens[1]).toMatchObject({
      type: 'nostr',
      kind: 'nprofile',
      pubkeyHex: samplePubkey,
      relayHints: ['wss://relay.primal.net'],
    });

    const extracted = extractMentionedPubkeys(tokens);
    expect(extracted.pubkeys).toEqual([samplePubkey]);
    expect(extracted.relayHints).toEqual(['wss://relay.primal.net']);
  });

  it('keeps malformed nostr: strings as plain text without throwing', () => {
    expect(decodeNostrEntity('npub1notvalidbech32')).toBeNull();
    const tokens = parseNostrBio('Broken nostr:npub1notvalidbech32 tag');
    expect(tokens).toEqual([{ type: 'text', value: 'Broken nostr:npub1notvalidbech32 tag' }]);
  });

  it('parses standalone hashtags without corrupting URL fragments or angle-bracket text', () => {
    const tokens = parseNostrBio(
      'Powered by #NostrForever\nhttps://example.com/page#anchor </time2build>',
    );
    expect(tokens).toEqual([
      { type: 'text', value: 'Powered by ' },
      { type: 'hashtag', tag: 'NostrForever', raw: '#NostrForever' },
      { type: 'text', value: '\n' },
      { type: 'url', href: 'https://example.com/page#anchor', display: 'example.com/page#anchor' },
      { type: 'text', value: ' </time2build>' },
    ]);
  });

  it('formats resolved profile mention labels cleanly', () => {
    expect(formatProfileMentionLabel({ displayName: 'Resolvr' }, '@npub1…')).toBe('@Resolvr');
    expect(formatProfileMentionLabel({ name: '@time2build' }, '@npub1…')).toBe('@time2build');
    expect(formatProfileMentionLabel({ nip05: 'alice@scruple.money' }, '@npub1…')).toBe('@alice');
    expect(formatProfileMentionLabel(null, '@npub1fmun…wc40')).toBe('@npub1fmun…wc40');
  });
});
