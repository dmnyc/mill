import type { FederationPreview } from '../ecash/federation-preview';
import { KNOWN_FEDERATIONS } from '../ecash/known-federations';
import { findScashTokens } from '../ecash/token';
import type { EcashStatus, EngineRequest, EngineResponseMap } from '../engine/protocol';

type DevEcashRequest = Extract<
  EngineRequest,
  {
    type:
      | 'ECASH_STATUS'
      | 'ECASH_REFRESH'
      | 'ECASH_PREVIEW_FEDERATION'
      | 'ECASH_JOIN_FEDERATION'
      | 'ECASH_TIP_KEY'
      | 'ECASH_SEND'
      | 'ECASH_CHECK_SENT'
      | 'ECASH_INSPECT_TOKEN'
      | 'ECASH_TOKEN_CLAIMED'
      | 'ECASH_RECEIVE'
      | 'ECASH_OUTBOX_DISMISS';
  }
>;

let joined: boolean | null = null;
let balance = 12_345n;
let outbox: EcashStatus['outbox'] = [];
const DEV_TOKEN = `scashA${'Devp'.repeat(50)}`;

/**
 * Preview-only eCash responses. `?cash=joined` starts with a balance, and `?cash=error`
 * shows a failed refresh. `?cash=waiting` adds an unfinished
 * send and claim. Otherwise the join flow runs from the start.
 */
export function buildDevEcash(
  req: DevEcashRequest,
  network: string,
): EngineResponseMap[DevEcashRequest['type']] {
  const mode = new URLSearchParams(window.location.search).get('cash');
  joined ??= mode === 'joined' || mode === 'error' || mode === 'waiting';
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
    totalUnspentGrains: joined ? balance.toString() : '0',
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
            unspentGrains: balance.toString(),
            pendingSendGrains: '0',
            pendingMeltGrains: '0',
            retiredTreeGrains: '0',
            unspentNoteCount: 3,
          },
        ]
      : [],
    pendingMints: [],
    pendingMelts: [],
    pendingSends:
      mode === 'waiting'
        ? [
            {
              id: 'swap_dev',
              federationId: known.federationId,
              amountGrains: '2500',
              memo: 'Coffee',
              createdAtUnix: Math.floor(Date.now() / 1000) - 90,
            },
          ]
        : [],
    outbox,
    inbox:
      mode === 'waiting'
        ? [{ id: 'in_dev', addedAt: Date.now(), attempts: 1, lastError: null, tokenFingerprint: 'dev' }]
        : [],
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

  switch (req.type) {
    case 'ECASH_PREVIEW_FEDERATION':
      return preview;
    case 'ECASH_JOIN_FEDERATION':
      joined = true;
      return { preview, status: status() };
    case 'ECASH_TIP_KEY':
      return { pubkeyHex: '5c'.repeat(32) };
    case 'ECASH_SEND': {
      const entry: EcashStatus['outbox'][number] = {
        id: `swap_${outbox.length}`,
        federationId: known.federationId,
        amountGrains: req.payload.amountGrains,
        feeGrains: '1',
        memo: req.payload.memo ?? '',
        token: DEV_TOKEN + outbox.length,
        createdAt: Date.now(),
        state: 'outstanding',
      };
      balance -= BigInt(entry.amountGrains) + 1n;
      outbox = [...outbox, entry];
      return { entry, status: status() };
    }
    case 'ECASH_CHECK_SENT':
      return { claimed: 0 };
    case 'ECASH_TOKEN_CLAIMED':
      return {
        claimed: outbox.some((o) => o.token === req.payload.token && o.state !== 'outstanding'),
      };
    case 'ECASH_INSPECT_TOKEN':
      return {
        token: findScashTokens(req.payload.token)[0]!,
        federationId: known.federationId,
        gatewayUrl: known.guardians[0]!.url,
        totalGrains: '5000',
        memo: 'Thanks for lunch',
        noteCount: 1,
        joined: joined === true,
        locked: false,
      };
    case 'ECASH_RECEIVE': {
      const own = outbox.find((o) => o.token === req.payload.token);
      const received = BigInt(own?.amountGrains ?? 5_000) - 1n;
      outbox = outbox.map((o) => (o === own ? { ...o, state: 'reclaimed' } : o));
      balance += received;
      return {
        receivedGrains: received.toString(),
        feeGrains: '1',
        queued: false,
        status: status(),
      };
    }
    case 'ECASH_OUTBOX_DISMISS':
      outbox = outbox.filter((o) => o.id !== req.payload.id);
      return status();
    default:
      return status();
  }
}
