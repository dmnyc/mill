import type { ScrupleNetwork } from '../keystore/migrations';
import { getExtensionUrl } from '../lib/ext';
import initWasm, {
  build_and_sign_tx,
  decode_tx,
  derive_address_info,
  format_bech32m_address,
  generate_mnemonic,
  mnemonic_to_seed_hex,
  sign_signed_message,
  validate_address,
  validate_mnemonic,
  verify_signed_message,
  wasm_version,
} from '../wasm/scruple-wasm/scruple_wasm';
import wasmUrl from '../wasm/scruple-wasm/scruple_wasm_bg.wasm?url';

export interface WasmDerivedAddressInfo {
  index: number;
  chain: 'receive' | 'change';
  network: ScrupleNetwork;
  pubkeyHex: string;
  addrHashHex: string;
  address: string;
  legacyAddress: string;
}

export interface WasmAddressValidation {
  valid: boolean;
  network: ScrupleNetwork | null;
  version: number | null;
  addrHashHex: string | null;
  isLegacy: boolean;
  canonicalAddress: string | null;
  error: string | null;
}

export interface WasmSignedMessage {
  pubkeyHex: string;
  sigHex: string;
}

export interface WasmSpendInputSpec {
  height: number;
  txIndex: number;
  outIndex: number;
  txidHex: string;
  amountGrains: string;
  addrHashHex: string;
  hdIndex: number;
  isCoinbase?: boolean;
}

export interface WasmSpendOutputSpec {
  address: string;
  amountGrains: string;
}

export interface WasmBuildAndSignTxRequest {
  network: ScrupleNetwork;
  masterSeedHex: string;
  inputs: WasmSpendInputSpec[];
  outputs: WasmSpendOutputSpec[];
  changeAddress: string;
  feeRateGrainsPerByte?: number;
  explicitFeeGrains?: string;
}

export interface WasmBuiltSignedTx {
  txid: string;
  wtxid: string;
  sighash: string;
  rawTxHex: string;
  sizeBytes: number;
  feeGrains: string;
  changeGrains: string;
  inputsCount: number;
  outputsCount: number;
}

export interface WasmDecodedTxSummary {
  txid: string;
  wtxid: string;
  isCoinbase: boolean;
  coinbaseHeight: number | null;
  inputsCount: number;
  outputsCount: number;
  authCount: number;
  sizeBytes: number;
}

let initPromise: Promise<void> | null = null;

function isNodeRuntime(): boolean {
  return (
    typeof process !== 'undefined' &&
    typeof process.versions === 'object' &&
    typeof process.versions.node === 'string'
  );
}

/**
 * Lazily initialize the `scruple-wasm` WebAssembly module once per runtime context
 * (Chrome MV3 offscreen document, Firefox MV3 background script, or Node/Vitest).
 */
export async function ensureScrupleWasm(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      if (isNodeRuntime()) {
        // Dynamically load from disk in Node/Vitest without pulling node:fs into browser bundles.
        const fsSpec = ['node', 'fs/promises'].join(':');
        const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
          readFile: (path: URL) => Promise<Uint8Array>;
        };
        const diskUrl = new URL('../wasm/scruple-wasm/scruple_wasm_bg.wasm', import.meta.url);
        const bytes = await fsMod.readFile(diskUrl);
        await initWasm({ module_or_path: bytes });
      } else {
        const resolvedWasmUrl = wasmUrl.startsWith('http://') || wasmUrl.startsWith('https://')
          ? wasmUrl
          : getExtensionUrl(wasmUrl.replace(/^\//, ''));
        await initWasm({ module_or_path: resolvedWasmUrl });
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

export async function getScrupleWasmVersion(): Promise<string> {
  await ensureScrupleWasm();
  return wasm_version();
}

export async function generateBip39Words(): Promise<string[]> {
  await ensureScrupleWasm();
  const phrase = generate_mnemonic();
  return phrase.trim().split(/\s+/);
}

export async function isValidBip39Mnemonic(wordsOrPhrase: string | string[]): Promise<boolean> {
  await ensureScrupleWasm();
  const phrase = Array.isArray(wordsOrPhrase)
    ? wordsOrPhrase.map((w) => w.trim().toLowerCase()).filter(Boolean).join(' ')
    : wordsOrPhrase.trim().toLowerCase().replace(/\s+/g, ' ');
  return validate_mnemonic(phrase);
}

export async function mnemonicToMasterSeedHex(wordsOrPhrase: string | string[]): Promise<string> {
  await ensureScrupleWasm();
  const phrase = Array.isArray(wordsOrPhrase)
    ? wordsOrPhrase.map((w) => w.trim().toLowerCase()).filter(Boolean).join(' ')
    : wordsOrPhrase.trim().toLowerCase().replace(/\s+/g, ' ');
  return mnemonic_to_seed_hex(phrase);
}

export async function deriveScrupleAddress(
  masterSeedHex: string,
  index: number,
  network: ScrupleNetwork,
): Promise<WasmDerivedAddressInfo> {
  await ensureScrupleWasm();
  const json = derive_address_info(masterSeedHex, index, network);
  return JSON.parse(json) as WasmDerivedAddressInfo;
}

export async function formatScrupleBech32m(
  network: ScrupleNetwork,
  version: number,
  addrHashHex: string,
): Promise<string> {
  await ensureScrupleWasm();
  return format_bech32m_address(network, version, addrHashHex);
}

export async function validateScrupleAddress(
  address: string,
  expectedNetwork?: ScrupleNetwork,
): Promise<WasmAddressValidation> {
  await ensureScrupleWasm();
  const json = validate_address(address, expectedNetwork ?? null);
  return JSON.parse(json) as WasmAddressValidation;
}

/**
 * Sign a page-supplied message. The signature is over
 * `BLAKE3("scruple-signed-message-v1" || msg)`, never over the raw bytes, so it can never
 * double as a transaction authorization. There is intentionally no raw-bytes signing helper.
 */
export async function signScrupleSignedMessage(
  masterSeedHex: string,
  index: number,
  msgHex: string,
): Promise<WasmSignedMessage> {
  await ensureScrupleWasm();
  const json = sign_signed_message(masterSeedHex, index, msgHex);
  return JSON.parse(json) as WasmSignedMessage;
}

export async function verifyScrupleSignedMessage(
  pubkeyHex: string,
  msgHex: string,
  sigHex: string,
): Promise<boolean> {
  await ensureScrupleWasm();
  return verify_signed_message(pubkeyHex, msgHex, sigHex);
}

export async function buildAndSignScrupleTx(
  request: WasmBuildAndSignTxRequest,
): Promise<WasmBuiltSignedTx> {
  await ensureScrupleWasm();
  const json = build_and_sign_tx(JSON.stringify(request));
  return JSON.parse(json) as WasmBuiltSignedTx;
}

export async function decodeScrupleTx(rawTxHex: string): Promise<WasmDecodedTxSummary> {
  await ensureScrupleWasm();
  const json = decode_tx(rawTxHex);
  return JSON.parse(json) as WasmDecodedTxSummary;
}
