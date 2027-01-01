import { readResponseTextWithLimit } from './chunk-6MGQ2RMP.js';
import { TypedEventEmitter, AsyncMutex, randomHex, DUST_FLOOR_GRAINS } from './chunk-IOPISVP7.js';
import { MemoryStorageAdapter } from './chunk-ATBSK4MB.js';
import { generateMnemonic, mnemonicToSeed, deriveUserLockKeypair, verifyMerkleRootAttestation, verifyFederationInfo, verifyAndExtractSubtreePath, verifyMerklePath, deriveMintClaimKeypair, verifyMintQuoteAttestation, parseAddress, deriveEcashNoteSecret, encryptRecoveryHint, signMintClaim, verifyMintResponseAttestation, computeNotePrimitives, prepareAndProveSwap, verifySwapResponseAttestation, encodeLockDescriptor, computeContextSecret, encodeEcashToken, blake3DomainHash, decodeEcashToken, prepareAndProveMelt, computeHtlcDigest, decryptRecoveryHint } from './chunk-2R6XATUQ.js';
import { MintErrorCode, NetworkError, MintApiError, AttestationError, ScrupleError, InsufficientFundsError } from './chunk-XNGC5ALW.js';

// src/ecash/mint-client.ts
var MAX_MINT_RESPONSE_BYTES = 1048576;
var MAX_NOTE_AMOUNT_EXCLUSIVE = 1n << 62n;
function validatePositiveU62Decimal(amountGrains, label) {
  if (amountGrains <= 0n || amountGrains >= MAX_NOTE_AMOUNT_EXCLUSIVE) {
    throw new NetworkError(
      `${label} (${amountGrains}) out of valid SIP-0002 range 1..2^62-1`
    );
  }
  return amountGrains.toString(10);
}
var ScrupleMintClient = class {
  urls;
  timeoutMs;
  maxResponseBytes;
  fetchImpl;
  extraHeaders;
  constructor(options) {
    const cleaned = [
      ...new Set(options.urls.map((u) => u.trim().replace(/\/+$/, "")).filter(Boolean))
    ];
    if (cleaned.length === 0) {
      throw new NetworkError("ScrupleMintClient requires at least one gateway URL");
    }
    this.urls = cleaned;
    this.timeoutMs = options.timeoutMs ?? 2e4;
    this.maxResponseBytes = options.maxResponseBytes ?? MAX_MINT_RESPONSE_BYTES;
    this.fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.extraHeaders = options.headers ?? {};
  }
  getGatewayUrls() {
    return [...this.urls];
  }
  async requestUrl(baseUrl, method, path, rawBody) {
    let lastError;
    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const resp = await this.fetchImpl(`${baseUrl}${path}`, {
          method,
          headers: {
            Accept: "application/json",
            ...rawBody !== void 0 ? { "Content-Type": "application/json" } : {},
            ...this.extraHeaders
          },
          body: rawBody,
          signal: controller.signal
        });
        const text = await readResponseTextWithLimit(
          resp,
          this.maxResponseBytes,
          `Mint ${method} ${path}`
        );
        if (resp.ok) {
          return JSON.parse(text);
        }
        let parsedErr = null;
        try {
          parsedErr = JSON.parse(text);
        } catch {
        }
        const apiError = parsedErr && typeof parsedErr.code === "number" ? new MintApiError(resp.status, parsedErr.code, parsedErr.detail ?? text) : new NetworkError(`Mint HTTP ${resp.status} on ${method} ${path}: ${text}`, {
          status: resp.status
        });
        throw apiError;
      } catch (err) {
        if (err instanceof MintApiError && err.httpStatus < 500) {
          throw err;
        }
        const causeCode = err?.cause?.code;
        const isStaleSocket = attempt === 0 && (causeCode === "ECONNRESET" || causeCode === "UND_ERR_SOCKET" || causeCode === "EPIPE");
        if (isStaleSocket) {
          continue;
        }
        lastError = err instanceof MintApiError || err instanceof NetworkError ? err : new NetworkError(
          `Mint request ${method} ${baseUrl}${path} failed: ${err instanceof Error ? err.message : String(err)}`,
          { cause: err }
        );
        break;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError ?? new NetworkError(`Mint request failed for ${baseUrl}${path}`);
  }
  async request(method, path, body) {
    const rawBody = body === void 0 ? void 0 : typeof body === "string" ? body : JSON.stringify(body);
    let lastError;
    for (const baseUrl of this.urls) {
      try {
        return await this.requestUrl(baseUrl, method, path, rawBody);
      } catch (err) {
        if (err instanceof MintApiError && err.httpStatus < 500) {
          throw err;
        }
        lastError = err;
      }
    }
    throw lastError ?? new NetworkError(`All mint gateways failed for ${method} ${path}`);
  }
  /**
   * Query up to all distinct guardian URLs in parallel and return all successful responses.
   * Used for multi-guardian BFT cross-checks (H1, C2, M7).
   */
  async queryGuardians(method, path, body) {
    const rawBody = body === void 0 ? void 0 : typeof body === "string" ? body : JSON.stringify(body);
    const settled = await Promise.allSettled(
      this.urls.map(async (url) => ({
        url,
        data: await this.requestUrl(url, method, path, rawBody)
      }))
    );
    const results = [];
    for (const s of settled) {
      if (s.status === "fulfilled") {
        results.push(s.value);
      }
    }
    return results;
  }
  /**
   * Query independent guardian URLs in parallel and require at least `requiredAgreement`
   * responses to agree on `canonicalKey(data)` (C2, H1).
   *
   * Note: When a federation advertises `k` distinct guardian URLs (`k < requiredAgreement`, e.g.
   * single-gateway deployments or devnet), `effectiveRequired = min(requiredAgreement, urls.length)`
   * unless `strictDistinctUrls: true` is passed.
   */
  async queryQuorum(method, path, body, options) {
    const needed = options.strictDistinctUrls ? options.requiredAgreement : Math.max(1, Math.min(options.requiredAgreement, this.urls.length));
    if (this.urls.length < needed) {
      throw new AttestationError(
        `${options.label ?? path}: only ${this.urls.length} distinct guardian URL(s) available, need ${needed} for quorum`
      );
    }
    const responses = await this.queryGuardians(method, path, body);
    if (responses.length < needed) {
      throw new AttestationError(
        `${options.label ?? path}: only ${responses.length} guardian(s) responded, need ${needed} for quorum`
      );
    }
    const counts = /* @__PURE__ */ new Map();
    for (const r of responses) {
      const k = options.canonicalKey(r.data);
      const entry = counts.get(k);
      if (entry) {
        entry.count++;
        if (entry.count >= needed) return entry.sample;
      } else {
        const fresh = { count: 1, sample: r.data };
        counts.set(k, fresh);
        if (fresh.count >= needed) return fresh.sample;
      }
    }
    throw new AttestationError(
      `${options.label ?? path}: guardians disagreed (no canonical response reached quorum of ${needed} across ${responses.length} responses)`
    );
  }
  async getHealth() {
    return this.request("GET", "/health");
  }
  async getInfo() {
    return this.request("GET", "/v1/info");
  }
  async getReserves() {
    return this.request("GET", "/v1/reserves");
  }
  async getMerkleRoot(treeId) {
    return this.request("GET", `/v1/merkle/root/${treeId}`);
  }
  async getMerkleSubtree(treeId, bucketIndex) {
    return this.request(
      "GET",
      `/v1/merkle/subtree/${treeId}/${bucketIndex}`
    );
  }
  async getMerklePath(treeId, leafIndex) {
    return this.request("GET", `/v1/merkle/path/${treeId}/${leafIndex}`);
  }
  /** L3: Serialize `amount_grains` directly as an exact decimal JSON integer (lossless > 2^53). */
  async createMintQuote(amountGrains, claimPubkeyHex) {
    const amountDecimal = validatePositiveU62Decimal(amountGrains, "amount_grains");
    const rawBody = `{"amount_grains":${amountDecimal},"claim_pubkey":${JSON.stringify(claimPubkeyHex)}}`;
    return this.request("POST", "/v1/mint/quote/xsl", rawBody);
  }
  async getMintQuote(quoteId) {
    return this.request("GET", `/v1/mint/quote/xsl/${encodeURIComponent(quoteId)}`);
  }
  async submitMint(req) {
    return this.request("POST", "/v1/mint/xsl", req);
  }
  async submitSwap(req) {
    return this.request("POST", "/v1/swap", req);
  }
  /** L3: Serialize `amount_grains` directly as an exact decimal JSON integer (lossless > 2^53). */
  async createMeltQuote(address, amountGrains, speed = "batched") {
    const amountDecimal = validatePositiveU62Decimal(amountGrains, "amount_grains");
    const rawBody = `{"address":${JSON.stringify(address)},"amount_grains":${amountDecimal},"speed":${JSON.stringify(speed)}}`;
    return this.request("POST", "/v1/melt/quote/xsl", rawBody);
  }
  async getMeltQuote(quoteId) {
    return this.request("GET", `/v1/melt/quote/xsl/${encodeURIComponent(quoteId)}`);
  }
  async getMeltQuoteQuorum(quoteId, requiredAgreement) {
    return this.queryQuorum(
      "GET",
      `/v1/melt/quote/xsl/${encodeURIComponent(quoteId)}`,
      void 0,
      {
        requiredAgreement,
        label: `GET /v1/melt/quote/xsl/${quoteId}`,
        canonicalKey: (q) => JSON.stringify({
          quote_id: q.quote_id,
          address: q.address,
          amount_grains: q.amount_grains,
          fee_reserve_grains: q.fee_reserve_grains,
          state: q.state,
          change_leaf_indices: q.change_leaf_indices ?? [],
          refund_leaf_index: q.refund_leaf_index ?? null
        })
      }
    );
  }
  async submitMelt(req) {
    return this.request("POST", "/v1/melt/xsl", req);
  }
  async checkState(treeId, nullifiersHex) {
    return this.request("POST", "/v1/checkstate", {
      tree_id: treeId,
      nullifiers: nullifiersHex
    });
  }
  async checkStateQuorum(treeId, nullifiersHex, requiredAgreement) {
    return this.queryQuorum(
      "POST",
      "/v1/checkstate",
      { tree_id: treeId, nullifiers: nullifiersHex },
      {
        requiredAgreement,
        label: "POST /v1/checkstate",
        canonicalKey: (r) => JSON.stringify({ tree_id: r.tree_id, states: r.states })
      }
    );
  }
  async restoreHints(hintTagsHex) {
    return this.request("POST", "/v1/restore", {
      hint_tags: hintTagsHex
    });
  }
  /**
   * Query all distinct guardians for `/v1/restore` hints and return the deduplicated union
   * of all returned hint entries (each candidate is subsequently Merkle-inclusion verified
   * against an ML-DSA-65 quorum-attested root by `EcashWallet.restoreFromSeed`!).
   */
  async restoreHintsMultiGuardian(hintTagsHex, minResponders) {
    const needed = Math.max(1, Math.min(minResponders, this.urls.length));
    const responses = await this.queryGuardians("POST", "/v1/restore", {
      hint_tags: hintTagsHex
    });
    if (responses.length < needed) {
      throw new AttestationError(
        `POST /v1/restore: only ${responses.length} guardian(s) responded, need ${needed}`
      );
    }
    const seen = /* @__PURE__ */ new Map();
    for (const r of responses) {
      for (const h of r.data.hints ?? []) {
        const key = `${h.tree_id}:${h.leaf_index}:${h.tag.toLowerCase()}`;
        if (!seen.has(key)) seen.set(key, h);
      }
    }
    return { hints: [...seen.values()] };
  }
};

