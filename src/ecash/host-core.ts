/**
 * eCash wallet host: runs `@scruple/sdk` EcashWallet instances away from the engine.
 *
 * Runs inside a Chrome offscreen document, a Firefox Worker, or in-process under Node
 * (tests). The engine owns encryption and storage: it hands the host a decrypted state
 * blob on `open`, and the host writes every state change back through a `persist`
 * request that resolves only after the engine has durably stored it. That keeps the
 * SDK's persist-before-broadcast guarantees intact across the process boundary.
 *
 * Results crossing back to the engine have note secrets and seeds stripped.
 */
import { EcashWallet } from '@scruple/sdk/ecash';
import { initScrupleCrypto, type WasmInitSource } from '@scruple/sdk/crypto';
import { findClaimedTokens } from './claimed-tokens';
import type { StorageAdapter } from '@scruple/sdk/storage';
import { WireChannel, type WireTransport } from './wire';

export type EcashNetwork = 'mainnet' | 'testnet' | 'devnet';

export interface HostOpenParams {
  walletKey: string;
  network: EcashNetwork;
  masterSeedHex: string;
  /** Previously persisted state JSON, or null for a fresh eCash wallet. */
  stateJson: string | null;
}

export interface HostCallParams {
  walletKey: string;
  method: EcashHostMethod | EcashHostExtra;
  args: unknown[];
}

/** SDK wallet methods the engine may invoke. Anything else is refused. */
export const ECASH_HOST_METHODS = [
  'joinFederation',
  'syncFederation',
  'listFederations',
  'getBalances',
  'getBalance',
  'getLockPubkeyHex',
  'requestMintQuote',
  'pollMintQuote',
  'claimMintQuote',
  'consolidateNotes',
  'send',
  'listCompletedSends',
  'confirmSend',
  'inspectToken',
  'receive',
  'requestMeltQuote',
  'melt',
  'pollMeltQuote',
  'restoreFromSeed',
  'recoverPending',
  'migrateRetiredTrees',
] as const;
export type EcashHostMethod = (typeof ECASH_HOST_METHODS)[number];
/** Calls the host answers itself. */
export type EcashHostExtra = 'listNoteSummaries' | 'findClaimedTokens';

const SECRET_KEYS = new Set(['secretHex', 'masterSeedHex', 'secretKeyHex', 'preimageHex']);

/** Recursively drop secret material before a value leaves the host. */
export function stripSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (value && typeof value === 'object' && !(value instanceof Uint8Array)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SECRET_KEYS.has(k)) continue;
      out[k] = stripSecrets(v);
    }
    return out;
  }
  return value;
}

class EngineBackedStorage implements StorageAdapter {
  constructor(
    private readonly walletKey: string,
    private current: string | null,
    private readonly persist: (walletKey: string, json: string | null) => Promise<void>,
  ) {}

  async get(): Promise<string | null> {
    return this.current;
  }

  async set(_key: string, value: string): Promise<void> {
    await this.persist(this.walletKey, value);
    this.current = value;
  }

  async delete(): Promise<void> {
    await this.persist(this.walletKey, null);
    this.current = null;
  }
}

function seedOfState(stateJson: string): string | null {
  try {
    const parsed = JSON.parse(stateJson) as { masterSeedHex?: unknown };
    return typeof parsed.masterSeedHex === 'string' ? parsed.masterSeedHex.toLowerCase() : null;
  } catch {
    return null;
  }
}

interface OpenWallet {
  wallet: EcashWallet;
  unsubscribe: Array<() => void>;
}

const FORWARDED_EVENTS = [
  'federation:joined',
  'mint:claimed',
  'ecash:sent',
  'ecash:received',
  'melt:submitted',
  'melt:settled',
] as const;

