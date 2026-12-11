import { describe, expect, it } from 'vitest';
import { MillEngine } from '../engine/engine-core';
import { MemoryStorageArea } from '../lib/ext';
import { generateNostrKeypair, signNostrEvent, verifyNostrEvent } from './crypto';
import {
  buildKind10002Tags,
  DEFAULT_BOOTSTRAP_RELAYS,
  fetchNostrProfileAndRelays,
  INDEXER_RELAYS,
  NIP65_INDEXER_RELAYS,
  normalizeRelayUrl,
  NOSTR_ABOUT_MAX_LENGTH,
  parseKind0Content,
  parseKind10002Tags,
  publishNostrEventToRelays,
  serializeKind0Content,
  STARTER_LARGE_RELAYS,
  STARTER_PRIMARY_RELAY,
  STARTER_REACH_RELAYS,
  starterRelaysFor,
  type NostrRelayNetworkClient,
} from './relays';

describe('Sidecar-aligned Nostr relay policy', () => {
  it('avoids unreliable nos.lol and damus mega-hub in default bootstrap relays', () => {
    expect(DEFAULT_BOOTSTRAP_RELAYS).not.toHaveProperty('wss://nos.lol');
    expect(DEFAULT_BOOTSTRAP_RELAYS).not.toHaveProperty('wss://relay.damus.io');
    expect(DEFAULT_BOOTSTRAP_RELAYS['wss://relay.nos.social']).toEqual({
      read: true,
      write: false,
    });
  });

  it('deterministically selects 3 non-large starter relays per pubkey', () => {
    const pub1 = 'a'.repeat(64);
    const pub2 = '1234567890abcdef'.repeat(4);

    const relays1 = starterRelaysFor(pub1);
    const relays1Repeat = starterRelaysFor(pub1);
    const relays2 = starterRelaysFor(pub2);

    expect(relays1).toEqual(relays1Repeat);
    expect(relays1).toHaveLength(3);
    expect(relays1[0]).toBe(STARTER_PRIMARY_RELAY);
    expect(STARTER_REACH_RELAYS).toContain(relays1[1]);
    for (const url of [...relays1, ...relays2]) {
      expect(STARTER_LARGE_RELAYS).not.toContain(url);
    }
    expect(new Set(relays1).size).toBe(3);
  });

  it('normalizes relay URLs and rejects non-ws schemes', () => {
    expect(normalizeRelayUrl('  wss://Relay.Nostr.Net/  ')).toBe('wss://relay.nostr.net');
    expect(normalizeRelayUrl('wss://example.com/nostr/')).toBe('wss://example.com/nostr');
    expect(normalizeRelayUrl('https://example.com')).toBeNull();
    expect(normalizeRelayUrl('javascript:alert(1)')).toBeNull();
  });

  it('keeps a long bio whole, so editing and re-publishing it never cuts it short', () => {
    const longBio = 'Milling grain since block one. '.repeat(60).trim(); // ~1,850 chars
    expect(longBio.length).toBeGreaterThan(600);
    const parsed = parseKind0Content(JSON.stringify({ name: 'miller', about: longBio }));
    expect(parsed?.about).toBe(longBio);
    expect(JSON.parse(serializeKind0Content(parsed!)).about).toBe(longBio);

    // Only absurdly large bios are capped.
    const huge = 'x'.repeat(NOSTR_ABOUT_MAX_LENGTH + 50);
    expect(parseKind0Content(JSON.stringify({ about: huge }))?.about).toHaveLength(
      NOSTR_ABOUT_MAX_LENGTH,
    );
  });

  it('parses and serializes kind:0 metadata while enforcing https URLs', () => {
    const parsed = parseKind0Content(
      JSON.stringify({
        name: 'alice',
        display_name: 'Alice Miller',
        about: 'Running my own relays',
        picture: 'https://cdn.example.com/alice.png',
        website: 'javascript:alert(1)',
        nip05: 'alice@scruple.money',
        lud16: 'alice@coinos.io',
      }),
      1_700_000_000,
    );

    expect(parsed).toEqual({
      name: 'alice',
      displayName: 'Alice Miller',
      about: 'Running my own relays',
      picture: 'https://cdn.example.com/alice.png',
      nip05: 'alice@scruple.money',
      lud16: 'alice@coinos.io',
      updatedAt: 1_700_000_000_000,
    });

    const roundTrip = JSON.parse(serializeKind0Content(parsed!)) as Record<string, string>;
    expect(roundTrip.display_name).toBe('Alice Miller');
    expect(roundTrip.name).toBe('alice');
    expect(roundTrip.picture).toBe('https://cdn.example.com/alice.png');
    expect(roundTrip.website).toBeUndefined();
  });

  it('round-trips NIP-65 kind:10002 relay tags', () => {
    const tags = buildKind10002Tags({
      'wss://relay.btcforplebs.com/': { read: true, write: true },
      'wss://relay.nos.social': { read: true, write: false },
      'wss://nostr.data.haus': { read: false, write: true },
    });
    expect(tags).toEqual([
      ['r', 'wss://relay.btcforplebs.com'],
      ['r', 'wss://relay.nos.social', 'read'],
      ['r', 'wss://nostr.data.haus', 'write'],
    ]);
    expect(parseKind10002Tags(tags)).toEqual({
      'wss://relay.btcforplebs.com': { read: true, write: true },
      'wss://relay.nos.social': { read: true, write: false },
      'wss://nostr.data.haus': { read: false, write: true },
    });
  });

  it('verifies event signatures and keeps newest kind:0 and kind:10002 over WebSocket', async () => {
    const kp = generateNostrKeypair();
    const olderKind0 = signNostrEvent(
      {
        created_at: 1_700_000_010,
        kind: 0,
        tags: [],
        content: JSON.stringify({ display_name: 'Old Name' }),
      },
      kp.privkeyHex,
    );
    const newerKind0 = signNostrEvent(
      {
        created_at: 1_700_000_099,
        kind: 0,
        tags: [],
        content: JSON.stringify({ display_name: 'Fresh Name', name: 'fresh', about: 'Hello' }),
      },
      kp.privkeyHex,
    );
    const tamperedKind0 = {
      ...newerKind0,
      created_at: 1_700_009_999,
      content: JSON.stringify({ display_name: 'Spoofed' }),
    };
    const kind10002 = signNostrEvent(
      {
        created_at: 1_700_000_050,
        kind: 10002,
        tags: [
          ['r', 'wss://relay.btcforplebs.com'],
          ['r', 'wss://relay.nos.social', 'read'],
        ],
        content: '',
      },
      kp.privkeyHex,
    );

    class MockWebSocket {
      url: string;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;

      constructor(url: string) {
        this.url = url;
        queueMicrotask(() => this.onopen?.());
      }

      send(raw: string) {
        const msg = JSON.parse(raw) as unknown[];
        if (msg[0] === 'REQ') {
          const subId = msg[1] as string;
          queueMicrotask(() => {
            this.onmessage?.({ data: JSON.stringify(['EVENT', subId, olderKind0]) });
            this.onmessage?.({ data: JSON.stringify(['EVENT', subId, tamperedKind0]) });
            this.onmessage?.({ data: JSON.stringify(['EVENT', subId, newerKind0]) });
            this.onmessage?.({ data: JSON.stringify(['EVENT', subId, kind10002]) });
            this.onmessage?.({ data: JSON.stringify(['EOSE', subId]) });
          });
        } else if (msg[0] === 'EVENT') {
          const ev = msg[1] as { id: string };
          queueMicrotask(() => {
            this.onmessage?.({ data: JSON.stringify(['OK', ev.id, true, '']) });
          });
        }
      }

      close() {
        // no-op
      }
    }

    const fetched = await fetchNostrProfileAndRelays(kp.pubkey, {
      timeoutMs: 500,
      WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    });
    expect(fetched.profile?.displayName).toBe('Fresh Name');
    expect(fetched.profile?.name).toBe('fresh');
    expect(fetched.relays).toEqual({
      'wss://relay.btcforplebs.com': { read: true, write: true },
      'wss://relay.nos.social': { read: true, write: false },
    });

    const published = await publishNostrEventToRelays(newerKind0, ['wss://relay.btcforplebs.com'], {
      timeoutMs: 500,
      WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    });
    expect(published.okRelays).toEqual(['wss://relay.btcforplebs.com']);
    expect(published.failedRelays).toEqual([]);
  });
});

