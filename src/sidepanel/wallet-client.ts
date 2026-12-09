import {
  MILL_UI_PORT,
  type EngineEvent,
  type EngineRequest,
  type EngineResponseMap,
  type EngineStatusSnapshot,
  type MinerMode,
  type PortEnvelope,
  type PortRequestEnvelope,
  type SettingsPatch,
} from '../engine/protocol';
import { getRuntime, hasExtensionRuntime } from '../lib/ext';

type EventHandler = (event: EngineEvent) => void;

interface PendingRequest {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

class ExtensionWalletClient {
  private port: chrome.runtime.Port | null = null;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly listeners = new Set<EventHandler>();
  private reqCounter = 0;

  private ensurePort(): chrome.runtime.Port {
    if (this.port) return this.port;

    const runtime = getRuntime();
    if (!runtime?.connect) {
      throw new Error('Extension runtime is unavailable');
    }

    const port = runtime.connect({ name: MILL_UI_PORT });
    this.port = port;

    port.onMessage.addListener((raw: unknown) => {
      const envelope = raw as PortEnvelope | undefined;
      if (!envelope) return;

      if (envelope.kind === 'event') {
        for (const listener of this.listeners) {
          listener(envelope.event);
        }
        return;
      }

      if (envelope.kind === 'response') {
        const entry = this.pending.get(envelope.id);
        if (!entry) return;
        this.pending.delete(envelope.id);
        clearTimeout(entry.timer);
        if (envelope.ok) {
          entry.resolve(envelope.data);
        } else {
          const err = new Error(envelope.error.message);
          (err as Error & { code?: string }).code = envelope.error.code;
          entry.reject(err);
        }
      }
    });

    port.onDisconnect.addListener(() => {
      if (this.port === port) {
        this.port = null;
      }
      for (const [id, entry] of this.pending) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Background connection closed. Please retry.'));
        this.pending.delete(id);
      }
    });

    return port;
  }

  subscribe(handler: EventHandler): () => void {
    this.listeners.add(handler);
    if (hasExtensionRuntime()) {
      try {
        this.ensurePort();
      } catch {
        // Port will be established lazily on next call.
      }
    }
    return () => {
      this.listeners.delete(handler);
    };
  }

