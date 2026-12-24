import type { DerivedAddressRecord, ScrupleNetwork } from '../keystore/migrations';

/**
 * How many receive addresses in a row can go unpaid. Restoring from the recovery
 * phrase stops looking after this many unused addresses, so handing out more could
 * leave a later payment undiscovered.
 */
export const RECEIVE_GAP_LIMIT = 20;

/**
 * used:   has on-chain or mempool activity
 * shared: given out, but nothing has arrived yet
 * unused: never given out and never paid
 */
export type ReceiveAddressStatus = 'used' | 'shared' | 'unused';

export function receiveAddressStatus(
  record: DerivedAddressRecord,
  network: ScrupleNetwork,
): ReceiveAddressStatus {
  if (record.usedOn?.[network] !== undefined) return 'used';
  if (record.sharedOn?.[network] !== undefined) return 'shared';
  return 'unused';
}

/**
 * Choose the index Receive should show: the lowest one past the last used address that
 * hasn't been shared. Unused indexes below the last used address are skipped, because a
 * restored wallet can't tell whether they were given out before.
 *
 * Once every index inside the gap limit has been shared, this returns the one shared
 * longest ago and sets gapLimitReached.
 */
export function pickReceiveIndex(
  addresses: DerivedAddressRecord[],
  network: ScrupleNetwork,
): { index: number; gapLimitReached: boolean } {
  const byIndex = new Map(
    addresses.filter((a) => a.kind === 'receive').map((a) => [a.index, a] as const),
  );
  let lastUsed = -2;
  for (const rec of byIndex.values()) {
    if (receiveAddressStatus(rec, network) === 'used') lastUsed = Math.max(lastUsed, rec.index);
  }

  let oldest = lastUsed + 2;
  let oldestSharedAt = Infinity;
  for (let n = 1; n <= RECEIVE_GAP_LIMIT; n += 1) {
    const index = lastUsed + 2 * n;
    const sharedAt = byIndex.get(index)?.sharedOn?.[network];
    if (sharedAt === undefined) return { index, gapLimitReached: false };
    if (sharedAt < oldestSharedAt) {
      oldest = index;
      oldestSharedAt = sharedAt;
    }
  }
  return { index: oldest, gapLimitReached: true };
}