describe('MillEngine Nostr kind:0 auto-populate, editing, and NIP-65 publishing', () => {
  it('auto-populates kind:0 profile & NIP-65 relays on import, and signs kind:0 / kind:10002 updates', async () => {
    const publishedEvents: Array<{ kind: number; content: string; tags: string[][]; relays: string[] }> = [];
    const kp = generateNostrKeypair();

    const mockRelayClient: NostrRelayNetworkClient = {
      fetchProfileAndRelays: async (pubkeyHex) => {
        if (pubkeyHex === kp.pubkey) {
          return {
            profile: {
              displayName: 'Satoshi Miller',
              name: 'satoshi',
              about: 'Post-quantum explorer',
              nip05: 'satoshi@scruple.money',
              updatedAt: 1_700_000_000_000,
            },
            profileCreatedAt: 1_700_000_000,
            relays: {
              'wss://relay.btcforplebs.com': { read: true, write: true },
              'wss://nostr.data.haus': { read: true, write: true },
            },
            relaysCreatedAt: 1_700_000_000,
            respondedRelays: ['wss://purplepag.es'],
          };
        }
        return {
          profile: null,
          profileCreatedAt: null,
          relays: null,
          relaysCreatedAt: null,
          respondedRelays: [],
        };
      },
      publishEvent: async (signedEvent, relayUrls) => {
        expect(verifyNostrEvent(signedEvent)).toBe(true);
        publishedEvents.push({
          kind: signedEvent.kind,
          content: signedEvent.content,
          tags: signedEvent.tags,
          relays: relayUrls,
        });
        return { okRelays: relayUrls, failedRelays: [] };
      },
    };

    const engine = new MillEngine({
      localArea: new MemoryStorageArea(),
      sessionArea: new MemoryStorageArea(),
      kdfIterations: 100_000,
      nip49LogN: 10,
      nostrRelayClient: mockRelayClient,
    });

    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'strong-password-123' },
    });

    // 1. Created identity gets Sidecar 3-relay starter set (no nos.lol / damus)
    const created = await engine.handle({ type: 'NOSTR_CREATE', payload: { name: 'Fresh Key' } });
    expect(Object.keys(created.identity.relays)).toHaveLength(3);
    expect(Object.keys(created.identity.relays)[0]).toBe(STARTER_PRIMARY_RELAY);
    expect(created.identity.relays).not.toHaveProperty('wss://nos.lol');

    // 1b. Previewing an nsec reads kind:0 & NIP-65 relays immediately without mutating vault
    const previewBefore = await engine.handle({
      type: 'NOSTR_PREVIEW_KEY',
      payload: { secret: kp.nsec },
    });
    expect(previewBefore.pubkey).toBe(kp.pubkey);
    expect(previewBefore.npub).toBe(kp.npub);
    expect(previewBefore.alreadyImported).toBe(false);
    expect(previewBefore.profile?.displayName).toBe('Satoshi Miller');
    expect(previewBefore.relays).toEqual({
      'wss://relay.btcforplebs.com': { read: true, write: true },
      'wss://nostr.data.haus': { read: true, write: true },
    });

    // 2. Imported identity reuses prefetched kind:0 profile, displayName label, and NIP-65 relays
    const imported = await engine.handle({
      type: 'NOSTR_IMPORT',
      payload: {
        secret: kp.nsec,
        skipProfileFetch: true,
        prefetchedProfile: previewBefore.profile ?? undefined,
        prefetchedRelays: previewBefore.relays ?? undefined,
      },
    });
    expect(imported.profileFound).toBe(true);
    expect(imported.relaysFound).toBe(true);
    expect(imported.identity.name).toBe('Satoshi Miller');
    expect(imported.identity.profile?.nip05).toBe('satoshi@scruple.money');
    expect(imported.identity.relays).toEqual({
      'wss://relay.btcforplebs.com': { read: true, write: true },
      'wss://nostr.data.haus': { read: true, write: true },
    });

    // 2b. Previewing the same key again flags alreadyImported = true
    const previewAfter = await engine.handle({
      type: 'NOSTR_PREVIEW_KEY',
      payload: { secret: kp.nsec },
    });
    expect(previewAfter.alreadyImported).toBe(true);

    // 3. Updating profile signs kind:0 and broadcasts to write relays + INDEXER_RELAYS
    const updated = await engine.handle({
      type: 'NOSTR_UPDATE_PROFILE',
      payload: {
        identityId: imported.identity.id,
        profile: {
          displayName: 'Satoshi Updated',
          name: 'satoshi',
          about: 'Updated from Mill',
          lud16: 'satoshi@coinos.io',
        },
        publish: true,
      },
    });
    expect(updated.eventId).toMatch(/^[0-9a-f]{64}$/);
    expect(updated.status.activeNostrIdentity?.name).toBe('Satoshi Updated');
    expect(updated.status.activeNostrIdentity?.profile?.about).toBe('Updated from Mill');
    expect(publishedEvents[0]?.kind).toBe(0);
    expect(publishedEvents[0]?.relays).toEqual(
      expect.arrayContaining(['wss://relay.btcforplebs.com', ...INDEXER_RELAYS]),
    );

    // 4. Publishing relay list signs NIP-65 kind:10002 to configured relays + NIP65_INDEXER_RELAYS
    const relPub = await engine.handle({
      type: 'NOSTR_PUBLISH_RELAYS',
      payload: {
        identityId: imported.identity.id,
        relays: {
          'wss://relay.btcforplebs.com': { read: true, write: true },
          'wss://relay.nos.social': { read: true, write: false },
        },
      },
    });
    expect(relPub.eventId).toMatch(/^[0-9a-f]{64}$/);
    expect(publishedEvents[1]?.kind).toBe(10002);
    expect(publishedEvents[1]?.tags).toEqual([
      ['r', 'wss://relay.btcforplebs.com'],
      ['r', 'wss://relay.nos.social', 'read'],
    ]);
    expect(publishedEvents[1]?.relays).toEqual(
      expect.arrayContaining(['wss://relay.btcforplebs.com', ...NIP65_INDEXER_RELAYS]),
    );
  });
});
