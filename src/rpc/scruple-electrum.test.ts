import { describe, expect, it } from 'vitest';
import {
  electrumBroadcastTx,
  electrumGetAddressesHistory,
  electrumGetInfo,
  electrumGetUtxos,
} from './scruple-electrum';
import { ScrupleRpcError } from './scruple-rpc';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('scruple-electrum client', () => {
  it('combines server.features and GET /health into ScrupleChainInfo', async () => {
    const seenRequests: Array<{ method: string; url: string; body?: unknown }> = [];

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      seenRequests.push({ method, url, body });

      if (url === 'https://electrum.scruple.money/health' && method === 'GET') {
        return jsonResponse({
          status: 'ok',
          network: 'mainnet',
          height: 1943,
          node_height: 1943,
          synced: true,
          tip_hash: '11'.repeat(32),
          mempool_txs: 5,
          ws_connections: 2,
        });
      }

      if (url === 'https://electrum.scruple.money/' && method === 'POST') {
        expect(body).toEqual({
          jsonrpc: '2.0',
          id: 1,
          method: 'server.features',
          params: [],
        });
        return jsonResponse({
          jsonrpc: '2.0',
          id: 1,
          result: {
            server_version: 'scruple-electrum/0.1.0',
            protocol_min: '1.0',
            protocol_max: '1.0',
            network: 'mainnet',
            genesis_hash: '00'.repeat(32),
            coinbase_maturity: 24,
            block_reward: 100_000_000,
            dust_floor: 5_000,
            max_batch_size: 100,
          },
        });
      }

      throw new Error(`Unexpected request: ${method} ${url}`);
    };

    const info = await electrumGetInfo({
      url: 'https://electrum.scruple.money',
      fetchImpl,
    });

    expect(seenRequests).toHaveLength(2);
    expect(info).toEqual({
      height: 1943,
      headerHeight: 1943,
      tipHash: '11'.repeat(32),
      genesisHash: '00'.repeat(32),
      mempoolLen: 5,
      mempoolBytes: 0,
      utxoCount: 0,
      connectedPeers: null,
      network: 'mainnet',
      coinbaseMaturity: 24,
      blockRewardGrains: '100000000',
      dustFloorGrains: '5000',
      txindex: true,
    });
  });

  it('falls back to the default dust floor when server.features reports a malformed value', async () => {
    for (const dustFloor of ['abc', 0, -1, null]) {
      const fetchImpl: typeof fetch = async (input, init) => {
        if (String(input).endsWith('/health')) {
          return jsonResponse({ status: 'ok', network: 'mainnet', height: 10, node_height: 10 });
        }
        const body = JSON.parse(String(init?.body ?? '{}')) as { id: number };
        return jsonResponse({
          jsonrpc: '2.0',
          id: body.id,
          result: { network: 'mainnet', dust_floor: dustFloor },
        });
      };
      const info = await electrumGetInfo({ url: 'https://electrum.scruple.money', fetchImpl });
      expect(info.dustFloorGrains).toBe('5000');
    }
  });

  it('times out when the response body stalls after headers arrive', async () => {
    const fetchImpl: typeof fetch = async (_input, init) =>
      ({
        ok: true,
        status: 200,
        headers: new Headers(),
        text: () =>
          new Promise<string>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              const err = new Error('aborted');
              err.name = 'AbortError';
              reject(err);
            });
          }),
      }) as unknown as Response;
    await expect(
      electrumGetInfo({ url: 'https://electrum.scruple.money', fetchImpl, timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: 'TIMEOUT' });
  });

  it('surfaces syncing / degraded /health 503 and offline errors clearly', async () => {
    await expect(
      electrumGetInfo({
        url: 'https://electrum.scruple.money',
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.endsWith('/health')) {
            return jsonResponse(
              { status: 'syncing', height: 100, node_height: 2000, synced: false },
              503,
            );
          }
          return jsonResponse({ jsonrpc: '2.0', id: 1, result: { network: 'mainnet' } });
        },
      }),
    ).rejects.toMatchObject({ code: 'OFFLINE' });

    await expect(
      electrumGetInfo({
        url: 'https://electrum.scruple.money',
        fetchImpl: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    ).rejects.toMatchObject({ code: 'OFFLINE' });
  });

  it('batches blockchain.address.get_history, handles out-of-order IDs, and maps confirmed + mempool entries', async () => {
    const batchSizes: number[] = [];
    const h0 = 'aa'.repeat(32);
    const h1 = 'bb'.repeat(32);
    const h2 = 'cc'.repeat(32);

    const fetchImpl: typeof fetch = async (_input, init) => {
      const reqs = JSON.parse(String(init?.body ?? '[]')) as Array<{
        jsonrpc: string;
        id: number;
        method: string;
        params: [string, number, number];
      }>;
      batchSizes.push(reqs.length);
      // Deliberately reverse response order to verify JSON-RPC ID correlation.
      const resps = [...reqs].reverse().map((req) => {
        const addr = req.params[0];
        if (addr === h0) {
          return {
            jsonrpc: '2.0',
            id: req.id,
            result: {
              items: [
                {
                  tx_hash: '10'.repeat(32),
                  height: -1,
                  tx_index: null,
                  timestamp: 1796500100,
                  fee: 450,
                  net_delta: -25_000_450,
                  is_coinbase: false,
                },
                {
                  tx_hash: '20'.repeat(32),
                  height: 1900,
                  tx_index: 0,
                  timestamp: 1796500000,
                  fee: null,
                  net_delta: 100_000_000,
                  is_coinbase: true,
                },
              ],
              total: 2,
              offset: 0,
              limit: 50,
              has_more: false,
            },
          };
        }
        return {
          jsonrpc: '2.0',
          id: req.id,
          result: { items: [], total: 0, offset: 0, limit: 50, has_more: false },
        };
      });
      return jsonResponse(resps);
    };

    const pages = await electrumGetAddressesHistory(
      { url: 'https://electrum.scruple.money', fetchImpl },
      [h0, h1, h2],
      1943,
      { limit: 50, maxBatchSize: 2 },
    );

    expect(batchSizes).toEqual([2, 1]);
    expect(pages).toHaveLength(3);
    expect(pages[0]!.hasActivity).toBe(true);
    expect(pages[0]!.entries).toEqual([
      {
        txid: '10'.repeat(32),
        direction: 'sent',
        amountGrains: '-25000450',
        feeGrains: '450',
        blockHeight: null,
        timestamp: 1796500100,
        confirmations: 0,
        coinbase: false,
      },
      {
        txid: '20'.repeat(32),
        direction: 'received',
        amountGrains: '100000000',
        feeGrains: '0',
        blockHeight: 1900,
        timestamp: 1796500000,
        confirmations: 44,
        coinbase: true,
      },
    ]);
    expect(pages[1]!.hasActivity).toBe(false);
    expect(pages[2]!.hasActivity).toBe(false);
  });

  it('batches blockchain.address.listunspent and excludes outpoints spent in mempool', async () => {
    const h0 = 'aa'.repeat(32);
    const h1 = 'bb'.repeat(32);

    const fetchImpl: typeof fetch = async (_input, init) => {
      const reqs = JSON.parse(String(init?.body ?? '[]')) as Array<{
        id: number;
        method: string;
        params: [string];
      }>;
      return jsonResponse(
        reqs.map((req) => {
          expect(req.method).toBe('blockchain.address.listunspent');
          if (req.params[0] === h0) {
            return {
              jsonrpc: '2.0',
              id: req.id,
              result: [
                {
                  tx_hash: '30'.repeat(32),
                  height: 1900,
                  tx_index: 1,
                  out_index: 0,
                  outpoint: '1900:1:0',
                  value: 50_000_000,
                  addr_version: 1,
                  is_coinbase: false,
                  mature: true,
                  spent_in_mempool: false,
                },
                {
                  tx_hash: '31'.repeat(32),
                  height: 1901,
                  tx_index: 0,
                  out_index: 0,
                  outpoint: '1901:0:0',
                  value: 25_000_000,
                  addr_version: 1,
                  is_coinbase: false,
                  mature: true,
                  spent_in_mempool: true,
                },
                {
                  tx_hash: '33'.repeat(32),
                  height: 0,
                  tx_index: 0,
                  out_index: 1,
                  outpoint: 'mempool:33:1',
                  value: 10_000_000,
                  addr_version: 1,
                  is_coinbase: false,
                  mature: true,
                  spent_in_mempool: false,
                },
              ],
            };
          }
          return {
            jsonrpc: '2.0',
            id: req.id,
            result: [
              {
                tx_hash: '32'.repeat(32),
                height: 1940,
                tx_index: 0,
                out_index: 0,
                outpoint: '1940:0:0',
                value: 100_000_000,
                addr_version: 1,
                is_coinbase: true,
                mature: false,
                spent_in_mempool: false,
              },
            ],
          };
        }),
      );
    };

    const utxos = await electrumGetUtxos(
      { url: 'https://electrum.scruple.money', fetchImpl },
      [h0, h1],
    );

    expect(utxos).toHaveLength(2);
    expect(utxos[0]).toEqual({
      outpointKey: '1900:1:0',
      height: 1900,
      txIndex: 1,
      outIndex: 0,
      txidHex: '30'.repeat(32),
      addrVersion: 1,
      addrHashHex: h0,
      amountGrains: '50000000',
      isCoinbase: false,
      mature: true,
    });
    expect(utxos[1]).toEqual({
      outpointKey: '1940:0:0',
      height: 1940,
      txIndex: 0,
      outIndex: 0,
      txidHex: '32'.repeat(32),
      addrVersion: 1,
      addrHashHex: h1,
      amountGrains: '100000000',
      isCoinbase: true,
      mature: false,
    });
  });

  it('rejects UTXOs with missing outpoint fields instead of defaulting them to 0', async () => {
    const fetchImpl: typeof fetch = async (_input, init) => {
      const reqs = JSON.parse(String(init?.body ?? '[]')) as Array<{ id: number }>;
      return jsonResponse(
        reqs.map((req) => ({
          jsonrpc: '2.0',
          id: req.id,
          result: [
            {
              tx_hash: '34'.repeat(32),
              height: 1900,
              out_index: 0,
              value: 1_000,
              mature: true,
            },
          ],
        })),
      );
    };
    await expect(
      electrumGetUtxos({ url: 'https://electrum.scruple.money', fetchImpl }, ['cc'.repeat(32)]),
    ).rejects.toThrow(/tx_index/);
  });

  it('broadcasts signed transactions and rejects malformed broadcast payloads', async () => {
    const fetchImpl: typeof fetch = async (_input, init) => {
      const req = JSON.parse(String(init?.body ?? '{}')) as {
        id: number;
        method: string;
        params: unknown[];
      };
      if (req.method === 'blockchain.transaction.broadcast') {
        if (req.params[0] === 'badhex') {
          return jsonResponse({
            jsonrpc: '2.0',
            id: req.id,
            error: { code: -32002, message: 'transaction rejected: invalid signature' },
          });
        }
        if (req.params[0] === 'nullresult') {
          return jsonResponse({ jsonrpc: '2.0', id: req.id, result: null });
        }
        if (req.params[0] === 'missingtxid') {
          return jsonResponse({ jsonrpc: '2.0', id: req.id, result: { fee: 100 } });
        }
        if (req.params[0] === 'nofee') {
          return jsonResponse({
            jsonrpc: '2.0',
            id: req.id,
            result: { txid: 'dd'.repeat(32), bytes: 341, fast_fluff: false },
          });
        }
        expect(req.params).toEqual(['010203', true]);
        return jsonResponse({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            txid: 'ee'.repeat(32),
            fee: 1500,
            bytes: 341,
            fast_fluff: true,
          },
        });
      }
      throw new Error(`Unexpected method ${req.method}`);
    };

    const submitted = await electrumBroadcastTx(
      { url: 'https://electrum.scruple.money', fetchImpl },
      '010203',
      true,
    );
    expect(submitted).toEqual({
      txid: 'ee'.repeat(32),
      feeGrains: '1500',
      bytes: 341,
      fastFluff: true,
    });

    const withoutFee = await electrumBroadcastTx(
      { url: 'https://electrum.scruple.money', fetchImpl },
      'nofee',
    );
    expect(withoutFee.feeGrains).toBe('');

    await expect(
      electrumBroadcastTx({ url: 'https://electrum.scruple.money', fetchImpl }, 'badhex'),
    ).rejects.toThrow(ScrupleRpcError);
    await expect(
      electrumBroadcastTx({ url: 'https://electrum.scruple.money', fetchImpl }, 'nullresult'),
    ).rejects.toMatchObject({ code: 'RPC_ERROR' });
    await expect(
      electrumBroadcastTx({ url: 'https://electrum.scruple.money', fetchImpl }, 'missingtxid'),
    ).rejects.toMatchObject({ code: 'RPC_ERROR' });
  });

  it('rejects HTTP 200 /health when synced is false and retries HTTP 429 on /health and RPC', async () => {
    await expect(
      electrumGetInfo({
        url: 'https://electrum.scruple.money',
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.endsWith('/health')) {
            return jsonResponse({
              status: 'ok',
              network: 'mainnet',
              height: 500,
              node_height: 2000,
              synced: false,
            });
          }
          return jsonResponse({ jsonrpc: '2.0', id: 1, result: { network: 'mainnet' } });
        },
      }),
    ).rejects.toMatchObject({
      code: 'OFFLINE',
      message: expect.stringContaining('still syncing'),
    });

    // /health retries on HTTP 429 and succeeds on a later attempt.
    let healthAttempts = 0;
    const retriedInfo = await electrumGetInfo(
      {
        url: 'https://electrum.scruple.money',
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.endsWith('/health')) {
            healthAttempts += 1;
            if (healthAttempts === 1) {
              return new Response('Too Many Requests', {
                status: 429,
                headers: { 'Retry-After': '0' },
              });
            }
            return jsonResponse({
              status: 'ok',
              network: 'mainnet',
              height: 2100,
              node_height: 2100,
              synced: true,
              tip_hash: '22'.repeat(32),
              mempool_txs: 1,
            });
          }
          throw new Error(`Unexpected request when cachedFeatures provided: ${url}`);
        },
      },
      {
        cachedFeatures: {
          genesisHash: '00'.repeat(32),
          network: 'mainnet',
          coinbaseMaturity: 24,
          blockRewardGrains: '100000000',
          dustFloorGrains: '5000',
        },
      },
    );
    expect(healthAttempts).toBe(2);
    expect(retriedInfo.height).toBe(2100);
    expect(retriedInfo.dustFloorGrains).toBe('5000');

    // Exhausted HTTP 429 retries surface the clean rate-limit error even on non-JSON bodies.
    let rpcAttempts = 0;
    await expect(
      electrumBroadcastTx(
        {
          url: 'https://electrum.scruple.money',
          fetchImpl: async () => {
            rpcAttempts += 1;
            return new Response('rate limited', {
              status: 429,
              headers: { 'Retry-After': '0' },
            });
          },
        },
        '010203',
      ),
    ).rejects.toMatchObject({
      code: 'RPC_ERROR',
      status: 429,
      message: expect.stringContaining('rate limit exceeded'),
    });
    expect(rpcAttempts).toBe(3);
  });

  it('throws on malformed or missing UTXO values instead of coercing to 0', async () => {
    const h0 = 'aa'.repeat(32);
    await expect(
      electrumGetUtxos(
        {
          url: 'https://electrum.scruple.money',
          fetchImpl: async () =>
            jsonResponse([
              {
                jsonrpc: '2.0',
                id: 1,
                result: [
                  {
                    tx_hash: '30'.repeat(32),
                    height: 1900,
                    tx_index: 0,
                    out_index: 0,
                    outpoint: '1900:0:0',
                    value: null,
                    addr_version: 1,
                    is_coinbase: false,
                    mature: true,
                    spent_in_mempool: false,
                  },
                ],
              },
            ]),
        },
        [h0],
      ),
    ).rejects.toMatchObject({
      code: 'RPC_ERROR',
      message: expect.stringContaining('UTXO value'),
    });
  });
});
