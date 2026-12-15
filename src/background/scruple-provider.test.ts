import { beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyScrupleMessageSignature } from '../crypto/scruple-wasm';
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

  it('queues an unlock prompt when locked even for read methods, and auto-executes on unlock', async () => {
    let vaultState: 'locked' | 'unlocked' = 'locked';
    const connectedHosts = new Set<string>();
    const snap = makeSnapshot();

    const dispatch = vi.fn(async (req: EngineRequest) => {
      if (req.type === 'VAULT_UNLOCK') {
        if (req.payload.password !== 'secret') throw new Error('Wrong password');
        vaultState = 'unlocked';
        return makeSnapshot({ vaultState });
      }
      if (req.type === 'SCRUPLE_PROVIDER_EVALUATE') {
        const host = new URL(req.payload.origin).host;
        const res: ScrupleProviderEvaluateResult = {
          decision:
            req.payload.method === 'scruple_getNetwork' || connectedHosts.has(host)
              ? 'allow'
              : 'prompt',
          host,
          wallet: snap.activeWallet,
          walletSource: 'active_default',
          activeWalletId: snap.activeWallet!.id,
          availableWallets: snap.wallets,
          hostTrustByWalletId: {
            [snap.activeWallet!.id]: connectedHosts.has(host) ? 'connected' : 'ask',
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
        return { result: { network: 'mainnet' } };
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

    const netPromise = manager.handlePageRequest({
      origin: 'https://graindrop.example',
      tabId: 42,
      windowId: 7,
      method: 'scruple_getNetwork',
    });

    await vi.waitFor(() => expect(manager.getPendingCount()).toBe(1));
    expect(windowsCreateMock).toHaveBeenCalledTimes(1);
    expect(manager.getPromptViews()[0]!.vaultState).toBe('locked');

    // Unlocking via prompt auto-executes the allowed read method and closes the popup.
    const unlockRes = await manager.handlePromptRequest({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_UNLOCK',
      password: 'secret',
    });
    expect(unlockRes.ok).toBe(true);
    expect(manager.getPendingCount()).toBe(0);
    expect(windowsRemoveMock).toHaveBeenCalledWith(nextWindowId);
    expect(await netPromise).toEqual({ ok: true, result: { network: 'mainnet' } });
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

  it('broadcasts networkChanged to open tabs and verifies SQIsign test helper', async () => {
    await broadcastScrupleProviderEvent('networkChanged', 'testnet');
    expect(sendMessageMock).toHaveBeenCalledWith(42, {
      channel: 'mill-scruple-event',
      event: 'networkChanged',
      payload: 'testnet',
      allowedOrigins: undefined,
    });
    expect(typeof verifyScrupleMessageSignature).toBe('function');
  });
});
