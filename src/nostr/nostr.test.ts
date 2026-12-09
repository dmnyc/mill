import { describe, expect, it } from 'vitest';
import { MemoryStorageArea } from '../lib/ext';
import {
  calcNip44PaddedLen,
  clearNostrCryptoCaches,
  decodeNostrSecret,
  decodeNpub,
  encodeNpub,
  encodeNsec,
  generateNostrKeypair,
  nip04Decrypt,
  nip04Encrypt,
  nip44Decrypt,
  nip44Encrypt,
  signNostrEvent,
  verifyNostrEvent,
} from './crypto';
import { nip49Decrypt, nip49Encrypt } from './nip49';
import { NostrPermissionsStore } from './permissions';
import {
  classifyEventKind,
  evaluateNostrPolicy,
  isHighRiskKind,
  isValidNip42AuthEvent,
} from './policy';

describe('Nostr crypto (secp256k1 / BIP-340 / NIP-19 / NIP-44 v2 / NIP-04)', () => {
  it('generates valid secp256k1 keys, round-trips NIP-19, and signs/verifies BIP-340 events', () => {
    const kp = generateNostrKeypair();
    expect(kp.privkeyHex).toMatch(/^[0-9a-f]{64}$/);
    expect(kp.pubkey).toMatch(/^[0-9a-f]{64}$/);
    expect(kp.npub.startsWith('npub1')).toBe(true);
    expect(kp.nsec.startsWith('nsec1')).toBe(true);

    expect(decodeNpub(kp.npub)).toBe(kp.pubkey);
    expect(encodeNpub(kp.pubkey)).toBe(kp.npub);
    expect(encodeNsec(kp.privkeyHex)).toBe(kp.nsec);
    expect(decodeNostrSecret(kp.nsec).privkeyHex).toBe(kp.privkeyHex);
    expect(decodeNostrSecret(kp.privkeyHex).pubkey).toBe(kp.pubkey);

    const signed = signNostrEvent(
      {
        kind: 1,
        created_at: 1_700_000_000,
        tags: [['t', 'scruple']],
        content: 'Hello from Mill!',
      },
      kp.privkeyHex,
    );
    expect(signed.pubkey).toBe(kp.pubkey);
    expect(verifyNostrEvent(signed)).toBe(true);

    // Tampered content fails verification
    expect(verifyNostrEvent({ ...signed, content: 'Tampered' })).toBe(false);

    // Author mismatch rejects immediately
    const other = generateNostrKeypair();
    expect(() =>
      signNostrEvent(
        {
          pubkey: other.pubkey,
          kind: 1,
          created_at: 1_700_000_000,
          tags: [],
          content: 'Spoofed author',
        },
        kp.privkeyHex,
      ),
    ).toThrow(/does not match/);
  });

  it('implements NIP-44 v2 padding, bidirectional encryption, tamper detection, and cache clearing', () => {
    expect(calcNip44PaddedLen(1)).toBe(32);
    expect(calcNip44PaddedLen(32)).toBe(32);
    expect(calcNip44PaddedLen(33)).toBe(64);
    expect(calcNip44PaddedLen(256)).toBe(256);
    expect(calcNip44PaddedLen(257)).toBe(320);

    const alice = generateNostrKeypair();
    const bob = generateNostrKeypair();
    const message = 'Private Scruple invoice: 12.5 XSL 🌾';

    const cipher = nip44Encrypt(message, alice.privkeyHex, bob.pubkey);
    expect(nip44Decrypt(cipher, bob.privkeyHex, alice.pubkey)).toBe(message);
    expect(nip44Decrypt(cipher, alice.privkeyHex, bob.pubkey)).toBe(message);

    // Tampered MAC fails decryption
    const tampered = cipher.slice(0, -4) + (cipher.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    expect(() => nip44Decrypt(tampered, bob.privkeyHex, alice.pubkey)).toThrow();
    expect(() => nip44Decrypt('#future', bob.privkeyHex, alice.pubkey)).toThrow();

    // Clearing ECDH cache works cleanly and re-derives transparently
    clearNostrCryptoCaches();
    expect(nip44Decrypt(cipher, bob.privkeyHex, alice.pubkey)).toBe(message);
  });

  it('implements NIP-04 legacy encryption and decryption', () => {
    const alice = generateNostrKeypair();
    const bob = generateNostrKeypair();
    const ct = nip04Encrypt('Legacy DM payload', alice.privkeyHex, bob.pubkey);
    expect(ct).toContain('?iv=');
    expect(nip04Decrypt(ct, bob.privkeyHex, alice.pubkey)).toBe('Legacy DM payload');
    expect(() => nip04Decrypt('not-valid-nip04', bob.privkeyHex, alice.pubkey)).toThrow();
  });
});

describe('NIP-49 (ncryptsec1...)', () => {
  it('encrypts and decrypts with NFKC normalization and rejects wrong passwords', async () => {
    const kp = generateNostrKeypair();
    // Use logN=12 in unit test for fast execution while exercising the exact scrypt + XChaCha20-Poly1305 spec
    const ncryptsec = await nip49Encrypt(kp.privkeyHex, 'caf\u00e9-pass', { logN: 12 });
    expect(ncryptsec.startsWith('ncryptsec1')).toBe(true);

    // Equivalent decomposed Unicode password (NFKC normalized) decrypts cleanly
    const decrypted = await nip49Decrypt(ncryptsec, 'cafe\u0301-pass');
    expect(decrypted.privkeyHex).toBe(kp.privkeyHex);
    expect(decrypted.logN).toBe(12);
    expect(decrypted.keySecurity).toBe(0x02);

    await expect(nip49Decrypt(ncryptsec, 'wrong-password')).rejects.toThrow(/Incorrect NIP-49/);
  });
});

describe('Canonical Nostr Signing Policy & Per-Identity Permissions', () => {
  const pubA = 'aa'.repeat(32);
  const pubB = 'bb'.repeat(32);

  it('enforces high-risk kind prompts even on trusted hosts or active relax windows', () => {
    const highRiskKinds = [0, 3, 5, 62, 9734, 10000, 10002, 10050, 19999, 23194, 23195, 24133];
    const now = Date.now();

    for (const kind of highRiskKinds) {
      expect(isHighRiskKind(kind)).toBe(true);
      const decision = evaluateNostrPolicy({
        method: 'signEvent',
        host: 'primal.net',
        targetPubkey: pubA,
        knownPubkeys: [pubA],
        permission: { level: 'trusted', updatedAt: now, allowedKinds: [1] },
        isMultiAccountHost: false,
        activeRelaxWindow: {
          pubkey: pubA,
          host: 'primal.net',
          createdAt: now,
          expiresAt: now + 600_000,
        },
        event: { kind, created_at: Math.floor(now / 1000), tags: [], content: '' },
        nowMs: now,
      });

      expect(decision.outcome).toBe('prompt');
      if (decision.outcome === 'prompt') {
        expect(decision.allowStandingKindGrant).toBe(false);
        expect(decision.allowTimedRelax).toBe(false);
      }
      expect(classifyEventKind(kind).warning).toBeTruthy();
    }
  });

  it('handles NIP-42 (kind 22242) structurally and fails closed on mismatched author pubkey', () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const validAuth = {
      kind: 22242,
      created_at: nowSec,
      tags: [
        ['relay', 'wss://relay.example.com'],
        ['challenge', 'abc123'],
      ],
      content: '',
    };
    expect(isValidNip42AuthEvent(validAuth, nowSec)).toBe(true);

    // Authorized host + structurally valid NIP-42 => auto-allow
    const allowed = evaluateNostrPolicy({
      method: 'signEvent',
      host: 'client.example.com',
      targetPubkey: pubA,
      knownPubkeys: [pubA],
      permission: { level: 'readonly', updatedAt: nowSec * 1000, allowedKinds: [] },
      isMultiAccountHost: false,
      activeRelaxWindow: null,
      event: validAuth,
      nowMs: nowSec * 1000,
    });
    expect(allowed.outcome).toBe('allow');

    // Unauthorized host (`ask`) => prompt
    const askDecision = evaluateNostrPolicy({
      method: 'signEvent',
      host: 'client.example.com',
      targetPubkey: pubA,
      knownPubkeys: [pubA],
      permission: null,
      isMultiAccountHost: false,
      activeRelaxWindow: null,
      event: validAuth,
      nowMs: nowSec * 1000,
    });
    expect(askDecision.outcome).toBe('prompt');

    // Mismatched author pubkey => deny (fail closed)
    const denied = evaluateNostrPolicy({
      method: 'signEvent',
      host: 'client.example.com',
      targetPubkey: pubA,
      knownPubkeys: [pubA, pubB],
      permission: { level: 'trusted', updatedAt: nowSec * 1000, allowedKinds: [] },
      isMultiAccountHost: false,
      activeRelaxWindow: null,
      event: { pubkey: pubB, kind: 1, created_at: nowSec, tags: [], content: 'hi' },
      nowMs: nowSec * 1000,
    });
    expect(denied.outcome).toBe('deny');
  });

  it('isolates trust per identity, suppresses standing grants on multi-account hosts, and purges on delete', async () => {
    const store = new NostrPermissionsStore({
      localArea: new MemoryStorageArea(),
      sessionArea: new MemoryStorageArea(),
    });

    await store.setHostTrustLevel(pubA, 'snort.social', 'readonly');
    await store.grantStandingKind(pubA, 'snort.social', 1);
    await store.startRelaxWindow(pubA, 'snort.social', 15);

    // High-risk kind cannot be granted standing permission
    await expect(store.grantStandingKind(pubA, 'snort.social', 3)).rejects.toThrow(/High-risk/);

    // Identity B has NO trust on snort.social
    expect(await store.getHostPermission(pubB, 'snort.social')).toBeNull();
    expect(await store.getActiveRelaxWindow(pubB, 'snort.social')).toBeNull();
    expect(await store.isMultiAccountHost('snort.social')).toBe(false);

    // Once identity B also interacts with snort.social, it becomes a multi-account shared host
    await store.setHostTrustLevel(pubB, 'snort.social', 'readonly');
    expect(await store.isMultiAccountHost('snort.social')).toBe(true);

    const multiDecision = evaluateNostrPolicy({
      method: 'signEvent',
      host: 'snort.social',
      targetPubkey: pubA,
      knownPubkeys: [pubA, pubB],
      permission: await store.getHostPermission(pubA, 'snort.social'),
      isMultiAccountHost: true,
      activeRelaxWindow: null,
      event: { kind: 1, created_at: Math.floor(Date.now() / 1000), tags: [], content: 'note' },
    });
    expect(multiDecision.outcome).toBe('prompt');

    // Purging identity A deletes all its host permissions and relax windows without touching B
    await store.purgeIdentity(pubA);
    expect(await store.getHostPermission(pubA, 'snort.social')).toBeNull();
    expect(await store.getActiveRelaxWindow(pubA, 'snort.social')).toBeNull();
    expect((await store.getHostPermission(pubB, 'snort.social'))?.level).toBe('readonly');
  });
});
