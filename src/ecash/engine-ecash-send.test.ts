import { afterEach, describe, expect, it } from 'vitest';
import { MillEngine } from '../engine/engine-core';
import { MemoryStorageArea } from '../lib/ext';
import { hideTokenInEmoji } from './emoji-token';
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

describe('eCash send and claim (real STARK proofs, mock mint)', () => {
  it('gives the money back when the mint refuses the swap', async () => {
    const mint = await startMint();
    const engine = await joinWith(mint, '100000');
    mint.faults.refuseSwaps = 1;
    await expect(send(engine, mint, '25000')).rejects.toThrow(/refused/);
    const after = await engine.handle({ type: 'ECASH_STATUS' });
    expect(after).toMatchObject({ pendingSends: [], outbox: [], totalUnspentGrains: '100000' });

    await expect(send(engine, mint, '25000', '🌾'.repeat(65))).rejects.toThrow(/Shorten the note/);
    const sent = await send(engine, mint, '25000', '🌾'.repeat(64));
    const seen = await engine.handle({
      type: 'ECASH_INSPECT_TOKEN',
      payload: { token: sent.entry.token },
    });
    expect(seen).toMatchObject({ totalGrains: '25000', memo: '🌾'.repeat(64), joined: true });

    // Someone else claims it. Trying to take it back explains that and marks it claimed.
    const recipient = await openApp();
    await recipient.handle({ type: 'ECASH_JOIN_FEDERATION', payload: { url: mint.baseUrl } });
    await receive(recipient, sent.entry.token);
    await expect(receive(engine, sent.entry.token)).rejects.toThrow(/already claimed/);
    expect((await engine.handle({ type: 'ECASH_STATUS' })).outbox).toMatchObject([
      { id: sent.entry.id, state: 'claimed' },
    ]);
  }, 120_000);

  it('learns that a token hidden in an emoji was claimed, without trusting one guardian', async () => {
    const mint = await startMint({ unreachableGuardians: 0 });
    const engine = await joinWith(mint, '100000');
    const claimedCount = async () =>
      (await engine.handle({ type: 'ECASH_CHECK_SENT' })).claimed;
    const first = (await send(engine, mint, '25000')).entry;
    const second = (await send(engine, mint, '10000')).entry;

    mint.faults.lyingGuardians = [0, 1];
    expect(await claimedCount()).toBe(0);
    mint.faults.lyingGuardians = [];

    const recipient = await openApp();
    const post = `gm ${hideTokenInEmoji(first.token, '❤️')} friends`;
    // Nobody is asked about a token from a federation that isn't joined.
    const isClaimed = async () =>
      (await recipient.handle({ type: 'ECASH_TOKEN_CLAIMED', payload: { token: first.token } }))
        .claimed;
    expect(await isClaimed()).toBeNull();
    await recipient.handle({ type: 'ECASH_JOIN_FEDERATION', payload: { url: mint.baseUrl } });
    const seen = await recipient.handle({ type: 'ECASH_INSPECT_TOKEN', payload: { token: post } });
    expect(seen).toMatchObject({ token: first.token, totalGrains: '25000', joined: true });
    expect(await isClaimed()).toBe(false);
    expect((await receive(recipient, post)).queued).toBe(false);
    expect(await isClaimed()).toBe(true);

    expect(await claimedCount()).toBe(1);
    await receive(engine, second.token);
    expect(await claimedCount()).toBe(0);
    expect((await engine.handle({ type: 'ECASH_STATUS' })).outbox).toMatchObject([
      { id: first.id, state: 'claimed' },
      { id: second.id, state: 'reclaimed' },
    ]);
  }, 120_000);

  it('doesn’t blame someone else when the reply to a take-back is lost', async () => {
    const mint = await startMint({ unreachableGuardians: 0 });
    const engine = await joinWith(mint, '100000');
    const { entry } = await send(engine, mint, '25000');
    mint.faults.dropSwapReplies = 99;
    expect((await receive(engine, entry.token)).queued).toBe(true);
    // The claim that spent it may be this wallet's own, which is still being retried.
    expect(await engine.handle({ type: 'ECASH_CHECK_SENT' })).toEqual({ claimed: 0 });

    mint.faults.dropSwapReplies = 0;
    await engine.handle({ type: 'ECASH_WATCH_TICK' });
    const after = await engine.handle({ type: 'ECASH_STATUS' });
    expect(after.inbox).toEqual([]);
    expect(after.outbox).toMatchObject([{ id: entry.id, state: 'spent' }]);
    expect(BigInt(after.totalUnspentGrains)).toBeGreaterThan(99_000n);
  }, 120_000);

  it('gives up an unsettled send only after another app spends its notes', async () => {
    const mint = await startMint();
    const a = await joinWith(mint, '100000');
    mint.faults.dropSwaps = 99;
    await expect(send(a, mint, '25000')).rejects.toThrow(/Don’t send it again/);
    // Still unsettled, so its money stays out of the balance.
    const waiting = await a.handle({ type: 'ECASH_REFRESH' });
    expect(waiting.pendingSends).toHaveLength(1);
    expect(waiting.totalUnspentGrains).toBe('0');
    expect(waiting.federations[0]!.pendingSendGrains).toBe('100000');

    mint.faults.dropSwaps = 0;
    const b = await openApp();
    await b.handle({ type: 'ECASH_JOIN_FEDERATION', payload: { url: mint.baseUrl } });
    const sent = await send(b, mint, '10000');

    const after = await a.handle({ type: 'ECASH_REFRESH' });
    expect(after.pendingSends).toEqual([]);
    expect(after.outbox).toEqual([]);
    expect(after.totalUnspentGrains).toBe(sent.status.totalUnspentGrains);
  }, 120_000);

  it('merges small notes when the amount needs more than one swap can take', async () => {
    const mint = await startMint();
    const engine = await joinWith(mint, ...Array<string>(6).fill('5000'));
    const sent = await send(engine, mint, '27000');
    expect(sent.entry.amountGrains).toBe('27000');
    expect(BigInt(sent.status.totalUnspentGrains)).toBeLessThan(3_000n);
    expect(BigInt(sent.status.totalUnspentGrains)).toBeGreaterThan(2_900n);
  }, 120_000);
});
