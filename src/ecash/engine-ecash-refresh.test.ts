import { afterEach, describe, expect, it } from 'vitest';
import { MillEngine } from '../engine/engine-core';
import { MemoryStorageArea } from '../lib/ext';
import { createInProcessEcashHostConnector } from './in-process-host';
import { startMockMint } from './test-support/mock-mint';

const PASSWORD = 'ecash-refresh-password';
const WORDS = [...Array<string>(23).fill('abandon'), 'art'];

type Mint = Awaited<ReturnType<typeof startMockMint>>;
const mints: Mint[] = [];

async function startMint(options?: Parameters<typeof startMockMint>[0]): Promise<Mint> {
  const mint = await startMockMint(options);
  mints.push(mint);
  return mint;
}

function stopMint(mint: Mint): void {
  mint.server.close();
  mint.server.closeAllConnections?.();
}

/** A separate install holding the same recovery phrase, as another app would. */
async function openApp() {
  const engine = new MillEngine({
    localArea: new MemoryStorageArea(),
    sessionArea: new MemoryStorageArea(),
    kdfIterations: 100_000,
    ecashHostConnector: createInProcessEcashHostConnector(),
  });
  await engine.handle({
    type: 'VAULT_CREATE',
    payload: { password: PASSWORD, recoveryWords: WORDS },
  });
  await engine.handle({ type: 'SETTINGS_UPDATE', payload: { network: 'testnet' } });
  return engine;
}

async function balance(engine: MillEngine): Promise<string> {
  return (await engine.handle({ type: 'ECASH_REFRESH' })).totalUnspentGrains;
}

async function topUp(engine: MillEngine, federationId: string, amountGrains: string) {
  const { quote } = await engine.handle({
    type: 'ECASH_MINT_QUOTE',
    payload: { federationId, amountGrains },
  });
  return engine.handle({
    type: 'ECASH_MINT_CLAIM',
    payload: { federationId, quoteId: quote.quoteId },
  });
}

afterEach(() => {
  for (const mint of mints.splice(0)) stopMint(mint);
});

describe('eCash refresh (real STARK proofs, mock mint)', () => {
  it('keeps two apps on one recovery phrase in agreement', async () => {
    const mint = await startMint();
    const federationId = mint.fedInfo.federation_id;
    const [a, b] = await Promise.all([openApp(), openApp()]);
    await a.handle({ type: 'ECASH_JOIN_FEDERATION', payload: { url: mint.baseUrl } });
    await topUp(a, federationId, '100000');

    // Joining from the second app finds the first one's notes without a separate restore.
    const joined = await b.handle({
      type: 'ECASH_JOIN_FEDERATION',
      payload: { url: mint.baseUrl, expectedFederationId: federationId },
    });
    expect(joined.status.totalUnspentGrains).toBe('100000');
    expect(joined.status.federations[0]).toMatchObject({ refreshing: false, refreshError: null });
    expect(joined.status.federations[0]!.refreshedAt).toBeTypeOf('number');
    expect(joined.status.federations[0]!.guardians).toHaveLength(4);

    // Both derive the same tip key.
    const keys = await Promise.all([a, b].map((e) => e.handle({ type: 'ECASH_TIP_KEY' })));
    expect(keys[0]!.pubkeyHex).toMatch(/^[0-9a-f]+$/);
    expect(keys[0]).toEqual(keys[1]);

    // Money spent in one app stops counting in the other.
    const sent = await a.handle({
      type: 'ECASH_SEND',
      payload: { federationId, amountGrains: '25000' },
    });
    expect((await b.handle({ type: 'ECASH_STATUS' })).totalUnspentGrains).toBe('100000');
    expect(await balance(b)).toBe(sent.status.totalUnspentGrains);

    // B claims without being told about A's new notes. Refreshing first moves its counter past
    // them, so every note stays distinct and the two totals still match.
    const received = await b.handle({
      type: 'ECASH_RECEIVE',
      payload: { token: sent.entry.token },
    });
    expect(BigInt(received.status.totalUnspentGrains)).toBe(
      BigInt(sent.status.totalUnspentGrains) + BigInt(received.receivedGrains!),
    );
    expect(await balance(a)).toBe(received.status.totalUnspentGrains);

    // The token is gone, and the message says where the money is.
    await expect(
      a.handle({ type: 'ECASH_RECEIVE', payload: { token: sent.entry.token } }),
    ).rejects.toThrow(/already claimed/);

    // The next unlock refreshes on its own.
    await a.handle({ type: 'VAULT_LOCK' });
    mint.requests.length = 0;
    await a.handle({ type: 'VAULT_UNLOCK', payload: { password: PASSWORD } });
    await expect.poll(() => mint.requests, { timeout: 20_000 }).toContain('POST /v1/restore');
  }, 300_000);

  it('stops before creating notes when it cannot refresh, and reports the failure', async () => {
    const mint = await startMint();
    const federationId = mint.fedInfo.federation_id;
    const engine = await openApp();
    await engine.handle({ type: 'ECASH_JOIN_FEDERATION', payload: { url: mint.baseUrl } });
    await topUp(engine, federationId, '50000');
    const before = (await engine.handle({ type: 'ECASH_STATUS' })).federations[0]!;

    stopMint(mint);
    await expect(
      engine.handle({ type: 'ECASH_SEND', payload: { federationId, amountGrains: '1000' } }),
    ).rejects.toThrow(/check with the federation first/);

    const after = await engine.handle({ type: 'ECASH_REFRESH' });
    expect(after.totalUnspentGrains).toBe('50000');
    expect(after.outbox).toEqual([]);
    expect(after.federations[0]!.refreshError).toBeTruthy();
    expect(after.federations[0]!.refreshedAt).toBe(before.refreshedAt);
  }, 300_000);

  it('tolerates unreachable guardians up to the read quorum, and refuses a different federation', async () => {
    // 3-of-4: reads need 4 - 3 + 1 = 2 guardians, so at least one saw every settled swap.
    const twoDown = await startMint({ unreachableGuardians: 2 });
    const engine = await openApp();
    await expect(
      engine.handle({
        type: 'ECASH_PREVIEW_FEDERATION',
        payload: { url: twoDown.baseUrl, expectedFederationId: 'ab'.repeat(32) },
      }),
    ).rejects.toThrow(/different federation/);
    const joined = await engine.handle({
      type: 'ECASH_JOIN_FEDERATION',
      payload: { url: `${twoDown.baseUrl}/g0` },
    });
    expect(joined.status.federations[0]!.refreshError).toBeNull();

    const threeDown = await startMint({ unreachableGuardians: 3 });
    const other = await openApp();
    const partial = await other.handle({
      type: 'ECASH_JOIN_FEDERATION',
      payload: { url: `${threeDown.baseUrl}/g0` },
    });
    expect(partial.status.federations[0]!.refreshError).toMatch(/guardian/);
    expect(partial.status.federations[0]!.refreshedAt).toBeNull();
  }, 300_000);
});
