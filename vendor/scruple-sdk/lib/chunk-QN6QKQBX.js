import { readResponseTextWithLimit, parseNetworkIdStrict, parseOutPointLike } from './chunk-6MGQ2RMP.js';
import { getNetworkConfig, MIN_RELAY_FEE_PER_BYTE, DUST_FLOOR_GRAINS, bytesToHex } from './chunk-IOPISVP7.js';
import { RpcError, NetworkError } from './chunk-XNGC5ALW.js';

// src/providers/rpc.ts
var MAX_RPC_BODY_BYTES = 2065536;
var MAX_RPC_ADDR_BATCH = 1e3;
var DEFAULT_MAX_FEE_RATE_PER_BYTE = 10000n;
function normalizeHash32(value) {
  if (typeof value === "string") {
    const clean = value.trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(clean)) {
      throw new RpcError("parse", `Invalid 32-byte hex hash: "${value}"`);
    }
    return clean;
  }
  if (Array.isArray(value) && value.length === 32) {
    return bytesToHex(Uint8Array.from(value));
  }
  throw new RpcError("parse", `Invalid 32-byte hash representation: ${typeof value}`);
}
function encodeBase64Utf8(str) {
  if (typeof btoa === "function") {
    return btoa(str);
  }
  return Buffer.from(str, "utf8").toString("base64");
}
var ScrupleRpcClient = class {
  kind = "rpc";
  url;
  cookieToken;
  expectedNetwork;
  timeoutMs;
  maxResponseBytes;
  maxFeeRatePerByte;
  fetchImpl;
  constructor(options) {
    this.url = options.url.replace(/\/+$/, "");
    this.cookieToken = options.cookieToken;
    this.expectedNetwork = options.expectedNetwork;
    this.timeoutMs = options.timeoutMs ?? 2e4;
    this.maxResponseBytes = options.maxResponseBytes ?? MAX_RPC_BODY_BYTES;
    this.maxFeeRatePerByte = options.maxFeeRatePerByte ?? DEFAULT_MAX_FEE_RATE_PER_BYTE;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  }
  /** Execute any of `scrupled`'s JSON-RPC methods with fixed Content-Length and cookie auth. */
  async call(method, params = {}) {
    const bodyText = JSON.stringify({ method, params });
    const bodyBytes = new TextEncoder().encode(bodyText);
    if (bodyBytes.byteLength > MAX_RPC_BODY_BYTES) {
      throw new RpcError(
        method,
        `Request body (${bodyBytes.byteLength} B) exceeds MAX_RPC_BODY_BYTES (${MAX_RPC_BODY_BYTES} B)`
      );
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers = {
        "Content-Type": "application/json",
        "Content-Length": String(bodyBytes.byteLength),
        "X-Scruple-Cookie": this.cookieToken,
        Authorization: `Basic ${encodeBase64Utf8(`__cookie__:${this.cookieToken}`)}`
      };
      const resp = await this.fetchImpl(`${this.url}/`, {
        method: "POST",
        headers,
        body: bodyBytes,
        signal: controller.signal
      });
      const text = await readResponseTextWithLimit(
        resp,
        this.maxResponseBytes,
        `scrupled RPC "${method}"`
      );
      if (!resp.ok) {
        throw new NetworkError(`scrupled RPC HTTP ${resp.status}: ${text}`, {
          status: resp.status
        });
      }
      const envelope = JSON.parse(text);
      if (!envelope || typeof envelope.ok !== "boolean") {
        throw new RpcError(method, "Malformed RPC response envelope");
      }
      if (!envelope.ok) {
        throw new RpcError(method, envelope.error ?? "unknown node error");
      }
      return envelope.result;
    } catch (err) {
      if (err instanceof RpcError || err instanceof NetworkError) throw err;
      throw new NetworkError(
        `scrupled RPC "${method}" failed: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    } finally {
      clearTimeout(timer);
    }
  }
  // ---- Direct scrupled RPC methods ----
  async getInfo() {
    return this.call("info", {});
  }
  async waitTip(knownHeight, timeoutSecs = 15) {
    return this.call("wait_tip", {
      known_height: knownHeight,
      timeout_secs: timeoutSecs
    });
  }
  async getMempool() {
    return this.call("mempool", {});
  }
  async getBlock(hashOrHeight) {
    return this.call(
      "get_block",
      typeof hashOrHeight === "number" ? { height: hashOrHeight } : { hash: hashOrHeight }
    );
  }
  async getHeaders(startHeight, count = 2e3) {
    return this.call("get_headers", { start_height: startHeight, count });
  }
  async getPeers() {
    return this.call("peers", {});
  }
  async addPeer(addr) {
    return this.call("add_peer", { addr });
  }
  async getBanList() {
    return this.call("ban_list", {});
  }
  async mine(address, blocks = 1) {
    return this.call("mine", { address, blocks });
  }
  // ---- ChainProvider Implementation ----
  async getChainInfo() {
    const info = await this.getInfo();
    const network = parseNetworkIdStrict(info.network, "scrupled RPC info");
    if (this.expectedNetwork && network !== this.expectedNetwork) {
      throw new NetworkError(
        `scrupled node network "${network}" does not match expected "${this.expectedNetwork}"`
      );
    }
    const netCfg = getNetworkConfig(network);
    const height = Number(info.height);
    if (!Number.isFinite(height) || height < 0) {
      throw new RpcError("info", `Invalid chain height: ${String(info.height)}`);
    }
    const mempoolCount = typeof info.mempool_len === "number" ? info.mempool_len : typeof info.mempool_count === "number" ? info.mempool_count : void 0;
    const bestBlockHash = typeof info.tip_hash === "string" ? info.tip_hash : typeof info.best_block_hash === "string" ? info.best_block_hash : void 0;
    return {
      network,
      height,
      bestBlockHash,
      mempoolCount,
      coinbaseMaturity: typeof info.coinbase_maturity === "number" && info.coinbase_maturity > 0 ? info.coinbase_maturity : netCfg.coinbaseMaturity,
      dustFloor: typeof info.dust_floor === "number" || typeof info.dust_floor === "string" ? BigInt(info.dust_floor) : DUST_FLOOR_GRAINS,
      minRelayFeePerByte: typeof info.min_relay_fee_per_byte === "number" || typeof info.min_relay_fee_per_byte === "string" ? BigInt(info.min_relay_fee_per_byte) : MIN_RELAY_FEE_PER_BYTE
    };
  }
  async getUtxos(addrHashes) {
    if (addrHashes.length === 0) return [];
    const all = [];
    for (let i = 0; i < addrHashes.length; i += MAX_RPC_ADDR_BATCH) {
      const chunk = addrHashes.slice(i, i + MAX_RPC_ADDR_BATCH).map((h) => h.toLowerCase());
      const chunkSet = new Set(chunk);
      const rows = await this.call("utxos", { addr_hashes: chunk });
      for (const row of rows ?? []) {
        const addrHashHex = normalizeHash32(row.utxo.output.addr_hash);
        if (!chunkSet.has(addrHashHex)) {
          throw new RpcError(
            "utxos",
            `Node returned UTXO for unrequested addr_hash ${addrHashHex}`
          );
        }
        all.push({
          outpoint: parseOutPointLike(row.outpoint, "scrupled utxos"),
          txid: normalizeHash32(row.utxo.txid),
          addrVersion: row.utxo.output.addr_version,
          addrHashHex,
          amount: BigInt(row.utxo.output.amount),
          isCoinbase: row.utxo.is_coinbase,
          mature: row.mature
        });
      }
    }
    return all;
  }
  async getSeenAddresses(addrHashes) {
    if (addrHashes.length === 0) return [];
    const seen = /* @__PURE__ */ new Set();
    for (let i = 0; i < addrHashes.length; i += MAX_RPC_ADDR_BATCH) {
      const chunk = addrHashes.slice(i, i + MAX_RPC_ADDR_BATCH).map((h) => h.toLowerCase());
      const res = await this.call("seen_addresses", {
        addr_hashes: chunk
      });
      for (const entry of res ?? []) {
        seen.add(normalizeHash32(entry));
      }
    }
    return [...seen];
  }
  /**
   * Fetch address history across arbitrarily many addresses (auto-batched in 1,000-address chunks,
   * deduplicated by `txid`, sorted newest-first, and globally sliced by `offset`/`limit`) (M9).
   */
  async getAddressHistory(addrHashes, options) {
    if (addrHashes.length === 0) return [];
    const limit = Math.max(0, options?.limit ?? 100);
    const offset = Math.max(0, options?.offset ?? 0);
    const perChunkLimit = offset + limit;
    const merged = /* @__PURE__ */ new Map();
    for (let i = 0; i < addrHashes.length; i += MAX_RPC_ADDR_BATCH) {
      const chunk = addrHashes.slice(i, i + MAX_RPC_ADDR_BATCH).map((h) => h.toLowerCase());
      const entries = await this.call("address_history", {
        addr_hashes: chunk,
        include_mempool: true,
        limit: perChunkLimit,
        offset: 0
      });
      for (const e of entries ?? []) {
        const txid = normalizeHash32(e.txid);
        const confirmed = e.block_height !== void 0 && e.block_height !== null;
        const existing = merged.get(txid);
        if (existing) {
          existing.netDelta += BigInt(e.amount);
        } else {
          merged.set(txid, {
            txid,
            height: confirmed ? e.block_height : null,
            timestamp: e.timestamp ?? null,
            netDelta: BigInt(e.amount),
            fee: BigInt(e.fee),
            confirmed
          });
        }
      }
    }
    const sorted = [...merged.values()].sort((a, b) => {
      if (!a.confirmed && b.confirmed) return -1;
      if (a.confirmed && !b.confirmed) return 1;
      return (b.height ?? 0) - (a.height ?? 0);
    });
    return sorted.slice(offset, offset + limit);
  }
  async getRawTransaction(txid) {
    try {
      const res = await this.call("get_tx", {
        txid
      });
      if (typeof res === "string") return res;
      if (res && typeof res === "object") {
        return res.raw_hex ?? res.hex ?? null;
      }
      return null;
    } catch (err) {
      if (err instanceof RpcError && /not found/i.test(err.message)) return null;
      throw err;
    }
  }
  async broadcastTransaction(txHex, options) {
    const res = await this.call("submit_tx", {
      tx_hex: txHex,
      fast_fluff: Boolean(options?.fastFluff)
    });
    return typeof res === "string" ? res : res.txid ?? "";
  }
  async bumpTransaction(bumpHex) {
    const res = await this.call("bump_tx", { bump_hex: bumpHex });
    return typeof res === "string" ? res : res.txid ?? "";
  }
  /**
   * Estimate fee rate in grains/byte. Inspects live mempool fee rates if available and clamps
   * to `[minRelayFeePerByte, maxFeeRatePerByte]`.
   */
  async estimateFeeRate() {
    const info = await this.getChainInfo();
    let rate = info.minRelayFeePerByte < MIN_RELAY_FEE_PER_BYTE ? MIN_RELAY_FEE_PER_BYTE : info.minRelayFeePerByte;
    try {
      const mempool = await this.getMempool();
      if (Array.isArray(mempool) && mempool.length > 0) {
        const rates = [];
        for (const item of mempool) {
          if (item && typeof item === "object") {
            const o = item;
            if (typeof o.fee_per_byte === "number" && Number.isFinite(o.fee_per_byte)) {
              rates.push(o.fee_per_byte);
            } else if (typeof o.fee === "number" && typeof o.bytes === "number" && o.bytes > 0) {
              rates.push(o.fee / o.bytes);
            }
          }
        }
        if (rates.length > 0) {
          rates.sort((a, b) => a - b);
          const median = rates[Math.floor(rates.length / 2)];
          const candidate = BigInt(Math.ceil(median));
          if (candidate > rate) rate = candidate;
        }
      }
    } catch {
    }
    if (rate > this.maxFeeRatePerByte) {
      throw new RpcError(
        "estimateFeeRate",
        `Estimated fee rate (${rate} grains/B) exceeds safety cap (${this.maxFeeRatePerByte} grains/B)`
      );
    }
    return rate;
  }
  async getDoubleSpendProofs() {
    const raw = await this.call("dsproofs", {});
    return (raw ?? []).map((d) => ({
      // M9: `scrupled` returns outpoint as `"height:tx_index:out_index"` string.
      outpoint: parseOutPointLike(d.outpoint, "scrupled dsproofs"),
      originalTxid: normalizeHash32(d.original_txid),
      conflictingTxid: d.conflicting_txid ? normalizeHash32(d.conflicting_txid) : void 0,
      rawHex: d.raw_hex
    }));
  }
};

export { DEFAULT_MAX_FEE_RATE_PER_BYTE, MAX_RPC_ADDR_BATCH, MAX_RPC_BODY_BYTES, ScrupleRpcClient };
