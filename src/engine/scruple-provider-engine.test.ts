import { describe, expect, it } from 'vitest';
import { MemoryStorageArea } from '../lib/ext';
import { MillEngine } from './engine-core';
import type { EngineEvent, EngineResponseMap } from './protocol';

describe('MillEngine window.scruple security & permission invariants', () => {
  async function createEngineWithTwoWallets() {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    let clock = 1_700_000_000_000;
    const events: EngineEvent[] = [];

    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => clock,
    });
    engine.subscribe((ev) => events.push(ev));

    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'test-password-1234', walletName: 'Wallet A' },
    });
    const walletA = created.status.activeWallet!;

    const added = (await engine.handle({
      type: 'WALLET_ADD',
      payload: { walletName: 'Wallet B' },
    })) as EngineResponseMap['WALLET_ADD'];
    const walletB = added.wallet;

    return {
      engine,
      walletA,
      walletB,
      events,
      advanceClock: (ms: number) => {
        clock += ms;
      },
    };
  }

  it('denies missing walletId in EVALUATE and throws in EXECUTE without falling back to wallet[0]', async () => {
    const { engine } = await createEngineWithTwoWallets();

    const evalRes = await engine.handle({
      type: 'SCRUPLE_PROVIDER_EVALUATE',
      payload: {
        origin: 'https://shop.example',
        method: 'scruple_connect',
        walletId: 'non-existent-wallet-id',
      },
    });
    expect(evalRes.decision).toBe('deny');
    expect(evalRes.denyCode).toBe('wallet_not_found');

    await expect(
      engine.handle({
        type: 'SCRUPLE_PROVIDER_EXECUTE',
        payload: {
          origin: 'https://shop.example',
          method: 'scruple_connect',
          walletId: 'non-existent-wallet-id',
          userApproved: true,
        },
      }),
    ).rejects.toThrow(/no longer available/i);
  });

  it('requires active connection for signMessage and sendTransaction', async () => {
    const { engine } = await createEngineWithTwoWallets();

    for (const method of ['scruple_signMessage', 'scruple_sendTransaction'] as const) {
      const evalRes = await engine.handle({
        type: 'SCRUPLE_PROVIDER_EVALUATE',
        payload: { origin: 'https://unconnected.example', method },
      });
      expect(evalRes.decision).toBe('deny');
      expect(evalRes.denyCode).toBe('not_connected');

      await expect(
        engine.handle({
          type: 'SCRUPLE_PROVIDER_EXECUTE',
          payload: {
            origin: 'https://unconnected.example',
            method,
            message: 'hello',
            userApproved: true,
          },
        }),
      ).rejects.toThrow(/not connected/i);
    }
  });

  it('does not touchActivity on passive reads and isolates https vs http origins', async () => {
    const { engine, walletA, advanceClock } = await createEngineWithTwoWallets();
    await engine.handle({
      type: 'WALLET_SELECT',
      payload: { walletId: walletA.id },
    });

    const before = (await engine.handle({ type: 'WALLET_STATUS' })).lastActivityAt;
    advanceClock(60_000);

    // Passive network read without userApproved must not advance lastActivityAt
    await engine.handle({
      type: 'SCRUPLE_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://shop.example',
        method: 'scruple_getNetwork',
      },
    });
    const afterPassive = (await engine.handle({ type: 'WALLET_STATUS' })).lastActivityAt;
    expect(afterPassive).toBe(before);

    // Connect https://shop.example to Wallet A, then switch active wallet to Wallet B:
    // EVALUATE for https://shop.example must still resolve through Wallet A's site binding.
    await engine.handle({
      type: 'SCRUPLE_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://shop.example',
        method: 'scruple_connect',
        walletId: walletA.id,
        rememberConnection: true,
        userApproved: true,
      },
    });
    const afterApproved = (await engine.handle({ type: 'WALLET_STATUS' })).lastActivityAt;
    expect(afterApproved).toBeGreaterThan(before!);

    const { walletB } = { walletB: (await engine.handle({ type: 'WALLET_LIST' })).wallets[1]! };
    await engine.handle({ type: 'WALLET_SELECT', payload: { walletId: walletB.id } });
    const boundEval = await engine.handle({
      type: 'SCRUPLE_PROVIDER_EVALUATE',
      payload: { origin: 'https://shop.example', method: 'scruple_getAddress' },
    });
    expect(boundEval.decision).toBe('allow');
    expect(boundEval.wallet?.id).toBe(walletA.id);
    expect(boundEval.walletSource).toBe('site_binding');

    // http://shop.example must NOT inherit https://shop.example permission
    const httpEval = await engine.handle({
      type: 'SCRUPLE_PROVIDER_EVALUATE',
      payload: { origin: 'http://shop.example', method: 'scruple_getAddress' },
    });
    expect(httpEval.decision).toBe('deny');
    expect(httpEval.denyCode).toBe('not_connected');
  });

  it('treats a removed wallet as gone: nothing is substituted and its site grants are purged', async () => {
    const { engine, walletA, walletB } = await createEngineWithTwoWallets();

    await engine.handle({
      type: 'SCRUPLE_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://shop.example',
        method: 'scruple_connect',
        walletId: walletB.id,
        rememberConnection: true,
        userApproved: true,
      },
    });
    const before = await engine.handle({
      type: 'SCRUPLE_PROVIDER_EVALUATE',
      payload: { origin: 'https://shop.example', method: 'scruple_getAddress' },
    });
    expect(before.decision).toBe('allow');
    expect(before.wallet?.id).toBe(walletB.id);

    await engine.handle({
      type: 'WALLET_REMOVE',
      payload: { walletId: walletB.id, confirm: 'DELETE' },
    });

    // The approved wallet is gone: explicit requests for it deny / throw.
    const explicit = await engine.handle({
      type: 'SCRUPLE_PROVIDER_EVALUATE',
      payload: {
        origin: 'https://shop.example',
        method: 'scruple_signMessage',
        walletId: walletB.id,
      },
    });
    expect(explicit.decision).toBe('deny');
    expect(explicit.denyCode).toBe('wallet_not_found');
    for (const method of ['scruple_signMessage', 'scruple_sendTransaction'] as const) {
      await expect(
        engine.handle({
          type: 'SCRUPLE_PROVIDER_EXECUTE',
          payload: {
            origin: 'https://shop.example',
            method,
            walletId: walletB.id,
            message: 'hello',
            toAddress: walletA.primaryAddress,
            amountGrains: '25000000',
            userApproved: true,
          },
        }),
      ).rejects.toThrow(/no longer available/i);
    }

    // And the site is no longer connected to anything: it does not silently fall back to A.
    const after = await engine.handle({
      type: 'SCRUPLE_PROVIDER_EVALUATE',
      payload: { origin: 'https://shop.example', method: 'scruple_getAddress' },
    });
    expect(after.decision).toBe('deny');
    expect(after.denyCode).toBe('not_connected');
  });

  it('does not report a send as failed when post-broadcast bookkeeping fails', async () => {
    class FlakyStorage extends MemoryStorageArea {
      failWrites = false;
      override async set(items: Record<string, unknown>): Promise<void> {
        if (this.failWrites) throw new Error('storage write failed');
        return super.set(items);
      }
    }
    const localArea = new FlakyStorage();
    const sessionArea = new FlakyStorage();
    const COOKIE = 'resync-test-cookie';
    const hexToBytes = (hex: string) =>
      Array.from({ length: 32 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16));
    let submitCount = 0;
    let addrHashHex = '';

    const mockFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      if (headers.get('X-Scruple-Cookie') !== COOKIE) {
        return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), { status: 401 });
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        method: string;
        params: Record<string, unknown>;
      };
      const ok = (result: unknown) =>
        new Response(JSON.stringify({ ok: true, result }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      // Once the tx is accepted the node stops answering sync queries.
      const nodeDown = submitCount > 0 && body.method !== 'submit_tx';
      if (nodeDown) return new Response('node went away', { status: 500 });

      switch (body.method) {
        case 'info':
          return ok({
            height: 250,
            header_height: 250,
            tip_hash: '11'.repeat(32),
            genesis_hash: '00'.repeat(32),
            mempool_len: 0,
            mempool_bytes: 0,
            utxo_count: 10,
            connected_peers: 6,
            network: 'mainnet',
            coinbase_maturity: 100,
            block_reward: 5_000_000_000,
            dust_floor: 5_000,
            txindex: true,
          });
        case 'seen_addresses':
          return ok([]);
        case 'utxos':
          return ok([
            {
              outpoint: { height: 100, tx_index: 1, out_index: 0 },
              utxo: {
                txid: hexToBytes('aa'.repeat(32)),
                output: {
                  amount: 100_000_000,
                  addr_version: 1,
                  addr_hash: hexToBytes(addrHashHex),
                },
                is_coinbase: false,
              },
              mature: true,
            },
          ]);
        case 'address_history':
          return ok([]);
        case 'submit_tx':
          submitCount += 1;
          // From here on the extension can no longer persist anything.
          localArea.failWrites = true;
          sessionArea.failWrites = true;
          return ok({
            txid: 'cc'.repeat(32),
            fee: 1_600,
            bytes: Math.floor(String(body.params.tx_hex ?? '').length / 2),
            fast_fluff: false,
          });
        default:
          throw new Error(`Unexpected mock RPC method: ${body.method}`);
      }
    };

    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      fetchImpl: mockFetch,
    });
    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'resync-test-password', walletName: 'Sender' },
    });
    const wallet = created.status.activeWallet!;
    addrHashHex = wallet.addresses[0]!.addressHashHex;
    // Sanity: the mock serves a UTXO on this wallet's own index-0 hash.
    expect(addrHashHex).toMatch(/^[0-9a-f]{64}$/);

    const profiles = created.status.metadata.nodeProfiles.map((p) =>
      p.id === 'local-mainnet' ? { ...p, rpcToken: COOKIE } : p,
    );
    await engine.handle({
      type: 'SETTINGS_UPDATE',
      payload: { nodeProfiles: profiles, activeNodeId: 'local-mainnet' },
    });
    await engine.handle({ type: 'WALLET_SYNC', payload: { rescan: true } });

    await engine.handle({
      type: 'SCRUPLE_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://shop.example',
        method: 'scruple_connect',
        walletId: wallet.id,
        rememberConnection: true,
        userApproved: true,
      },
    });

    const sent = await engine.handle({
      type: 'SCRUPLE_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://shop.example',
        method: 'scruple_sendTransaction',
        walletId: wallet.id,
        toAddress: wallet.primaryAddress,
        amountGrains: '25000000',
        feeRateGrainsPerByte: 1,
        userApproved: true,
      },
    });

    // Broadcast happened exactly once and the page is told it succeeded.
    expect(submitCount).toBe(1);
    expect((sent.result as { txid: string }).txid).toMatch(/^[0-9a-f]{64}$/);
  });

  it('Disconnect all keeps blocked sites and emits disconnectedOrigins', async () => {
    const { engine, walletA, events } = await createEngineWithTwoWallets();

    await engine.handle({
      type: 'SCRUPLE_PERMISSION_SET_TRUST',
      payload: { walletId: walletA.id, host: 'https://connected.example', level: 'connected' },
    });
    await engine.handle({
      type: 'SCRUPLE_PERMISSION_SET_TRUST',
      payload: { walletId: walletA.id, host: 'https://blocked.example', level: 'blocked' },
    });

    events.length = 0;
    const res = await engine.handle({ type: 'SCRUPLE_PERMISSIONS_DISCONNECT_ALL' });
    expect(res.apps).toHaveLength(1);
    expect(res.apps[0]!.host).toBe('https://blocked.example');
    expect(res.apps[0]!.level).toBe('blocked');

    const permEvent = events.find((e) => e.type === 'SCRUPLE_PERMISSIONS_CHANGED');
    expect(permEvent).toBeDefined();
    if (permEvent?.type === 'SCRUPLE_PERMISSIONS_CHANGED') {
      expect(permEvent.disconnectedOrigins).toEqual(['https://connected.example']);
    }
  });
});
