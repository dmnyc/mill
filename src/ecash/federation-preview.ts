/**
 * Pre-join federation check, run in the engine before any guardian permission prompt.
 *
 * Fetches the gateway's `/v1/info`, checks quorum geometry and network, and lists every
 * guardian origin so the side panel can request host permissions for all of them in one
 * prompt. This is a screening step only: the SDK's join performs the full cryptographic
 * verification (ML-DSA-65 attestations and the recomputed federation_id).
 */
import { extractQuorum, isValidBftQuorum, normalizeCustodyMode, type QuorumMode } from './quorum';

export const FEDERATION_INFO_MAX_BYTES = 256 * 1024;
const PREVIEW_TIMEOUT_MS = 15_000;

export interface FederationPreview {
  gatewayUrl: string;
  federationId: string;
  network: string;
  status: string;
  mode: QuorumMode;
  threshold: number;
  guardiansTotal: number;
  guardians: Array<{ id: number; name: string; url: string }>;
  /** Host permission patterns (`https://host/*`) for the gateway and every guardian. */
  originPatterns: string[];
  migrationTargetFederationId: string | null;
  migrationDeadlineUnix: number | null;
  activeTreeId: number;
  retiredTrees: Array<{ treeId: number; sunsetUnix: number }>;
  swapFeeGrains: string;
  minMintGrains: string;
  maxMintGrains: string;
  minMeltGrains: string;
  maxMeltGrains: string;
  standardConfirmations: number;
}

export class FederationPreviewError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'FederationPreviewError';
  }
}

function isLoopback(hostname: string): boolean {
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';
}

/** Validate and canonicalize a gateway or guardian URL (https, or http only on loopback). */
export function normalizeGatewayUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new FederationPreviewError('ECASH_BAD_URL', 'Enter a valid federation URL');
  }
  if (parsed.username || parsed.password) {
    throw new FederationPreviewError('ECASH_BAD_URL', 'Federation URLs cannot contain credentials');
  }
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback(parsed.hostname))) {
    throw new FederationPreviewError('ECASH_BAD_URL', 'Federation URLs must use https');
  }
  parsed.hash = '';
  parsed.search = '';
  return parsed.toString().replace(/\/+$/, '');
}

export function originPatternFor(url: string): string {
  const parsed = new URL(url);
  return `${parsed.protocol}//${parsed.hostname}/*`;
}

function num(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) {
    throw new FederationPreviewError('ECASH_BAD_INFO', `Federation info has an invalid ${field}`);
  }
  return v;
}

async function fetchInfo(url: string, fetchImpl: typeof fetch): Promise<Record<string, any>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PREVIEW_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchImpl(`${url}/v1/info`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      credentials: 'omit',
      redirect: 'error',
    });
  } catch {
    throw new FederationPreviewError('ECASH_UNREACHABLE', 'Could not reach the federation');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    throw new FederationPreviewError('ECASH_UNREACHABLE', `Federation responded with HTTP ${res.status}`);
  }
  const text = await res.text();
  if (text.length > FEDERATION_INFO_MAX_BYTES) {
    throw new FederationPreviewError('ECASH_BAD_INFO', 'Federation info is too large');
  }
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== 'object') throw new Error('not an object');
    return parsed as Record<string, any>;
  } catch {
    throw new FederationPreviewError('ECASH_BAD_INFO', 'Federation info is not valid JSON');
  }
}

export async function previewFederation(
  rawUrl: string,
  expectedNetwork: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FederationPreview> {
  const gatewayUrl = normalizeGatewayUrl(rawUrl);
  const info = await fetchInfo(gatewayUrl, fetchImpl);

  const federationId = info.federation_id;
  if (typeof federationId !== 'string' || !/^[0-9a-f]{64}$/i.test(federationId)) {
    throw new FederationPreviewError('ECASH_BAD_INFO', 'Federation info has no valid federation ID');
  }
  if (info.network !== expectedNetwork) {
    throw new FederationPreviewError(
      'ECASH_NETWORK_MISMATCH',
      `This federation runs on ${String(info.network)}, but Mill is on ${expectedNetwork}`,
    );
  }
  const custody = info.custody ?? {};
  const mode = normalizeCustodyMode(custody.mode);
  const quorum = extractQuorum(info);
  if (!quorum || !isValidBftQuorum(quorum.m, quorum.n, mode)) {
    const detail = quorum ? `${quorum.m}-of-${quorum.n}` : 'an unreadable quorum';
    throw new FederationPreviewError(
      'ECASH_UNSAFE_QUORUM',
      `Unsafe federation quorum (${detail}). SIP-0002 requires 3M > 2N with at most 15 guardians.`,
    );
  }
  if (mode === 'single_node_dev' && expectedNetwork === 'mainnet') {
    throw new FederationPreviewError(
      'ECASH_UNSAFE_QUORUM',
      'Single-operator development mints are not allowed on mainnet',
    );
  }

  const rawGuardians: unknown[] = Array.isArray(custody.guardians) ? custody.guardians : [];
  const guardians = rawGuardians.map((g, i) => {
    const rec = (g ?? {}) as Record<string, unknown>;
    if (typeof rec.url !== 'string' || rec.url.length === 0) {
      throw new FederationPreviewError('ECASH_BAD_INFO', `Guardian ${i} has no URL`);
    }
    return {
      id: typeof rec.guardian_id === 'number' ? rec.guardian_id : i,
      name: typeof rec.name === 'string' ? rec.name.slice(0, 64) : `Guardian ${i + 1}`,
      url: normalizeGatewayUrl(rec.url),
    };
  });

  const originPatterns = [...new Set([gatewayUrl, ...guardians.map((g) => g.url)].map(originPatternFor))];
  const trees = info.trees ?? {};
  const fees = info.fees ?? {};
  const limits = info.limits ?? {};
  const l1 = info.l1_policy ?? {};

  return {
    gatewayUrl,
    federationId: federationId.toLowerCase(),
    network: String(info.network),
    status: info.status === 'MIGRATING' ? 'MIGRATING' : 'ACTIVE',
    mode,
    threshold: Number(quorum.m),
    guardiansTotal: Number(quorum.n),
    guardians,
    originPatterns,
    migrationTargetFederationId:
      typeof info.migration_target_fed_id === 'string' ? info.migration_target_fed_id : null,
    migrationDeadlineUnix:
      typeof info.migration_deadline_unix === 'number' ? info.migration_deadline_unix : null,
    activeTreeId: num(trees.active_tree_id ?? 0, 'active tree'),
    retiredTrees: (Array.isArray(trees.retired_trees) ? trees.retired_trees : []).map(
      (t: Record<string, unknown>) => ({
        treeId: num(t.tree_id, 'retired tree id'),
        sunsetUnix: num(t.sunset_unix, 'retired tree sunset'),
      }),
    ),
    swapFeeGrains: String(num(fees.swap_fee_grains ?? 0, 'swap fee')),
    minMintGrains: String(num(limits.min_mint_grains ?? 0, 'minimum mint')),
    maxMintGrains: String(num(limits.max_mint_grains ?? 0, 'maximum mint')),
    minMeltGrains: String(num(limits.min_melt_grains ?? 0, 'minimum melt')),
    maxMeltGrains: String(num(limits.max_melt_grains ?? 0, 'maximum melt')),
    standardConfirmations: num(l1.standard_confirmations ?? 6, 'confirmations'),
  };
}
