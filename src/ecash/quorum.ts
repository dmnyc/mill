// SIP-0002 5.1 BFT quorum verification (pure, browser-safe).
// Shared design with crumbs/src/ecash.mjs isValidBftQuorum.

export type QuorumMode = 'federated_xsl2_tiered' | 'single_node_dev';

/**
 * Normalize a `/v1/info` custody mode. The mint serializes the 1-of-1 developer mode
 * as `single_node_dev` and also accepts the legacy alias `single_xsl1`.
 */
export function normalizeCustodyMode(raw: unknown): QuorumMode {
  return raw === 'single_node_dev' || raw === 'single_xsl1' ? 'single_node_dev' : 'federated_xsl2_tiered';
}

/** SIP-0002 5.1 MAX_MULTISIG_KEYS. */
export const MAX_MULTISIG_KEYS = 15n;

function toPositiveIntBig(v: unknown): bigint | null {
  if (typeof v === 'bigint') return v > 0n ? v : null;
  if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return BigInt(v);
  if (typeof v === 'string' && /^-?\d+$/.test(v)) {
    const b = BigInt(v);
    return b > 0n ? b : null;
  }
  return null;
}

/**
 * Strict SIP-0002 5.1 check: 1 <= M <= N <= 15 and 3M > 2N.
 * single_node_dev (1-of-1) valid only in explicit single-operator mode;
 * federated_xsl2_tiered requires N >= 2. Rejects unsafe quorums
 * (2-of-3, 2-of-4, 3-of-5, 4-of-7, ...) per SIP-0002 5.1.
 */
export function isValidBftQuorum(
  thresholdM: bigint | number | string,
  totalN: bigint | number | string,
  mode: QuorumMode = 'federated_xsl2_tiered',
): boolean {
  const m = toPositiveIntBig(thresholdM);
  const n = toPositiveIntBig(totalN);
  if (m === null || n === null || m > n) return false;
  if (n > MAX_MULTISIG_KEYS) return false;
  if (mode === 'single_node_dev') return m === 1n && n === 1n;
  if (n < 2n) return false;
  return 3n * m > 2n * n;
}

/**
 * Extract (M, N) from a federation /v1/info payload. Handles the normative
 * `custody: { threshold, guardians_total, guardians[] }` shape plus common
 * alternates. Returns null (fail closed) on missing or inconsistent data.
 */
export function extractQuorum(info: Record<string, any>): { m: bigint; n: bigint } | null {
  const rawM =
    info.threshold ??
    info.quorum_threshold ??
    info.quorumThreshold ??
    info.m ??
    info.M ??
    info.quorum?.threshold ??
    info.quorum?.m ??
    info.quorum?.required ??
    info.custody?.threshold ??
    info.info?.threshold ??
    info.info?.m;

  const explicitRawN =
    info.total_guardians ??
    info.totalGuardians ??
    info.guardian_count ??
    info.guardianCount ??
    info.n ??
    info.N ??
    info.quorum?.total ??
    info.quorum?.n ??
    info.custody?.guardians_total ??
    info.info?.total_guardians ??
    info.info?.n;

  const guardiansList = Array.isArray(info.guardians)
    ? info.guardians
    : Array.isArray(info.custody?.guardians)
      ? info.custody.guardians
      : Array.isArray(info.info?.guardians)
        ? info.info.guardians
        : null;

  const m = toPositiveIntBig(rawM);
  const explicitN = explicitRawN === undefined ? null : toPositiveIntBig(explicitRawN);
  const listN = guardiansList ? toPositiveIntBig(guardiansList.length) : null;

  if (m === null) return null;
  if (explicitN !== null && listN !== null && explicitN !== listN) return null;
  const n = explicitN ?? listN;
  if (n === null) return null;
  return { m, n };
}

export interface VerifiedFederation {
  federationId: string;
  mode: QuorumMode;
  m: bigint;
  n: bigint;
}

/**
 * Full join-time verification per SIP-0002 5.1/6.1: quorum geometry,
 * custody-mode consistency, and (caller-supplied) recomputed federation_id.
 * Throws on any failure - fail closed.
 */
export function verifyFederationJoin(
  info: Record<string, any>,
  recomputedFederationId: string,
  allowedFederationIds: readonly string[],
): VerifiedFederation {
  const federationId = info.federation_id ?? info.federationId;
  if (typeof federationId !== 'string' || federationId.length === 0) {
    throw new Error('federation info missing federation_id');
  }
  if (federationId !== recomputedFederationId) {
    throw new Error('federation_id mismatch: recomputed id does not match gateway response');
  }
  if (!allowedFederationIds.includes(federationId)) {
    throw new Error('federation_id not in allowlist');
  }
  const mode = normalizeCustodyMode(info.custody?.mode ?? info.mode);
  const quorum = extractQuorum(info);
  if (!quorum || !isValidBftQuorum(quorum.m, quorum.n, mode)) {
    const detail = quorum ? `M=${quorum.m}, N=${quorum.n}, mode=${mode}` : 'missing/inconsistent M or N';
    throw new Error(`quorum check failed (SIP-0002 5.1: 3M > 2N, 1 <= M <= N <= 15; got ${detail})`);
  }
  return { federationId, mode, m: quorum.m, n: quorum.n };
}
