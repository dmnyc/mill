// src/types/common.ts
var GRAINS_PER_XSL = 100000000n;
var DUST_FLOOR_GRAINS = 5000n;
var MIN_RELAY_FEE_PER_BYTE = 1n;
var MAX_TX_SIZE = 1e5;
var MAX_TX_IO = 1024;
var MAX_STANDARD_TX_OUTPUTS = 64;
var MAX_MULTISIG_KEYS = 15;
var ADDR_VERSION_SQISIGN_L1 = 1;
var ADDR_VERSION_MULTISIG_SQISIGN_L1 = 2;
var DEFAULT_GAP_LIMIT = 20;
var SQISIGN_PK_LEN = 83;
var SQISIGN_SIG_LEN = 176;
var SCRUPLE_SYMBOL = "\u2108";
var SCRUPLE_TICKER = "XSL";
var NETWORK_CONFIGS = {
  mainnet: {
    id: "mainnet",
    hrp: "xsl",
    rpcPort: 18332,
    p2pPort: 18333,
    coinbaseMaturity: 24,
    defaultMintUrl: "https://scruple.grownostr.org"
  },
  testnet: {
    id: "testnet",
    hrp: "txsl",
    rpcPort: 28332,
    p2pPort: 28333,
    coinbaseMaturity: 6,
    defaultMintUrl: "https://testmint.scruple.money"
  },
  devnet: {
    id: "devnet",
    hrp: "dxsl",
    rpcPort: 18332,
    p2pPort: 18333,
    coinbaseMaturity: 2
  }
};
function getNetworkConfig(network) {
  return NETWORK_CONFIGS[network];
}
function formatXsl(grains, options) {
  const negative = grains < 0n;
  const abs = negative ? -grains : grains;
  const whole = abs / GRAINS_PER_XSL;
  const frac = (abs % GRAINS_PER_XSL).toString().padStart(8, "0");
  let numStr;
  if (options?.fixedDecimals !== void 0) {
    const decimals = Math.max(0, Math.min(8, options.fixedDecimals));
    numStr = decimals === 0 ? whole.toString() : `${whole}.${frac.slice(0, decimals)}`;
  } else {
    const trimmed = frac.replace(/0+$/, "");
    numStr = trimmed.length > 0 ? `${whole}.${trimmed}` : whole.toString();
  }
  const signed = negative ? `-${numStr}` : numStr;
  if (options?.unicodeSymbol) return `${SCRUPLE_SYMBOL}${signed}`;
  if (options?.symbol) return `${signed} ${SCRUPLE_TICKER}`;
  return signed;
}
function parseXsl(input) {
  const cleaned = input.trim().replace(/^℈\s*/, "").replace(/\s*XSL$/i, "").replace(/_/g, "");
  if (!/^-?\d+(?:\.\d+)?$/.test(cleaned)) {
    throw new Error(`Invalid XSL amount: "${input}"`);
  }
  const negative = cleaned.startsWith("-");
  const unsigned = negative ? cleaned.slice(1) : cleaned;
  const [wholePart = "0", fracPart = ""] = unsigned.split(".");
  if (fracPart.length > 8) {
    throw new Error(`XSL amount "${input}" exceeds 8 decimal places (grain precision)`);
  }
  const grains = BigInt(wholePart) * GRAINS_PER_XSL + BigInt(fracPart.padEnd(8, "0"));
  return negative ? -grains : grains;
}
function toBigInt(value, label = "value") {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new Error(`${label} (${value}) is not a safe integer; pass bigint or string instead`);
    }
    return BigInt(value);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!/^-?\d+$/.test(trimmed)) {
      throw new Error(`Invalid integer string for ${label}: "${value}"`);
    }
    return BigInt(trimmed);
  }
  throw new Error(`Unsupported ${label} type`);
}
function randomBytes(length) {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}
function bytesToHex(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}
function hexToBytes(hex) {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error(`Invalid hex string (len=${clean.length})`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
function randomHex(byteLength) {
  return bytesToHex(randomBytes(byteLength));
}
var AsyncMutex = class {
  tail = Promise.resolve();
  async run(fn) {
    const prev = this.tail;
    let release;
    this.tail = new Promise((resolve) => {
      release = resolve;
    });
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
};
var TypedEventEmitter = class {
  listeners = /* @__PURE__ */ new Map();
  on(event, listener) {
    let set = this.listeners.get(event);
    if (!set) {
      set = /* @__PURE__ */ new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return () => this.off(event, listener);
  }
  off(event, listener) {
    this.listeners.get(event)?.delete(listener);
  }
  emit(event, payload) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch {
      }
    }
  }
};

export { ADDR_VERSION_MULTISIG_SQISIGN_L1, ADDR_VERSION_SQISIGN_L1, AsyncMutex, DEFAULT_GAP_LIMIT, DUST_FLOOR_GRAINS, GRAINS_PER_XSL, MAX_MULTISIG_KEYS, MAX_STANDARD_TX_OUTPUTS, MAX_TX_IO, MAX_TX_SIZE, MIN_RELAY_FEE_PER_BYTE, NETWORK_CONFIGS, SCRUPLE_SYMBOL, SCRUPLE_TICKER, SQISIGN_PK_LEN, SQISIGN_SIG_LEN, TypedEventEmitter, bytesToHex, formatXsl, getNetworkConfig, hexToBytes, parseXsl, randomBytes, randomHex, toBigInt };
