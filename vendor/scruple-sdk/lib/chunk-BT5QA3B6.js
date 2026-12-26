import { readResponseTextWithLimit, parseNetworkIdStrict, parseOutPointLike } from './chunk-6MGQ2RMP.js';
import { getNetworkConfig, MIN_RELAY_FEE_PER_BYTE, DUST_FLOOR_GRAINS } from './chunk-IOPISVP7.js';
import { NetworkError, ElectrumError } from './chunk-XNGC5ALW.js';

// src/providers/electrum.ts
var DEFAULT_MAX_ELECTRUM_RESPONSE_BYTES = 4194304;
var DEFAULT_MAX_ELECTRUM_WS_MESSAGE_BYTES = 2097152;
var DEFAULT_MAX_ELECTRUM_FEE_RATE = 10000n;
function parseDsProofItem(item) {
  return {
    outpoint: parseOutPointLike(item.outpoint, "electrum dsproof"),
    originalTxid: String(item.original_txid).toLowerCase(),
    conflictingTxid: item.conflicting_txid ? String(item.conflicting_txid).toLowerCase() : void 0,
    rawHex: item.raw_hex
  };
}
var ScrupleElectrumClient = class {
  kind = "electrum";
  httpUrl;
  wsUrl;
  transportMode;
  expectedNetwork;
  timeoutMs;
  maxBatchSize;
  maxResponseBytes;
  maxWsMessageBytes;
  maxFeeRatePerByte;
  pingIntervalMs;
  fetchImpl;
  wsCtorOverride;
  extraHeaders;
  nextId = 1;
  ws = null;
  wsConnectPromise = null;
  pingTimer = null;
  pending = /* @__PURE__ */ new Map();
  addressListeners = /* @__PURE__ */ new Map();
  headerListeners = /* @__PURE__ */ new Set();
  dsproofListeners = /* @__PURE__ */ new Set();
  constructor(options) {
    const trimmed = options.url.replace(/\/+$/, "");
    const isWs = trimmed.startsWith("ws://") || trimmed.startsWith("wss://");
    this.transportMode = options.transport === "http" ? "http" : options.transport === "ws" ? "ws" : isWs ? "ws" : "http";
    if (isWs) {
      this.wsUrl = trimmed.endsWith("/ws") ? trimmed : `${trimmed}/ws`;
      this.httpUrl = trimmed.replace(/^ws/, "http").replace(/\/ws$/, "");
    } else {
      this.httpUrl = trimmed;
      this.wsUrl = `${trimmed.replace(/^http/, "ws")}/ws`;
    }
    this.expectedNetwork = options.expectedNetwork;
    this.timeoutMs = options.timeoutMs ?? 15e3;
    this.maxBatchSize = options.maxBatchSize ?? 100;
    this.maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_ELECTRUM_RESPONSE_BYTES;
    this.maxWsMessageBytes = options.maxWsMessageBytes ?? DEFAULT_MAX_ELECTRUM_WS_MESSAGE_BYTES;
    this.maxFeeRatePerByte = options.maxFeeRatePerByte ?? DEFAULT_MAX_ELECTRUM_FEE_RATE;
    this.pingIntervalMs = options.pingIntervalMs ?? 3e4;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.wsCtorOverride = options.WebSocket;
    this.extraHeaders = options.headers ?? {};
  }
  async resolveWebSocketCtor() {
    if (this.wsCtorOverride) return this.wsCtorOverride;
    if (typeof globalThis.WebSocket !== "undefined") {
      return globalThis.WebSocket;
    }
    try {
      const mod = await import('ws');
      const ctor = mod.default ?? mod.WebSocket;
      if (ctor) return ctor;
    } catch {
    }
    throw new NetworkError(
      "WebSocket is not available in this runtime; pass a WebSocket constructor in ElectrumClientOptions or use HTTP transport."
    );
  }
  async ensureWs() {
    if (this.ws && this.ws.readyState === 1) return this.ws;
    if (this.wsConnectPromise) return this.wsConnectPromise;
    this.wsConnectPromise = (async () => {
      const WsCtor = await this.resolveWebSocketCtor();
      return await new Promise((resolve, reject) => {
        const socket = new WsCtor(this.wsUrl);
        const timer = setTimeout(() => {
          try {
            socket.close();
          } catch {
          }
          reject(new NetworkError(`Electrum WebSocket connection timed out: ${this.wsUrl}`));
        }, this.timeoutMs);
        socket.addEventListener("open", () => {
          clearTimeout(timer);
          this.ws = socket;
          this.startPingTimer();
          resolve(socket);
        });
        socket.addEventListener("error", () => {
          clearTimeout(timer);
          reject(new NetworkError(`Electrum WebSocket error connecting to ${this.wsUrl}`));
        });
        socket.addEventListener("message", (ev) => {
          const text = typeof ev.data === "string" ? ev.data : String(ev.data ?? "");
          if (new TextEncoder().encode(text).byteLength > this.maxWsMessageBytes) {
            try {
              socket.close(1009, "message too large");
            } catch {
            }
            return;
          }
          this.handleWsMessage(text);
        });
        socket.addEventListener("close", () => {
          this.ws = null;
          this.stopPingTimer();
          for (const [id, entry] of this.pending.entries()) {
            clearTimeout(entry.timer);
            entry.reject(new NetworkError("Electrum WebSocket closed while request was in flight"));
            this.pending.delete(id);
          }
        });
      });
    })().finally(() => {
      this.wsConnectPromise = null;
    });
    return this.wsConnectPromise;
  }
  startPingTimer() {
    this.stopPingTimer();
    if (this.pingIntervalMs <= 0) return;
    this.pingTimer = setInterval(() => {
      this.call("server.ping", []).catch(() => void 0);
    }, this.pingIntervalMs);
    if (typeof this.pingTimer.unref === "function") {
      this.pingTimer.unref();
    }
  }
  stopPingTimer() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
  handleWsMessage(raw) {
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    for (const msg of items) {
      if (msg.id !== void 0 && msg.id !== null) {
        const entry = this.pending.get(Number(msg.id));
        if (!entry) continue;
        clearTimeout(entry.timer);
        this.pending.delete(Number(msg.id));
        if (msg.error) {
          entry.reject(new ElectrumError(entry.method, msg.error.message, msg.error.code));
        } else {
          entry.resolve(msg.result);
        }
      } else if (msg.method && Array.isArray(msg.params)) {
        this.handleNotification(msg.method, msg.params);
      }
    }
  }
  handleNotification(method, params) {
    if (method === "blockchain.address.subscribe") {
      const addrHash = String(params[0] ?? "").toLowerCase();
      const statusHash = params[1] === null || params[1] === void 0 ? null : String(params[1]);
      const listeners = this.addressListeners.get(addrHash);
      if (listeners) {
        for (const fn of [...listeners]) {
          try {
            fn(statusHash);
          } catch {
          }
        }
      }
    } else if (method === "blockchain.headers.subscribe") {
      const header = params[0];
      if (header) {
        for (const fn of [...this.headerListeners]) {
          try {
            fn(header);
          } catch {
          }
        }
      }
    } else if (method === "blockchain.dsproof.subscribe") {
      const rawProof = params[0];
      if (rawProof) {
        try {
          const parsed = parseDsProofItem(rawProof);
          for (const fn of [...this.dsproofListeners]) {
            try {
              fn(parsed);
            } catch {
            }
          }
        } catch {
        }
      }
    }
  }
  /** Execute a single JSON-RPC 2.0 call. */
  async call(method, params = []) {
    if (this.transportMode === "ws" || this.ws && this.ws.readyState === 1) {
      return this.callWs(method, params);
    }
    return this.callHttp(method, params);
  }
  /** Execute a batched JSON-RPC 2.0 call (auto-chunked to `maxBatchSize`). */
  async batch(calls) {
    if (calls.length === 0) return [];
    const results = [];
    for (let i = 0; i < calls.length; i += this.maxBatchSize) {
      const chunk = calls.slice(i, i + this.maxBatchSize);
      if (this.transportMode === "ws" || this.ws && this.ws.readyState === 1) {
        const res = await Promise.all(chunk.map((c) => this.callWs(c.method, c.params ?? [])));
        results.push(...res);
      } else {
        const res = await this.batchHttp(chunk);
        results.push(...res);
      }
    }
    return results;
  }
  async callWs(method, params) {
    const socket = await this.ensureWs();
    const id = this.nextId++;
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new ElectrumError(method, `Request timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
      this.pending.set(id, {
        resolve,
        reject,
        method,
        timer
      });
      try {
        socket.send(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new NetworkError(`Failed to send WebSocket message for ${method}`, { cause: err }));
      }
    });
  }
  async callHttp(method, params) {
    const id = this.nextId++;
    const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    const text = await this.postHttpText(body, method);
    const parsed = JSON.parse(text);
    if (parsed.error) {
      throw new ElectrumError(method, parsed.error.message, parsed.error.code);
    }
    return parsed.result;
  }
  async batchHttp(calls) {
    const payload = calls.map((c) => ({
      jsonrpc: "2.0",
      id: this.nextId++,
      method: c.method,
      params: c.params ?? []
    }));
    const text = await this.postHttpText(JSON.stringify(payload), "batch");
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) {
      throw new ElectrumError("batch", "Expected JSON array response for JSON-RPC 2.0 batch");
    }
    const byId = /* @__PURE__ */ new Map();
    for (const item of parsed) {
      if (item.id !== void 0 && item.id !== null) {
        byId.set(Number(item.id), item);
      }
    }
    return payload.map((req) => {
      const res = byId.get(req.id);
      if (!res) {
        throw new ElectrumError(req.method, `Missing response for batch id ${req.id}`);
      }
      if (res.error) {
        throw new ElectrumError(req.method, res.error.message, res.error.code);
      }
      return res.result;
    });
  }
  async postHttpText(body, label) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const resp = await this.fetchImpl(`${this.httpUrl}/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...this.extraHeaders
        },
        body,
        signal: controller.signal
      });
      const text = await readResponseTextWithLimit(
        resp,
        this.maxResponseBytes,
        `Electrum HTTP "${label}"`
      );
      if (!resp.ok) {
        throw new NetworkError(`Electrum HTTP ${resp.status}: ${text}`, {
          status: resp.status
        });
      }
      return text;
    } catch (err) {
      if (err instanceof NetworkError || err instanceof ElectrumError) throw err;
      throw new NetworkError(
        `Electrum HTTP request failed: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err }
      );
    } finally {
      clearTimeout(timer);
    }
  }
  // ---- Typed Electrum Protocol Methods ----
  async serverVersion(clientName = "@scruple/sdk/0.1.0", protocolVersion = "1.0") {
    return this.call("server.version", [clientName, protocolVersion]);
  }
  async serverPing() {
    return this.call("server.ping", []);
  }
  async serverFeatures() {
    return this.call("server.features", []);
  }
  async getBlockHeader(height) {
    return this.call("blockchain.block.header", [height]);
  }
  async getBlockHeaders(startHeight, count) {
    return this.call("blockchain.block.headers", [startHeight, count]);
  }
  async getAddressBalance(addressOrHash) {
    const raw = await this.call("blockchain.address.get_balance", [addressOrHash]);
    return {
      confirmed: BigInt(raw.confirmed),
      confirmedMature: BigInt(raw.confirmed_mature),
      confirmedImmature: BigInt(raw.confirmed_immature),
      unconfirmed: BigInt(raw.unconfirmed)
    };
  }
  async getTransactionMerkle(txHash) {
    return this.call("blockchain.transaction.get_merkle", [txHash]);
  }
  async getFeeHistogram() {
    return this.call("mempool.get_fee_histogram", []);
  }
  // ---- ChainProvider Implementation ----
  async getChainInfo() {
    const features = await this.serverFeatures();
    const network = parseNetworkIdStrict(features.network, "scruple-electrum server.features");
    if (this.expectedNetwork && network !== this.expectedNetwork) {
      throw new NetworkError(
        `Electrum server network "${network}" does not match expected "${this.expectedNetwork}"`
      );
    }
    const netCfg = getNetworkConfig(network);
    let height = 0;
    let bestBlockHash;
    let mempoolCount;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(this.timeoutMs, 5e3));
    try {
      const resp = await this.fetchImpl(`${this.httpUrl}/health`, {
        signal: controller.signal
      });
      if (resp.ok) {
        const text = await readResponseTextWithLimit(resp, 65536, "Electrum /health");
        const health = JSON.parse(text);
        if (typeof health.height === "number" && Number.isFinite(health.height)) {
          height = health.height;
        }
        if (typeof health.tip_hash === "string") bestBlockHash = health.tip_hash;
        else if (typeof health.best_block_hash === "string") bestBlockHash = health.best_block_hash;
        if (typeof health.mempool_txs === "number") mempoolCount = health.mempool_txs;
      }
    } catch {
    } finally {
      clearTimeout(timer);
    }
    return {
      network,
      height,
      bestBlockHash,
      mempoolCount,
      coinbaseMaturity: features.coinbase_maturity ?? netCfg.coinbaseMaturity,
      dustFloor: BigInt(features.dust_floor ?? Number(DUST_FLOOR_GRAINS)),
      minRelayFeePerByte: BigInt(
        features.min_relay_fee_per_byte ?? Number(MIN_RELAY_FEE_PER_BYTE)
      )
    };
  }
  async getUtxos(addrHashes) {
    if (addrHashes.length === 0) return [];
    const results = await this.batch(addrHashes.map((h) => ({ method: "blockchain.address.listunspent", params: [h] })));
    const utxos = [];
    for (let i = 0; i < results.length; i++) {
      const addrHashHex = addrHashes[i].toLowerCase();
      for (const item of results[i] ?? []) {
        if (typeof item.tx_hash !== "string" || !/^[0-9a-fA-F]{64}$/.test(item.tx_hash) || typeof item.height !== "number" || item.height < 0 || typeof item.value !== "number" || item.value <= 0 || item.addr_version !== 1 && item.addr_version !== 2) {
          throw new ElectrumError(
            "blockchain.address.listunspent",
            `Malformed UTXO row returned for ${addrHashHex}`
          );
        }
        utxos.push({
          outpoint: {
            height: BigInt(item.height),
            txIndex: item.tx_index,
            outIndex: item.out_index
          },
          txid: item.tx_hash.toLowerCase(),
          addrVersion: item.addr_version,
          addrHashHex,
          amount: BigInt(item.value),
          isCoinbase: Boolean(item.is_coinbase),
          mature: Boolean(item.mature),
          spentInMempool: Boolean(item.spent_in_mempool)
        });
      }
    }
    return utxos;
  }
  async getSeenAddresses(addrHashes) {
    if (addrHashes.length === 0) return [];
    const histories = await this.batch(
      addrHashes.map((h) => ({ method: "blockchain.address.get_history", params: [h, 0, 1] }))
    );
    const seen = [];
    for (let i = 0; i < histories.length; i++) {
      const h = histories[i];
      if (h && (h.total > 0 || h.items && h.items.length > 0)) {
        seen.push(addrHashes[i].toLowerCase());
      }
    }
    return seen;
  }
  /**
   * Fetch paginated transaction history across multiple addresses with consistent global
   * deduplication, newest-first sorting, and global `offset`/`limit` slicing (L4).
   */
  async getAddressHistory(addrHashes, options) {
    if (addrHashes.length === 0) return [];
    const limit = Math.max(0, options?.limit ?? 100);
    const offset = Math.max(0, options?.offset ?? 0);
    const perAddressLimit = Math.min(1e3, offset + limit);
    const batches = await this.batch(
      addrHashes.map((h) => ({
        method: "blockchain.address.get_history",
        params: [h, 0, perAddressLimit]
      }))
    );
    const merged = /* @__PURE__ */ new Map();
    for (const res of batches) {
      for (const item of res?.items ?? []) {
        const txid = item.tx_hash.toLowerCase();
        const confirmed = item.height >= 0;
        const existing = merged.get(txid);
        if (existing) {
          existing.netDelta += BigInt(item.net_delta);
        } else {
          merged.set(txid, {
            txid,
            height: confirmed ? item.height : null,
            timestamp: item.timestamp ?? null,
            netDelta: BigInt(item.net_delta),
            fee: item.fee !== void 0 && item.fee !== null ? BigInt(item.fee) : null,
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
      const res = await this.call("blockchain.transaction.get", [
        txid,
        false
      ]);
      if (typeof res === "string") return res;
      if (res && typeof res === "object" && typeof res.hex === "string") return res.hex;
      return null;
    } catch (err) {
      if (err instanceof ElectrumError && err.rpcCode === -32004) return null;
      throw err;
    }
  }
  async broadcastTransaction(txHex, options) {
    const params = options?.fastFluff ? [txHex, true] : [txHex];
    return this.call("blockchain.transaction.broadcast", params);
  }
  async bumpTransaction(bumpHex) {
    return this.call("blockchain.transaction.bump", [bumpHex]);
  }
  async estimateFeeRate(targetBlocks = 1) {
    const rate = await this.call("blockchain.estimatefee", [targetBlocks]);
    if (!Number.isFinite(rate) || rate < 0) {
      throw new ElectrumError("blockchain.estimatefee", `Invalid fee rate: ${String(rate)}`);
    }
    const rounded = BigInt(Math.ceil(rate));
    const clamped = rounded < MIN_RELAY_FEE_PER_BYTE ? MIN_RELAY_FEE_PER_BYTE : rounded;
    if (clamped > this.maxFeeRatePerByte) {
      throw new ElectrumError(
        "blockchain.estimatefee",
        `Estimated fee rate (${clamped} grains/B) exceeds safety cap (${this.maxFeeRatePerByte} grains/B)`
      );
    }
    return clamped;
  }
  async getDoubleSpendProofs() {
    const raw = await this.call("blockchain.dsproof.list", []);
    return (raw ?? []).map(parseDsProofItem);
  }
  /** Subscribe to live 0-conf double-spend fraud proofs over WebSocket (L4). */
  async subscribeDoubleSpendProofs(onProof) {
    const isFirst = this.dsproofListeners.size === 0;
    this.dsproofListeners.add(onProof);
    if (isFirst) {
      const existing = await this.callWs("blockchain.dsproof.subscribe", []);
      if (Array.isArray(existing)) {
        for (const item of existing) {
          onProof(parseDsProofItem(item));
        }
      }
    }
    return async () => {
      this.dsproofListeners.delete(onProof);
    };
  }
  async subscribeAddress(addrHashHex, onChange) {
    const key = addrHashHex.toLowerCase();
    let set = this.addressListeners.get(key);
    const isFirst = !set || set.size === 0;
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.addressListeners.set(key, set);
    }
    set.add(onChange);
    if (isFirst) {
      const initial = await this.callWs("blockchain.address.subscribe", [key]);
      onChange(initial);
    }
    return async () => {
      const listeners = this.addressListeners.get(key);
      if (!listeners) return;
      listeners.delete(onChange);
      if (listeners.size === 0) {
        this.addressListeners.delete(key);
        if (this.ws && this.ws.readyState === 1) {
          await this.callWs("blockchain.address.unsubscribe", [key]).catch(() => void 0);
        }
      }
    };
  }
  async subscribeHeaders(onHeader) {
    const isFirst = this.headerListeners.size === 0;
    this.headerListeners.add(onHeader);
    if (isFirst) {
      const tip = await this.callWs("blockchain.headers.subscribe", []);
      onHeader(tip);
    }
    return async () => {
      this.headerListeners.delete(onHeader);
    };
  }
  async close() {
    this.stopPingTimer();
    if (this.ws) {
      try {
        this.ws.close(1e3, "client closed");
      } catch {
      }
      this.ws = null;
    }
    this.addressListeners.clear();
    this.headerListeners.clear();
    this.dsproofListeners.clear();
  }
};

export { DEFAULT_MAX_ELECTRUM_FEE_RATE, DEFAULT_MAX_ELECTRUM_RESPONSE_BYTES, DEFAULT_MAX_ELECTRUM_WS_MESSAGE_BYTES, ScrupleElectrumClient };
