/**
 * Cryptographic mock SIP-0002 mint for tests.
 *
 * Adapted from the @scruple/sdk test suite (MIT, https://github.com/scruple-money/scruple-ts-sdk,
 * tests/unit/ecash-and-unified.test.ts). It signs with real ML-DSA-65 keys, keeps a real
 * depth-28 BLAKE3 Merkle tree, and verifies real Winterfell STARK proofs.
 */
import http from 'node:http';
import {
  blake3DomainHash,
  computeEpochAttestationDigest,
  computeFederationId,
  computeMintQuoteAttestationDigest,
  deriveHdKey,
  mldsa65Keygen,
  mldsa65SignBft,
  verifyStarkProof,
} from '@scruple/sdk/crypto';
import type {
  FederationInfo,
  MeltQuote,
  MeltRequest,
  MintQuote,
  MintRequest,
  RecoveryHintEnvelope,
  SwapRequest,
} from '@scruple/sdk';

/**
 * Full cryptographic mock SIP-0002 federated mint server with:
 * - Real 3-of-4 NIST FIPS-204 ML-DSA-65 guardian signatures
 * - Real depth-28 BLAKE3 incremental Merkle tree + 1,024-leaf subtree endpoint
 * - Real Winterfell FRI STARK proof verification on /v1/swap and /v1/melt/xsl!
 */
