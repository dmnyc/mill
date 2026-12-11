import { describe, expect, it } from 'vitest';
import type { NodeStatusSnapshot } from '../../engine/protocol';
import { getNodeStatusTone, resolveExplorerLookupUrl } from './ExplorerTab';

function makeNode(overrides: Partial<NodeStatusSnapshot> = {}): NodeStatusSnapshot {
  return {
    state: 'connected',
    profileId: 'electrum-mainnet',
    label: 'Scruple Electrum',
    url: 'https://electrum.scruple.money',
    network: 'mainnet',
    mode: 'electrum',
    blockHeight: 1570,
    peerCount: null,
    mempoolLen: 3,
    coinbaseMaturity: 24,
    dustFloorGrains: '5000',
    tipHash: 'ab'.repeat(32),
    lastCheckedAt: Date.now(),
    errorCode: null,
    errorMessage: null,
    ...overrides,
  };
}

describe('ExplorerTab helpers', () => {
  it('routes lookup queries to block, tx, address, or explorer root', () => {
    const tipHash = 'a'.repeat(64);
    const otherHash = 'b'.repeat(64);

    expect(resolveExplorerLookupUrl('1570', tipHash)).toBe(
      'https://explorer.scruple.money/block/1570',
    );
    expect(resolveExplorerLookupUrl('0', tipHash)).toBe('https://explorer.scruple.money/block/0');
    expect(resolveExplorerLookupUrl(tipHash.toUpperCase(), tipHash)).toBe(
      `https://explorer.scruple.money/block/${tipHash}`,
    );
    expect(resolveExplorerLookupUrl(otherHash, tipHash)).toBe(
      `https://explorer.scruple.money/tx/${otherHash}`,
    );
    expect(resolveExplorerLookupUrl('xsl1pexampleaddress0000000000', tipHash)).toBe(
      'https://explorer.scruple.money/address/xsl1pexampleaddress0000000000',
    );
    expect(resolveExplorerLookupUrl('TXSL1PEXAMPLE', tipHash)).toBe(
      'https://explorer.scruple.money/address/txsl1pexample',
    );
    expect(resolveExplorerLookupUrl('dxsl1pexample', tipHash)).toBe(
      'https://explorer.scruple.money/address/dxsl1pexample',
    );
    expect(resolveExplorerLookupUrl('', tipHash)).toBe('https://explorer.scruple.money/');
    expect(resolveExplorerLookupUrl('not a valid query', tipHash)).toBe(
      'https://explorer.scruple.money/',
    );
  });

  it('maps node health states to status dot tones', () => {
    expect(getNodeStatusTone(makeNode({ state: 'connected', mode: 'rpc' }))).toBe('success');
    expect(getNodeStatusTone(makeNode({ state: 'connected', mode: 'electrum' }))).toBe('success');
    expect(getNodeStatusTone(makeNode({ state: 'connecting' }))).toBe('warning');
    expect(getNodeStatusTone(makeNode({ state: 'error', errorCode: 'UNAUTHORIZED' }))).toBe(
      'warning',
    );
    expect(getNodeStatusTone(makeNode({ state: 'error', errorCode: 'NETWORK_MISMATCH' }))).toBe(
      'danger',
    );
    expect(getNodeStatusTone(makeNode({ state: 'disconnected', errorCode: 'OFFLINE' }))).toBe(
      'danger',
    );
  });
});
