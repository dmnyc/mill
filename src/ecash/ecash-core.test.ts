// Tests for the Mill eCash policy/quorum/trail core (ported from crumbs, bigint-native).
import { describe, it, expect, vi } from 'vitest';
import { validatePolicy, enforce, toBigInt } from './policy-core';
import { isValidBftQuorum, extractQuorum, normalizeCustodyMode, verifyFederationJoin } from './quorum';
import { Trail, MemoryTrailSink, tokenFingerprint } from './trail';

const FED = 'a'.repeat(64);

const basePolicy = {
  version: 1,
  ecash: {
    enabled: true,
    max_per_note_grains: 100000000n,
    max_per_day_grains: 500000000n,
    max_note_count: 4,
    allowed_federations: [FED],
    require_quorum_check: true,
    auto_swap_on_receive: true,
    allow_htlc_claims: true,
    pocket_change_cap_grains: 1000000000n,
    min_reserve_grains: 1000000n,
  },
  onchain: { enabled: false, max_per_tx_grains: 0n, max_per_day_grains: 0n, allowed_addresses: [], allow_fee_bump: false },
  clock: { max_skew_seconds: 300 },
};

describe('policy-core', () => {
  const now = 1767000000;

  it('rejects auto_swap_on_receive=false (SIP-0002 3.6)', () => {
    const p = { ...basePolicy, ecash: { ...basePolicy.ecash, auto_swap_on_receive: false } };
    expect(() => validatePolicy(p)).toThrow(/swap_on_receive/);
  });

  it('handles bigint amounts beyond Number.MAX_SAFE_INTEGER without precision loss', () => {
    // 2^53+1 cannot be a JS number; enforce() must not silently coerce it.
    const bigPolicy = { ...basePolicy, ecash: { ...basePolicy.ecash, max_per_note_grains: 9007199254740993n, max_per_day_grains: 18014398509481984n } };
    const d = enforce(bigPolicy, 'ecash.pay', {
      amount_grains: '9007199254740993', // decimal string from the wire
      federation_id: FED,
      today_spent_grains: '0',
      now,
    });
    expect(d.allow).toBe(true);
  });

  it('denies over-cap pay even at bigint scale', () => {
    const d = enforce(basePolicy, 'ecash.pay', {
      amount_grains: 9007199254740993n,
      federation_id: FED,
      today_spent_grains: 0n,
      now,
    });
    // amount exceeds max_per_note (1e8) regardless of bigint scale
    expect(d.allow).toBe(false);
    expect(d.reason).toMatch(/max_per_note/);
  });

  it('denies one-shot pay without counter', () => {
    const d = enforce(basePolicy, 'ecash.pay', { amount_grains: 1n, federation_id: FED, now });
    expect(d.allow).toBe(false);
    expect(d.reason).toMatch(/counter unavailable/);
  });

  it('denies unknown federation', () => {
    const d = enforce(basePolicy, 'ecash.pay', {
      amount_grains: 1n, federation_id: 'b'.repeat(64), today_spent_grains: 0n, now,
    });
    expect(d.allow).toBe(false);
  });

  it('toBigInt handles bigint/number/decimal-string', () => {
    expect(toBigInt(5n)).toBe(5n);
    expect(toBigInt(5)).toBe(5n);
    expect(toBigInt('9007199254740993')).toBe(9007199254740993n);
    expect(() => toBigInt(1.5)).toThrow();
  });
});

describe('quorum (SIP-0002 5.1)', () => {
  it('accepts recommended 5-of-7', () => {
    expect(isValidBftQuorum(5, 7)).toBe(true);
  });
  it('rejects 2-of-3 and 3-of-5', () => {
    expect(isValidBftQuorum(2, 3)).toBe(false);
    expect(isValidBftQuorum(3, 5)).toBe(false);
  });
  it('rejects N > 15', () => {
    expect(isValidBftQuorum(11, 16)).toBe(false);
  });
  it('single_node_dev only for explicit 1-of-1 mode (single_xsl1 is an alias)', () => {
    expect(isValidBftQuorum(1, 1)).toBe(false);
    expect(isValidBftQuorum(1, 1, 'single_node_dev')).toBe(true);
    expect(isValidBftQuorum(2, 2, 'single_node_dev')).toBe(false);
    expect(normalizeCustodyMode('single_node_dev')).toBe('single_node_dev');
    expect(normalizeCustodyMode('single_xsl1')).toBe('single_node_dev');
    expect(normalizeCustodyMode('federated_xsl2_tiered')).toBe('federated_xsl2_tiered');
    expect(normalizeCustodyMode(undefined)).toBe('federated_xsl2_tiered');
    const devInfo = { federation_id: FED, custody: { mode: 'single_node_dev', threshold: 1, guardians_total: 1 } };
    expect(verifyFederationJoin(devInfo, FED, [FED]).mode).toBe('single_node_dev');
  });
  it('extractQuorum reads the custody info shape', () => {
    const q = extractQuorum({ federation_id: FED, custody: { threshold: 5, guardians_total: 7 } });
    expect(q).toEqual({ m: 5n, n: 7n });
  });
  it('extractQuorum fails closed on inconsistent explicit vs list length', () => {
    const q = extractQuorum({ threshold: 3, total_guardians: 5, guardians: [{}, {}, {}, {}, {}, {}, {}] });
    expect(q).toBeNull();
  });
  it('verifyFederationJoin enforces allowlist + quorum + id match', () => {
    const info = { federation_id: FED, custody: { mode: 'federated_xsl2_tiered', threshold: 2, guardians_total: 3 } };
    expect(() => verifyFederationJoin(info, FED, [FED])).toThrow(/3M > 2N/);
    expect(() => verifyFederationJoin(info, 'c'.repeat(64), [FED])).toThrow(/mismatch/);
    expect(() => verifyFederationJoin(info, FED, ['b'.repeat(64)])).toThrow(/allowlist/);
  });
});

describe('trail', () => {
  it('fingerprints tokens without storing raw bearer notes', async () => {
    const sink = new MemoryTrailSink();
    const spy = vi.spyOn(sink, 'append');
    const trail = new Trail(sink);
    await trail.record({ action: 'ecash.receive', decision: 'ALLOW', reason: 'ok', token: 'scashAsecret123' });
    const logged = JSON.stringify(sink.all());
    expect(logged).not.toContain('scashAsecret123');
    expect(logged).toContain('token_hash');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('tokenFingerprint is stable SHA-256 prefix', async () => {
    const a = await tokenFingerprint('scashAxyz');
    const b = await tokenFingerprint('scashAxyz');
    expect(a).toBe(b);
    expect(a).toHaveLength(16);
  });

  it('serializes bigint amounts as decimal strings', async () => {
    const sink = new MemoryTrailSink();
    const trail = new Trail(sink);
    await trail.record({ action: 'ecash.pay', decision: 'ALLOW', reason: 'ok', amount_grains: '9007199254740993' });
    const ev = sink.all()[0];
    expect(ev?.amount_grains).toBe('9007199254740993');
  });
});
