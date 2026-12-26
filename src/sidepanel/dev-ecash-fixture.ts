import type { FederationPreview } from '../ecash/federation-preview';
import { KNOWN_FEDERATIONS } from '../ecash/known-federations';
import type { EcashStatus, EngineResponseMap } from '../engine/protocol';

type DevEcashRequest =
  | 'ECASH_STATUS'
  | 'ECASH_REFRESH'
  | 'ECASH_PREVIEW_FEDERATION'
  | 'ECASH_JOIN_FEDERATION'
  | 'ECASH_TIP_KEY';

let joined: boolean | null = null;

/**
 * Preview-only eCash responses. `?cash=joined` starts with a balance, and `?cash=error`
 * shows a failed refresh. Otherwise the join flow runs from the start.
 */
export function buildDevEcash(
  type: DevEcashRequest,
  network: string,
): EngineResponseMap[DevEcashRequest] {
  const mode = new URLSearchParams(window.location.search).get('cash');
  joined ??= mode === 'joined' || mode === 'error';
  const known = KNOWN_FEDERATIONS[0]!;
  const guardians = known.guardians.map((g, id) => ({ id, ...g }));
  const limits = {
    swapFeeGrains: '1',
    minMintGrains: '5000',
    maxMintGrains: '100000000000',
    minMeltGrains: '5000',
    maxMeltGrains: '50000000000',
    standardConfirmations: 6,
    activeTreeId: 0,
    retiredTrees: [],
    migrationTargetFederationId: null,
    migrationDeadlineUnix: null,
  };

  const status = (): EcashStatus => ({
    network,
    hasState: joined === true,
    totalUnspentGrains: joined ? '12345' : '0',
    federations: joined
      ? [
          {
            ...limits,
            federationId: known.federationId,
            network: known.network,
            status: 'ACTIVE',
            mode: 'federated_xsl2_tiered',
            threshold: known.threshold,
            guardiansTotal: guardians.length,
            guardians: known.guardians,
            gatewayUrls: known.guardians.map((g) => g.url),
            refreshedAt: Date.now() - (mode === 'error' ? 3_600_000 : 20_000),
            refreshing: false,
            refreshError:
              mode === 'error' ? 'Only 1 guardian(s) responded, need 2.' : null,
            unspentGrains: '12345',
            pendingSendGrains: '0',
            pendingMeltGrains: '0',
            retiredTreeGrains: '0',
            unspentNoteCount: 3,
          },
        ]
      : [],
    pendingMints: [],
    pendingMelts: [],
    outbox: [],
    inbox: [],
    activity: [],
  });

  const preview: FederationPreview = {
    ...limits,
    gatewayUrl: known.guardians[0]!.url,
    federationId: known.federationId,
    network: known.network,
    status: 'ACTIVE',
    mode: 'federated_xsl2_tiered',
    threshold: known.threshold,
    guardiansTotal: guardians.length,
    guardians,
    originPatterns: known.guardians.map((g) => `${g.url}/*`),
  };

  switch (type) {
    case 'ECASH_PREVIEW_FEDERATION':
      return preview;
    case 'ECASH_JOIN_FEDERATION':
      joined = true;
      return { preview, status: status() };
    case 'ECASH_TIP_KEY':
      return { pubkeyHex: '5c'.repeat(32) };
    default:
      return status();
  }
}