export interface EcashHostCoreOptions {
  /** Where to load the SDK WebAssembly from (extension URL in browsers; omitted under Node). */
  wasmSource?: WasmInitSource;
  /** Override fetch (tests). */
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export class EcashHostCore {
  private readonly wallets = new Map<string, OpenWallet>();
  private readonly opening = new Map<string, Promise<void>>();
  private channel: WireChannel | null = null;
  private wasmReady: Promise<unknown> | null = null;

  constructor(private readonly options: EcashHostCoreOptions = {}) {}

  /** Attach to the engine over `transport`. */
  attach(transport: WireTransport): WireChannel {
    this.channel = new WireChannel(transport, (op, params) => this.handle(op, params));
    return this.channel;
  }

  private ensureWasm(): Promise<unknown> {
    if (!this.wasmReady) {
      this.wasmReady = initScrupleCrypto(this.options.wasmSource).catch((err) => {
        this.wasmReady = null;
        throw err;
      });
    }
    return this.wasmReady;
  }

  private persist = async (walletKey: string, json: string | null): Promise<void> => {
    if (!this.channel) throw new Error('eCash host is not attached to the engine');
    await this.channel.request('persist', { walletKey, json });
  };

  async handle(op: string, params: unknown): Promise<unknown> {
    switch (op) {
      case 'ping':
        return { ok: true };
      case 'open':
        await this.open(params as HostOpenParams);
        return { ok: true };
      case 'close':
        this.close((params as { walletKey: string }).walletKey);
        return { ok: true };
      case 'closeAll':
        this.closeAll();
        return { ok: true };
      case 'call':
        return this.call(params as HostCallParams);
      default:
        throw new Error(`Unsupported eCash host operation: ${op}`);
    }
  }

  private async open(params: HostOpenParams): Promise<void> {
    const { walletKey } = params;
    if (this.wallets.has(walletKey)) return;
    const inflight = this.opening.get(walletKey);
    if (inflight) return inflight;
    const run = this.openInternal(params).finally(() => this.opening.delete(walletKey));
    this.opening.set(walletKey, run);
    return run;
  }

  private async openInternal(params: HostOpenParams): Promise<void> {
    const { walletKey, network, masterSeedHex, stateJson } = params;
    if (!/^[0-9a-f]{128}$/i.test(masterSeedHex)) {
      throw new Error('eCash host requires a 64-byte master seed');
    }
    if (stateJson !== null && seedOfState(stateJson) !== masterSeedHex.toLowerCase()) {
      throw new Error('Stored eCash state does not belong to this wallet');
    }
    await this.ensureWasm();

    const storage = new EngineBackedStorage(walletKey, stateJson, this.persist);
    const walletOptions = {
      network,
      storage,
      storageKey: walletKey,
      fetch: this.options.fetchImpl,
      timeoutMs: this.options.timeoutMs,
    };
    const wallet =
      stateJson === null
        ? await EcashWallet.fromMasterSeed(masterSeedHex.toLowerCase(), walletOptions)
        : await EcashWallet.load(walletOptions);
    if (!wallet) throw new Error('Failed to load eCash wallet state');

    const unsubscribe = FORWARDED_EVENTS.map((name) =>
      wallet.on(name, (payload: unknown) => {
        this.channel?.emit('wallet', { walletKey, name, payload: stripSecrets(payload) });
      }),
    );
    this.wallets.set(walletKey, { wallet, unsubscribe });
  }

  private close(walletKey: string): void {
    const entry = this.wallets.get(walletKey);
    if (!entry) return;
    for (const off of entry.unsubscribe) off();
    this.wallets.delete(walletKey);
  }

  private closeAll(): void {
    for (const key of [...this.wallets.keys()]) this.close(key);
  }

  private async call(params: HostCallParams): Promise<unknown> {
    const entry = this.wallets.get(params.walletKey);
    if (!entry) throw new Error('eCash wallet is not open');
    const { wallet } = entry;
    const args = Array.isArray(params.args) ? params.args : [];
    const method = params.method as string;

    if (method === 'listNoteSummaries') {
      const federationId = typeof args[0] === 'string' ? args[0] : undefined;
      return stripSecrets(
        wallet.listNotes(federationId).map((n) => ({
          federationId: n.federationId,
          treeId: n.treeId,
          leafIndex: n.leafIndex,
          amount: n.amount,
          state: n.state,
          locked: !/^0+$/.test(n.lockHashHex),
        })),
      );
    }

    if (method === 'findClaimedTokens') {
      return findClaimedTokens(wallet.listFederations(), args[0] as string[], {
        fetch: this.options.fetchImpl,
        timeoutMs: this.options.timeoutMs,
      });
    }

    if (!(ECASH_HOST_METHODS as readonly string[]).includes(method)) {
      throw new Error(`eCash wallet method not allowed: ${method}`);
    }
    const fn = (wallet as unknown as Record<string, (...a: unknown[]) => unknown>)[method];
    if (typeof fn !== 'function') throw new Error(`eCash wallet method missing: ${method}`);
    const result = await fn.apply(wallet, args);
    return stripSecrets(result);
  }
}