// src/ecash/wallet.ts
var BEARER_LOCK_HASH_HEX = "0".repeat(64);
var SUBTREE_BUCKET_SIZE = 1024;
var MAX_SWAP_INPUTS = 4;
var MAX_SWAP_OUTPUTS = 4;
var CHECKSTATE_PADDING_MULTIPLE = 32;
var RESTORE_PADDING_MULTIPLE = 64;
var RESTORE_SAFETY_MARGIN = 16;
var DEFAULT_RESTORE_GAP_LIMIT = 200;
var MAX_REASONABLE_SWAP_FEE_GRAINS = 100000n;
var MIN_HTLC_LOCKTIME_MARGIN_SECS = 300n;
var MAX_NOTE_AMOUNT_EXCLUSIVE2 = 1n << 62n;
var SUBTREE_SYNC_MAX_ATTEMPTS = 4;
var MULTI_INPUT_ROOT_MAX_ATTEMPTS = 3;
var MAX_TOKEN_MEMO_BYTES = 256;
var SEND_SETTLE_WINDOW_SECS = 600;
var REFUSED_CODES = /* @__PURE__ */ new Set([
  MintErrorCode.INVALID_REQUEST,
  MintErrorCode.STARK_VERIFICATION_FAILED,
  MintErrorCode.PROOF_TOO_LARGE,
  MintErrorCode.BODY_TOO_LARGE,
  MintErrorCode.LOCK_VERIFICATION_FAILED,
  MintErrorCode.INVALID_ANCHOR_ROOT
]);
function verifyHtlcLocktimeMargin(aliceLocktime, fedAEpochTimestamp, fedBLocktimeSecs, minMarginSecs = MIN_HTLC_LOCKTIME_MARGIN_SECS) {
  const requiredOffset = fedBLocktimeSecs + minMarginSecs > minMarginSecs ? fedBLocktimeSecs + minMarginSecs : minMarginSecs;
  const minLocktime = fedAEpochTimestamp + requiredOffset;
  if (aliceLocktime < minLocktime) {
    throw new ScrupleError(
      "HTLC_LOCKTIME_MARGIN",
      `HTLC locktime ${aliceLocktime} is too tight relative to epoch_timestamp ${fedAEpochTimestamp} (require >= ${minLocktime})`
    );
  }
}
function validatePersistedEcashState(raw, expectedNetwork) {
  if (!raw || typeof raw !== "object") {
    throw new ScrupleError("INVALID_WALLET_STATE", "Stored eCash wallet state is not an object");
  }
  const s = raw;
  if (s.version !== 1) {
    throw new ScrupleError(
      "INVALID_WALLET_STATE",
      `Unsupported eCash wallet state version: ${String(s.version)}`
    );
  }
  if (s.network !== expectedNetwork) {
    throw new ScrupleError(
      "NETWORK_MISMATCH",
      `Stored eCash wallet network "${String(s.network)}" does not match expected "${expectedNetwork}"`
    );
  }
  if (typeof s.masterSeedHex !== "string" || !/^[0-9a-fA-F]{128}$/.test(s.masterSeedHex)) {
    throw new ScrupleError("INVALID_WALLET_STATE", "Invalid or missing masterSeedHex");
  }
  if (!s.federations || typeof s.federations !== "object" || !Array.isArray(s.notes)) {
    throw new ScrupleError("INVALID_WALLET_STATE", "Malformed stored eCash wallet structure");
  }
  return s;
}
function readQuorumSize(info) {
  return Math.max(1, info.custody.guardians_total - info.custody.threshold + 1);
}
var EcashWallet = class _EcashWallet extends TypedEventEmitter {
  network;
  storage;
  storageKey;
  fetchImpl;
  timeoutMs;
  mutex = new AsyncMutex();
  masterSeedHex;
  federations = /* @__PURE__ */ new Map();
  noteCounters = /* @__PURE__ */ new Map();
  mintClaimCounters = /* @__PURE__ */ new Map();
  notes = [];
  pendingMintQuotes = /* @__PURE__ */ new Map();
  pendingMelts = /* @__PURE__ */ new Map();
  htlcSecrets = /* @__PURE__ */ new Map();
  pendingSends = /* @__PURE__ */ new Map();
  cachedUserLockKeypair = null;
  constructor(state, options) {
    super();
    this.network = options.network;
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.storageKey = options.storageKey ?? `ecash:${options.network}`;
    this.fetchImpl = options.fetch;
    this.timeoutMs = options.timeoutMs;
    this.masterSeedHex = state.masterSeedHex.toLowerCase();
    for (const [fedId, rec] of Object.entries(state.federations)) {
      this.federations.set(fedId.toLowerCase(), {
        ...rec,
        attestedEpochId: rec.attestedEpochId ?? 0,
        attestedEpochTimestamp: rec.attestedEpochTimestamp ?? 0
      });
    }
    for (const [k, v] of Object.entries(state.noteCounters ?? {})) {
      this.noteCounters.set(k, v);
    }
    for (const [k, v] of Object.entries(state.mintClaimCounters ?? {})) {
      this.mintClaimCounters.set(k, v);
    }
    this.notes = (state.notes ?? []).map((n) => ({ ...n, amount: BigInt(n.amount) }));
    for (const q of state.pendingMintQuotes ?? []) {
      this.pendingMintQuotes.set(q.quoteId, { ...q, amountGrains: BigInt(q.amountGrains) });
    }
    for (const m of state.pendingMelts ?? []) {
      this.pendingMelts.set(m.quoteId, {
        ...m,
        refundMode: m.refundMode ?? (m.refundNote ? "pathB" : "pathA"),
        payoutGrains: BigInt(m.payoutGrains),
        feeReserveGrains: BigInt(m.feeReserveGrains),
        feeGrains: BigInt(m.feeGrains),
        changeNotes: m.changeNotes.map((c) => ({ ...c, amount: BigInt(c.amount) })),
        refundNote: m.refundNote ? { ...m.refundNote, amount: BigInt(m.refundNote.amount) } : void 0
      });
    }
    for (const s of state.pendingSends ?? []) {
      this.pendingSends.set(s.requestId, {
        ...s,
        amountGrains: BigInt(s.amountGrains),
        feeGrains: BigInt(s.feeGrains),
        change: s.change ? { ...s.change, amount: BigInt(s.change.amount) } : void 0
      });
    }
    for (const h of state.htlcSecrets ?? []) {
      this.htlcSecrets.set(h.htlcDigestHex.toLowerCase(), {
        ...h,
        amountGrains: BigInt(h.amountGrains)
      });
    }
  }
  static async create(options) {
    const mnemonic = await generateMnemonic();
    const wallet = await _EcashWallet.fromMnemonic(mnemonic, options);
    return { wallet, mnemonic };
  }
  static async fromMnemonic(mnemonic, options) {
    const { masterSeedHex } = await mnemonicToSeed(mnemonic);
    return _EcashWallet.fromMasterSeed(masterSeedHex, options);
  }
  static async fromMasterSeed(masterSeedHex, options) {
    const state = {
      version: 1,
      network: options.network,
      masterSeedHex,
      federations: {},
      noteCounters: {},
      mintClaimCounters: {},
      notes: [],
      pendingMintQuotes: [],
      pendingMelts: [],
      htlcSecrets: []
    };
    const wallet = new _EcashWallet(state, options);
    await wallet.save();
    return wallet;
  }
  static async load(options) {
    const storage = options.storage ?? new MemoryStorageAdapter();
    const storageKey = options.storageKey ?? `ecash:${options.network}`;
    const raw = await storage.get(storageKey);
    if (!raw) return null;
    const state = validatePersistedEcashState(JSON.parse(raw), options.network);
    return new _EcashWallet(state, options);
  }
  async getLockPubkeyHex() {
    const kp = await this.getUserLockKeypair();
    return kp.pubkeyHex;
  }
  async getUserLockKeypair() {
    if (!this.cachedUserLockKeypair) {
      const derived = await deriveUserLockKeypair(this.masterSeedHex);
      this.cachedUserLockKeypair = {
        pubkeyHex: derived.pubkeyHex,
        secretKeyHex: derived.secretKeyHex
      };
    }
    return this.cachedUserLockKeypair;
  }
  makeClient(urls) {
    return new ScrupleMintClient({
      urls,
      fetch: this.fetchImpl,
      timeoutMs: this.timeoutMs
    });
  }
  requireFederation(federationId) {
    const rec = this.federations.get(federationId.toLowerCase());
    if (!rec) {
      throw new ScrupleError(
        "FEDERATION_NOT_JOINED",
        `Federation ${federationId} has not been joined. Call joinFederation(gatewayUrl) first.`
      );
    }
    return rec;
  }
  getClientForFederation(federationId) {
    const rec = this.requireFederation(federationId);
    return this.makeClient(rec.gatewayUrls);
  }
  advanceAttestedEpoch(rec, epochId, epochTimestamp) {
    if (epochId > rec.attestedEpochId) rec.attestedEpochId = epochId;
    if (epochTimestamp > rec.attestedEpochTimestamp) rec.attestedEpochTimestamp = epochTimestamp;
  }
  // ---- Federation Management (M8 Pinning + Root-Attested Join) ----
  /**
   * Join a SIP-0002 federation by gateway URL.
   *
   * Security guarantees:
   * - Verifies `3M > 2N` quorum safety, deterministic `federation_id`, network match, ML-DSA-65
   *   guardian keys, and swap fee ceiling.
   * - M8: Supports optional `expectedFederationId` pinning (recommended for production wallets).
   * - Fetches and cryptographically verifies the active Merkle root's ML-DSA-65 quorum attestation
   *   before accepting the federation (establishing a root-attested `attestedEpochTimestamp`).
   */
  async joinFederation(gatewayUrl, options) {
    return this.mutex.run(async () => {
      const client = this.makeClient([gatewayUrl]);
      const info = await client.getInfo();
      if (options?.expectedFederationId && info.federation_id.toLowerCase() !== options.expectedFederationId.toLowerCase()) {
        throw new AttestationError(
          `Federation ID mismatch: expected pinned ${options.expectedFederationId}, gateway advertised ${info.federation_id}`
        );
      }
      await this.validateAndStoreFederation(info, gatewayUrl);
      const fedId = info.federation_id.toLowerCase();
      const rec = this.requireFederation(fedId);
      const fedClient = this.makeClient(rec.gatewayUrls);
      const rootResp = await fedClient.getMerkleRoot(info.trees.active_tree_id);
      await verifyMerkleRootAttestation(info, rootResp, {
        minEpochId: rec.attestedEpochId,
        minEpochTimestamp: rec.attestedEpochTimestamp
      });
      this.advanceAttestedEpoch(rec, rootResp.epoch_id, rootResp.epoch_timestamp);
      await this.save();
      this.emit("federation:joined", info);
      return info;
    });
  }
  /** Refresh federation metadata and verify its active Merkle root ML-DSA-65 attestation. */
  async syncFederation(federationId) {
    return this.mutex.run(async () => {
      const rec = this.requireFederation(federationId);
      const client = this.makeClient(rec.gatewayUrls);
      const info = await client.getInfo();
      if (info.federation_id.toLowerCase() !== federationId.toLowerCase()) {
        throw new AttestationError(
          `Gateway returned mismatched federation_id ${info.federation_id} (expected ${federationId})`
        );
      }
      await this.validateAndStoreFederation(info, rec.gatewayUrls[0]);
      const updated = this.requireFederation(federationId);
      const rootResp = await client.getMerkleRoot(info.trees.active_tree_id);
      await verifyMerkleRootAttestation(info, rootResp, {
        minEpochId: updated.attestedEpochId,
        minEpochTimestamp: updated.attestedEpochTimestamp
      });
      this.advanceAttestedEpoch(updated, rootResp.epoch_id, rootResp.epoch_timestamp);
      await this.save();
      return info;
    });
  }
  async validateAndStoreFederation(info, seedUrl) {
    if (info.network !== this.network) {
      throw new AttestationError(
        `Federation network "${info.network}" does not match wallet network "${this.network}"`
      );
    }
    if (BigInt(info.fees.swap_fee_grains) > MAX_REASONABLE_SWAP_FEE_GRAINS) {
      throw new AttestationError(
        `Federation swap_fee_grains (${info.fees.swap_fee_grains}) exceeds safety ceiling (${MAX_REASONABLE_SWAP_FEE_GRAINS})`
      );
    }
    await verifyFederationInfo(info);
    const fedId = info.federation_id.toLowerCase();
    const existing = this.federations.get(fedId);
    if (existing) {
      if (existing.info.custody.threshold !== info.custody.threshold || existing.info.custody.guardians_total !== info.custody.guardians_total || existing.info.suite_id !== info.suite_id) {
        throw new AttestationError("Pinned federation quorum parameters changed unexpectedly");
      }
      const oldKeys = existing.info.custody.guardians.map((g) => `${g.guardian_id}:${g.mldsa65_pk}:${g.cold_master_pk}:${g.hot_master_pk}`).sort().join("|");
      const newKeys = info.custody.guardians.map((g) => `${g.guardian_id}:${g.mldsa65_pk}:${g.cold_master_pk}:${g.hot_master_pk}`).sort().join("|");
      if (oldKeys !== newKeys) {
        throw new AttestationError("Pinned federation guardian key set changed unexpectedly");
      }
    }
    const guardianUrls = info.custody.guardians.map((g) => g.url).filter((u) => typeof u === "string" && u.length > 0);
    const urls = [
      .../* @__PURE__ */ new Set([
        seedUrl.replace(/\/+$/, ""),
        ...guardianUrls.map((u) => u.replace(/\/+$/, ""))
      ])
    ];
    this.federations.set(fedId, {
      info,
      gatewayUrls: urls,
      lastSyncedUnix: Math.floor(Date.now() / 1e3),
      // M4: NEVER seed attestedEpochTimestamp from unverified `/v1/info`!
      attestedEpochId: existing?.attestedEpochId ?? 0,
      attestedEpochTimestamp: existing?.attestedEpochTimestamp ?? 0
    });
  }
  listFederations() {
    return [...this.federations.values()].map((r) => r.info);
  }
  listNotes(federationId) {
    if (!federationId) return [...this.notes];
    const key = federationId.toLowerCase();
    return this.notes.filter((n) => n.federationId.toLowerCase() === key);
  }
  getBalances() {
    const out = [];
    for (const [fedId, rec] of this.federations.entries()) {
      let unspentGrains = 0n;
      let pendingSendGrains = 0n;
      let pendingMeltGrains = 0n;
      let unspentNoteCount = 0;
      let retiredTreeGrains = 0n;
      let retiredTreeNoteCount = 0;
      for (const n of this.notes) {
        if (n.federationId.toLowerCase() !== fedId) continue;
        if (n.state === "UNSPENT") {
          unspentGrains += n.amount;
          unspentNoteCount++;
          if (n.treeId !== rec.info.trees.active_tree_id) {
            retiredTreeGrains += n.amount;
            retiredTreeNoteCount++;
          }
        } else if (n.state === "PENDING_SEND") {
          pendingSendGrains += n.amount;
        } else if (n.state === "PENDING_MELT") {
          pendingMeltGrains += n.amount;
        }
      }
      out.push({
        federationId: fedId,
        network: rec.info.network,
        gatewayUrls: [...rec.gatewayUrls],
        unspentGrains,
        pendingSendGrains,
        pendingMeltGrains,
        unspentNoteCount,
        retiredTreeGrains,
        retiredTreeNoteCount
      });
    }
    return out;
  }
  getBalance(federationId) {
    const target = federationId?.toLowerCase();
    let total = 0n;
    for (const n of this.notes) {
      if (n.state !== "UNSPENT") continue;
      if (target && n.federationId.toLowerCase() !== target) continue;
      total += n.amount;
    }
    return total;
  }
  // ---- Privacy-Preserving Subtree Sync & Mandatory Output Inclusion Verification (C1, H3, M6) ----
  async fetchVerifiedPath(federationId, treeId, leafIndex, commitmentHex) {
    const rec = this.requireFederation(federationId);
    const client = this.makeClient(rec.gatewayUrls);
    const bucketIndex = Math.floor(leafIndex / SUBTREE_BUCKET_SIZE);
    for (let attempt = 0; attempt < SUBTREE_SYNC_MAX_ATTEMPTS; attempt++) {
      const rootResp = await client.getMerkleRoot(treeId);
      await verifyMerkleRootAttestation(rec.info, rootResp, {
        minEpochId: rec.attestedEpochId,
        minEpochTimestamp: rec.attestedEpochTimestamp
      });
      try {
        const subtree = await client.getMerkleSubtree(treeId, bucketIndex);
        if (subtree.anchor_root !== rootResp.anchor_root) {
          continue;
        }
        const siblingsHex = await verifyAndExtractSubtreePath(
          rec.info,
          subtree,
          rootResp,
          leafIndex,
          commitmentHex,
          {
            minEpochId: rec.attestedEpochId,
            minEpochTimestamp: rec.attestedEpochTimestamp
          }
        );
        this.advanceAttestedEpoch(rec, rootResp.epoch_id, rootResp.epoch_timestamp);
        return {
          anchorRootHex: rootResp.anchor_root,
          siblingsHex,
          epochId: rootResp.epoch_id,
          epochTimestamp: rootResp.epoch_timestamp
        };
      } catch (err) {
        if (attempt === SUBTREE_SYNC_MAX_ATTEMPTS - 1) {
          const pathResp = await client.getMerklePath(treeId, leafIndex);
          if (pathResp.anchor_root !== rootResp.anchor_root) {
            throw err;
          }
          const valid = await verifyMerklePath(
            pathResp.siblings,
            commitmentHex,
            leafIndex,
            rootResp.anchor_root
          );
          if (!valid) {
            throw new AttestationError("Merkle path fallback failed inclusion check");
          }
          this.advanceAttestedEpoch(rec, rootResp.epoch_id, rootResp.epoch_timestamp);
          return {
            anchorRootHex: rootResp.anchor_root,
            siblingsHex: pathResp.siblings,
            epochId: rootResp.epoch_id,
            epochTimestamp: rootResp.epoch_timestamp
          };
        }
      }
    }
    throw new AttestationError(
      `Failed to synchronize verified Merkle subtree for tree ${treeId} leaf ${leafIndex}`
    );
  }
  /**
   * M6: Fetch verified Merkle paths for multiple inputs and guarantee ALL inputs share the
   * EXACT SAME ML-DSA-65 attested `anchorRootHex` before STARK proving!
   */
  async fetchConsistentInputPaths(federationId, treeId, inputs) {
    for (let attempt = 0; attempt < MULTI_INPUT_ROOT_MAX_ATTEMPTS; attempt++) {
      const paths = await Promise.all(
        inputs.map(
          (inp) => this.fetchVerifiedPath(federationId, treeId, inp.leafIndex, inp.commitmentHex)
        )
      );
      const anchorRootHex = paths[0].anchorRootHex;
      if (paths.every((p) => p.anchorRootHex === anchorRootHex)) {
        return {
          anchorRootHex,
          siblingsList: paths.map((p) => p.siblingsHex)
        };
      }
    }
    throw new AttestationError(
      `Input Merkle paths failed to converge to a single attested anchor_root after ${MULTI_INPUT_ROOT_MAX_ATTEMPTS} attempts`
    );
  }
  /**
   * C1: Cryptographically verify that EVERY newly created output leaf is actually committed
   * in the federation's Merkle tree at its claimed `leafIndex` under an ML-DSA-65 quorum-attested
   * root before accepting or persisting the note!
   */
  async verifyOutputLeafInclusions(federationId, treeId, outputs) {
    for (const out of outputs) {
      await this.fetchVerifiedPath(federationId, treeId, out.leafIndex, out.commitmentHex);
    }
  }
  // ---- Durable Counter Helpers (M2) ----
  async allocateNoteCounter(federationId, treeId) {
    const key = `${federationId.toLowerCase()}:${treeId}`;
    const cur = this.noteCounters.get(key) ?? 0;
    this.noteCounters.set(key, cur + 1);
    await this.save();
    return cur;
  }
  async allocateMintClaimCounter(federationId) {
    const key = federationId.toLowerCase();
    const cur = this.mintClaimCounters.get(key) ?? 0;
    this.mintClaimCounters.set(key, cur + 1);
    await this.save();
    return cur;
  }
  // ---- Minting (L1 XSL -> eCash) ----
  async requestMintQuote(federationId, amountGrains) {
    return this.mutex.run(async () => {
      const rec = this.requireFederation(federationId);
      if (amountGrains < BigInt(rec.info.limits.min_mint_grains)) {
        throw new ScrupleError(
          "AMOUNT_TOO_SMALL",
          `Mint amount ${amountGrains} < federation minimum ${rec.info.limits.min_mint_grains}`
        );
      }
      if (amountGrains > BigInt(rec.info.limits.max_mint_grains)) {
        throw new ScrupleError(
          "AMOUNT_TOO_LARGE",
          `Mint amount ${amountGrains} > federation maximum ${rec.info.limits.max_mint_grains}`
        );
      }
      const claimIdx = await this.allocateMintClaimCounter(federationId);
      const claimKp = await deriveMintClaimKeypair(this.masterSeedHex, federationId, claimIdx);
      const client = this.makeClient(rec.gatewayUrls);
      const quote = await client.createMintQuote(amountGrains, claimKp.pubkeyHex);
      if (quote.claim_pubkey && quote.claim_pubkey.toLowerCase() !== claimKp.pubkeyHex.toLowerCase()) {
        throw new AttestationError("MintQuote claim_pubkey does not match wallet claim key");
      }
      await verifyMintQuoteAttestation(rec.info, quote);
      await parseAddress(quote.address, this.network);
      this.pendingMintQuotes.set(quote.quote_id, {
        federationId: federationId.toLowerCase(),
        quoteId: quote.quote_id,
        address: quote.address,
        amountGrains: BigInt(quote.amount_grains),
        claimKeyIndex: claimIdx,
        claimPubkeyHex: claimKp.pubkeyHex,
        state: quote.state,
        expiryUnix: quote.expiry_unix,
        createdAtUnix: Math.floor(Date.now() / 1e3)
      });
      await this.save();
      return quote;
    });
  }
  async pollMintQuote(federationId, quoteId) {
    const rec = this.requireFederation(federationId);
    const client = this.makeClient(rec.gatewayUrls);
    const quote = await client.getMintQuote(quoteId);
    const pending = this.pendingMintQuotes.get(quoteId);
    if (pending) {
      if (quote.quote_id !== pending.quoteId || quote.address !== pending.address) {
        throw new AttestationError("MintQuote response fields do not match local pending quote");
      }
      pending.state = quote.state;
      await this.save();
    }
    return quote;
  }
  async claimMintQuote(federationId, quoteId) {
    return this.mutex.run(async () => {
      const rec = this.requireFederation(federationId);
      const client = this.makeClient(rec.gatewayUrls);
      const quote = await client.getMintQuote(quoteId);
      if (quote.state !== "PAID") {
        throw new ScrupleError(
          "MINT_QUOTE_NOT_PAID",
          `Mint quote ${quoteId} is in state ${quote.state} (expected PAID)`
        );
      }
      const credited = BigInt(quote.credited_grains || quote.amount_grains);
      const pending = this.pendingMintQuotes.get(quoteId);
      if (!pending) {
        throw new ScrupleError(
          "MINT_QUOTE_UNKNOWN",
          `Wallet has no local claim key record for mint quote ${quoteId}`
        );
      }
      const claimKp = await deriveMintClaimKeypair(
        this.masterSeedHex,
        federationId,
        pending.claimKeyIndex
      );
      const treeId = rec.info.trees.active_tree_id;
      const counter = await this.allocateNoteCounter(federationId, treeId);
      const derived = await deriveEcashNoteSecret(this.masterSeedHex, federationId, treeId, counter);
      const hint = await encryptRecoveryHint(derived.secretHex, credited, BEARER_LOCK_HASH_HEX);
      const outputs = [
        {
          amount: Number(credited),
          lock_hash: BEARER_LOCK_HASH_HEX,
          note_id: derived.noteIdHex,
          recovery_hint: hint
        }
      ];
      const claimSig = await signMintClaim({
        secretKeyHex: claimKp.secretKeyHex,
        federationId,
        quoteId,
        treeId,
        creditedGrains: credited,
        outputs
      });
      const resp = await client.submitMint({
        quote_id: quoteId,
        tree_id: treeId,
        outputs,
        claim_sig: claimSig
      });
      await verifyMintResponseAttestation(rec.info, resp, outputs.length, {
        expectedQuoteId: quoteId,
        expectedTreeId: treeId,
        minEpochId: rec.attestedEpochId,
        minEpochTimestamp: rec.attestedEpochTimestamp
      });
      this.advanceAttestedEpoch(rec, resp.epoch_id, resp.epoch_timestamp);
      const prim = await computeNotePrimitives({
        federationId,
        treeId,
        amountGrains: credited,
        lockHashHex: BEARER_LOCK_HASH_HEX,
        secretHex: derived.secretHex
      });
      await this.verifyOutputLeafInclusions(federationId, treeId, [
        { leafIndex: resp.leaf_indices[0], commitmentHex: prim.commitmentHex }
      ]);
      const note = {
        federationId: federationId.toLowerCase(),
        treeId,
        leafIndex: resp.leaf_indices[0],
        amount: credited,
        secretHex: derived.secretHex,
        noteIdHex: prim.noteIdHex,
        commitmentHex: prim.commitmentHex,
        nullifierHex: prim.nullifierHex,
        lockHashHex: BEARER_LOCK_HASH_HEX,
        state: "UNSPENT",
        hdCounter: counter
      };
      this.notes.push(note);
      this.pendingMintQuotes.delete(quoteId);
      await this.save();
      this.emit("mint:claimed", { federationId, quoteId, amountGrains: credited });
      return [note];
    });
  }
  async watchMintQuote(federationId, quoteId, options) {
    const interval = options?.pollIntervalMs ?? 3e3;
    const deadline = Date.now() + (options?.timeoutMs ?? 6e5);
    while (Date.now() < deadline) {
      const quote = await this.pollMintQuote(federationId, quoteId);
      options?.onUpdate?.(quote);
      if (quote.state === "PAID") {
        const notes = options?.autoClaim !== false ? await this.claimMintQuote(federationId, quoteId) : void 0;
        return { quote, notes };
      }
      if (quote.state === "ISSUED" || quote.state === "EXPIRED" || quote.state === "DOUBLE_SPEND_DETECTED") {
        return { quote };
      }
      await new Promise((r) => setTimeout(r, interval));
    }
    throw new ScrupleError("WATCH_TIMEOUT", `Timed out waiting for mint quote ${quoteId}`);
  }
  // ---- Lock-Aware Note Selection & Consolidation (M3) ----
  /** M3: Strictly selects UNSPENT **bearer** notes (`lockHashHex === BEARER_LOCK_HASH_HEX`). */
  selectUnspentBearerNotes(federationId, requiredGrains) {
    const fedId = federationId.toLowerCase();
    const unspentBearer = this.notes.filter(
      (n) => n.federationId.toLowerCase() === fedId && n.state === "UNSPENT" && n.lockHashHex.toLowerCase() === BEARER_LOCK_HASH_HEX
    );
    const totalAvailable = unspentBearer.reduce((acc, n) => acc + n.amount, 0n);
    if (totalAvailable < requiredGrains) {
      throw new InsufficientFundsError(totalAvailable, requiredGrains);
    }
    const byTree = /* @__PURE__ */ new Map();
    for (const n of unspentBearer) {
      const arr = byTree.get(n.treeId) ?? [];
      arr.push(n);
      byTree.set(n.treeId, arr);
    }
    for (const [treeId, treeNotes] of byTree.entries()) {
      const sorted = [...treeNotes].sort((a, b) => a.amount > b.amount ? -1 : 1);
      const chosen = [];
      let sum = 0n;
      for (const n of sorted) {
        if (chosen.length >= MAX_SWAP_INPUTS) break;
        chosen.push(n);
        sum += n.amount;
        if (sum >= requiredGrains) {
          return { treeId, selected: chosen };
        }
      }
    }
    throw new ScrupleError(
      "CONSOLIDATION_REQUIRED",
      `Available bearer balance (${totalAvailable}) is fragmented across > ${MAX_SWAP_INPUTS} notes or multiple trees; call consolidateNotes() first.`
    );
  }
  async consolidateNotes(federationId, treeId) {
    return this.mutex.run(async () => {
      const rec = this.requireFederation(federationId);
      const fedId = federationId.toLowerCase();
      const targetTree = treeId ?? rec.info.trees.active_tree_id;
      const candidates = this.notes.filter(
        (n) => n.federationId.toLowerCase() === fedId && n.state === "UNSPENT" && n.treeId === targetTree && n.lockHashHex.toLowerCase() === BEARER_LOCK_HASH_HEX
      ).sort((a, b) => a.amount < b.amount ? -1 : 1).slice(0, MAX_SWAP_INPUTS);
      if (candidates.length < 2 && targetTree === rec.info.trees.active_tree_id) {
        return null;
      }
      if (candidates.length === 0) return null;
      const fee = BigInt(rec.info.fees.swap_fee_grains);
      const sum = candidates.reduce((acc, n) => acc + n.amount, 0n);
      if (sum <= fee) {
        throw new InsufficientFundsError(sum, fee + 1n);
      }
      const outAmount = sum - fee;
      const outTreeId = rec.info.trees.active_tree_id;
      const [newNote] = await this.executeInternalSwap(
        federationId,
        targetTree,
        outTreeId,
        candidates,
        [{ amount: outAmount, lockHashHex: BEARER_LOCK_HASH_HEX, saveToWallet: true }],
        fee
      );
      return newNote ?? null;
    });
  }
  async executeInternalSwap(federationId, inTreeId, outTreeId, inputNotes, outputSpecs, feeGrains) {
    const rec = this.requireFederation(federationId);
    const client = this.makeClient(rec.gatewayUrls);
    const { anchorRootHex, siblingsList } = await this.fetchConsistentInputPaths(
      federationId,
      inTreeId,
      inputNotes.map((n) => ({ leafIndex: n.leafIndex, commitmentHex: n.commitmentHex }))
    );
    const proveInputs = inputNotes.map((n, idx) => ({
      amount: n.amount,
      lockHashHex: n.lockHashHex,
      secretHex: n.secretHex,
      leafIndex: n.leafIndex,
      merkleSiblingsHex: siblingsList[idx],
      lockAuth: { mode: "bearer" }
    }));
    const preparedOutputs = [];
    for (const spec of outputSpecs) {
      let secretHex;
      let noteIdHex;
      let hdCounter;
      let recoveryHint = void 0;
      if (spec.saveToWallet) {
        hdCounter = await this.allocateNoteCounter(federationId, outTreeId);
        const derived = await deriveEcashNoteSecret(
          this.masterSeedHex,
          federationId,
          outTreeId,
          hdCounter
        );
        secretHex = derived.secretHex;
        noteIdHex = derived.noteIdHex;
        recoveryHint = await encryptRecoveryHint(secretHex, spec.amount, spec.lockHashHex);
      } else {
        secretHex = spec.secretHex ?? randomHex(32);
        const prim = await computeNotePrimitives({
          federationId,
          treeId: outTreeId,
          amountGrains: spec.amount,
          lockHashHex: spec.lockHashHex,
          secretHex
        });
        noteIdHex = prim.noteIdHex;
      }
      preparedOutputs.push({
        amount: spec.amount,
        lockHashHex: spec.lockHashHex,
        lockDescHex: spec.lockDescHex,
        secretHex,
        noteIdHex,
        hdCounter,
        saveToWallet: spec.saveToWallet,
        proveOut: {
          amount: spec.amount,
          lockHashHex: spec.lockHashHex,
          noteIdHex,
          recoveryHint
        }
      });
    }
    const inputNfs = new Set(inputNotes.map((n) => n.nullifierHex));
    for (const n of this.notes) {
      if (inputNfs.has(n.nullifierHex)) n.state = "PENDING_SEND";
    }
    await this.save();
    const requestId = `swap_${randomHex(16)}`;
    let resp;
    try {
      const swapReq = await prepareAndProveSwap({
        federationId,
        requestId,
        inTreeId,
        outTreeId,
        anchorRootHex,
        feeGrains,
        inputs: proveInputs,
        outputs: preparedOutputs.map((o) => o.proveOut)
      });
      resp = await client.submitSwap(swapReq);
    } catch (err) {
      for (const n of this.notes) {
        if (inputNfs.has(n.nullifierHex)) n.state = "UNSPENT";
      }
      await this.save();
      throw err;
    }
    await verifySwapResponseAttestation(
      rec.info,
      resp,
      preparedOutputs.length,
      requestId,
      outTreeId,
      {
        minEpochId: rec.attestedEpochId,
        minEpochTimestamp: rec.attestedEpochTimestamp
      }
    );
    this.advanceAttestedEpoch(rec, resp.epoch_id, resp.epoch_timestamp);
    const outputPrims = await Promise.all(
      preparedOutputs.map(
        (o) => computeNotePrimitives({
          federationId,
          treeId: outTreeId,
          amountGrains: o.amount,
          lockHashHex: o.lockHashHex,
          secretHex: o.secretHex
        })
      )
    );
    await this.verifyOutputLeafInclusions(
      federationId,
      outTreeId,
      preparedOutputs.map((_, i) => ({
        leafIndex: resp.leaf_indices[i],
        commitmentHex: outputPrims[i].commitmentHex
      }))
    );
    for (const n of this.notes) {
      if (inputNfs.has(n.nullifierHex)) n.state = "SPENT";
    }
    const createdNotes = [];
    for (let i = 0; i < preparedOutputs.length; i++) {
      const o = preparedOutputs[i];
      const prim = outputPrims[i];
      const note = {
        federationId: federationId.toLowerCase(),
        treeId: outTreeId,
        leafIndex: resp.leaf_indices[i],
        amount: o.amount,
        secretHex: o.secretHex,
        noteIdHex: prim.noteIdHex,
        commitmentHex: prim.commitmentHex,
        nullifierHex: prim.nullifierHex,
        lockHashHex: o.lockHashHex,
        lockDescHex: o.lockDescHex,
        state: o.saveToWallet ? "UNSPENT" : "PENDING_SEND",
        hdCounter: o.hdCounter
      };
      if (o.saveToWallet) {
        this.notes.push(note);
      }
      createdNotes.push(note);
    }
    await this.save();
    return createdNotes;
  }
  // ---- Sending (Bearer, P2PK, Context-Bound P2PK) ----
  async send(federationId, amountGrains, options) {
    return this.sendLockedInternal(federationId, amountGrains, {
      lockHashHex: BEARER_LOCK_HASH_HEX,
      memo: options?.memo,
      requestId: options?.requestId
    });
  }
  async sendP2pk(federationId, amountGrains, receiverPkHex, options) {
    const userKp = await this.getUserLockKeypair();
    const lock = {
      kind: "p2pk",
      receiverPkHex,
      locktime: options?.locktime ?? 0n,
      refundPkHex: options?.refundPkHex ?? userKp.pubkeyHex
    };
    const encoded = await encodeLockDescriptor(lock);
    let secretHex;
    if (options?.contextHashHex) {
      secretHex = await computeContextSecret(
        options.contextHashHex,
        0,
        options.contextSaltHex ?? randomHex(32)
      );
    }
    return this.sendLockedInternal(federationId, amountGrains, {
      lockHashHex: encoded.lockHashHex,
      lockDescHex: encoded.lockDescHex,
      secretHex,
      memo: options?.memo
    });
  }
  async sendLockedInternal(federationId, amountGrains, params) {
    return this.mutex.run(async () => {
      const requestId = params.requestId ?? `swap_${randomHex(16)}`;
      if (this.pendingSends.has(requestId)) {
        throw new ScrupleError("DUPLICATE_SEND", `Send ${requestId} already exists`);
      }
      const memo = params.memo ?? "";
      if (new TextEncoder().encode(memo).length > MAX_TOKEN_MEMO_BYTES) {
        throw new ScrupleError("MEMO_TOO_LONG", `Memo is over ${MAX_TOKEN_MEMO_BYTES} bytes`);
      }
      if (amountGrains <= 0n || amountGrains >= MAX_NOTE_AMOUNT_EXCLUSIVE2) {
        throw new ScrupleError("INVALID_AMOUNT", "Send amount must be in 1..2^62-1 grains");
      }
      const rec = this.requireFederation(federationId);
      const fee = BigInt(rec.info.fees.swap_fee_grains);
      const { treeId, selected } = this.selectUnspentBearerNotes(federationId, amountGrains + fee);
      const totalIn = selected.reduce((acc, n) => acc + n.amount, 0n);
      const changeGrains = totalIn - amountGrains - fee;
      const outTreeId = rec.info.trees.active_tree_id;
      const secretHex = params.secretHex ?? randomHex(32);
      const { noteIdHex } = await computeNotePrimitives({
        federationId,
        treeId: outTreeId,
        amountGrains,
        lockHashHex: params.lockHashHex,
        secretHex
      });
      let change;
      if (changeGrains > 0n) {
        const hdCounter = await this.allocateNoteCounter(federationId, outTreeId);
        const derived = await deriveEcashNoteSecret(
          this.masterSeedHex,
          federationId,
          outTreeId,
          hdCounter
        );
        change = {
          amount: changeGrains,
          secretHex: derived.secretHex,
          noteIdHex: derived.noteIdHex,
          hdCounter,
          recoveryHint: await encryptRecoveryHint(
            derived.secretHex,
            changeGrains,
            BEARER_LOCK_HASH_HEX
          )
        };
      }
      this.pendingSends.set(requestId, {
        requestId,
        federationId: rec.info.federation_id,
        inTreeId: treeId,
        outTreeId,
        inputNullifiers: selected.map((n) => n.nullifierHex),
        amountGrains,
        feeGrains: fee,
        lockHashHex: params.lockHashHex,
        lockDescHex: params.lockDescHex,
        secretHex,
        noteIdHex,
        memo,
        change,
        searchFromLeaf: Math.max(
          0,
          ...selected.filter((n) => n.treeId === outTreeId).map((n) => n.leafIndex + 1)
        ),
        createdAtUnix: Math.floor(Date.now() / 1e3)
      });
      for (const n of selected) n.state = "PENDING_SEND";
      try {
        await this.save();
      } catch (err) {
        this.pendingSends.delete(requestId);
        for (const n of selected) n.state = "UNSPENT";
        throw err;
      }
      return this.finishSend(requestId);
    });
  }
  /**
   * Submit a saved send, or finish one whose reply was lost. The mint answers a repeated
   * `requestId` with its original response, so this is safe to call any number of times.
   *
   * Until a submission may have reached the mint, a failure cancels the send. Afterwards the
   * send only goes forward, because that submission may still settle. It is given up only
   * when it can't: something else spent its notes, or the mint refuses it long after the
   * last submission whose outcome is unknown. Call with the mutex held.
   */
  async finishSend(requestId) {
    const send = this.pendingSends.get(requestId);
    if (!send) throw new ScrupleError("UNKNOWN_SEND", `Unknown send ${requestId}`);
    if (send.completed) return this.toSendResult(send);
    const { federationId, outTreeId } = send;
    const rec = this.requireFederation(federationId);
    const client = this.makeClient(rec.gatewayUrls);
    const inputs = send.inputNullifiers.map((nf) => {
      const note = this.notes.find((n) => n.nullifierHex === nf);
      if (!note) throw new ScrupleError("UNKNOWN_SEND", `Send ${requestId} is missing a note`);
      return note;
    });
    const outputs = [
      {
        amount: send.amountGrains,
        lockHashHex: send.lockHashHex,
        secretHex: send.secretHex,
        noteIdHex: send.noteIdHex
      }
    ];
    if (send.change) outputs.push({ ...send.change, lockHashHex: BEARER_LOCK_HASH_HEX });
    const prims = await Promise.all(
      outputs.map(
        (o) => computeNotePrimitives({
          federationId,
          treeId: outTreeId,
          amountGrains: o.amount,
          lockHashHex: o.lockHashHex,
          secretHex: o.secretHex
        })
      )
    );
    const commitments = prims.map((p) => p.commitmentHex);
    const previousSubmission = send.lastSubmittedAtUnix;
    let leafIndices = null;
    let swapReq;
    try {
      const { anchorRootHex, siblingsList } = await this.fetchConsistentInputPaths(
        federationId,
        send.inTreeId,
        inputs.map((n) => ({ leafIndex: n.leafIndex, commitmentHex: n.commitmentHex }))
      );
      swapReq = await prepareAndProveSwap({
        federationId,
        requestId,
        inTreeId: send.inTreeId,
        outTreeId,
        anchorRootHex,
        feeGrains: send.feeGrains,
        inputs: inputs.map((n, i) => ({
          amount: n.amount,
          lockHashHex: n.lockHashHex,
          secretHex: n.secretHex,
          leafIndex: n.leafIndex,
          merkleSiblingsHex: siblingsList[i],
          lockAuth: { mode: "bearer" }
        })),
        outputs: outputs.map((o) => ({
          amount: o.amount,
          lockHashHex: o.lockHashHex,
          noteIdHex: o.noteIdHex,
          recoveryHint: o.recoveryHint
        }))
      });
    } catch (err) {
      if (previousSubmission === void 0) {
        await this.dropSend(send, "UNSPENT");
        throw err;
      }
      leafIndices = await this.findOutputLeaves(send, commitments).catch(() => null);
      if (!leafIndices) throw err;
    }
    if (swapReq) {
      send.lastSubmittedAtUnix = Math.floor(Date.now() / 1e3);
      await this.save();
      const outcome = await this.submitSend(rec, swapReq);
      if ("response" in outcome) {
        await verifySwapResponseAttestation(
          rec.info,
          outcome.response,
          outputs.length,
          requestId,
          outTreeId,
          { minEpochId: 0, minEpochTimestamp: 0 }
        );
        leafIndices = outcome.response.leaf_indices;
      } else if (outcome.kind === "spent") {
        leafIndices = await this.findOutputLeaves(send, commitments);
        if (!leafIndices) {
          const { states } = await client.checkStateQuorum(
            send.inTreeId,
            send.inputNullifiers,
            readQuorumSize(rec.info)
          );
          if (states.some((st) => st === "SPENT" || st === "PRUNED")) {
            await this.dropSend(send, "RECHECK");
          }
          throw outcome.error;
        }
      } else {
        if (outcome.kind === "refused") {
          send.lastSubmittedAtUnix = previousSubmission;
          if (previousSubmission === void 0) {
            await this.dropSend(send, "UNSPENT");
          } else {
            await this.save();
            if (Date.now() / 1e3 - previousSubmission > SEND_SETTLE_WINDOW_SECS) {
              const { states } = await client.checkStateQuorum(
                send.inTreeId,
                send.inputNullifiers,
                readQuorumSize(rec.info)
              );
              if (states.every((st) => st === "UNSPENT")) await this.dropSend(send, "UNSPENT");
            }
          }
        }
        throw outcome.error;
      }
    }
    if (!leafIndices) throw new ScrupleError("UNKNOWN_SEND", `Send ${requestId} has no outputs`);
    const leaves = leafIndices;
    await this.verifyOutputLeafInclusions(
      federationId,
      outTreeId,
      prims.map((p, i) => ({ leafIndex: leaves[i], commitmentHex: p.commitmentHex }))
    );
    const token = await encodeEcashToken({
      federationId: rec.info.federation_id,
      gatewayUrl: rec.gatewayUrls[0],
      memo: send.memo,
      notes: [
        {
          treeId: outTreeId,
          leafIndex: leaves[0],
          amount: send.amountGrains,
          secretHex: send.secretHex,
          lockDescHex: send.lockDescHex
        }
      ]
    });
    for (const n of inputs) n.state = "SPENT";
    if (send.change && !this.notes.some((n) => n.nullifierHex === prims[1].nullifierHex)) {
      this.notes.push({
        federationId: federationId.toLowerCase(),
        treeId: outTreeId,
        leafIndex: leaves[1],
        amount: send.change.amount,
        secretHex: send.change.secretHex,
        noteIdHex: prims[1].noteIdHex,
        commitmentHex: prims[1].commitmentHex,
        nullifierHex: prims[1].nullifierHex,
        lockHashHex: BEARER_LOCK_HASH_HEX,
        state: "UNSPENT",
        hdCounter: send.change.hdCounter
      });
    }
    send.completed = { token, leafIndex: leaves[0] };
    await this.save();
    const result = this.toSendResult(send);
    this.emit("ecash:sent", result);
    return result;
  }
  /**
   * Submit to one gateway after another. `refused` means every gateway that was tried
   * answered with a refusal, so none of them can have settled this submission.
   */
  async submitSend(rec, req) {
    let error;
    let kind = "refused";
    for (const url of rec.gatewayUrls) {
      try {
        return { response: await this.makeClient([url]).submitSwap(req) };
      } catch (err) {
        error = err;
        const code = err instanceof MintApiError ? err.apiCode : void 0;
        if (code === MintErrorCode.NULLIFIER_ALREADY_SPENT || code === MintErrorCode.TREE_PRUNED) {
          return { kind: "spent", error };
        }
        if (code !== void 0 && REFUSED_CODES.has(code)) break;
        kind = "unknown";
      }
    }
    return { kind, error };
  }
  toSendResult(send) {
    return {
      requestId: send.requestId,
      token: send.completed.token,
      amountGrains: send.amountGrains,
      feeGrains: send.feeGrains,
      federationId: send.federationId,
      notes: [
        {
          treeId: send.outTreeId,
          leafIndex: send.completed.leafIndex,
          amount: send.amountGrains,
          secretHex: send.secretHex,
          lockDescHex: send.lockDescHex,
          lockHashHex: send.lockHashHex
        }
      ]
    };
  }
  /**
   * Forget a send that can't settle. `RECHECK` leaves its notes as they are, for
   * `recoverPending` to look up one by one.
   */
  async dropSend(send, notes) {
    this.pendingSends.delete(send.requestId);
    if (notes === "UNSPENT") {
      const nfs = new Set(send.inputNullifiers);
      for (const n of this.notes) if (nfs.has(n.nullifierHex)) n.state = "UNSPENT";
    }
    await this.save();
  }
  /**
   * Look for a send's outputs in its tree. Each bucket is checked against a quorum-attested
   * root, so one guardian can't hide them. Returns null only when they aren't there.
   */
  async findOutputLeaves(send, commitmentsHex) {
    const rec = this.requireFederation(send.federationId);
    const client = this.makeClient(rec.gatewayUrls);
    const wanted = await Promise.all(
      commitmentsHex.map((cm) => blake3DomainHash("scruple-ecash-mleaf-v1", cm))
    );
    const found = /* @__PURE__ */ new Map();
    const node = (l, r) => blake3DomainHash("scruple-ecash-mnode-v1", l + r);
    let bucketIndex = Math.floor(send.searchFromLeaf / SUBTREE_BUCKET_SIZE);
    for (; ; ) {
      const root = await client.getMerkleRoot(send.outTreeId);
      await verifyMerkleRootAttestation(rec.info, root, {
        minEpochId: rec.attestedEpochId,
        minEpochTimestamp: rec.attestedEpochTimestamp
      });
      if (bucketIndex * SUBTREE_BUCKET_SIZE >= root.leaf_count) return null;
      const subtree = await client.getMerkleSubtree(send.outTreeId, bucketIndex);
      let level = subtree.leaves;
      if (level.length !== SUBTREE_BUCKET_SIZE) {
        throw new AttestationError(`Merkle bucket ${bucketIndex} has ${level.length} leaves`);
      }
      while (level.length > 1) {
        const next = [];
        for (let i = 0; i < level.length; i += 2) next.push(await node(level[i], level[i + 1]));
        level = next;
      }
      let cur = level[0];
      let position = bucketIndex;
      for (const sibling of subtree.upper_siblings) {
        cur = position % 2 === 0 ? await node(cur, sibling) : await node(sibling, cur);
        position = Math.floor(position / 2);
      }
      if (cur !== root.anchor_root) {
        throw new AttestationError(`Merkle bucket ${bucketIndex} doesn't match the attested root`);
      }
      subtree.leaves.forEach((leaf, i) => {
        if (wanted.includes(leaf)) found.set(leaf, bucketIndex * SUBTREE_BUCKET_SIZE + i);
      });
      if (found.size === wanted.length) return wanted.map((w) => found.get(w));
      bucketIndex++;
    }
  }
  /** Settled sends whose token the caller hasn't confirmed storing yet. */
  listCompletedSends(federationId) {
    return [...this.pendingSends.values()].filter(
      (s) => s.completed && (!federationId || s.federationId.toLowerCase() === federationId.toLowerCase())
    ).map((s) => ({ ...this.toSendResult(s), memo: s.memo }));
  }
  /** Call once the token is stored somewhere durable. The wallet then forgets it. */
  async confirmSend(requestId) {
    await this.mutex.run(async () => {
      if (!this.pendingSends.get(requestId)?.completed) return;
      this.pendingSends.delete(requestId);
      await this.save();
    });
  }
  // ---- Receiving (Mandatory Swap-On-Receipt + No Silent TOFU Join) ----
  async inspectToken(tokenStr) {
    return decodeEcashToken(tokenStr);
  }
  /**
   * Receive a `scashA...` token via SIP-0002's mandatory swap-on-receipt into fresh HD-recoverable
   * notes, verifying Merkle inclusion of every received output leaf (C1).
   *
   * M8: `autoJoinFederation` defaults to **`false`** — unjoined federations are rejected unless
   * the caller explicitly opts in with `{ autoJoinFederation: true }` (which still pins
   * `expectedFederationId: decoded.federationId`).
   */
  async receive(tokenStr, options) {
    const decoded = await decodeEcashToken(tokenStr);
    const fedId = decoded.federationId.toLowerCase();
    if (!this.federations.has(fedId)) {
      if (options?.autoJoinFederation !== true) {
        throw new ScrupleError(
          "FEDERATION_NOT_JOINED",
          `Token belongs to unjoined federation ${fedId}. Join explicitly via joinFederation(url, { expectedFederationId }) or pass { autoJoinFederation: true }.`
        );
      }
      await this.joinFederation(decoded.gatewayUrl, { expectedFederationId: fedId });
    }
    return this.mutex.run(async () => {
      const rec = this.requireFederation(fedId);
      const client = this.makeClient(rec.gatewayUrls);
      const fee = BigInt(rec.info.fees.swap_fee_grains);
      const userKp = await this.getUserLockKeypair();
      const byTree = /* @__PURE__ */ new Map();
      for (const n of decoded.notes) {
        const arr = byTree.get(n.treeId) ?? [];
        arr.push(n);
        byTree.set(n.treeId, arr);
      }
      const receivedNotes = [];
      let totalReceived = 0n;
      let totalFee = 0n;
      for (const [inTreeId, treeNotes] of byTree.entries()) {
        for (let i = 0; i < treeNotes.length; i += MAX_SWAP_INPUTS) {
          const chunk = treeNotes.slice(i, i + MAX_SWAP_INPUTS);
          const chunkTotal = chunk.reduce((acc, n) => acc + n.amount, 0n);
          if (chunkTotal <= fee) {
            throw new InsufficientFundsError(
              chunkTotal,
              fee + 1n,
              "Token value does not cover federation swap fee"
            );
          }
          const prims = await Promise.all(
            chunk.map(
              (n) => computeNotePrimitives({
                federationId: fedId,
                treeId: inTreeId,
                amountGrains: n.amount,
                lockHashHex: n.lockHashHex,
                secretHex: n.secretHex
              })
            )
          );
          const { anchorRootHex, siblingsList } = await this.fetchConsistentInputPaths(
            fedId,
            inTreeId,
            chunk.map((n, idx) => ({
              leafIndex: n.leafIndex,
              commitmentHex: prims[idx].commitmentHex
            }))
          );
          const proveInputs = chunk.map((n, idx) => {
            let lockAuth = { mode: "bearer" };
            if (n.lock && n.lockDescHex) {
              if (n.lock.kind === "p2pk") {
                lockAuth = options?.refund ? {
                  mode: "p2pkrefund",
                  lockDescHex: n.lockDescHex,
                  signerSecretKeyHex: userKp.secretKeyHex
                } : {
                  mode: "p2pkclaim",
                  lockDescHex: n.lockDescHex,
                  signerSecretKeyHex: userKp.secretKeyHex
                };
              } else {
                if (options?.refund) {
                  lockAuth = {
                    mode: "htlcrefund",
                    lockDescHex: n.lockDescHex,
                    signerSecretKeyHex: userKp.secretKeyHex
                  };
                } else {
                  const preimageHex = options?.htlcPreimageHex ?? this.htlcSecrets.get(n.lock.htlcDigestHex.toLowerCase())?.preimageHex;
                  if (!preimageHex) {
                    throw new ScrupleError(
                      "MISSING_HTLC_PREIMAGE",
                      "HTLC-locked token requires htlcPreimageHex (or refund: true after locktime)"
                    );
                  }
                  lockAuth = {
                    mode: "htlcclaim",
                    lockDescHex: n.lockDescHex,
                    preimageHex,
                    signerSecretKeyHex: userKp.secretKeyHex
                  };
                }
              }
            }
            return {
              amount: n.amount,
              lockHashHex: n.lockHashHex,
              secretHex: n.secretHex,
              leafIndex: n.leafIndex,
              merkleSiblingsHex: siblingsList[idx],
              lockAuth
            };
          });
          const outTreeId = rec.info.trees.active_tree_id;
          const outAmount = chunkTotal - fee;
          const counter = await this.allocateNoteCounter(fedId, outTreeId);
          const derived = await deriveEcashNoteSecret(this.masterSeedHex, fedId, outTreeId, counter);
          const hint = await encryptRecoveryHint(derived.secretHex, outAmount, BEARER_LOCK_HASH_HEX);
          const requestId = `recv_${randomHex(16)}`;
          const swapReq = await prepareAndProveSwap({
            federationId: fedId,
            requestId,
            inTreeId,
            outTreeId,
            anchorRootHex,
            feeGrains: fee,
            inputs: proveInputs,
            outputs: [
              {
                amount: outAmount,
                lockHashHex: BEARER_LOCK_HASH_HEX,
                noteIdHex: derived.noteIdHex,
                recoveryHint: hint
              }
            ]
          });
          const resp = await client.submitSwap(swapReq);
          await verifySwapResponseAttestation(rec.info, resp, 1, requestId, outTreeId, {
            minEpochId: rec.attestedEpochId,
            minEpochTimestamp: rec.attestedEpochTimestamp
          });
          this.advanceAttestedEpoch(rec, resp.epoch_id, resp.epoch_timestamp);
          const outPrim = await computeNotePrimitives({
            federationId: fedId,
            treeId: outTreeId,
            amountGrains: outAmount,
            lockHashHex: BEARER_LOCK_HASH_HEX,
            secretHex: derived.secretHex
          });
          await this.verifyOutputLeafInclusions(fedId, outTreeId, [
            { leafIndex: resp.leaf_indices[0], commitmentHex: outPrim.commitmentHex }
          ]);
          const freshNote = {
            federationId: fedId,
            treeId: outTreeId,
            leafIndex: resp.leaf_indices[0],
            amount: outAmount,
            secretHex: derived.secretHex,
            noteIdHex: outPrim.noteIdHex,
            commitmentHex: outPrim.commitmentHex,
            nullifierHex: outPrim.nullifierHex,
            lockHashHex: BEARER_LOCK_HASH_HEX,
            state: "UNSPENT",
            hdCounter: counter
          };
          this.notes.push(freshNote);
          receivedNotes.push(freshNote);
          totalReceived += outAmount;
          totalFee += fee;
        }
      }
      await this.save();
      const result = {
        federationId: fedId,
        receivedGrains: totalReceived,
        feeGrains: totalFee,
        notes: receivedNotes
      };
      this.emit("ecash:received", result);
      return result;
    });
  }
  // ---- Melting (eCash -> L1 XSL, C1 + C2 + M1 + M2 Hardened) ----
  async requestMeltQuote(federationId, toAddress, amountGrains, speed = "batched") {
    const rec = this.requireFederation(federationId);
    await parseAddress(toAddress, this.network);
    if (amountGrains < DUST_FLOOR_GRAINS || amountGrains < BigInt(rec.info.limits.min_melt_grains)) {
      throw new ScrupleError(
        "AMOUNT_TOO_SMALL",
        `Melt amount ${amountGrains} below minimum (${rec.info.limits.min_melt_grains})`
      );
    }
    const client = this.makeClient(rec.gatewayUrls);
    const quote = await client.createMeltQuote(toAddress, amountGrains, speed);
    if (quote.address !== toAddress || BigInt(quote.amount_grains) !== amountGrains) {
      throw new AttestationError("MeltQuote response does not match requested address/amount");
    }
    return quote;
  }
  /**
   * Submit a STARK-proven melt against `quote`.
   *
   * - M1: Charges ONLY `payout + fee_reserve` (`MeltRequest.fee = 0`, matching upstream `scruple-cash-wallet`)!
   * - M2: Durably persists HD counters, `PENDING_MELT` input state, and `PendingMeltRecord` WAL BEFORE broadcast!
   * - C1 & C2: Verifies quorum settlement and Merkle inclusion proofs for all change/refund outputs!
   */
  async melt(federationId, quote, options) {
    return this.mutex.run(async () => {
      const rec = this.requireFederation(federationId);
      const client = this.makeClient(rec.gatewayUrls);
      const parsedDest = await parseAddress(quote.address, this.network);
      const payoutGrains = BigInt(quote.amount_grains);
      const feeReserveGrains = BigInt(quote.fee_reserve_grains);
      const meltFee = 0n;
      const totalRequired = payoutGrains + feeReserveGrains;
      const refundMode = options?.refundMode ?? "pathA";
      const { treeId: inTreeId, selected } = this.selectUnspentBearerNotes(
        federationId,
        totalRequired
      );
      const totalIn = selected.reduce((acc, n) => acc + n.amount, 0n);
      const changeGrains = totalIn - totalRequired;
      const outTreeId = rec.info.trees.active_tree_id;
      const { anchorRootHex, siblingsList } = await this.fetchConsistentInputPaths(
        federationId,
        inTreeId,
        selected.map((n) => ({ leafIndex: n.leafIndex, commitmentHex: n.commitmentHex }))
      );
      const changeOutputs = [];
      const pendingChangeNotes = [];
      if (changeGrains > 0n) {
        const counter = await this.allocateNoteCounter(federationId, outTreeId);
        const derived = await deriveEcashNoteSecret(
          this.masterSeedHex,
          federationId,
          outTreeId,
          counter
        );
        const hint = await encryptRecoveryHint(derived.secretHex, changeGrains, BEARER_LOCK_HASH_HEX);
        changeOutputs.push({
          amount: changeGrains,
          lockHashHex: BEARER_LOCK_HASH_HEX,
          noteIdHex: derived.noteIdHex,
          recoveryHint: hint
        });
        pendingChangeNotes.push({
          amount: changeGrains,
          secretHex: derived.secretHex,
          noteIdHex: derived.noteIdHex,
          lockHashHex: BEARER_LOCK_HASH_HEX,
          hdCounter: counter
        });
      }
      let refundNoteIdHex;
      let refundLockHashHex;
      let refundRecoveryHint = void 0;
      let pendingRefundNote = void 0;
      if (refundMode === "pathB") {
        const meltAmount = payoutGrains + feeReserveGrains;
        const rCounter = await this.allocateNoteCounter(federationId, outTreeId);
        const rDerived = await deriveEcashNoteSecret(
          this.masterSeedHex,
          federationId,
          outTreeId,
          rCounter
        );
        refundNoteIdHex = rDerived.noteIdHex;
        refundLockHashHex = BEARER_LOCK_HASH_HEX;
        refundRecoveryHint = await encryptRecoveryHint(
          rDerived.secretHex,
          meltAmount,
          BEARER_LOCK_HASH_HEX
        );
        pendingRefundNote = {
          amount: meltAmount,
          secretHex: rDerived.secretHex,
          noteIdHex: rDerived.noteIdHex,
          lockHashHex: BEARER_LOCK_HASH_HEX,
          hdCounter: rCounter
        };
      }
      const requestId = `melt_${randomHex(16)}`;
      const pendingRecord = {
        federationId: federationId.toLowerCase(),
        requestId,
        quoteId: quote.quote_id,
        address: quote.address,
        payoutGrains,
        feeReserveGrains,
        feeGrains: meltFee,
        refundMode,
        inTreeId,
        outTreeId,
        inputNullifiers: selected.map((n) => n.nullifierHex),
        state: "PENDING",
        changeNotes: pendingChangeNotes,
        refundNote: pendingRefundNote,
        createdAtUnix: Math.floor(Date.now() / 1e3)
      };
      const lockedNfs = new Set(pendingRecord.inputNullifiers);
      for (const n of this.notes) {
        if (lockedNfs.has(n.nullifierHex)) n.state = "PENDING_MELT";
      }
      this.pendingMelts.set(quote.quote_id, pendingRecord);
      await this.save();
      const meltReq = await prepareAndProveMelt({
        federationId,
        requestId,
        quoteId: quote.quote_id,
        inTreeId,
        outTreeId,
        anchorRootHex,
        targetAddrVersion: parsedDest.version,
        targetAddrHashHex: parsedDest.addrHashHex,
        payoutGrains,
        feeReserveGrains,
        feeGrains: meltFee,
        inputs: selected.map((n, idx) => ({
          amount: n.amount,
          lockHashHex: n.lockHashHex,
          secretHex: n.secretHex,
          leafIndex: n.leafIndex,
          merkleSiblingsHex: siblingsList[idx],
          lockAuth: { mode: "bearer" }
        })),
        changeOutputs,
        refundNoteIdHex,
        refundLockHashHex,
        refundRecoveryHint
      });
      const resp = await client.submitMelt(meltReq);
      if (resp.quote_id !== quote.quote_id || resp.request_id !== requestId) {
        throw new AttestationError("MeltResponse quote_id/request_id mismatch");
      }
      pendingRecord.state = resp.state;
      if (resp.l1_txid) pendingRecord.l1Txid = resp.l1_txid;
      if (resp.state === "CONFIRMED" || resp.state === "REFUNDED") {
        await this.verifyAndSettlePendingMelt(
          pendingRecord,
          resp.state,
          resp.change_leaf_indices,
          resp.refund_leaf_index ?? void 0,
          /* requireQuorumCrossCheck */
          rec.gatewayUrls.length > 1
        );
      }
      await this.save();
      this.emit("melt:submitted", { federationId, quoteId: quote.quote_id, response: resp });
      return resp;
    });
  }
  /**
   * Poll a melt quote across `N - M + 1` guardians (C2), verify quote binding against the local
   * `PendingMeltRecord`, and verify Merkle inclusion proofs for all change/refund leaves (C1).
   */
  async pollMeltQuote(federationId, quoteId) {
    return this.mutex.run(async () => {
      const rec = this.requireFederation(federationId);
      const client = this.makeClient(rec.gatewayUrls);
      const quote = await client.getMeltQuoteQuorum(quoteId, readQuorumSize(rec.info));
      const pending = this.pendingMelts.get(quoteId);
      if (pending) {
        if (quote.quote_id !== pending.quoteId || quote.address !== pending.address || BigInt(quote.amount_grains) !== pending.payoutGrains || BigInt(quote.fee_reserve_grains) !== pending.feeReserveGrains) {
          throw new AttestationError(
            `MeltQuote ${quoteId} settlement fields do not match local PendingMeltRecord`
          );
        }
        pending.state = quote.state;
        if (quote.l1_txid) pending.l1Txid = quote.l1_txid;
        if (quote.state === "CONFIRMED" || quote.state === "REFUNDED") {
          await this.verifyAndSettlePendingMelt(
            pending,
            quote.state,
            quote.change_leaf_indices,
            quote.refund_leaf_index ?? void 0,
            /* requireQuorumCrossCheck */
            false
            // already quorum-verified above
          );
        }
        await this.save();
      }
      return quote;
    });
  }
  async watchMeltQuote(federationId, quoteId, options) {
    const interval = options?.pollIntervalMs ?? 5e3;
    const deadline = Date.now() + (options?.timeoutMs ?? 6e5);
    while (Date.now() < deadline) {
      const quote = await this.pollMeltQuote(federationId, quoteId);
      options?.onUpdate?.(quote);
      if (quote.state === "CONFIRMED" || quote.state === "REFUNDED" || quote.state === "EXPIRED") {
        return quote;
      }
      await new Promise((r) => setTimeout(r, interval));
    }
    throw new ScrupleError("WATCH_TIMEOUT", `Timed out waiting for melt quote ${quoteId}`);
  }
  async verifyAndSettlePendingMelt(pending, finalState, changeLeafIndices, refundLeafIndex, requireQuorumCrossCheck) {
    const rec = this.requireFederation(pending.federationId);
    const client = this.makeClient(rec.gatewayUrls);
    const quorum = readQuorumSize(rec.info);
    if (requireQuorumCrossCheck) {
      const q = await client.getMeltQuoteQuorum(pending.quoteId, quorum);
      if (q.state !== finalState || q.quote_id !== pending.quoteId || q.address !== pending.address || BigInt(q.amount_grains) !== pending.payoutGrains || BigInt(q.fee_reserve_grains) !== pending.feeReserveGrains) {
        throw new AttestationError(
          `Melt settlement quorum cross-check failed for quote ${pending.quoteId}`
        );
      }
    }
    const lockedNfs = new Set(pending.inputNullifiers);
    if (finalState === "CONFIRMED") {
      if (changeLeafIndices.length !== pending.changeNotes.length) {
        throw new AttestationError(
          `CONFIRMED melt returned ${changeLeafIndices.length} change_leaf_indices, expected ${pending.changeNotes.length}`
        );
      }
      const verifiedChanges = [];
      for (let i = 0; i < pending.changeNotes.length; i++) {
        const c = pending.changeNotes[i];
        const leafIndex = changeLeafIndices[i];
        const prim = await computeNotePrimitives({
          federationId: pending.federationId,
          treeId: pending.outTreeId,
          amountGrains: c.amount,
          lockHashHex: c.lockHashHex,
          secretHex: c.secretHex
        });
        await this.verifyOutputLeafInclusions(pending.federationId, pending.outTreeId, [
          { leafIndex, commitmentHex: prim.commitmentHex }
        ]);
        verifiedChanges.push({ leafIndex, spec: c });
      }
      for (const n of this.notes) {
        if (lockedNfs.has(n.nullifierHex)) n.state = "SPENT";
      }
      for (const vc of verifiedChanges) {
        await this.addNoteIfMissing(pending.federationId, pending.outTreeId, vc.leafIndex, vc.spec);
      }
    } else if (finalState === "REFUNDED") {
      if (pending.refundMode === "pathB") {
        if (!pending.refundNote || refundLeafIndex === void 0 || refundLeafIndex === null) {
          throw new AttestationError(
            `Path B REFUNDED melt ${pending.quoteId} is missing refund_leaf_index; refusing unsafe fallback`
          );
        }
        if (changeLeafIndices.length !== pending.changeNotes.length) {
          throw new AttestationError(
            `Path B REFUNDED melt returned ${changeLeafIndices.length} change_leaf_indices, expected ${pending.changeNotes.length}`
          );
        }
        const rPrim = await computeNotePrimitives({
          federationId: pending.federationId,
          treeId: pending.outTreeId,
          amountGrains: pending.refundNote.amount,
          lockHashHex: pending.refundNote.lockHashHex,
          secretHex: pending.refundNote.secretHex
        });
        await this.verifyOutputLeafInclusions(pending.federationId, pending.outTreeId, [
          { leafIndex: refundLeafIndex, commitmentHex: rPrim.commitmentHex }
        ]);
        for (let i = 0; i < pending.changeNotes.length; i++) {
          const c = pending.changeNotes[i];
          const leafIndex = changeLeafIndices[i];
          const cPrim = await computeNotePrimitives({
            federationId: pending.federationId,
            treeId: pending.outTreeId,
            amountGrains: c.amount,
            lockHashHex: c.lockHashHex,
            secretHex: c.secretHex
          });
          await this.verifyOutputLeafInclusions(pending.federationId, pending.outTreeId, [
            { leafIndex, commitmentHex: cPrim.commitmentHex }
          ]);
        }
        for (const n of this.notes) {
          if (lockedNfs.has(n.nullifierHex)) n.state = "SPENT";
        }
        await this.addNoteIfMissing(
          pending.federationId,
          pending.outTreeId,
          refundLeafIndex,
          pending.refundNote
        );
        for (let i = 0; i < pending.changeNotes.length; i++) {
          await this.addNoteIfMissing(
            pending.federationId,
            pending.outTreeId,
            changeLeafIndices[i],
            pending.changeNotes[i]
          );
        }
      } else {
        const nfs = [...pending.inputNullifiers];
        while (nfs.length % CHECKSTATE_PADDING_MULTIPLE !== 0) {
          nfs.push(randomHex(32));
        }
        const check = await client.checkStateQuorum(pending.inTreeId, nfs, quorum);
        for (let i = 0; i < pending.inputNullifiers.length; i++) {
          if (check.states[i] !== "UNSPENT") {
            throw new AttestationError(
              `Path A REFUNDED melt ${pending.quoteId}: nullifier ${i} state is ${check.states[i]} (expected UNSPENT)`
            );
          }
        }
        for (const n of this.notes) {
          if (lockedNfs.has(n.nullifierHex)) n.state = "UNSPENT";
        }
      }
    }
    this.pendingMelts.delete(pending.quoteId);
    this.emit("melt:settled", {
      federationId: pending.federationId,
      quoteId: pending.quoteId,
      state: finalState
    });
  }
  async addNoteIfMissing(federationId, treeId, leafIndex, spec) {
    const prim = await computeNotePrimitives({
      federationId,
      treeId,
      amountGrains: spec.amount,
      lockHashHex: spec.lockHashHex,
      secretHex: spec.secretHex
    });
    if (this.notes.some((n) => n.nullifierHex === prim.nullifierHex)) return;
    this.notes.push({
      federationId: federationId.toLowerCase(),
      treeId,
      leafIndex,
      amount: spec.amount,
      secretHex: spec.secretHex,
      noteIdHex: prim.noteIdHex,
      commitmentHex: prim.commitmentHex,
      nullifierHex: prim.nullifierHex,
      lockHashHex: spec.lockHashHex,
      state: "UNSPENT",
      hdCounter: spec.hdCounter
    });
  }
  // ---- Post-Quantum BLAKE3 + SQIsign HTLCs (M4 Hardened) ----
  /** Create an HTLC invoice and atomically persist the secret preimage keyed by `htlcDigestHex` (M4). */
  async createHtlcInvoice(federationId, amountGrains) {
    return this.mutex.run(async () => {
      if (amountGrains <= 0n || amountGrains >= MAX_NOTE_AMOUNT_EXCLUSIVE2) {
        throw new ScrupleError("INVALID_AMOUNT", "HTLC invoice amount must be in 1..2^62-1 grains");
      }
      this.requireFederation(federationId);
      const preimageHex = randomHex(32);
      const htlcDigestHex = await computeHtlcDigest(preimageHex);
      const receiverPkHex = await this.getLockPubkeyHex();
      this.htlcSecrets.set(htlcDigestHex.toLowerCase(), {
        federationId: federationId.toLowerCase(),
        htlcDigestHex: htlcDigestHex.toLowerCase(),
        preimageHex,
        amountGrains,
        createdAtUnix: Math.floor(Date.now() / 1e3)
      });
      await this.save();
      return {
        invoice: {
          federationId: federationId.toLowerCase(),
          amountGrains,
          htlcDigestHex,
          receiverPkHex
        },
        preimageHex
      };
    });
  }
  /** Retrieve a previously persisted HTLC preimage by its `htlcDigestHex`. */
  getHtlcPreimage(htlcDigestHex) {
    return this.htlcSecrets.get(htlcDigestHex.toLowerCase())?.preimageHex ?? null;
  }
  /**
   * Create an HTLC-locked note using a strictly ML-DSA-65 root-attested `epoch_timestamp` (M4).
   */
  async createHtlcNote(federationId, amountGrains, htlcDigestHex, receiverPkHex, locktimeSecsFromNow, options) {
    if (amountGrains <= 0n || amountGrains >= MAX_NOTE_AMOUNT_EXCLUSIVE2) {
      throw new ScrupleError("INVALID_AMOUNT", "HTLC note amount must be in 1..2^62-1 grains");
    }
    if (locktimeSecsFromNow <= 0n) {
      throw new ScrupleError("INVALID_LOCKTIME", "HTLC locktimeSecsFromNow must be > 0");
    }
    await this.syncFederation(federationId);
    const rec = this.requireFederation(federationId);
    if (rec.attestedEpochTimestamp <= 0) {
      throw new AttestationError(
        `Federation ${federationId} has no ML-DSA-65 root-attested epoch_timestamp`
      );
    }
    const baseTs = BigInt(rec.attestedEpochTimestamp);
    const locktime = baseTs + locktimeSecsFromNow;
    if (locktime > 0xffffffffffffffffn || locktime <= baseTs) {
      throw new ScrupleError("INVALID_LOCKTIME", "HTLC locktime u64 overflow");
    }
    const userKp = await this.getUserLockKeypair();
    const lock = {
      kind: "htlc",
      htlcDigestHex,
      receiverPkHex,
      locktime,
      refundPkHex: userKp.pubkeyHex
    };
    const encoded = await encodeLockDescriptor(lock);
    const send = await this.sendLockedInternal(federationId, amountGrains, {
      lockHashHex: encoded.lockHashHex,
      lockDescHex: encoded.lockDescHex,
      memo: options?.memo
    });
    return { send, locktime, lockHashHex: encoded.lockHashHex };
  }
  /**
   * Verify an incoming HTLC token's lock terms, ML-DSA-65 attested locktime safety margin (M4),
   * Merkle inclusion proof, and quorum `UNSPENT` state before forwarding a cross-federation leg.
   */
  async verifyIncomingHtlc(tokenStr, params) {
    const decoded = await decodeEcashToken(tokenStr);
    const fedId = decoded.federationId.toLowerCase();
    if (fedId !== params.expectedFederationId.toLowerCase() || decoded.notes.length !== 1) {
      throw new ScrupleError("INVALID_HTLC", "HTLC token federation or note count mismatch");
    }
    const note = decoded.notes[0];
    if (note.amount < params.minAmountGrains) {
      throw new ScrupleError("INVALID_HTLC", "HTLC note amount below expected minimum");
    }
    const myPk = await this.getLockPubkeyHex();
    if (!note.lock || note.lock.kind !== "htlc" || note.lock.htlcDigestHex.toLowerCase() !== params.expectedHtlcDigestHex.toLowerCase() || note.lock.receiverPkHex.toLowerCase() !== myPk.toLowerCase()) {
      throw new ScrupleError("INVALID_HTLC", "HTLC lock descriptor does not match expected terms");
    }
    await this.syncFederation(fedId);
    const rec = this.requireFederation(fedId);
    verifyHtlcLocktimeMargin(
      note.lock.locktime,
      BigInt(rec.attestedEpochTimestamp),
      params.outgoingLocktimeSecs,
      params.minMarginSecs ?? MIN_HTLC_LOCKTIME_MARGIN_SECS
    );
    const prim = await computeNotePrimitives({
      federationId: fedId,
      treeId: note.treeId,
      amountGrains: note.amount,
      lockHashHex: note.lockHashHex,
      secretHex: note.secretHex
    });
    await this.verifyOutputLeafInclusions(fedId, note.treeId, [
      { leafIndex: note.leafIndex, commitmentHex: prim.commitmentHex }
    ]);
    const client = this.makeClient(rec.gatewayUrls);
    const nfs = [prim.nullifierHex];
    while (nfs.length % CHECKSTATE_PADDING_MULTIPLE !== 0) nfs.push(randomHex(32));
    const check = await client.checkStateQuorum(note.treeId, nfs, readQuorumSize(rec.info));
    if (check.states[0] !== "UNSPENT") {
      throw new ScrupleError("INVALID_HTLC", `Incoming HTLC note state is ${check.states[0]}`);
    }
    return decoded;
  }
  async claimHtlc(tokenStr, preimageHex) {
    return this.receive(tokenStr, { htlcPreimageHex: preimageHex });
  }
  async refundHtlc(tokenStr) {
    return this.receive(tokenStr, { refund: true });
  }
  // ---- Quorum Seed Restore, Crash Recovery & Tree Migration (C1, H1, M7) ----
  /**
   * Privacy-preserving BIP-39 deterministic seed recovery (`POST /v1/restore` + quorum `/v1/checkstate`
   * + MANDATORY Merkle inclusion verification against ML-DSA-65 attested roots) (C1, H1, M7).
   */
  async restoreFromSeed(federationId, options) {
    return this.mutex.run(async () => {
      const rec = this.requireFederation(federationId);
      const client = this.makeClient(rec.gatewayUrls);
      const quorum = readQuorumSize(rec.info);
      const fedId = federationId.toLowerCase();
      const gapLimit = options?.gapLimit ?? DEFAULT_RESTORE_GAP_LIMIT;
      const treeIds = [
        rec.info.trees.active_tree_id,
        ...rec.info.trees.retired_trees.map((t) => t.tree_id)
      ];
      const recoveredNotes = [];
      let recoveredGrains = 0n;
      for (const treeId of treeIds) {
        let counter = 0;
        let consecutiveEmpty = 0;
        let maxFoundCounter = -1;
        while (consecutiveEmpty < gapLimit) {
          const batchSize = Math.min(gapLimit - consecutiveEmpty, RESTORE_PADDING_MULTIPLE);
          const derivedBatch = [];
          for (let i = 0; i < batchSize; i++) {
            const d = await deriveEcashNoteSecret(this.masterSeedHex, fedId, treeId, counter);
            derivedBatch.push({ counter, secretHex: d.secretHex, hintTagHex: d.hintTagHex });
            counter++;
          }
          const tags = derivedBatch.map((d) => d.hintTagHex);
          while (tags.length % RESTORE_PADDING_MULTIPLE !== 0) {
            tags.push(randomHex(16));
          }
          const resp = await client.restoreHintsMultiGuardian(tags, quorum);
          const byTag = new Map(derivedBatch.map((d) => [d.hintTagHex.toLowerCase(), d]));
          const matchedCandidates = [];
          for (const entry of resp.hints) {
            if (entry.tree_id !== treeId) continue;
            const match = byTag.get(entry.tag.toLowerCase());
            if (!match) continue;
            try {
              const pt = await decryptRecoveryHint(match.secretHex, entry.ciphertext);
              const prim = await computeNotePrimitives({
                federationId: fedId,
                treeId,
                amountGrains: pt.amountGrains,
                lockHashHex: pt.lockHashHex,
                secretHex: match.secretHex
              });
              matchedCandidates.push({
                counter: match.counter,
                leafIndex: entry.leaf_index,
                amountGrains: pt.amountGrains,
                lockHashHex: pt.lockHashHex,
                secretHex: match.secretHex,
                noteIdHex: prim.noteIdHex,
                commitmentHex: prim.commitmentHex,
                nullifierHex: prim.nullifierHex
              });
              if (match.counter > maxFoundCounter) maxFoundCounter = match.counter;
            } catch {
            }
          }
          if (matchedCandidates.length === 0) {
            consecutiveEmpty += batchSize;
            continue;
          }
          consecutiveEmpty = 0;
          const nfs = matchedCandidates.map((c) => c.nullifierHex);
          while (nfs.length % CHECKSTATE_PADDING_MULTIPLE !== 0) {
            nfs.push(randomHex(32));
          }
          const check = await client.checkStateQuorum(treeId, nfs, quorum);
          for (let i = 0; i < matchedCandidates.length; i++) {
            if (check.states[i] !== "UNSPENT") continue;
            const c = matchedCandidates[i];
            if (this.notes.some((n) => n.nullifierHex === c.nullifierHex)) continue;
            await this.verifyOutputLeafInclusions(fedId, treeId, [
              { leafIndex: c.leafIndex, commitmentHex: c.commitmentHex }
            ]);
            const note = {
              federationId: fedId,
              treeId,
              leafIndex: c.leafIndex,
              amount: c.amountGrains,
              secretHex: c.secretHex,
              noteIdHex: c.noteIdHex,
              commitmentHex: c.commitmentHex,
              nullifierHex: c.nullifierHex,
              lockHashHex: c.lockHashHex,
              state: "UNSPENT",
              hdCounter: c.counter
            };
            this.notes.push(note);
            recoveredNotes.push(note);
            recoveredGrains += c.amountGrains;
          }
        }
        const key = `${fedId}:${treeId}`;
        const minSafeNext = maxFoundCounter >= 0 ? maxFoundCounter + 1 + RESTORE_SAFETY_MARGIN : 0;
        const existing = this.noteCounters.get(key) ?? 0;
        if (minSafeNext > existing) {
          this.noteCounters.set(key, minSafeNext);
        }
      }
      await this.save();
      return { recoveredNotes, recoveredGrains };
    });
  }
  /** Reconcile pending melts & verify note nullifier states via multi-guardian quorum (H1). */
  async recoverPending(federationId) {
    let settledMelts = 0;
    const meltQuotes = [...this.pendingMelts.values()].filter(
      (m) => !federationId || m.federationId.toLowerCase() === federationId.toLowerCase()
    );
    for (const m of meltQuotes) {
      const q = await this.pollMeltQuote(m.federationId, m.quoteId);
      if (q.state === "CONFIRMED" || q.state === "REFUNDED") settledMelts++;
    }
    for (const s of [...this.pendingSends.values()]) {
      if (s.completed) continue;
      if (federationId && s.federationId.toLowerCase() !== federationId.toLowerCase()) continue;
      await this.mutex.run(() => this.finishSend(s.requestId)).catch(() => void 0);
    }
    let reconciledNotes = 0;
    await this.mutex.run(async () => {
      const reserved = new Set(
        [...this.pendingSends.values()].filter((s) => !s.completed).flatMap((s) => s.inputNullifiers)
      );
      const byFedTree = /* @__PURE__ */ new Map();
      for (const n of this.notes) {
        if (reserved.has(n.nullifierHex)) continue;
        if (n.state !== "UNSPENT" && n.state !== "PENDING_SEND") continue;
        if (federationId && n.federationId.toLowerCase() !== federationId.toLowerCase()) continue;
        const key = `${n.federationId}:${n.treeId}`;
        const arr = byFedTree.get(key) ?? [];
        arr.push(n);
        byFedTree.set(key, arr);
      }
      for (const [key, group] of byFedTree.entries()) {
        const [fedId, treeIdStr] = key.split(":");
        const treeId = Number(treeIdStr);
        const rec = this.requireFederation(fedId);
        const client = this.getClientForFederation(fedId);
        const nfs = group.map((n) => n.nullifierHex);
        while (nfs.length % CHECKSTATE_PADDING_MULTIPLE !== 0) {
          nfs.push(randomHex(32));
        }
        const check = await client.checkStateQuorum(treeId, nfs, readQuorumSize(rec.info));
        for (let i = 0; i < group.length; i++) {
          if (check.states[i] === "SPENT") {
            group[i].state = "SPENT";
            reconciledNotes++;
          } else if (check.states[i] === "UNSPENT" && group[i].state === "PENDING_SEND") {
            group[i].state = "UNSPENT";
            reconciledNotes++;
          }
        }
      }
      await this.save();
    });
    return { settledMelts, reconciledNotes };
  }
  async migrateRetiredTrees(federationId) {
    const rec = this.requireFederation(federationId);
    const activeTreeId = rec.info.trees.active_tree_id;
    const retiredTreeIds = [
      ...new Set(
        this.notes.filter(
          (n) => n.federationId.toLowerCase() === federationId.toLowerCase() && n.state === "UNSPENT" && n.treeId !== activeTreeId && n.lockHashHex.toLowerCase() === BEARER_LOCK_HASH_HEX
        ).map((n) => n.treeId)
      )
    ];
    const migrated = [];
    for (const oldTreeId of retiredTreeIds) {
      while (true) {
        const note = await this.consolidateNotes(federationId, oldTreeId);
        if (!note) break;
        migrated.push(note);
      }
    }
    return migrated;
  }
  async save() {
    const state = {
      version: 1,
      network: this.network,
      masterSeedHex: this.masterSeedHex,
      federations: Object.fromEntries(this.federations.entries()),
      noteCounters: Object.fromEntries(this.noteCounters.entries()),
      mintClaimCounters: Object.fromEntries(this.mintClaimCounters.entries()),
      notes: this.notes.map((n) => ({ ...n, amount: n.amount.toString() })),
      pendingMintQuotes: [...this.pendingMintQuotes.values()].map((q) => ({
        ...q,
        amountGrains: q.amountGrains.toString()
      })),
      pendingMelts: [...this.pendingMelts.values()].map((m) => ({
        ...m,
        payoutGrains: m.payoutGrains.toString(),
        feeReserveGrains: m.feeReserveGrains.toString(),
        feeGrains: m.feeGrains.toString(),
        changeNotes: m.changeNotes.map((c) => ({ ...c, amount: c.amount.toString() })),
        refundNote: m.refundNote ? { ...m.refundNote, amount: m.refundNote.amount.toString() } : void 0
      })),
      htlcSecrets: [...this.htlcSecrets.values()].map((h) => ({
        ...h,
        amountGrains: h.amountGrains.toString()
      })),
      pendingSends: [...this.pendingSends.values()].map((s) => ({
        ...s,
        amountGrains: s.amountGrains.toString(),
        feeGrains: s.feeGrains.toString(),
        change: s.change ? { ...s.change, amount: s.change.amount.toString() } : void 0
      }))
    };
    await this.storage.set(this.storageKey, JSON.stringify(state));
  }
};

export { BEARER_LOCK_HASH_HEX, CHECKSTATE_PADDING_MULTIPLE, DEFAULT_RESTORE_GAP_LIMIT, EcashWallet, MAX_MINT_RESPONSE_BYTES, MAX_REASONABLE_SWAP_FEE_GRAINS, MAX_SWAP_INPUTS, MAX_SWAP_OUTPUTS, MIN_HTLC_LOCKTIME_MARGIN_SECS, RESTORE_PADDING_MULTIPLE, RESTORE_SAFETY_MARGIN, SUBTREE_BUCKET_SIZE, ScrupleMintClient, verifyHtlcLocktimeMargin };
