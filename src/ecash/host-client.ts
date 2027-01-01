/**
 * Engine-side handle on the eCash wallet host.
 *
 * Connects lazily through a platform connector (Chrome offscreen document, Firefox
 * Worker, or in-process for tests), answers the host's `persist` requests by encrypting
 * state into {@link EcashStateStore}, and reopens wallets after the host restarts.
 * This module never imports the SDK, so the background bundle stays small.
 */
import type { EcashHostExtra, EcashHostMethod, EcashNetwork } from './host-core';
import type { EcashStateStore } from './state-store';
import { WireChannel, WireClosedError, type WireTransport } from './wire';

export interface EcashHostConnection {
  transport: WireTransport;
  /** Tear the host down (closes the offscreen document / terminates the Worker). */
  dispose(): Promise<void> | void;
}

export type EcashHostConnector = () => Promise<EcashHostConnection>;

export interface EcashWalletEvent {
  walletKey: string;
  name: string;
  payload: unknown;
}

export interface EcashHostClientOptions {
  connector: EcashHostConnector;
  stateStore: EcashStateStore;
  /** Called after every durable state write (used to track pending quotes). */
  onStatePersisted?: (walletKey: string, json: string | null) => void;
  onWalletEvent?: (event: EcashWalletEvent) => void;
}

export class EcashHostClient {
  private connection: { channel: WireChannel; dispose: () => Promise<void> | void } | null = null;
  private connecting: Promise<WireChannel> | null = null;
  private readonly openWallets = new Set<string>();
  private readonly acceptingPersist = new Set<string>();
  private readonly opening = new Map<string, Promise<void>>();

  constructor(private readonly options: EcashHostClientOptions) {}

  private async channel(): Promise<WireChannel> {
    if (this.connection && !this.connection.channel.isClosed) return this.connection.channel;
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      const { transport, dispose } = await this.options.connector();
      const channel = new WireChannel(transport, (op, params) => this.handleHostRequest(op, params));
      channel.onEvent((name, payload) => {
        if (name === 'wallet') this.options.onWalletEvent?.(payload as EcashWalletEvent);
      });
      transport.onClose?.(() => {
        if (this.connection?.channel === channel) {
          this.connection = null;
          this.openWallets.clear();
          this.acceptingPersist.clear();
        }
      });
      this.openWallets.clear();
      this.acceptingPersist.clear();
      this.connection = { channel, dispose };
      return channel;
    })().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async handleHostRequest(op: string, params: unknown): Promise<unknown> {
    if (op !== 'persist') throw new Error(`Unsupported engine operation: ${op}`);
    const { walletKey, json } = params as { walletKey: string; json: string | null };
    if (typeof walletKey !== 'string' || !this.acceptingPersist.has(walletKey)) {
      throw new Error('Refusing to persist state for a wallet that is not open');
    }
    if (json !== null && typeof json !== 'string') throw new Error('Invalid eCash state payload');
    await this.options.stateStore.save(walletKey, json);
    this.options.onStatePersisted?.(walletKey, json);
    return { ok: true };
  }

  /** Open (idempotently) the eCash wallet for `walletKey` inside the host. */
  async open(walletKey: string, network: EcashNetwork, masterSeedHex: string): Promise<void> {
    const pending = this.opening.get(walletKey);
    if (pending) return pending;
    const channel = await this.channel();
    if (this.openWallets.has(walletKey)) return;
    const run = (async () => {
      const stateJson = await this.options.stateStore.load(walletKey);
      // Accept persists for this wallet from now on (a fresh wallet persists during open).
      this.acceptingPersist.add(walletKey);
      try {
        await channel.request('open', { walletKey, network, masterSeedHex, stateJson });
        this.openWallets.add(walletKey);
      } catch (err) {
        this.acceptingPersist.delete(walletKey);
        throw err;
      }
    })().finally(() => this.opening.delete(walletKey));
    this.opening.set(walletKey, run);
    return run;
  }

  isOpen(walletKey: string): boolean {
    return this.openWallets.has(walletKey);
  }

  async call<T = unknown>(
    walletKey: string,
    method: EcashHostMethod | EcashHostExtra,
    ...args: unknown[]
  ): Promise<T> {
    if (!this.openWallets.has(walletKey)) throw new Error('eCash wallet is not open');
    const channel = await this.channel();
    try {
      return await channel.request<T>('call', { walletKey, method, args });
    } catch (err) {
      if (err instanceof WireClosedError) {
        this.openWallets.delete(walletKey);
        this.acceptingPersist.delete(walletKey);
      }
      throw err;
    }
  }

  /** Drop every wallet from host memory and shut the host down (vault lock). */
  async shutdown(): Promise<void> {
    const conn = this.connection;
    this.connection = null;
    this.openWallets.clear();
    this.acceptingPersist.clear();
    if (!conn) return;
    try {
      if (!conn.channel.isClosed) await conn.channel.request('closeAll');
    } catch {
      // Host already gone.
    }
    conn.channel.close();
    await conn.dispose();
  }
}