export async function startMockMint(
  options: {
    /** Give each guardian its own URL, and leave this many of them unreachable. */
    unreachableGuardians?: number;
  } = {},
) {
  const guardians = [];
  const guardianSks: string[] = [];
  const dummySeed = '77'.repeat(64);
  for (let i = 0; i < 4; i++) {
    const mldsa = await mldsa65Keygen();
    const cold = await deriveHdKey(dummySeed, 200 + i * 2);
    const hot = await deriveHdKey(dummySeed, 201 + i * 2);
    guardianSks.push(mldsa.secretKeyHex);
    guardians.push({
      guardian_id: i,
      name: `g${i}`,
      url: '', // filled after bind
      mldsa65_pk: mldsa.pubkeyHex,
      cold_master_pk: cold.pubkeyHex,
      hot_master_pk: hot.pubkeyHex,
    });
  }

  const vaultKey = await deriveHdKey(dummySeed, 300);
  const depositAddress = vaultKey.testnetAddress;

  const emptyRoots: string[] = ['0'.repeat(64)];
  for (let h = 1; h <= 28; h++) {
    emptyRoots.push(
      await blake3DomainHash('scruple-ecash-mnode-v1', emptyRoots[h - 1]! + emptyRoots[h - 1]!),
    );
  }

  let epochId = 1;
  const epochTimestamp = 1_800_000_000;
  const commitments: string[] = [];
  const spentNullifiers = new Set<string>();
  const pendingNullifiers = new Set<string>();
  const hintsStore: Array<{ tag: string; tree_id: number; leaf_index: number; ciphertext: string }> =
    [];
  /** Swap replies by request ID, as real mints keep them for 14 days. */
  const swapReplies = new Map<string, { hash: string; reply: unknown }>();
  const faults = {
    /** Settle this many swaps but drop the connection instead of replying. */
    dropSwapReplies: 0,
    /** Drop this many swaps before they settle. */
    dropSwaps: 0,
    /** Refuse this many swaps as invalid. */
    refuseSwaps: 0,
    /** Guardians that say every note is spent. Needs a URL per guardian. */
    lyingGuardians: [] as number[],
  };
  const mintQuotes = new Map<string, MintQuote>();
  const meltQuotes = new Map<string, MeltQuote>();
  let nextQuoteSeq = 1;

  async function computeTreeSnapshot() {
    const bucketLeaves: string[] = [];
    for (let i = 0; i < 1024; i++) {
      if (i < commitments.length) {
        bucketLeaves.push(await blake3DomainHash('scruple-ecash-mleaf-v1', commitments[i]!));
      } else {
        bucketLeaves.push(emptyRoots[0]!);
      }
    }
    let level = [...bucketLeaves];
    for (let h = 0; h < 10; h++) {
      const next: string[] = [];
      for (let i = 0; i < level.length; i += 2) {
        next.push(await blake3DomainHash('scruple-ecash-mnode-v1', level[i]! + level[i + 1]!));
      }
      level = next;
    }
    const upperSiblings: string[] = [];
    let cur = level[0]!;
    for (let h = 10; h < 28; h++) {
      upperSiblings.push(emptyRoots[h]!);
      cur = await blake3DomainHash('scruple-ecash-mnode-v1', cur + emptyRoots[h]!);
    }
    return { anchorRoot: cur, bucketLeaves, upperSiblings, leafCount: commitments.length };
  }

  let fedInfo!: FederationInfo;

  async function signEpoch(anchorRoot: string, leafCount: number) {
    const digest = await computeEpochAttestationDigest({
      federationId: fedInfo.federation_id,
      epochId,
      epochTimestamp,
      treeId: 0,
      leafCount,
      anchorRootHex: anchorRoot,
    });
    const sigs = [];
    for (let i = 0; i < 3; i++) {
      sigs.push({ guardian_id: i, signature: await mldsa65SignBft(guardianSks[i]!, digest) });
    }
    return sigs;
  }

  /** Every request served, as "METHOD /path". */
  const requests: string[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      try {
        const url = (req.url ?? '/').replace(/^\/g\d(?=\/)/, '');
        requests.push(`${req.method} ${url}`);
        const sendJson = (status: number, data: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' });
          res.end(JSON.stringify(data));
        };

        if (req.method === 'GET' && url === '/v1/info') {
          return sendJson(200, { ...fedInfo, epoch_id: epochId, epoch_timestamp: epochTimestamp });
        }

        if (req.method === 'GET' && url.startsWith('/v1/merkle/root/')) {
          const snap = await computeTreeSnapshot();
          const sigs = await signEpoch(snap.anchorRoot, snap.leafCount);
          return sendJson(200, {
            tree_id: 0,
            state: 'ACTIVE',
            leaf_count: snap.leafCount,
            anchor_root: snap.anchorRoot,
            epoch_id: epochId,
            epoch_timestamp: epochTimestamp,
            guardian_sigs: sigs,
          });
        }

        if (req.method === 'GET' && url.startsWith('/v1/merkle/subtree/')) {
          const snap = await computeTreeSnapshot();
          const sigs = await signEpoch(snap.anchorRoot, snap.leafCount);
          return sendJson(200, {
            tree_id: 0,
            bucket_index: 0,
            bucket_height: 10,
            leaves: snap.bucketLeaves,
            upper_siblings: snap.upperSiblings,
            anchor_root: snap.anchorRoot,
            epoch_id: epochId,
            epoch_timestamp: epochTimestamp,
            guardian_sigs: sigs,
          });
        }

        if (req.method === 'POST' && url === '/v1/mint/quote/xsl') {
          const parsed = JSON.parse(body) as { amount_grains: number; claim_pubkey: string };
          const quoteId = `mq_${nextQuoteSeq++}`;
          const expiry = epochTimestamp + 3600;
          const digest = await computeMintQuoteAttestationDigest({
            federationId: fedInfo.federation_id,
            quoteId,
            address: depositAddress,
            amountGrains: BigInt(parsed.amount_grains),
            expiryUnix: BigInt(expiry),
            claimPubkeyHex: parsed.claim_pubkey,
          });
          const sigs = [];
          for (let i = 0; i < 3; i++) {
            sigs.push({ guardian_id: i, signature: await mldsa65SignBft(guardianSks[i]!, digest) });
          }
          const quote: MintQuote = {
            quote_id: quoteId,
            address: depositAddress,
            amount_grains: parsed.amount_grains,
            credited_grains: parsed.amount_grains,
            confirmations: 6,
            required_confirmations: 6,
            state: 'PAID', // Immediately paid for fast end-to-end test
            expiry_unix: expiry,
            monitor_until_unix: expiry + 86400,
            claim_pubkey: parsed.claim_pubkey,
            guardian_sigs: sigs,
          };
          mintQuotes.set(quoteId, quote);
          return sendJson(200, quote);
        }

        if (req.method === 'GET' && url.startsWith('/v1/mint/quote/xsl/')) {
          const qid = decodeURIComponent(url.split('/').pop()!);
          const q = mintQuotes.get(qid);
          return q ? sendJson(200, q) : sendJson(404, { code: 3001, detail: 'not found' });
        }

        if (req.method === 'POST' && url === '/v1/mint/xsl') {
          const mreq = JSON.parse(body) as MintRequest;
          const q = mintQuotes.get(mreq.quote_id);
          if (!q) return sendJson(404, { code: 3001, detail: 'quote not found' });
          const leafIndices: number[] = [];
          for (const out of mreq.outputs) {
            // Compute cm = BLAKE3("scruple-ecash-cm-v1" || fed_id || tree_id_le || amount_le || lock_hash || note_id)
            const buf = new Uint8Array(32 + 4 + 8 + 32 + 32);
            const dv = new DataView(buf.buffer);
            const hexToU8 = (h: string) => Uint8Array.from(Buffer.from(h, 'hex'));
            buf.set(hexToU8(fedInfo.federation_id), 0);
            dv.setUint32(32, mreq.tree_id, true);
            dv.setBigUint64(36, BigInt(out.amount), true);
            buf.set(hexToU8(out.lock_hash), 44);
            buf.set(hexToU8(out.note_id), 76);
            const cm = await blake3DomainHash(
              'scruple-ecash-cm-v1',
              Buffer.from(buf).toString('hex'),
            );
            const leafIdx = commitments.length;
            commitments.push(cm);
            leafIndices.push(leafIdx);
            if (out.recovery_hint) {
              hintsStore.push({
                tag: out.recovery_hint.tag,
                tree_id: mreq.tree_id,
                leaf_index: leafIdx,
                ciphertext: out.recovery_hint.ciphertext,
              });
            }
          }
          q.state = 'ISSUED';
          epochId++;
          const snap = await computeTreeSnapshot();
          const sigs = await signEpoch(snap.anchorRoot, snap.leafCount);
          return sendJson(200, {
            quote_id: mreq.quote_id,
            tree_id: mreq.tree_id,
            leaf_indices: leafIndices,
            new_root: snap.anchorRoot,
            epoch_id: epochId,
            epoch_timestamp: epochTimestamp,
            guardian_sigs: sigs,
          });
        }

        if (req.method === 'POST' && url === '/v1/swap') {
          const sreq = JSON.parse(body) as SwapRequest;
          if (faults.dropSwaps > 0) {
            faults.dropSwaps--;
            return req.socket.destroy();
          }
          if (faults.refuseSwaps > 0) {
            faults.refuseSwaps--;
            return sendJson(400, { code: 1000, detail: 'swap refused' });
          }
          const hash = JSON.stringify([
            sreq.in_tree_id,
            sreq.out_tree_id,
            sreq.nullifiers,
            sreq.out_commitments,
            sreq.in_lock_hashes,
            sreq.fee,
            sreq.bind_digest,
          ]);
          const earlier = swapReplies.get(sreq.request_id);
          if (earlier) {
            if (faults.dropSwapReplies > 0) {
              faults.dropSwapReplies--;
              return req.socket.destroy();
            }
            return earlier.hash === hash
              ? sendJson(200, earlier.reply)
              : sendJson(409, { code: 4001, detail: 'request_id reused' });
          }
          // Real Winterfell FRI STARK verification!
          const valid = await verifyStarkProof(
            {
              federationId: fedInfo.federation_id,
              inTreeId: sreq.in_tree_id,
              outTreeId: sreq.out_tree_id,
              anchorRootHex: sreq.anchor_root,
              nullifiersHex: sreq.nullifiers,
              outCommitmentsHex: sreq.out_commitments,
              inLockHashesHex: sreq.in_lock_hashes,
              meltAmountGrains: 0n,
              feeGrains: BigInt(sreq.fee),
              bindDigestHex: sreq.bind_digest,
            },
            sreq.stark_proof_b64,
          );
          if (!valid) {
            return sendJson(400, { code: 1001, detail: 'STARK verification failed' });
          }
          for (const nf of sreq.nullifiers) {
            if (spentNullifiers.has(nf)) {
              return sendJson(409, { code: 4002, detail: 'nullifier already spent' });
            }
            spentNullifiers.add(nf);
          }
          const leafIndices: number[] = [];
          for (let i = 0; i < sreq.out_commitments.length; i++) {
            const leafIdx = commitments.length;
            commitments.push(sreq.out_commitments[i]!);
            leafIndices.push(leafIdx);
          }
          // Store recovery hints aligned to wallet outputs (hints attached to outputs with hints).
          for (let i = 0; i < sreq.recovery_hints.length; i++) {
            const h: RecoveryHintEnvelope = sreq.recovery_hints[i]!;
            // In send (output[0]=recipient no hint, output[1]=change with hint) or receive (output[0] with hint)
            const leafIdx =
              sreq.recovery_hints.length === sreq.out_commitments.length
                ? leafIndices[i]!
                : leafIndices[leafIndices.length - sreq.recovery_hints.length + i]!;
            hintsStore.push({
              tag: h.tag,
              tree_id: sreq.out_tree_id,
              leaf_index: leafIdx,
              ciphertext: h.ciphertext,
            });
          }
          epochId++;
          const snap = await computeTreeSnapshot();
          const sigs = await signEpoch(snap.anchorRoot, snap.leafCount);
          const reply = {
            request_id: sreq.request_id,
            out_tree_id: sreq.out_tree_id,
            leaf_indices: leafIndices,
            new_root: snap.anchorRoot,
            epoch_id: epochId,
            epoch_timestamp: epochTimestamp,
            guardian_sigs: sigs,
          };
          swapReplies.set(sreq.request_id, { hash, reply });
          if (faults.dropSwapReplies > 0) {
            faults.dropSwapReplies--;
            return req.socket.destroy();
          }
          return sendJson(200, reply);
        }

        if (req.method === 'POST' && url === '/v1/melt/quote/xsl') {
          const parsed = JSON.parse(body) as { address: string; amount_grains: number; speed: 'batched' | 'immediate' };
          const qid = `meltq_${nextQuoteSeq++}`;
          const quote: MeltQuote = {
            quote_id: qid,
            address: parsed.address,
            amount_grains: parsed.amount_grains,
            fee_reserve_grains: 500,
            speed: parsed.speed,
            state: 'UNPAID',
            expiry_unix: epochTimestamp + 3600,
            confirmations: 0,
            required_confirmations: 6,
            change_leaf_indices: [],
            guardian_sigs: [],
          };
          meltQuotes.set(qid, quote);
          return sendJson(200, quote);
        }

        if (req.method === 'POST' && url === '/v1/melt/xsl') {
          const mreq = JSON.parse(body) as MeltRequest;
          const q = meltQuotes.get(mreq.quote_id);
          if (!q) return sendJson(404, { code: 3001, detail: 'melt quote not found' });
          const meltAmount = BigInt(q.amount_grains + q.fee_reserve_grains);
          const valid = await verifyStarkProof(
            {
              federationId: fedInfo.federation_id,
              inTreeId: mreq.in_tree_id,
              outTreeId: mreq.out_tree_id,
              anchorRootHex: mreq.anchor_root,
              nullifiersHex: mreq.nullifiers,
              outCommitmentsHex: mreq.out_commitments,
              inLockHashesHex: mreq.in_lock_hashes,
              meltAmountGrains: meltAmount,
              feeGrains: BigInt(mreq.fee),
              bindDigestHex: mreq.bind_digest,
            },
            mreq.stark_proof_b64,
          );
          if (!valid) {
            return sendJson(400, { code: 1001, detail: 'Melt STARK verification failed' });
          }

          for (const nf of mreq.nullifiers) spentNullifiers.add(nf);
          const changeLeafIndices: number[] = [];
          for (let i = 0; i < mreq.out_commitments.length; i++) {
            const idx = commitments.length;
            commitments.push(mreq.out_commitments[i]!);
            changeLeafIndices.push(idx);
            if (mreq.recovery_hints[i]) {
              hintsStore.push({
                tag: mreq.recovery_hints[i]!.tag,
                tree_id: mreq.out_tree_id,
                leaf_index: idx,
                ciphertext: mreq.recovery_hints[i]!.ciphertext,
              });
            }
          }
          q.state = 'CONFIRMED';
          q.confirmations = 6;
          q.l1_txid = 'cc'.repeat(32);
          q.change_leaf_indices = changeLeafIndices;
          epochId++;
          const snap = await computeTreeSnapshot();
          const sigs = await signEpoch(snap.anchorRoot, snap.leafCount);
          return sendJson(200, {
            request_id: mreq.request_id,
            quote_id: mreq.quote_id,
            state: 'CONFIRMED',
            l1_txid: q.l1_txid,
            confirmations: 6,
            required_confirmations: 6,
            change_leaf_indices: changeLeafIndices,
            epoch_id: epochId,
            epoch_timestamp: epochTimestamp,
            guardian_sigs: sigs,
          });
        }

        if (req.method === 'GET' && url.startsWith('/v1/melt/quote/xsl/')) {
          const qid = decodeURIComponent(url.split('/').pop()!);
          const q = meltQuotes.get(qid);
          return q ? sendJson(200, q) : sendJson(404, { code: 3001, detail: 'not found' });
        }

        if (req.method === 'POST' && url === '/v1/checkstate') {
          const { tree_id, nullifiers } = JSON.parse(body) as {
            tree_id: number;
            nullifiers: string[];
          };
          const guardian = Number(/^\/g(\d)\//.exec(req.url ?? '')?.[1] ?? -1);
          const lying = faults.lyingGuardians.includes(guardian);
          return sendJson(200, {
            tree_id,
            states: nullifiers.map((nf) =>
              lying || spentNullifiers.has(nf)
                ? 'SPENT'
                : pendingNullifiers.has(nf)
                  ? 'PENDING'
                  : 'UNSPENT',
            ),
          });
        }

        if (req.method === 'POST' && url === '/v1/restore') {
          const { hint_tags } = JSON.parse(body) as { hint_tags: string[] };
          const set = new Set(hint_tags.map((t) => t.toLowerCase()));
          return sendJson(200, {
            hints: hintsStore.filter((h) => set.has(h.tag.toLowerCase())),
          });
        }

        sendJson(404, { code: 3001, detail: `unknown endpoint ${req.method} ${url}` });
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 5000, detail: String(err) }));
      }
    });
  });

  let port = 0;
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      port = (server.address() as { port: number }).port;
      resolve();
    });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  for (const g of guardians) {
    if (options.unreachableGuardians === undefined) {
      g.url = baseUrl;
    } else {
      const down = g.guardian_id >= guardians.length - options.unreachableGuardians;
      // Port 1 is never listening on loopback.
      g.url = down ? `http://127.0.0.1:1/g${g.guardian_id}` : `${baseUrl}/g${g.guardian_id}`;
    }
  }

  const baseInfo: FederationInfo = {
    federation_id: '0'.repeat(64),
    network: 'testnet',
    suite_id: 1,
    status: 'ACTIVE',
    custody: {
      mode: 'federated_xsl2_tiered',
      threshold: 3,
      guardians_total: 4,
      guardians,
      cold_vault_addrs: [depositAddress],
      hot_pool_addrs: [depositAddress],
      hot_pool_cap_grains: 50_000_000_000,
      hot_hourly_rate_limit_grains: 5_000_000_000,
      hot_daily_rate_limit_grains: 25_000_000_000,
      hot_refill_threshold_grains: 10_000_000_000,
    },
    trees: { active_tree_id: 0, retired_trees: [] },
    fees: { swap_fee_grains: 1, min_melt_fee_reserve_grains: 500 },
    limits: {
      min_mint_grains: 5_000,
      max_mint_grains: 100_000_000_000,
      min_melt_grains: 5_000,
      max_melt_grains: 50_000_000_000,
      max_stark_proof_bytes: 65_536,
    },
    l1_policy: {
      standard_confirmations: 6,
      fast_confirmations: 2,
      fast_mint_max_grains: 100_000_000,
      melt_batch_interval_secs: 120,
      melt_timeout_secs: 86_400,
      late_deposit_monitor_secs: 2_592_000,
    },
    epoch_id: 1,
    epoch_timestamp: epochTimestamp,
  };
  fedInfo = { ...baseInfo, federation_id: await computeFederationId(baseInfo) };

  return { server, baseUrl, fedInfo, requests, faults, swapReplies };
}
