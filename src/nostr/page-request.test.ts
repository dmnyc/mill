import { describe, expect, it } from 'vitest';
import { MAX_PAGE_EVENT_BYTES, MAX_PAGE_TEXT_BYTES, validatePageRequest } from './page-request';

const PEER = 'ab'.repeat(32);

describe('validatePageRequest', () => {
  it('accepts getters and rejects unknown methods', () => {
    expect(validatePageRequest({ method: 'getPublicKey' })).toEqual({
      ok: true,
      request: { method: 'getPublicKey' },
    });
    expect(validatePageRequest({ method: 'signSchnorr' }).ok).toBe(false);
    expect(validatePageRequest({ method: 42 }).ok).toBe(false);
    expect(validatePageRequest({}).ok).toBe(false);
  });

  it('normalizes a signEvent with missing tags and content instead of throwing later', () => {
    const res = validatePageRequest({
      method: 'signEvent',
      params: { event: { kind: 22242, created_at: 1700000000.7 } },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.request.event).toEqual({
        kind: 22242,
        created_at: 1700000000,
        tags: [],
        content: '',
      });
    }
  });

  it('coerces numeric tag values to strings and lowercases the pubkey', () => {
    const res = validatePageRequest({
      method: 'signEvent',
      params: { event: { kind: 1, tags: [['amount', 21000]], content: 'hi', pubkey: PEER.toUpperCase() } },
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.request.event?.tags).toEqual([['amount', '21000']]);
      expect(res.request.event?.pubkey).toBe(PEER);
    }
  });

  it('rejects malformed events with a clear error', () => {
    const bad: unknown[] = [
      undefined,
      'not an event',
      { kind: 1.5 },
      { kind: -1 },
      { kind: 70000 },
      { kind: 1, content: 7 },
      { kind: 1, tags: 'p' },
      { kind: 1, tags: ['p'] },
      { kind: 1, tags: [[{}]] },
      { kind: 1, created_at: 'now' },
      { kind: 1, pubkey: 'npub1xyz' },
    ];
    for (const event of bad) {
      const res = validatePageRequest({ method: 'signEvent', params: { event } });
      expect(res.ok, JSON.stringify(event)).toBe(false);
    }
  });

  it('rejects events over the size cap', () => {
    const content = 'x'.repeat(MAX_PAGE_EVENT_BYTES);
    const res = validatePageRequest({ method: 'signEvent', params: { event: { kind: 1, content } } });
    expect(res).toEqual({ ok: false, error: `Event is larger than ${MAX_PAGE_EVENT_BYTES / 1024} KB` });
  });

  it('validates encrypt/decrypt peer pubkey, text type, and size', () => {
    expect(
      validatePageRequest({ method: 'nip44.encrypt', params: { peerPubkey: PEER, text: 'hello' } }).ok,
    ).toBe(true);
    expect(
      validatePageRequest({ method: 'nip44.encrypt', params: { peerPubkey: 'npub1', text: 'hello' } }).ok,
    ).toBe(false);
    expect(validatePageRequest({ method: 'nip04.decrypt', params: { peerPubkey: PEER } }).ok).toBe(false);
    expect(
      validatePageRequest({
        method: 'nip44.decrypt',
        params: { peerPubkey: PEER, text: 'x'.repeat(MAX_PAGE_TEXT_BYTES + 1) },
      }).ok,
    ).toBe(false);
  });
});
