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

type Engine = Awaited<ReturnType<typeof openApp>>;

async function joinWith(mint: Mint, ...deposits: string[]): Promise<Engine> {
  const engine = await openApp();
  await engine.handle({ type: 'ECASH_JOIN_FEDERATION', payload: { url: mint.baseUrl } });
  for (const amount of deposits) await topUp(engine, mint.fedInfo.federation_id, amount);
  return engine;
}

const send = (engine: Engine, mint: Mint, amountGrains: string, memo?: string) =>
  engine.handle({
    type: 'ECASH_SEND',
    payload: { federationId: mint.fedInfo.federation_id, amountGrains, memo },
  });
const receive = (engine: Engine, token: string) =>
  engine.handle({ type: 'ECASH_RECEIVE', payload: { token } });

describe('eCash send when the mint’s reply is lost (real STARK proofs, mock mint)', () => {
  it('returns the token when one reply is lost', async () => {
    const mint = await startMint();
    const engine = await joinWith(mint, '100000');
    // Three drops outlast the client's own retry, so the refresh after the failure finishes it.
    mint.faults.dropSwapReplies = 3;
    const sent = await send(engine, mint, '25000', 'lunch');
    mint.faults.dropSwapReplies = 0;
    expect(sent.entry).toMatchObject({ amountGrains: '25000', memo: 'lunch' });
    expect(sent.status.pendingSends).toEqual([]);
    expect(sent.status.outbox).toHaveLength(1);
    expect(sent.status.totalUnspentGrains).toBe('74999');
    expect((await receive(engine, sent.entry.token)).receivedGrains).toBe('24999');
  }, 120_000);

  it.each([
    ['the mint remembers the request', false],
    ['the mint has forgotten the request', true],
  ])('hands over the token after a restart when %s', async (_name, forget) => {
    const mint = await startMint();
    const engine = await joinWith(mint, '100000');
    mint.faults.dropSwapReplies = 99;
    await expect(send(engine, mint, '25000', 'lunch')).rejects.toThrow(/Don’t send it again/);
    mint.faults.dropSwapReplies = 0;
    if (forget) mint.swapReplies.clear();

    const waiting = await engine.handle({ type: 'ECASH_STATUS' });
    expect(waiting.pendingSends).toMatchObject([{ amountGrains: '25000', memo: 'lunch' }]);
    expect(waiting.outbox).toEqual([]);
    expect(JSON.stringify(waiting)).not.toMatch(/secret/i);

    // Locking drops the SDK wallet, so what follows comes from encrypted storage alone.
    await engine.handle({ type: 'VAULT_LOCK' });
    await engine.handle({ type: 'VAULT_UNLOCK', payload: { password: PASSWORD } });
    const done = await engine.handle({ type: 'ECASH_REFRESH' });
    expect(done.pendingSends).toEqual([]);
    expect(done.outbox).toMatchObject([{ amountGrains: '25000', feeGrains: '1', memo: 'lunch' }]);
    expect(done.totalUnspentGrains).toBe('74999');

    const again = await engine.handle({ type: 'ECASH_REFRESH' });
    expect(again.outbox).toHaveLength(1);
    expect((await receive(engine, done.outbox[0]!.token)).receivedGrains).toBe('24999');
  }, 120_000);
});
