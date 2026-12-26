// crumbs policy core, ported to Mill: bigint-native, browser-safe (no node:* imports).
// Pure, deterministic, fail-closed. Shared design: crumbs/src/policy.mjs (see RFC in docs/ECASH.md).
export const SUPPORTED_POLICY_VERSION = 1;

export const ACTIONS = {
  'ecash.pay': 'send a scashA... token to a destination',
  'ecash.receive': 'receive + mandatory swap of an inbound token',
  'ecash.deposit': 'on-chain -> eCash mint on an allowlisted federation',
  'ecash.sweep': 'eCash -> on-chain melt (path A/B)',
  'ecash.restore': 'padded-batch seed recovery',
  'ecash.htlc.claim': 'claim a cross-federation HTLC note',
  'onchain.send': 'L1 transfer to an allowlisted address',
  'onchain.bumpfee': 'FSS-RBF fee bump',
  'raw.balance': 'read-only balance',
};

export interface PolicyDecision {
  allow: boolean;
  reason: string;
  action: string;
  ts: number | null;
}

export interface EcashPolicy {
  enabled: boolean;
  max_per_note_grains: bigint | number | string;
  max_per_day_grains: bigint | number | string;
  max_note_count: number;
  allowed_federations: string[];
  require_quorum_check: boolean;
  auto_swap_on_receive: boolean;
  allow_htlc_claims: boolean;
  pocket_change_cap_grains: bigint | number | string;
  min_reserve_grains: bigint | number | string;
}

export function toBigInt(v: bigint | number | string): bigint {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number') {
    if (!Number.isSafeInteger(v)) throw new TypeError('non-safe-integer number');
    return BigInt(v);
  }
  if (typeof v === 'string' && /^-?\d+$/.test(v)) return BigInt(v);
  throw new TypeError(`cannot convert to bigint: ${String(v)}`);
}

/** Validate a policy object. Throws on normative violations (fail closed). */
export function validatePolicy(p: Record<string, any>): Record<string, any> {
  const errs: string[] = [];
  if (p.version !== SUPPORTED_POLICY_VERSION) {
    errs.push(`unsupported policy version: ${p.version}`);
  }
  const ec = p.ecash ?? {};
  if (ec.enabled && ec.auto_swap_on_receive === false) {
    // SIP-0002 3.6: notes must be swapped to be seed-recoverable.
    errs.push('ecash.auto_swap_on_receive=false is rejected (SIP-0002 3.6)');
  }
  for (const k of ['max_per_note_grains', 'max_per_day_grains', 'pocket_change_cap_grains']) {
    if (ec.enabled) {
      try {
        const v = toBigInt(ec[k]);
        if (v < 0n) errs.push(`ecash.${k} must be non-negative`);
      } catch {
        errs.push(`ecash.${k} must be an integer amount`);
      }
    }
  }
  if (ec.enabled && !Array.isArray(ec.allowed_federations)) {
    errs.push('ecash.allowed_federations must be an array');
  }
  if (ec.enabled && (ec.max_note_count < 1 || ec.max_note_count > 4)) {
    errs.push('ecash.max_note_count must be 1..4 (SIP-0002 k_out bound)');
  }
  const oc = p.onchain ?? {};
  if (oc.enabled && !Array.isArray(oc.allowed_addresses)) {
    errs.push('onchain.allowed_addresses must be an array');
  }
  if (errs.length) throw new Error(errs.join('; '));
  return p;
}

/** Pure policy evaluation. DENY is always a safe answer. */
export function enforce(
  policy: Record<string, any>,
  action: string,
  ctx: { now?: number; amount_grains?: bigint | number | string; federation_id?: string; today_spent_grains?: bigint | number | string | null; address?: string },
): PolicyDecision {
  const base: PolicyDecision = { action, ts: ctx.now ?? null, allow: false, reason: '' };
  if (!(action in ACTIONS)) return { ...base, reason: `unknown action: ${action}` };

  const now = ctx.now ?? 0;
  if (now > 0 && now < 1700000000) return { ...base, reason: 'implausible clock' };

  if (action.startsWith('raw.')) return { ...base, allow: true, reason: 'read-only' };

  if (action.startsWith('ecash.')) {
    const ec = policy.ecash ?? {};
    if (!ec.enabled) return { ...base, reason: 'ecash disabled by policy' };
    const spendy = ['ecash.pay', 'ecash.deposit', 'ecash.sweep', 'ecash.htlc.claim'];
    if (spendy.includes(action)) {
      if (Array.isArray(ec.allowed_federations) && ec.allowed_federations.length === 0) {
        return { ...base, reason: 'ecash.allowed_federations is empty' };
      }
      if (ctx.federation_id && !ec.allowed_federations.includes(ctx.federation_id)) {
        return { ...base, reason: 'federation_id not in allowlist' };
      }
      if (typeof ctx.amount_grains === 'undefined' || ctx.amount_grains === null) {
        return { ...base, reason: 'missing amount_grains' };
      }
      let amount: bigint;
      try {
        amount = toBigInt(ctx.amount_grains);
      } catch {
        return { ...base, reason: 'invalid amount_grains' };
      }
      if (amount <= 0n) return { ...base, reason: 'non-positive amount' };
      const maxNote = toBigInt(ec.max_per_note_grains);
      if (action !== 'ecash.sweep' && amount > maxNote) {
        return { ...base, reason: `amount exceeds ecash.max_per_note_grains (${maxNote})` };
      }
      if (action === 'ecash.pay') {
        if (ctx.today_spent_grains == null) {
          return { ...base, reason: 'daily counter unavailable (spends require the engine-owned counter)' };
        }
        const spent = toBigInt(ctx.today_spent_grains);
        if (spent + amount > toBigInt(ec.max_per_day_grains)) {
          return { ...base, reason: 'daily cap exceeded' };
        }
      }
    }
    return { ...base, allow: true, reason: 'within policy' };
  }

  if (action.startsWith('onchain.')) {
    const oc = policy.onchain ?? {};
    if (!oc.enabled) return { ...base, reason: 'onchain disabled by policy' };
    if (action === 'onchain.send') {
      if (!ctx.address || !oc.allowed_addresses.includes(ctx.address)) {
        return { ...base, reason: 'destination address not in onchain.allowed_addresses' };
      }
      let amount: bigint;
      try {
        amount = toBigInt(ctx.amount_grains ?? '');
      } catch {
        return { ...base, reason: 'invalid amount_grains' };
      }
      if (amount <= 0n) return { ...base, reason: 'non-positive amount' };
      if (amount > toBigInt(oc.max_per_tx_grains)) {
        return { ...base, reason: 'amount exceeds onchain.max_per_tx_grains' };
      }
    }
    if (action === 'onchain.bumpfee' && oc.allow_fee_bump !== true) {
      return { ...base, reason: 'onchain.allow_fee_bump is false' };
    }
    return { ...base, allow: true, reason: 'within policy' };
  }

  return { ...base, reason: 'unrouted action' };
}
