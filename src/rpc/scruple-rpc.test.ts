import { describe, expect, it } from 'vitest';
import {
  MAX_ADDR_HASH_FILTER,
  normalizeHash32Hex,
  rpcGetAddressHistory,
  rpcGetInfo,
  rpcGetUtxos,
  rpcSeenAddresses,
  rpcSubmitTx,
  ScrupleRpcError,
} from './scruple-rpc';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('scruple-rpc client', () => {
  it('normalizes Hash32 from both 64-char hex strings and 32-byte arrays', () => {
    const hex = 'Ab'.repeat(32);
    expect(normalizeHash32Hex(`  ${hex}  `)).toBe('ab'.repeat(32));

    const bytes = Array.from({ length: 32 }, (_, i) => i);
    const expected = bytes.map((b) => b.toString(16).padStart(2, '0')).join('');
    expect(normalizeHash32Hex(bytes)).toBe(expected);

    expect(() => normalizeHash32Hex('deadbeef')).toThrow(ScrupleRpcError);
    expect(() => normalizeHash32Hex([1, 2, 3])).toThrow(ScrupleRpcError);
  });

  it('sends X-Scruple-Cookie header and parses info response', async () => {
    let seenCookie: string | null = null;
    let seenBody: unknown = null;

    const fetchImpl: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      seenCookie = headers.get('X-Scruple-Cookie');
      seenBody = JSON.parse(String(init?.body ?? '{}'));
      return jsonResponse({
        ok: true,
        result: {
          height: 4120,
          header_height: 4120,
          tip_hash: '11'.repeat(32),
          genesis_hash: '00'.repeat(32),
          mempool_len: 3,
          mempool_bytes: 18500,
          utxo_count: 9012,
          connected_peers: 8,
          network: 'mainnet',
          coinbase_maturity: 100,
          block_reward: 5000000000,
          dust_floor: 5000,
          txindex: true,
        },
      });
    };

    const info = await rpcGetInfo({
      url: 'http://127.0.0.1:18332',
      token: 'secret-cookie-token',
      fetchImpl,
    });

    expect(seenCookie).toBe('secret-cookie-token');
    expect(seenBody).toEqual({ method: 'info', params: {} });
    expect(info.height).toBe(4120);
    expect(info.connectedPeers).toBe(8);
    expect(info.network).toBe('mainnet');
    expect(info.coinbaseMaturity).toBe(100);
    expect(info.dustFloorGrains).toBe('5000');
    expect(info.txindex).toBe(true);
  });

  it('maps HTTP 401 to UNAUTHORIZED and network failures to OFFLINE', async () => {
    await expect(
      rpcGetInfo({
        url: 'http://127.0.0.1:18332',
        fetchImpl: async () => jsonResponse({ ok: false, error: 'unauthorized' }, 401),
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });

    await expect(
      rpcGetInfo({
        url: 'http://127.0.0.1:18332',
        fetchImpl: async () => {
          throw new TypeError('Failed to fetch');
        },
      }),
    ).rejects.toMatchObject({ code: 'OFFLINE' });
  });

  it('parses [u8; 32] txid and addr_hash in utxos response and chunks filters > 1000', async () => {
    const chunkSizes: number[] = [];
    const txidBytes = Array.from({ length: 32 }, () => 0xaa);
    const addrBytes = Array.from({ length: 32 }, () => 0xbb);

    const fetchImpl: typeof fetch = async (_input, init) => {
      const req = JSON.parse(String(init?.body ?? '{}')) as {
        method: string;
        params: { addr_hashes: string[] };
      };
      chunkSizes.push(req.params.addr_hashes.length);
      if (chunkSizes.length === 1) {
        return jsonResponse({
          ok: true,
          result: [
            {
              outpoint: { height: 500, tx_index: 0, out_index: 1 },
              utxo: {
                txid: txidBytes,
                output: {
                  amount: 123456789,
                  addr_version: 1,
                  addr_hash: addrBytes,
                },
                is_coinbase: true,
              },
              mature: false,
            },
          ],
        });
      }
      return jsonResponse({ ok: true, result: [] });
    };

    const hashes = Array.from({ length: MAX_ADDR_HASH_FILTER + 15 }, (_, i) =>
      i.toString(16).padStart(64, '0'),
    );
    const utxos = await rpcGetUtxos(
      { url: 'http://127.0.0.1:18332', token: 'tok', fetchImpl },
      hashes,
    );

    expect(chunkSizes).toEqual([MAX_ADDR_HASH_FILTER, 15]);
    expect(utxos).toHaveLength(1);
    expect(utxos[0]!.txidHex).toBe('aa'.repeat(32));
    expect(utxos[0]!.addrHashHex).toBe('bb'.repeat(32));
    expect(utxos[0]!.amountGrains).toBe('123456789');
    expect(utxos[0]!.isCoinbase).toBe(true);
    expect(utxos[0]!.mature).toBe(false);
    expect(utxos[0]!.outpointKey).toBe('500:0:1');
  });

  it('chunks seen_addresses and parses address_history + submit_tx', async () => {
    const fetchImpl: typeof fetch = async (_input, init) => {
      const req = JSON.parse(String(init?.body ?? '{}')) as {
        method: string;
        params: Record<string, unknown>;
      };
      if (req.method === 'seen_addresses') {
        return jsonResponse({ ok: true, result: ['CC'.repeat(32)] });
      }
      if (req.method === 'address_history') {
        return jsonResponse({
          ok: true,
          result: [
            {
              txid: 'dd'.repeat(32),
              direction: 'generated',
              amount: 5000000000,
              fee: 0,
              block_height: 120,
              timestamp: 1700000000,
              confirmations: 42,
              coinbase: true,
            },
          ],
        });
      }
      if (req.method === 'submit_tx') {
        expect(req.params).toEqual({ tx_hex: '010203', fast_fluff: true });
        return jsonResponse({
          ok: true,
          result: {
            txid: 'ee'.repeat(32),
            fee: 1500,
            bytes: 1450,
            fast_fluff: true,
          },
        });
      }
      throw new Error(`Unexpected method ${req.method}`);
    };

    const seen = await rpcSeenAddresses(
      { url: 'http://127.0.0.1:18332', token: 'tok', fetchImpl },
      ['cc'.repeat(32)],
    );
    expect(seen.has('cc'.repeat(32))).toBe(true);

    const history = await rpcGetAddressHistory(
      { url: 'http://127.0.0.1:18332', token: 'tok', fetchImpl },
      ['cc'.repeat(32)],
    );
    expect(history).toHaveLength(1);
    expect(history[0]!.direction).toBe('received');
    expect(history[0]!.amountGrains).toBe('5000000000');
    expect(history[0]!.confirmations).toBe(42);

    const submitted = await rpcSubmitTx(
      { url: 'http://127.0.0.1:18332', token: 'tok', fetchImpl },
      '010203',
      true,
    );
    expect(submitted.txid).toBe('ee'.repeat(32));
    expect(submitted.feeGrains).toBe('1500');
    expect(submitted.bytes).toBe(1450);
    expect(submitted.fastFluff).toBe(true);
  });
});
