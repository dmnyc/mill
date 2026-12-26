import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { importRawDek, randomBytes } from '../keystore/crypto';
import type { StorageAreaLike } from '../lib/ext';
import { EcashHostClient } from './host-client';
import { stripSecrets } from './host-core';
import { createInProcessEcashHostConnector } from './in-process-host';
import { ECASH_STATE_KEY_PREFIX, EcashStateStore, ecashWalletKey } from './state-store';
import { startMockMint } from './test-support/mock-mint';
import {
  WireChannel,
  WireClosedError,
  createMemoryTransportPair,
  decodeWire,
  encodeWire,
} from './wire';

function memoryArea(): StorageAreaLike & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    async get(keys) {
      if (keys === null || keys === undefined) return JSON.parse(JSON.stringify(data));
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out: Record<string, unknown> = {};
      for (const k of list) if (k in data) out[k] = JSON.parse(JSON.stringify(data[k]));
      return out;
    },
    async set(items) {
      for (const [k, v] of Object.entries(items)) data[k] = JSON.parse(JSON.stringify(v));
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete data[k];
    },
  };
}

const seedA = 'a1'.repeat(64);
const seedB = 'b2'.repeat(64);

describe('eCash host wire codec', () => {
  it('round-trips bigints through JSON', () => {
    const value = { a: 1n << 62n, list: [0n, 5n], nested: { s: 'x', n: 3 }, skip: undefined };
    const json = JSON.parse(JSON.stringify(encodeWire(value)));
    expect(decodeWire(json)).toEqual({ a: 1n << 62n, list: [0n, 5n], nested: { s: 'x', n: 3 } });
  });

  it('answers requests in both directions and rejects after close', async () => {
    const [a, b] = createMemoryTransportPair();
    const left = new WireChannel(a, async (op, p) => ({ op, echo: p }));
    const right = new WireChannel(b, async (op) => {
      if (op === 'boom') throw new Error('nope');
      return 7n;
    });
    await expect(left.request('anything')).resolves.toBe(7n);
    await expect(right.request('hi', { v: 2n })).resolves.toEqual({ op: 'hi', echo: { v: 2n } });
    await expect(left.request('boom')).rejects.toThrow('nope');
    left.close();
    await expect(left.request('late')).rejects.toBeInstanceOf(WireClosedError);
  });

  it('strips secrets from results', () => {
    const out = stripSecrets({
      notes: [{ amount: 5n, secretHex: 'ff', noteIdHex: 'aa' }],
      masterSeedHex: '00',
      token: 'scashA...',
    });
    expect(out).toEqual({ notes: [{ amount: 5n, noteIdHex: 'aa' }], token: 'scashA...' });
  });
});

describe('eCash state store', () => {
  it('encrypts state under the DEK and binds it to its wallet key', async () => {
    const area = memoryArea();
    const dek = await importRawDek(randomBytes(32));
    const store = new EcashStateStore(area, () => dek);
    const key = ecashWalletKey('w1', 'testnet');
    await store.save(key, JSON.stringify({ masterSeedHex: seedA }));

    const raw = JSON.stringify(area.data);
    expect(raw).not.toContain(seedA);
    await expect(store.load(key)).resolves.toBe(JSON.stringify({ masterSeedHex: seedA }));

    // Moving the ciphertext under another wallet's key must fail authentication.
    const other = ecashWalletKey('w2', 'testnet');
    area.data[`${ECASH_STATE_KEY_PREFIX}${other}`] = area.data[`${ECASH_STATE_KEY_PREFIX}${key}`];
    await expect(store.load(other)).rejects.toThrow();

    await store.wipeWallet('w1');
    await expect(store.load(key)).resolves.toBeNull();
    expect(await store.listWalletKeys()).toEqual([other]);
    await store.wipeAll();
    expect(await store.listWalletKeys()).toEqual([]);
  });

  it('refuses to work while locked', async () => {
    const store = new EcashStateStore(memoryArea(), () => null);
    await expect(store.save('w:testnet', '{}')).rejects.toThrow(/Unlock/);
  });
});