  async request<R extends EngineRequest>(
    request: R,
  ): Promise<EngineResponseMap[R['type']]> {
    if (!hasExtensionRuntime()) {
      return previewFallbackClient.request(request);
    }

    const port = this.ensurePort();
    this.reqCounter += 1;
    const id = `ui-${Date.now()}-${this.reqCounter}`;

    return new Promise<EngineResponseMap[R['type']]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Request timed out: ${request.type}`));
      }, 30_000);

      this.pending.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });

      const envelope: PortRequestEnvelope = {
        kind: 'request',
        id,
        request,
      };
      port.postMessage(envelope);
    });
  }

  getStatus(): Promise<EngineStatusSnapshot> {
    return this.request({ type: 'WALLET_STATUS' });
  }

  createVault(payload: {
    password: string;
    walletName?: string;
    recoveryWords?: string[];
  }) {
    return this.request({ type: 'VAULT_CREATE', payload });
  }

  unlockVault(password: string) {
    return this.request({ type: 'VAULT_UNLOCK', payload: { password } });
  }

  lockVault() {
    return this.request({ type: 'VAULT_LOCK' });
  }

  listWallets() {
    return this.request({ type: 'WALLET_LIST' });
  }

  selectWallet(walletId: string) {
    return this.request({ type: 'WALLET_SELECT', payload: { walletId } });
  }

  exportRecoveryWords(walletId?: string) {
    return this.request({ type: 'WALLET_EXPORT_WORDS', payload: { walletId } });
  }

  updateSettings(patch: SettingsPatch) {
    return this.request({ type: 'SETTINGS_UPDATE', payload: patch });
  }

  getMinerStatus() {
    if (!__MILL_MINING__) {
      return Promise.reject(new Error('Unsupported request in wallet-only build'));
    }
    return this.request({ type: 'MINER_STATUS' });
  }

  configureMiner(payload: { mode?: MinerMode; threads?: number }) {
    if (!__MILL_MINING__) {
      return Promise.reject(new Error('Unsupported request in wallet-only build'));
    }
    return this.request({ type: 'MINER_CONFIGURE', payload });
  }

  pingNode(nodeId?: string) {
    return this.request({ type: 'NODE_PING', payload: { nodeId } });
  }

  resetVault() {
    return this.request({ type: 'VAULT_RESET' });
  }
}

/**
 * Lightweight standalone browser-tab preview fallback when running `vite dev`
 * outside Chrome/Firefox extension context. Never imports engine or keystore code.
 */
const previewFallbackClient = (() => {
  const version = typeof __MILL_VERSION__ !== 'undefined' ? __MILL_VERSION__ : '0.1.0';
  const maxThreads = __MILL_MINING__
    ? typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? Math.max(1, Math.min(32, navigator.hardwareConcurrency))
      : 4
    : 1;

  let storedPassword: string | null = null;
  let storedWords: string[] = [];

  let snapshot: EngineStatusSnapshot = {
    flavor: __MILL_MINING__ ? 'full' : 'store',
    vaultState: 'uninitialized',
    activeWallet: null,
    wallets: [],
    metadata: {
      schemaVersion: 1,
      wallets: [],
      activeWalletId: null,
      network: 'mainnet',
      theme: 'dark',
      unit: 'xsl',
      hideBalances: false,
      ambientScene: true,
      autoLockMinutes: 15,
      nodeProfiles: [
        {
          id: 'local-mainnet',
          label: 'Local Scruple Node',
          url: 'http://127.0.0.1:18332',
          network: 'mainnet',
        },
        {
          id: 'local-testnet',
          label: 'Local Testnet Node',
          url: 'http://127.0.0.1:28332',
          network: 'testnet',
        },
      ],
      activeNodeId: 'local-mainnet',
      poolProfiles: __MILL_MINING__
        ? [
            {
              id: 'local-pool',
              label: 'Local scruple-pool-v1',
              url: 'ws://127.0.0.1:3333',
              workerName: 'mill-worker-1',
            },
          ]
        : [],
      activePoolId: __MILL_MINING__ ? 'local-pool' : '',
    },
    node: {
      state: 'disconnected',
      profileId: 'local-mainnet',
      label: 'Local Scruple Node',
      url: 'http://127.0.0.1:18332',
      network: 'mainnet',
      blockHeight: null,
      peerCount: null,
      lastCheckedAt: null,
      errorMessage: null,
    },
    ...(__MILL_MINING__
      ? {
          miner: {
            state: 'idle' as const,
            mode: 'pool' as const,
            threads: Math.max(1, Math.floor(maxThreads / 2)),
            maxThreads,
            hashrateHps: 0,
            acceptedShares: 0,
            rejectedShares: 0,
            sharedArrayBufferAvailable:
              typeof SharedArrayBuffer !== 'undefined' && Boolean(globalThis.crossOriginIsolated),
            userAgent: `mill/${version}`,
            wasmReady: false,
          },
        }
      : {}),
    version,
    target: 'chrome',
    unlockedAt: null,
    lastActivityAt: null,
  };

  async function request<R extends EngineRequest>(
    req: R,
  ): Promise<EngineResponseMap[R['type']]> {
    if (__MILL_MINING__) {
      if (req.type === 'MINER_STATUS') {
        return structuredClone(snapshot.miner!) as EngineResponseMap[R['type']];
      }
      if (req.type === 'MINER_CONFIGURE' && snapshot.miner) {
        snapshot = {
          ...snapshot,
          miner: {
            ...snapshot.miner,
            mode: req.payload.mode ?? snapshot.miner.mode,
            threads: req.payload.threads ?? snapshot.miner.threads,
          },
        };
        return structuredClone(snapshot.miner) as EngineResponseMap[R['type']];
      }
    }

    switch (req.type) {
      case 'WALLET_STATUS':
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      case 'VAULT_CREATE': {
        storedPassword = req.payload.password;
        storedWords =
          req.payload.recoveryWords?.length === 24
            ? req.payload.recoveryWords
            : [
                'amber', 'barley', 'cedar', 'chaff', 'clay', 'copper',
                'earth', 'ember', 'field', 'flint', 'grain', 'granite',
                'harvest', 'hearth', 'kernel', 'kiln', 'loam', 'mill',
                'ochre', 'parchment', 'rye', 'scruple', 'stalk', 'umber',
              ];
        const wallet = {
          id: 'xsl-w-preview',
          name: req.payload.walletName?.trim() || 'Primary Harvest',
          createdAt: Date.now(),
          network: snapshot.metadata.network,
          derivationScheme: 'scruple-hd-v1' as const,
          primaryAddress: 'xsl1qpreviewphase0millscruplewalletscaffold0000000',
          balanceGrains: '0',
        };
        snapshot = {
          ...snapshot,
          vaultState: 'unlocked',
          activeWallet: wallet,
          wallets: [wallet],
          metadata: { ...snapshot.metadata, wallets: [wallet], activeWalletId: wallet.id },
          unlockedAt: Date.now(),
          lastActivityAt: Date.now(),
        };
        return {
          status: structuredClone(snapshot),
          recoveryWords: [...storedWords],
        } as EngineResponseMap[R['type']];
      }
      case 'VAULT_UNLOCK': {
        if (storedPassword && req.payload.password !== storedPassword) {
          throw new Error('Incorrect vault password');
        }
        snapshot = {
          ...snapshot,
          vaultState: 'unlocked',
          unlockedAt: Date.now(),
          lastActivityAt: Date.now(),
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      }
      case 'VAULT_LOCK':
        snapshot = { ...snapshot, vaultState: 'locked', unlockedAt: null, lastActivityAt: null };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      case 'VAULT_AUTO_LOCK_CHECK':
        return { locked: false, status: structuredClone(snapshot) } as EngineResponseMap[R['type']];
      case 'WALLET_LIST':
        return {
          wallets: structuredClone(snapshot.wallets),
          activeWalletId: snapshot.metadata.activeWalletId,
        } as EngineResponseMap[R['type']];
      case 'WALLET_SELECT': {
        const activeWallet =
          snapshot.wallets.find((w) => w.id === req.payload.walletId) ?? snapshot.activeWallet;
        snapshot = {
          ...snapshot,
          activeWallet,
          metadata: { ...snapshot.metadata, activeWalletId: activeWallet?.id ?? null },
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      }
      case 'WALLET_EXPORT_WORDS':
        return {
          walletId: snapshot.activeWallet?.id ?? 'xsl-w-preview',
          words: [...storedWords],
        } as EngineResponseMap[R['type']];
      case 'SETTINGS_UPDATE': {
        const metadata = { ...snapshot.metadata, ...req.payload };
        const profile =
          metadata.nodeProfiles.find((n) => n.id === metadata.activeNodeId) ??
          metadata.nodeProfiles[0]!;
        snapshot = {
          ...snapshot,
          metadata,
          node: {
            ...snapshot.node,
            profileId: profile.id,
            label: profile.label,
            url: profile.url,
            network: profile.network,
          },
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      }
      case 'NODE_PING':
        snapshot = {
          ...snapshot,
          node: {
            ...snapshot.node,
            lastCheckedAt: Date.now(),
            errorMessage: 'JSON-RPC client connects in Phase 2',
          },
        };
        return structuredClone(snapshot.node) as EngineResponseMap[R['type']];
      case 'VAULT_RESET':
        storedPassword = null;
        storedWords = [];
        snapshot = {
          ...snapshot,
          vaultState: 'uninitialized',
          activeWallet: null,
          wallets: [],
          metadata: { ...snapshot.metadata, wallets: [], activeWalletId: null },
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      default:
        throw new Error('Unsupported request in wallet-only build');
    }
  }

  return { request };
})();

export const walletClient = new ExtensionWalletClient();
