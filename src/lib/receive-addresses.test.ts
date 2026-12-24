import { describe, expect, it } from 'vitest';
import { migrateWalletSecretRecord, type DerivedAddressRecord } from '../keystore/migrations';
import { pickReceiveIndex, RECEIVE_GAP_LIMIT, receiveAddressStatus } from './receive-addresses';

function addr(index: number, marks: Partial<DerivedAddressRecord> = {}): DerivedAddressRecord {
  return {
    index,
    kind: index % 2 === 0 ? 'receive' : 'change',
    addressHashHex: '',
    pubkeyHex: '',
    address: `xsl1p${index}`,
    createdAt: 1,
    sharedOn: {},
    ...marks,
  };
}

describe('receive address selection', () => {
  it('keeps offering an address until it is shared or used', () => {
    expect(pickReceiveIndex([addr(0)], 'mainnet').index).toBe(0);
    expect(pickReceiveIndex([addr(0, { sharedOn: { mainnet: 5 } })], 'mainnet').index).toBe(2);
    expect(pickReceiveIndex([addr(0, { usedOn: { mainnet: 5 } })], 'mainnet').index).toBe(2);
  });

  it('skips unused indexes below the last used one, and ignores change addresses', () => {
    const list = [addr(0), addr(2), addr(4, { usedOn: { mainnet: 5 } }), addr(9, { usedOn: { mainnet: 5 } })];
    expect(pickReceiveIndex(list, 'mainnet').index).toBe(6);
  });

  it('tracks each network separately', () => {
    const list = [addr(0, { usedOn: { testnet: 5 } })];
    expect(receiveAddressStatus(list[0]!, 'testnet')).toBe('used');
    expect(receiveAddressStatus(list[0]!, 'mainnet')).toBe('unused');
    expect(pickReceiveIndex(list, 'mainnet').index).toBe(0);
  });

  it('never goes past the gap limit, and falls back to the address shared longest ago', () => {
    const list = Array.from({ length: RECEIVE_GAP_LIMIT }, (_, n) =>
      addr(2 * n, { sharedOn: { mainnet: n === 3 ? 1 : 100 + n } }),
    );
    expect(pickReceiveIndex(list.slice(0, -1), 'mainnet')).toEqual({
      index: 38,
      gapLimitReached: false,
    });
    expect(pickReceiveIndex(list, 'mainnet')).toEqual({ index: 6, gapLimitReached: true });
    list[0]!.usedOn = { mainnet: 200 };
    expect(pickReceiveIndex(list, 'mainnet')).toEqual({ index: 40, gapLimitReached: false });
  });

  it('treats addresses from older vaults as shared, and keeps tracked ones as they are', () => {
    const legacy = { index: 0, kind: 'receive', address: 'xsl1p0', createdAt: 7 };
    const migrated = migrateWalletSecretRecord(
      { id: 'w', name: 'W', network: 'mainnet', addresses: [legacy, addr(2), addr(4, { usedOn: { mainnet: 9 } })] },
      0,
    );
    expect(migrated.addresses.map((a) => receiveAddressStatus(a, 'mainnet'))).toEqual([
      'shared',
      'unused',
      'used',
    ]);
  });
});
