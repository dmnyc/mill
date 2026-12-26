import { NetworkError } from './chunk-XNGC5ALW.js';

// src/providers/http-limit.ts
function parseNetworkIdStrict(raw, sourceLabel) {
  if (typeof raw !== "string") {
    throw new NetworkError(`${sourceLabel} returned missing or non-string network`);
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "mainnet" || normalized === "testnet" || normalized === "devnet") {
    return normalized;
  }
  throw new NetworkError(
    `${sourceLabel} returned unknown network "${raw}" (expected mainnet, testnet, or devnet)`
  );
}
async function readResponseTextWithLimit(resp, maxBytes, label) {
  const clHeader = resp.headers.get("content-length");
  if (clHeader !== null) {
    const declared = Number(clHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      try {
        await resp.body?.cancel();
      } catch {
      }
      throw new NetworkError(
        `${label} response Content-Length (${declared} B) exceeds maximum allowed (${maxBytes} B)`,
        { status: resp.status }
      );
    }
  }
  if (!resp.body) {
    const text = await resp.text();
    const byteLen = new TextEncoder().encode(text).byteLength;
    if (byteLen > maxBytes) {
      throw new NetworkError(
        `${label} response body (${byteLen} B) exceeds maximum allowed (${maxBytes} B)`,
        { status: resp.status }
      );
    }
    return text;
  }
  const reader = resp.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => void 0);
        throw new NetworkError(
          `${label} response body exceeded maximum allowed size (${maxBytes} B)`,
          { status: resp.status }
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}
function parseOutPointLike(raw, label) {
  if (typeof raw === "string") {
    const parts = raw.trim().split(":");
    if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) {
      throw new NetworkError(`${label}: invalid outpoint string "${raw}"`);
    }
    return {
      height: BigInt(parts[0]),
      txIndex: Number(parts[1]),
      outIndex: Number(parts[2])
    };
  }
  if (raw && typeof raw === "object") {
    const o = raw;
    if ((typeof o.height === "number" || typeof o.height === "string") && typeof o.tx_index === "number" && typeof o.out_index === "number") {
      return {
        height: BigInt(o.height),
        txIndex: o.tx_index,
        outIndex: o.out_index
      };
    }
  }
  throw new NetworkError(`${label}: invalid outpoint payload`);
}

export { parseNetworkIdStrict, parseOutPointLike, readResponseTextWithLimit };
