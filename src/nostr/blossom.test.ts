import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { base64 } from '@scure/base';
import { describe, expect, it } from 'vitest';
import { MillEngine } from '../engine/engine-core';
import { MemoryStorageArea } from '../lib/ext';
import {
  BLOSSOM_UPLOAD_ENDPOINT,
  buildBlossomUploadAuthEvent,
  uploadImageToBlossom,
} from './blossom';
import { generateNostrKeypair, verifyNostrEvent, type SignedNostrEvent } from './crypto';

const SAMPLE_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe('Blossom BUD-02 / BUD-11 nostr.build image uploads', () => {
  it('builds a BUD-11 kind:24242 upload authorization event with required tags', () => {
    const hash = bytesToHex(sha256(SAMPLE_PNG_BYTES));
    const ev = buildBlossomUploadAuthEvent(hash, 'banner', 1_700_000_000);
    expect(ev.kind).toBe(24242);
    expect(ev.created_at).toBe(1_700_000_000);
    expect(ev.content).toContain('banner');
    expect(ev.tags).toEqual([
      ['t', 'upload'],
      ['x', hash],
      ['expiration', '1700000300'],
      ['server', 'blossom.nostr.build'],
    ]);
  });

  it('signs kind:24242 and PUTs bytes to blossom.nostr.build/upload with valid Authorization header', async () => {
    const kp = generateNostrKeypair();
    const expectedHash = bytesToHex(sha256(SAMPLE_PNG_BYTES));

    let capturedUrl = '';
    let capturedInit: RequestInit | undefined;

    const mockFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(
        JSON.stringify({
          url: `https://blossom.nostr.build/${expectedHash}.png`,
          sha256: expectedHash,
          size: SAMPLE_PNG_BYTES.byteLength,
          type: 'image/png',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const res = await uploadImageToBlossom({
      bytes: SAMPLE_PNG_BYTES,
      mimeType: 'image/png',
      privkeyHex: kp.privkeyHex,
      purpose: 'avatar',
      nowSec: 1_700_000_000,
      fetchImpl: mockFetch,
    });

    expect(capturedUrl).toBe(BLOSSOM_UPLOAD_ENDPOINT);
    expect(capturedInit?.method).toBe('PUT');

    const headers = capturedInit?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('image/png');
    expect(headers['X-SHA-256']).toBe(expectedHash);
    expect(headers.Authorization?.startsWith('Nostr ')).toBe(true);

    const decodedJson = new TextDecoder().decode(base64.decode(headers.Authorization!.slice('Nostr '.length)));
    const authEvent = JSON.parse(decodedJson) as SignedNostrEvent;
    expect(authEvent.kind).toBe(24242);
    expect(authEvent.pubkey).toBe(kp.pubkey);
    expect(verifyNostrEvent(authEvent)).toBe(true);
    expect(authEvent.tags).toContainEqual(['t', 'upload']);
    expect(authEvent.tags).toContainEqual(['x', expectedHash]);

    expect(res).toEqual({
      url: `https://blossom.nostr.build/${expectedHash}.png`,
      sha256: expectedHash,
      size: SAMPLE_PNG_BYTES.byteLength,
      type: 'image/png',
      server: 'blossom.nostr.build',
    });
  });

  it('rejects unsupported MIME types and surfaces X-Reason server errors', async () => {
    const kp = generateNostrKeypair();

    await expect(
      uploadImageToBlossom({
        bytes: SAMPLE_PNG_BYTES,
        mimeType: 'image/svg+xml',
        privkeyHex: kp.privkeyHex,
        purpose: 'avatar',
        fetchImpl: async () => new Response('ok', { status: 200 }),
      }),
    ).rejects.toThrow(/JPEG, PNG, WebP, and GIF/i);

    await expect(
      uploadImageToBlossom({
        bytes: SAMPLE_PNG_BYTES,
        mimeType: 'image/png',
        privkeyHex: kp.privkeyHex,
        purpose: 'banner',
        fetchImpl: async () =>
          new Response('', {
            status: 400,
            headers: { 'X-Reason': 'EXIF GPS metadata not allowed' },
          }),
      }),
    ).rejects.toThrow(/EXIF GPS metadata not allowed/);

    await expect(
      uploadImageToBlossom({
        bytes: SAMPLE_PNG_BYTES,
        mimeType: 'image/png',
        privkeyHex: kp.privkeyHex,
        purpose: 'avatar',
        fetchImpl: async () =>
          new Response(JSON.stringify({ url: 'http://insecure.example/a.png' }), { status: 200 }),
      }),
    ).rejects.toThrow(/valid HTTPS URL/i);
  });
});

describe('MillEngine NOSTR_BLOSSOM_UPLOAD user approval gate', () => {
  it('blocks unapproved uploads and signs with active Nostr key when approved', async () => {
    let fetchCalls = 0;
    let verifiedAuthPubkey = '';
    const expectedHash = bytesToHex(sha256(SAMPLE_PNG_BYTES));

    const mockFetch: typeof fetch = async (_input, init) => {
      fetchCalls += 1;
      const headers = init?.headers as Record<string, string>;
      const authEvent = JSON.parse(
        new TextDecoder().decode(base64.decode(headers.Authorization!.slice('Nostr '.length))),
      ) as SignedNostrEvent;
      expect(verifyNostrEvent(authEvent)).toBe(true);
      verifiedAuthPubkey = authEvent.pubkey;
      return new Response(
        JSON.stringify({
          url: `https://blossom.nostr.build/${expectedHash}.png`,
          sha256: expectedHash,
          size: SAMPLE_PNG_BYTES.byteLength,
          type: 'image/png',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const engine = new MillEngine({
      localArea: new MemoryStorageArea(),
      sessionArea: new MemoryStorageArea(),
      kdfIterations: 100_000,
      nip49LogN: 10,
      fetchImpl: mockFetch,
    });

    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'strong-password-123' },
    });
    const created = await engine.handle({
      type: 'NOSTR_CREATE',
      payload: { name: 'Blossom Tester' },
    });

    const fileBase64 = base64.encode(SAMPLE_PNG_BYTES);

    // Must reject when approved !== true without touching the network
    await expect(
      engine.handle({
        type: 'NOSTR_BLOSSOM_UPLOAD',
        payload: {
          identityId: created.identity.id,
          purpose: 'avatar',
          fileBase64,
          mimeType: 'image/png',
          approved: false,
        },
      }),
    ).rejects.toThrow(/approval is required/i);
    expect(fetchCalls).toBe(0);

    // Succeeds when explicitly approved by the user
    const uploaded = await engine.handle({
      type: 'NOSTR_BLOSSOM_UPLOAD',
      payload: {
        identityId: created.identity.id,
        purpose: 'banner',
        fileBase64,
        mimeType: 'image/png',
        approved: true,
      },
    });
    expect(fetchCalls).toBe(1);
    expect(verifiedAuthPubkey).toBe(created.identity.pubkey);
    expect(uploaded.url).toBe(`https://blossom.nostr.build/${expectedHash}.png`);
    expect(uploaded.server).toBe('blossom.nostr.build');
  });
});