describe('eCash host end to end (real STARK proofs, mock mint)', () => {
  let mint: Awaited<ReturnType<typeof startMockMint>>;

  beforeAll(async () => {
    mint = await startMockMint();
  });

  afterAll(() => {
    mint.server.close();
  });

  it(
    'mints, sends, receives, and survives a host restart with encrypted state',
    async () => {
      const area = memoryArea();
      const dek = await importRawDek(randomBytes(32));
      const store = new EcashStateStore(area, () => dek);
      const persisted: string[] = [];
      const events: string[] = [];
      const makeClient = () =>
        new EcashHostClient({
          connector: createInProcessEcashHostConnector(),
          stateStore: store,
          onStatePersisted: (walletKey) => persisted.push(walletKey),
          onWalletEvent: (e) => events.push(`${e.walletKey}:${e.name}`),
        });

      const alice = ecashWalletKey('alice', 'testnet');
      const bob = ecashWalletKey('bob', 'testnet');
      let client = makeClient();
      await client.open(alice, 'testnet', seedA);
      await client.open(bob, 'testnet', seedB);
      expect(persisted).toEqual(expect.arrayContaining([alice, bob]));
      expect(JSON.stringify(area.data)).not.toContain(seedA);

      const fed = await client.call<{ federation_id: string }>(alice, 'joinFederation', mint.baseUrl);
      expect(fed.federation_id).toBe(mint.fedInfo.federation_id);
      const fedId = fed.federation_id;
      await client.call(bob, 'joinFederation', mint.baseUrl, { expectedFederationId: fedId });

      const quote = await client.call<{ quote_id: string }>(alice, 'requestMintQuote', fedId, 100_000n);
      const claimed = await client.call<unknown[]>(alice, 'claimMintQuote', fedId, quote.quote_id);
      expect(JSON.stringify(encodeWire(claimed))).not.toContain('secretHex');
      expect(await client.call(alice, 'getBalance', fedId)).toBe(100_000n);

      const sent = await client.call<{ token: string; amountGrains: bigint; feeGrains: bigint }>(
        alice,
        'send',
        fedId,
        25_000n,
        { memo: 'coffee' },
      );
      expect(sent.token.startsWith('scashA')).toBe(true);
      const received = await client.call<{ receivedGrains: bigint; feeGrains: bigint }>(
        bob,
        'receive',
        sent.token,
      );
      expect(received.receivedGrains + received.feeGrains).toBe(25_000n);
      expect(await client.call(bob, 'getBalance', fedId)).toBe(received.receivedGrains);
      const aliceAfterSend = await client.call<bigint>(alice, 'getBalance', fedId);
      expect(aliceAfterSend).toBe(100_000n - 25_000n - sent.feeGrains);

      const summaries = await client.call<Array<Record<string, unknown>>>(
        alice,
        'listNoteSummaries',
        fedId,
      );
      expect(summaries.length).toBeGreaterThan(0);
      expect(Object.keys(summaries[0]!)).not.toContain('secretHex');
      expect(events).toEqual(
        expect.arrayContaining([`${alice}:mint:claimed`, `${alice}:ecash:sent`, `${bob}:ecash:received`]),
      );

      // Lock: the host drops everything. Reopen from the encrypted state.
      await client.shutdown();
      await expect(client.call(alice, 'getBalance', fedId)).rejects.toThrow(/not open/);
      client = makeClient();
      await expect(client.open(alice, 'testnet', seedB)).rejects.toThrow(/does not belong/);
      await client.open(alice, 'testnet', seedA);
      expect(await client.call(alice, 'getBalance', fedId)).toBe(aliceAfterSend);
      await expect(client.call(alice, 'listNotes' as never)).rejects.toThrow(/not allowed/);
      await client.shutdown();
    },
    240_000,
  );
});
