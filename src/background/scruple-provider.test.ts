import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyScrupleSignedMessage } from '../crypto/scruple-wasm';
import type { EngineRequest, EngineStatusSnapshot, ScrupleProviderEvaluateResult } from '../engine/protocol';
import { validateScruplePageRequest } from '../scruple/page-request';
import {
  broadcastScrupleProviderEvent,
  parseSendTransactionParams,
  ScruplePromptManager,
} from './scruple-prompt-manager';
import { validateNostrMessageSender } from './sender-guard';

function makeSnapshot(overrides: Partial<EngineStatusSnapshot> = {}): EngineStatusSnapshot {
  return {
    vaultState: 'unlocked',
    activeWallet: {
      id: 'xsl-w-test1',
      name: 'Primary Stash',
      createdAt: 1_700_000_000_000,
      network: 'mainnet',
      derivationScheme: 'scruple-hd-v1',
      primaryAddress: 'xsl1ptestaddressplaceholder0000000000000000000000000000000000000',
      addresses: [
        {
          index: 0,
          kind: 'receive',
          addressHashHex: '00'.repeat(32),
          pubkeyHex: '11'.repeat(83),
          address: 'xsl1ptestaddressplaceholder0000000000000000000000000000000000000',
          createdAt: 1_700_000_000_000,
        },
      ],
      nextReceiveIndex: 2,
      nextChangeIndex: 1,
      balanceGrains: '500000000',
      immatureBalanceGrains: '0',
      backedUpAt: 1_700_000_000_000,
    },
    activeWalletSync: null,
    wallets: [
      {
        id: 'xsl-w-test1',
        name: 'Primary Stash',
        createdAt: 1_700_000_000_000,
        network: 'mainnet',
        derivationScheme: 'scruple-hd-v1',
        primaryAddress: 'xsl1ptestaddressplaceholder0000000000000000000000000000000000000',
        addresses: [
          {
            index: 0,
            kind: 'receive',
            addressHashHex: '00'.repeat(32),
            pubkeyHex: '11'.repeat(83),
            address: 'xsl1ptestaddressplaceholder0000000000000000000000000000000000000',
            createdAt: 1_700_000_000_000,
          },
        ],
        nextReceiveIndex: 2,
        nextChangeIndex: 1,
        balanceGrains: '500000000',
        immatureBalanceGrains: '0',
        backedUpAt: 1_700_000_000_000,
      },
    ],
    activeNostrIdentity: null,
    nostrIdentities: [],
    metadata: {
      schemaVersion: 2,
      wallets: [],
      activeWalletId: 'xsl-w-test1',
      nostrIdentities: [],
      activeNostrId: null,
      network: 'mainnet',
      theme: 'dark',
      unit: 'xsl',
      hideBalances: false,
      ambientScene: false,
      autoLockMinutes: 15,
      nodeProfiles: [],
      activeNodeId: 'electrum-mainnet',
    },
    node: {
      state: 'connected',
      profileId: 'electrum-mainnet',
      label: 'Scruple Electrum',
      url: 'https://electrum.scruple.money',
      network: 'mainnet',
      mode: 'electrum',
      blockHeight: 1234,
      peerCount: 8,
      mempoolLen: 2,
      coinbaseMaturity: 100,
      dustFloorGrains: '5000',
      tipHash: 'aa'.repeat(32),
      lastCheckedAt: 1_700_000_000_000,
      errorCode: null,
      errorMessage: null,
    },
    version: '0.3.1',
    target: 'chrome',
    unlockedAt: 1_700_000_000_000,
    lastActivityAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('scruple-provider', () => {
  const validSender = {
    frameId: 0,
    origin: 'https://graindrop.example',
    url: 'https://graindrop.example/claim',
    tab: { id: 42, windowId: 7, url: 'https://graindrop.example/claim' },
  } as chrome.runtime.MessageSender;

  let nextWindowId = 100;
  let sendMessageMock: ReturnType<typeof vi.fn>;
  let windowsCreateMock: ReturnType<typeof vi.fn>;
  let windowsRemoveMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    nextWindowId = 100;
    sendMessageMock = vi.fn(async () => undefined);
    windowsCreateMock = vi.fn(async () => {
      nextWindowId += 1;
      return { id: nextWindowId };
    });
    windowsRemoveMock = vi.fn(async () => undefined);

    (globalThis as unknown as { chrome: unknown }).chrome = {
      tabs: {
        query: vi.fn(async () => [{ id: 42 }]),
        sendMessage: sendMessageMock,
      },
    };
  });

  it('validates untrusted page requests and rejects non-top-frame senders', () => {
    const frameCheck = validateNostrMessageSender({ ...validSender, frameId: 1 });
    expect(frameCheck.ok).toBe(false);

    expect(validateScruplePageRequest({ method: 'unknown_method' }).ok).toBe(false);
    expect(validateScruplePageRequest({ method: 'scruple_signMessage', params: { message: '' } }).ok).toBe(false);
    expect(
      validateScruplePageRequest({
        method: 'scruple_signMessage',
        params: { message: 'hello' },
      }),
    ).toEqual({
      ok: true,
      request: { method: 'scruple_signMessage', message: 'hello' },
    });
  });

  it('answers getNetwork without unlocking, rejects locked getNodeInfo without popup, and queues unlock prompt for connect', async () => {
    let vaultState: 'locked' | 'unlocked' = 'locked';
    const connectedOrigins = new Set<string>();
    const snap = makeSnapshot();

    const dispatch = vi.fn(async (req: EngineRequest) => {
      if (req.type === 'VAULT_UNLOCK') {
        if (req.payload.password !== 'secret') throw new Error('Wrong password');
        vaultState = 'unlocked';
        return makeSnapshot({ vaultState });
      }
      if (req.type === 'SCRUPLE_PROVIDER_EVALUATE') {
        const origin = req.payload.origin;
        const res: ScrupleProviderEvaluateResult = {
          decision:
            req.payload.method === 'scruple_getNetwork' ||
            req.payload.method === 'scruple_getNodeInfo' ||
            connectedOrigins.has(origin)
              ? 'allow'
              : 'prompt',
          host: origin,
          wallet: snap.activeWallet,
          walletSource: 'active_default',
          activeWalletId: snap.activeWallet!.id,
          availableWallets: snap.wallets,
          hostTrustByWalletId: {
            [snap.activeWallet!.id]: connectedOrigins.has(origin) ? 'connected' : 'ask',
          },
          vaultState,
          network: 'mainnet',
          theme: 'dark',
          hideBalances: false,
          node: snap.node,
        };
        return res;
      }
      if (req.type === 'SCRUPLE_PROVIDER_EXECUTE') {
        if (vaultState !== 'unlocked') throw new Error('Vault is locked');
        return {
          result: {
            address: snap.activeWallet!.primaryAddress,
            network: 'mainnet',
            kind: 'single-sig',
          },
        };
      }
      return snap;
    });

    const manager = new ScruplePromptManager({
      dispatch,
      getPromptUrl: () => 'chrome-extension://mill/src/prompt/prompt.html?mode=scruple',
      windowsApi: { create: windowsCreateMock, remove: windowsRemoveMock } as unknown as NonNullable<
        ConstructorParameters<typeof ScruplePromptManager>[0]['windowsApi']
      >,
    });

    // Passive reads while locked never open a popup.
    const netRes = await manager.handlePageRequest({
      origin: 'https://graindrop.example',
      tabId: 42,
      windowId: 7,
      method: 'scruple_getNetwork',
    });
    expect(netRes).toEqual({ ok: true, result: { network: 'mainnet' } });
    expect(windowsCreateMock).not.toHaveBeenCalled();

    const nodeRes = await manager.handlePageRequest({
      origin: 'https://graindrop.example',
      tabId: 42,
      windowId: 7,
      method: 'scruple_getNodeInfo',
    });
    expect(nodeRes).toEqual({ ok: false, error: 'Mill is locked' });
    expect(windowsCreateMock).not.toHaveBeenCalled();

    // connect() while locked queues an unlock prompt and auto-executes if already connected.
    connectedOrigins.add('https://graindrop.example');
    const connectPromise = manager.handlePageRequest({
      origin: 'https://graindrop.example',
      tabId: 42,
      windowId: 7,
      method: 'scruple_connect',
    });

    await vi.waitFor(() => expect(manager.getPendingCount()).toBe(1));
    expect(windowsCreateMock).toHaveBeenCalledTimes(1);
    expect(manager.getPromptViews()[0]!.vaultState).toBe('locked');

    const unlockRes = await manager.handlePromptRequest({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_UNLOCK',
      password: 'secret',
    });
    expect(unlockRes.ok).toBe(true);
    expect(manager.getPendingCount()).toBe(0);
    expect(windowsRemoveMock).toHaveBeenCalledWith(nextWindowId);
    expect(await connectPromise).toEqual({
      ok: true,
      result: {
        address: snap.activeWallet!.primaryAddress,
        network: 'mainnet',
        kind: 'single-sig',
      },
    });
  });

  it('routes to open side panel with zero popups and hands off cleanly when panel opens/closes', async () => {
    const snap = makeSnapshot();
    const manager = new ScruplePromptManager({
      dispatch: vi.fn(async (req: EngineRequest) => {
        if (req.type === 'SCRUPLE_PROVIDER_EVALUATE') {
          return {
            decision: 'prompt',
            host: 'graindrop.example',
            wallet: snap.activeWallet,
            walletSource: 'active_default',
            activeWalletId: snap.activeWallet!.id,
            availableWallets: snap.wallets,
            hostTrustByWalletId: { [snap.activeWallet!.id]: 'ask' },
            vaultState: 'unlocked',
            network: 'mainnet',
            theme: 'dark',
            hideBalances: false,
            node: snap.node,
          } satisfies ScrupleProviderEvaluateResult;
        }
        if (req.type === 'SCRUPLE_PROVIDER_EXECUTE') {
          return { result: { address: snap.activeWallet!.primaryAddress, network: 'mainnet', kind: 'single-sig' } };
        }
        return snap;
      }),
      getPromptUrl: () => 'chrome-extension://mill/src/prompt/prompt.html?mode=scruple',
      windowsApi: { create: windowsCreateMock, remove: windowsRemoveMock } as unknown as NonNullable<
        ConstructorParameters<typeof ScruplePromptManager>[0]['windowsApi']
      >,
    });

    const panelPort = { postMessage: vi.fn() };
    manager.registerPanelPort(panelPort);

    // Coalesce two concurrent scruple_connect calls from same tab/origin
    const p1 = manager.handlePageRequest({
      origin: 'https://graindrop.example',
      tabId: 42,
      windowId: 7,
      method: 'scruple_connect',
    });
    const p2 = manager.handlePageRequest({
      origin: 'https://graindrop.example',
      tabId: 42,
      windowId: 7,
      method: 'scruple_connect',
    });

    await vi.waitFor(() => expect(manager.getPendingCount()).toBe(1));
    expect(windowsCreateMock).not.toHaveBeenCalled();

    // Closing panel while prompt is pending spawns fallback popup
    manager.unregisterPanelPort(panelPort);
    await vi.waitFor(() => expect(windowsCreateMock).toHaveBeenCalledTimes(1));

    // Reopening panel closes fallback popup without rejecting
    manager.registerPanelPort(panelPort);
    expect(windowsRemoveMock).toHaveBeenCalledWith(nextWindowId);
    manager.handleWindowRemoved(nextWindowId);
    expect(manager.getPendingCount()).toBe(1);

    const promptId = manager.getPromptViews()[0]!.promptId;
    await manager.handlePromptRequest({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_DECIDE',
      promptId,
      decision: 'approve',
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);
  });

  it('parses scruple: payment URIs and validates amounts', () => {
    const uriParsed = parseSendTransactionParams(
      { uri: 'scruple:xsl1precipient?amount=2.5&label=ScruplePay&message=Order%2042' },
      5_000n,
    );
    expect(uriParsed.ok).toBe(true);
    if (uriParsed.ok) {
      expect(uriParsed.value.toAddress).toBe('xsl1precipient');
      expect(uriParsed.value.amountGrains).toBe(250_000_000n);
      expect(uriParsed.value.label).toBe('ScruplePay');
      expect(uriParsed.value.message).toBe('Order 42');
    }

    expect(
      parseSendTransactionParams(
        { to: 'xsl1precipient', amountXsl: '1', amountGrains: '200000000' },
        5_000n,
      ).ok,
    ).toBe(false);

    expect(
      parseSendTransactionParams({ to: 'xsl1precipient', amountGrains: '4999' }, 5_000n).ok,
    ).toBe(false);
  });

  it('broadcasts networkChanged only when allowedOrigins is non-empty and verifies SQIsign test helper', async () => {
    await broadcastScrupleProviderEvent('networkChanged', 'testnet', []);
    expect(sendMessageMock).not.toHaveBeenCalled();

    await broadcastScrupleProviderEvent('networkChanged', 'testnet', ['https://graindrop.example']);
    expect(sendMessageMock).toHaveBeenCalledWith(42, {
      channel: 'mill-scruple-event',
      event: 'networkChanged',
      payload: 'testnet',
      allowedOrigins: ['https://graindrop.example'],
    });
    expect(typeof verifyScrupleSignedMessage).toBe('function');
  });

  it('prevents double broadcast and rejects during an in-flight sendTransaction', async () => {
    const snap = makeSnapshot();
    let resolveExecute!: (value: unknown) => void;
    const executeSpy = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveExecute = resolve;
        }),
    );

    const manager = new ScruplePromptManager({
      dispatch: vi.fn(async (req: EngineRequest) => {
        if (req.type === 'SCRUPLE_PROVIDER_EVALUATE') {
          return {
            decision: 'prompt',
            host: 'https://shop.example',
            wallet: snap.activeWallet,
            walletSource: 'active_default',
            activeWalletId: snap.activeWallet!.id,
            availableWallets: snap.wallets,
            hostTrustByWalletId: { [snap.activeWallet!.id]: 'connected' },
            vaultState: 'unlocked',
            network: 'mainnet',
            theme: 'dark',
            hideBalances: false,
            node: snap.node,
          } satisfies ScrupleProviderEvaluateResult;
        }
        if (req.type === 'ADDRESS_VALIDATE') {
          return {
            valid: true,
            canonical: 'xsl1precipient0000000000000000000000000000000000000000000000000000',
            kind: 'single_sig',
            isLegacy: false,
          };
        }
        if (req.type === 'SCRUPLE_PROVIDER_ESTIMATE_TX') {
          return {
            spendableGrains: '500000000',
            estimatedFeeGrains: '500',
            estimatedTotalGrains: '100000500',
            estimatedBytes: 500,
            sufficientFunds: true,
          };
        }
        if (req.type === 'SCRUPLE_PROVIDER_EXECUTE') {
          return executeSpy();
        }
        return snap;
      }),
      getPromptUrl: () => 'chrome-extension://mill/src/prompt/prompt.html?mode=scruple',
      windowsApi: { create: windowsCreateMock, remove: windowsRemoveMock } as unknown as NonNullable<
        ConstructorParameters<typeof ScruplePromptManager>[0]['windowsApi']
      >,
      promptTtlMs: 50,
    });

    const txPromise = manager.handlePageRequest({
      origin: 'https://shop.example',
      tabId: 42,
      windowId: 7,
      method: 'scruple_sendTransaction',
      txParams: { to: 'xsl1precipient', amountXsl: '1.0' },
    });

    await vi.waitFor(() => expect(manager.getPendingCount()).toBe(1));
    const promptId = manager.getPromptViews()[0]!.promptId;

    // Start approving (in-flight)
    const approvePromise = manager.handlePromptRequest({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_DECIDE',
      promptId,
      decision: 'approve',
    });

    // Item is immediately removed from queue so concurrent actions cannot re-dispatch
    await vi.waitFor(() => expect(executeSpy).toHaveBeenCalledTimes(1));
    expect(manager.getPendingCount()).toBe(0);

    const secondApprove = await manager.handlePromptRequest({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_DECIDE',
      promptId,
      decision: 'approve',
    });
    expect(secondApprove.ok).toBe(false);

    const denyAttempt = await manager.handlePromptRequest({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_DECIDE',
      promptId,
      decision: 'deny',
    });
    expect(denyAttempt.ok).toBe(false);

    // Tab close and TTL expiry during in-flight send must not reject the already-dispatched send
    manager.handleTabClosed(42);
    await new Promise((r) => setTimeout(r, 80));

    resolveExecute({ result: { txid: 'aa'.repeat(32) } });
    expect(await approvePromise).toEqual({ ok: true, data: [] });
    expect(await txPromise).toEqual({ ok: true, result: { txid: 'aa'.repeat(32) } });
    expect(executeSpy).toHaveBeenCalledTimes(1);
  });

  it('enforces per-origin pending cap and rejects legacy addresses and numeric amountXsl', async () => {
    const snap = makeSnapshot();
    const manager = new ScruplePromptManager({
      dispatch: vi.fn(async (req: EngineRequest) => {
        if (req.type === 'SCRUPLE_PROVIDER_EVALUATE') {
          return {
            decision: 'prompt',
            host: 'https://spam.example',
            wallet: snap.activeWallet,
            walletSource: 'active_default',
            activeWalletId: snap.activeWallet!.id,
            availableWallets: snap.wallets,
            hostTrustByWalletId: { [snap.activeWallet!.id]: 'connected' },
            vaultState: 'unlocked',
            network: 'mainnet',
            theme: 'dark',
            hideBalances: false,
            node: snap.node,
          } satisfies ScrupleProviderEvaluateResult;
        }
        return snap;
      }),
      getPromptUrl: () => 'chrome-extension://mill/src/prompt/prompt.html?mode=scruple',
      windowsApi: { create: windowsCreateMock, remove: windowsRemoveMock } as unknown as NonNullable<
        ConstructorParameters<typeof ScruplePromptManager>[0]['windowsApi']
      >,
      maxPerOriginQueueSize: 3,
    });

    // Numeric amountXsl is rejected
    expect(
      parseSendTransactionParams({ to: 'xsl1precipient', amountXsl: 0.3 }, 5_000n).ok,
    ).toBe(false);

    // Conflicting uri and to is rejected
    expect(
      parseSendTransactionParams(
        { uri: 'scruple:xsl1paaaa?amount=1', to: 'xsl1pbbbb' },
        5_000n,
      ).ok,
    ).toBe(false);

    // Per-origin cap of 3
    for (let i = 0; i < 3; i += 1) {
      void manager.handlePageRequest({
        origin: 'https://spam.example',
        tabId: 10 + i,
        windowId: 1,
        method: 'scruple_signMessage',
        message: `msg-${i}`,
      });
    }
    await vi.waitFor(() => expect(manager.getPendingCount()).toBe(3));

    const capped = await manager.handlePageRequest({
      origin: 'https://spam.example',
      tabId: 99,
      windowId: 1,
      method: 'scruple_signMessage',
      message: 'msg-overflow',
    });
    expect(capped.ok).toBe(false);
    expect(capped.error).toContain('Too many pending');
  });

  it('cleans up pending entry and timer on scruple-page.js DataCloneError and normalizes bigint in request()', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const vm = await import('node:vm');

    const pageScript = fs.readFileSync(
      path.resolve(process.cwd(), 'public/scruple-page.js'),
      'utf8',
    );

    const posted: unknown[] = [];
    let throwCloneError = true;
    const listeners = new Map<string, Array<(ev: unknown) => void>>();

    const mockWindow: Record<string, unknown> = {
      location: { origin: 'https://app.example' },
      addEventListener: (type: string, cb: (ev: unknown) => void) => {
        const list = listeners.get(type) ?? [];
        list.push(cb);
        listeners.set(type, list);
      },
      dispatchEvent: () => true,
      postMessage: (msg: unknown) => {
        if (throwCloneError) {
          throw new DOMException('Failed to execute postMessage', 'DataCloneError');
        }
        posted.push(msg);
        // Immediately reply ok
        const m = msg as { id: string };
        for (const cb of listeners.get('message') ?? []) {
          cb({
            source: mockWindow,
            origin: 'https://app.example',
            data: {
              channel: 'mill-scruple',
              direction: 'ext-to-page',
              id: m.id,
              ok: true,
              result: { ok: true },
            },
          });
        }
      },
    };
    mockWindow.top = mockWindow;
    mockWindow.window = mockWindow;

    const clearTimeoutSpy = vi.fn(clearTimeout);
    vm.runInNewContext(pageScript, {
      window: mockWindow,
      CustomEvent: class CustomEvent {},
      crypto: globalThis.crypto,
      setTimeout,
      clearTimeout: clearTimeoutSpy,
    });

    const provider = mockWindow.scruple as {
      request: (args: { method: string; params?: Record<string, unknown> }) => Promise<unknown>;
    };

    await expect(
      provider.request({ method: 'scruple_getNetwork', params: { bad: () => {} } }),
    ).rejects.toThrow(/Failed to post window\.scruple request|DataCloneError|postMessage/);
    expect(clearTimeoutSpy).toHaveBeenCalledTimes(1);

    throwCloneError = false;
    await expect(
      provider.request({
        method: 'scruple_sendTransaction',
        params: { to: 'xsl1ptest', amountGrains: 123456n },
      }),
    ).resolves.toEqual({ ok: true });
    expect((posted[0] as { params: { amountGrains: string } }).params.amountGrains).toBe(
      '123456',
    );
  });
});
