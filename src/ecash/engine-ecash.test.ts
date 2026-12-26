import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MillEngine } from '../engine/engine-core';
import type { EngineEvent } from '../engine/protocol';
import { MemoryStorageArea } from '../lib/ext';
import { createInProcessEcashHostConnector } from './in-process-host';
import { ECASH_STATE_KEY_PREFIX } from './state-store';
import { startMockMint } from './test-support/mock-mint';

const PASSWORD = 'ecash-engine-password';

describe('MillEngine eCash requests (real STARK proofs, mock mint)', () => {
  let mint: Awaited<ReturnType<typeof startMockMint>>;

  beforeAll(async () => {
    mint = await startMockMint();
  });

  afterAll(() => {
    mint.server.close();
  });

  it(
    'joins, tops up, sends, receives, melts, and keeps state across lock/unlock',
    async () => {
      const localArea = new MemoryStorageArea();
      const sessionArea = new MemoryStorageArea();
      let clock = 1_800_000_000_000;
      const engine = new MillEngine({
        localArea,
        sessionArea,
        kdfIterations: 100_000,
        now: () => clock,
        ecashHostConnector: createInProcessEcashHostConnector(),
      });
      const events: EngineEvent[] = [];
      engine.subscribe((e) => events.push(e));

      // Locked / uninitialized vaults refuse eCash.
      await expect(engine.handle({ type: 'ECASH_STATUS' })).rejects.toThrow(/Unlock/);

      const created = await engine.handle({
        type: 'VAULT_CREATE',
        payload: { password: PASSWORD, walletName: 'Alice' },
      });
      await engine.handle({ type: 'SETTINGS_UPDATE', payload: { network: 'testnet' } });
      const aliceId = created.status.activeWallet!.id;
      const added = await engine.handle({ type: 'WALLET_ADD', payload: { walletName: 'Bob' } });
      const bobId = added.wallet.id;

      const empty = await engine.handle({ type: 'ECASH_STATUS', payload: { walletId: aliceId } });
      expect(empty).toMatchObject({ hasState: false, totalUnspentGrains: '0', federations: [] });

      // Preview screens network and quorum before any permission prompt.
      const preview = await engine.handle({
        type: 'ECASH_PREVIEW_FEDERATION',
        payload: { url: `${mint.baseUrl}/` },
      });
      expect(preview).toMatchObject({
        federationId: mint.fedInfo.federation_id,
        threshold: 3,
        guardiansTotal: 4,
        mode: 'federated_xsl2_tiered',
        gatewayUrl: mint.baseUrl,
      });
      expect(preview.originPatterns).toEqual(['http://127.0.0.1/*']);

      const joined = await engine.handle({
        type: 'ECASH_JOIN_FEDERATION',
        payload: { url: mint.baseUrl, walletId: aliceId },
      });
      const fedId = joined.preview.federationId;
      expect(joined.status.federations.map((f) => f.federationId)).toEqual([fedId]);
      await engine.handle({
        type: 'ECASH_JOIN_FEDERATION',
        payload: { url: mint.baseUrl, expectedFederationId: fedId, walletId: bobId },
      });
      await expect(
        engine.handle({
          type: 'ECASH_JOIN_FEDERATION',
          payload: { url: mint.baseUrl, expectedFederationId: 'ab'.repeat(32), walletId: bobId },
        }),
      ).rejects.toThrow(/different federation/);

      // Top up: quote, then claim (the mock marks quotes paid immediately).
      const { quote } = await engine.handle({
        type: 'ECASH_MINT_QUOTE',
        payload: { federationId: fedId, amountGrains: '100000', walletId: aliceId },
      });
      expect(quote.amountGrains).toBe('100000');
      let aliceStatus = await engine.handle({
        type: 'ECASH_MINT_CLAIM',
        payload: { federationId: fedId, quoteId: quote.quoteId, walletId: aliceId },
      });
      expect(aliceStatus.totalUnspentGrains).toBe('100000');

      // Send: the token lands in the outbox so it can't be lost.
      const sent = await engine.handle({
        type: 'ECASH_SEND',
        payload: { federationId: fedId, amountGrains: '25000', memo: 'coffee', walletId: aliceId },
      });
      expect(sent.entry.token.startsWith('scashA')).toBe(true);
      expect(sent.status.outbox.map((o) => o.id)).toEqual([sent.entry.id]);
      const fee = BigInt(sent.entry.feeGrains);

      const inspected = await engine.handle({
        type: 'ECASH_INSPECT_TOKEN',
        payload: { token: `  ${sent.entry.token}\n`, walletId: bobId },
      });
      expect(inspected).toMatchObject({ federationId: fedId, totalGrains: '25000', memo: 'coffee', joined: true });

      const received = await engine.handle({
        type: 'ECASH_RECEIVE',
        payload: { token: sent.entry.token, walletId: bobId },
      });
      expect(received.queued).toBe(false);
      expect(BigInt(received.receivedGrains!) + BigInt(received.feeGrains!)).toBe(25_000n);
      expect(received.status.inbox).toEqual([]);
      expect(received.status.activity[0]).toMatchObject({ action: 'ecash.receive' });
      expect(JSON.stringify(received.status.activity)).not.toContain(sent.entry.token);

      // A spent token is rejected and not queued.
      await expect(
        engine.handle({ type: 'ECASH_RECEIVE', payload: { token: sent.entry.token, walletId: bobId } }),
      ).rejects.toThrow();
      expect((await engine.handle({ type: 'ECASH_STATUS', payload: { walletId: bobId } })).inbox).toEqual([]);

      aliceStatus = await engine.handle({
        type: 'ECASH_OUTBOX_DISMISS',
        payload: { id: sent.entry.id, walletId: aliceId },
      });
      expect(aliceStatus.outbox).toEqual([]);
      expect(aliceStatus.totalUnspentGrains).toBe((100_000n - 25_000n - fee).toString());

      // Melt back to L1 (engine keeps the quote; the UI only passes its ID).
      const meltTo = created.status.activeWallet!.primaryAddress;
      const testnetAddr = (await engine.handle({ type: 'WALLET_STATUS' })).wallets.find(
        (w) => w.id === aliceId,
      )!.primaryAddress;
      expect(testnetAddr).not.toBe(meltTo);
      await expect(
        engine.handle({
          type: 'ECASH_MELT_QUOTE',
          payload: { federationId: fedId, address: 'not-an-address', amountGrains: '10000', walletId: aliceId },
        }),
      ).rejects.toThrow();
      const meltQuote = await engine.handle({
        type: 'ECASH_MELT_QUOTE',
        payload: { federationId: fedId, address: testnetAddr, amountGrains: '10000', walletId: aliceId },
      });
      await expect(
        engine.handle({ type: 'ECASH_MELT', payload: { quoteId: 'forged', walletId: aliceId } }),
      ).rejects.toThrow(/new withdrawal quote/);
      aliceStatus = await engine.handle({
        type: 'ECASH_MELT',
        payload: { quoteId: meltQuote.quoteId, walletId: aliceId },
      });
      expect(BigInt(aliceStatus.totalUnspentGrains)).toBeLessThan(100_000n - 25_000n - fee - 10_000n + 1n);
      const afterMelt = aliceStatus.totalUnspentGrains;

      expect(events.some((e) => e.type === 'ECASH_CHANGED' && e.walletId === aliceId)).toBe(true);

      // Nothing secret sits in storage in the clear.
      const stored = JSON.stringify(await localArea.get(null));
      expect(stored).toContain(ECASH_STATE_KEY_PREFIX);
      expect(stored).not.toContain('masterSeedHex');
      expect(stored).not.toContain('scashA');

      // Lock drops access; unlock brings the same state back.
      await engine.handle({ type: 'VAULT_LOCK' });
      await expect(engine.handle({ type: 'ECASH_STATUS', payload: { walletId: aliceId } })).rejects.toThrow(/Unlock/);
      expect(await engine.handle({ type: 'ECASH_WATCH_TICK' })).toEqual({ pending: false });
      clock += 60_000;
      await engine.handle({ type: 'VAULT_UNLOCK', payload: { password: PASSWORD } });
      const reloaded = await engine.handle({ type: 'ECASH_STATUS', payload: { walletId: aliceId } });
      expect(reloaded.totalUnspentGrains).toBe(afterMelt);
      expect(await engine.handle({ type: 'ECASH_WATCH_TICK' })).toEqual({ pending: false });

      // Removing a wallet removes its eCash state; reset removes everything.
      await engine.handle({ type: 'WALLET_REMOVE', payload: { walletId: bobId, confirm: 'DELETE' } });
      const keysAfterRemove = Object.keys(await localArea.get(null)).filter((k) =>
        k.startsWith(ECASH_STATE_KEY_PREFIX),
      );
      expect(keysAfterRemove.some((k) => k.includes(bobId))).toBe(false);
      expect(keysAfterRemove.some((k) => k.includes(aliceId))).toBe(true);
      await engine.handle({ type: 'VAULT_RESET' });
      expect(
        Object.keys(await localArea.get(null)).filter((k) => k.startsWith(ECASH_STATE_KEY_PREFIX)),
      ).toEqual([]);
    },
    300_000,
  );

  it('keeps a received token queued when the federation is unreachable', async () => {
    const localArea = new MemoryStorageArea();
    const engine = new MillEngine({
      localArea,
      sessionArea: new MemoryStorageArea(),
      kdfIterations: 100_000,
      ecashHostConnector: createInProcessEcashHostConnector(),
    });
    await engine.handle({ type: 'VAULT_CREATE', payload: { password: PASSWORD } });
    await engine.handle({ type: 'SETTINGS_UPDATE', payload: { network: 'testnet' } });
    await engine.handle({ type: 'ECASH_JOIN_FEDERATION', payload: { url: mint.baseUrl } });
    const { quote } = await engine.handle({
      type: 'ECASH_MINT_QUOTE',
      payload: { federationId: mint.fedInfo.federation_id, amountGrains: '50000' },
    });
    await engine.handle({
      type: 'ECASH_MINT_CLAIM',
      payload: { federationId: mint.fedInfo.federation_id, quoteId: quote.quoteId },
    });
    const { entry } = await engine.handle({
      type: 'ECASH_SEND',
      payload: { federationId: mint.fedInfo.federation_id, amountGrains: '20000' },
    });

    // Take the mint offline, then try to reclaim our own token.
    await new Promise<void>((resolve) => mint.server.close(() => resolve()));
    mint.server.closeAllConnections?.();
    const queued = await engine.handle({ type: 'ECASH_RECEIVE', payload: { token: entry.token } });
    expect(queued.queued).toBe(true);
    expect(queued.status.inbox).toHaveLength(1);
    expect(queued.status.inbox[0]!.lastError).toBeTruthy();
    expect(JSON.stringify(queued.status.inbox)).not.toContain(entry.token);
    expect(await engine.handle({ type: 'ECASH_WATCH_TICK' })).toEqual({ pending: true });
  }, 300_000);
});
