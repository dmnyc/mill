import { MillEngine } from '../engine/engine-core';
import {
  AUTO_LOCK_ALARM_NAME,
  MILL_PROMPT_PORT,
  MILL_UI_PORT,
  NOSTR_RELAX_ALARM_NAME,
  type EngineEvent,
  type EngineRequest,
  type EngineResponseMap,
  type EngineStatusSnapshot,
  type PortEnvelope,
  type PortErrorEnvelope,
  type PortEventEnvelope,
  type PortRequestEnvelope,
  type PortResponseEnvelope,
} from '../engine/protocol';
import {
  getAction,
  getAlarms,
  getExtensionUrl,
  getRuntime,
  getSidebarAction,
  getSidePanel,
  getTabs,
  getWindows,
} from '../lib/ext';
import { type RawPageRequest, validatePageRequest } from '../nostr/page-request';
import {
  type RawScruplePageRequest,
  validateScruplePageRequest,
} from '../scruple/page-request';
import type {
  PortPromptActionEnvelope,
  PortPromptActionResponseEnvelope,
  PortUiHelloEnvelope,
  PromptBgRequest,
} from '../provider/prompt-protocol';
import type {
  PortScruplePromptActionEnvelope,
  PortScruplePromptActionResponseEnvelope,
} from '../provider/scruple-protocol';
import { NostrPromptManager } from './nostr-prompt-manager';
import { planScrupleProviderEvents } from './scruple-account-events';
import { validateNostrMessageSender } from './sender-guard';
import {
  broadcastScrupleProviderEvent,
  ScruplePromptManager,
} from './scruple-prompt-manager';
import { SCANNED_SECRET_ALARM_NAME, discardExpiredScannedSecret } from '../lib/scanned-secret';

const uiPorts = new Set<chrome.runtime.Port>();

let engineInstance: MillEngine | null = null;
let engineInitPromise: Promise<MillEngine> | null = null;
let lastStatusSnapshot: EngineStatusSnapshot | null = null;
const lastConnectedAddressByOrigin = new Map<string, string>();
let lastBroadcastNetwork: string | null = null;
let scrupleEventSyncChain: Promise<void> = Promise.resolve();

function queueScrupleProviderEventSync(snapshot: EngineStatusSnapshot): void {
  scrupleEventSyncChain = scrupleEventSyncChain
    .then(async () => {
      const nextNet = snapshot.metadata.network;
      const uninitialized = snapshot.vaultState === 'uninitialized';
      const apps = uninitialized
        ? []
        : (
            (await dispatchToEngine({
              type: 'SCRUPLE_PERMISSIONS_GET_ALL',
            })) as EngineResponseMap['SCRUPLE_PERMISSIONS_GET_ALL']
          ).apps;

      const plan = planScrupleProviderEvents({
        previous: lastConnectedAddressByOrigin,
        apps,
        wallets: snapshot.wallets,
        previousNetwork: lastBroadcastNetwork,
        nextNetwork: nextNet,
        uninitialized,
      });

      if (plan.disconnected.length > 0) {
        await broadcastScrupleProviderEvent('accountsChanged', [], plan.disconnected);
      }
      for (const change of plan.accountChanges) {
        await broadcastScrupleProviderEvent('accountsChanged', [change.address], change.origins);
      }
      if (plan.networkOrigins.length > 0) {
        await broadcastScrupleProviderEvent('networkChanged', nextNet, plan.networkOrigins);
      }

      lastConnectedAddressByOrigin.clear();
      for (const [origin, addr] of plan.next) {
        lastConnectedAddressByOrigin.set(origin, addr);
      }
      lastBroadcastNetwork = nextNet;
    })
    .catch(() => {
      // Ignore event sync errors during background transitions.
    });
}

function broadcastEventToUi(event: EngineEvent): void {
  if (event.type === 'STATE_CHANGED') {
    lastStatusSnapshot = event.snapshot;
    void updateBadge(event.snapshot);
    void syncAutoLockAlarm(event.snapshot);
    queueScrupleProviderEventSync(event.snapshot);
  } else if (event.type === 'SCRUPLE_PERMISSIONS_CHANGED' && lastStatusSnapshot) {
    queueScrupleProviderEventSync(lastStatusSnapshot);
  }
  promptManager.handleEngineEvent(event);
  scruplePromptManager.handleEngineEvent(event);

  const envelope: PortEventEnvelope = { kind: 'event', event };
  for (const port of uiPorts) {
    try {
      port.postMessage(envelope);
    } catch {
      uiPorts.delete(port);
    }
  }
}

async function updateBadge(snapshot: EngineStatusSnapshot | null = lastStatusSnapshot): Promise<void> {
  const action = getAction();
  if (!action) return;

  try {
    const pendingCount = promptManager.getPendingCount() + scruplePromptManager.getPendingCount();
    if (pendingCount > 0) {
      await action.setBadgeText({ text: pendingCount > 99 ? '99+' : String(pendingCount) });
      await action.setBadgeBackgroundColor({ color: '#c4923f' });
      return;
    }

    if (!snapshot) {
      await action.setBadgeText({ text: '' });
      return;
    }

    if (snapshot.vaultState === 'unlocked') {
      await action.setBadgeText({ text: '℈' });
      await action.setBadgeBackgroundColor({ color: '#2e291f' });
    } else {
      await action.setBadgeText({ text: '' });
    }
  } catch {
    // Ignore badge API differences across browser versions.
  }
}

async function syncAutoLockAlarm(snapshot: EngineStatusSnapshot): Promise<void> {
  const alarms = getAlarms();
  if (!alarms) return;

  try {
    if (snapshot.vaultState === 'unlocked' && snapshot.metadata.autoLockMinutes > 0) {
      const existing = await alarms.get(AUTO_LOCK_ALARM_NAME);
      if (!existing) {
        alarms.create(AUTO_LOCK_ALARM_NAME, { periodInMinutes: 1 });
      }
    } else {
      await alarms.clear(AUTO_LOCK_ALARM_NAME);
    }
  } catch {
    // Ignore alarm errors during teardown.
  }
}

async function ensureRelaxAlarm(): Promise<void> {
  const alarms = getAlarms();
  if (!alarms) return;
  try {
    const existing = await alarms.get(NOSTR_RELAX_ALARM_NAME);
    if (!existing) {
      alarms.create(NOSTR_RELAX_ALARM_NAME, { periodInMinutes: 1 });
    }
  } catch {
    // Ignore alarm errors.
  }
}

async function ensureEngine(): Promise<MillEngine> {
  if (engineInstance) return engineInstance;
  if (!engineInitPromise) {
    engineInitPromise = (async () => {
      const engine = new MillEngine();
      engine.subscribe((event) => {
        broadcastEventToUi(event);
      });
      await engine.init();
      engineInstance = engine;
      return engine;
    })().catch((err) => {
      engineInitPromise = null;
      throw err;
    });
  }
  return engineInitPromise;
}

async function dispatchToEngine(request: EngineRequest): Promise<unknown> {
  const engine = await ensureEngine();
  const res = await engine.handle(request);
  if (request.type === 'NOSTR_RELAX_START') {
    void ensureRelaxAlarm();
  }
  return res;
}

const promptManager = new NostrPromptManager({
  dispatch: dispatchToEngine,
  ensureRelaxAlarm,
  getPromptUrl: () => getExtensionUrl('src/prompt/prompt.html'),
  windowsApi: getWindows(),
  onQueueCountChange: () => {
    void updateBadge();
  },
});

const scruplePromptManager = new ScruplePromptManager({
  dispatch: dispatchToEngine,
  getPromptUrl: () => `${getExtensionUrl('src/prompt/prompt.html')}?mode=scruple`,
  windowsApi: getWindows(),
  onQueueCountChange: () => {
    void updateBadge();
  },
});

function safePostMessage(port: chrome.runtime.Port, message: unknown): void {
  try {
    port.postMessage(message);
  } catch {
    uiPorts.delete(port);
    promptManager.unregisterPanelPort(port);
    promptManager.unregisterPopupPort(port);
    scruplePromptManager.unregisterPanelPort(port);
    scruplePromptManager.unregisterPopupPort(port);
  }
}

function handlePortScruplePromptAction(
  port: chrome.runtime.Port,
  envelope: PortScruplePromptActionEnvelope,
): void {
  void scruplePromptManager
    .handlePromptRequest(envelope.request)
    .then((res) => {
      const reply: PortScruplePromptActionResponseEnvelope = {
        kind: 'scruple-prompt-action-response',
        id: envelope.id,
        ok: res.ok,
        data: res.data,
        error: res.error,
      };
      safePostMessage(port, reply);
    })
    .catch((err: unknown) => {
      const reply: PortScruplePromptActionResponseEnvelope = {
        kind: 'scruple-prompt-action-response',
        id: envelope.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
      safePostMessage(port, reply);
    });
}

function handlePortPromptAction(port: chrome.runtime.Port, envelope: PortPromptActionEnvelope): void {
  void promptManager
    .handlePromptRequest(envelope.request)
    .then((res) => {
      const reply: PortPromptActionResponseEnvelope = {
        kind: 'prompt-action-response',
        id: envelope.id,
        ok: res.ok,
        data: res.data,
        error: res.error,
      };
      safePostMessage(port, reply);
    })
    .catch((err: unknown) => {
      const reply: PortPromptActionResponseEnvelope = {
        kind: 'prompt-action-response',
        id: envelope.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
      safePostMessage(port, reply);
    });
}

function attachUiPort(port: chrome.runtime.Port): void {
  uiPorts.add(port);
  promptManager.registerPanelPort(port);
  scruplePromptManager.registerPanelPort(port);

  port.onMessage.addListener((raw: unknown) => {
    if (!raw || typeof raw !== 'object' || !('kind' in raw)) return;
    const envelope = raw as
      | PortEnvelope
      | PortUiHelloEnvelope
      | PortPromptActionEnvelope
      | PortScruplePromptActionEnvelope;

    if (envelope.kind === 'ui-hello') {
      promptManager.updatePanelMeta(port, {
        windowId: envelope.windowId,
        visible: envelope.visible,
      });
      scruplePromptManager.updatePanelMeta(port, {
        windowId: envelope.windowId,
        visible: envelope.visible,
      });
      return;
    }

    if (envelope.kind === 'prompt-action') {
      handlePortPromptAction(port, envelope);
      return;
    }

    if (envelope.kind === 'scruple-prompt-action') {
      handlePortScruplePromptAction(port, envelope);
      return;
    }

    if (envelope.kind !== 'request') return;

    const req = envelope as PortRequestEnvelope;
    void dispatchToEngine(req.request)
      .then((data) => {
        if (req.request.type === 'WALLET_STATUS' && data && typeof data === 'object') {
          const snapshot = data as EngineStatusSnapshot;
          lastStatusSnapshot = snapshot;
          void updateBadge(snapshot);
          void syncAutoLockAlarm(snapshot);
        }
        const response: PortResponseEnvelope = {
          kind: 'response',
          id: req.id,
          ok: true,
          data,
        };
        safePostMessage(port, response);
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : String(err);
        const code =
          err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
            ? err.code
            : 'ENGINE_ERROR';
        const errorResponse: PortErrorEnvelope = {
          kind: 'response',
          id: req.id,
          ok: false,
          error: { code, message },
        };
        safePostMessage(port, errorResponse);
      });
  });

  port.onDisconnect.addListener(() => {
    uiPorts.delete(port);
    promptManager.unregisterPanelPort(port);
    scruplePromptManager.unregisterPanelPort(port);
  });
}

function attachPromptPort(port: chrome.runtime.Port): void {
  promptManager.registerPopupPort(port);
  scruplePromptManager.registerPopupPort(port);

  port.onMessage.addListener((raw: unknown) => {
    if (!raw || typeof raw !== 'object' || !('kind' in raw)) return;
    const envelope = raw as PortPromptActionEnvelope | PortScruplePromptActionEnvelope;
    if (envelope.kind === 'prompt-action') {
      handlePortPromptAction(port, envelope);
    } else if (envelope.kind === 'scruple-prompt-action') {
      handlePortScruplePromptAction(port, envelope);
    }
  });

  port.onDisconnect.addListener(() => {
    promptManager.unregisterPopupPort(port);
    scruplePromptManager.unregisterPopupPort(port);
  });
}

async function handleScruplePageRequest(
  rawMsg: RawScruplePageRequest,
  sender: chrome.runtime.MessageSender,
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const senderCheck = validateNostrMessageSender(sender);
  if (!senderCheck.ok) {
    return {
      ok: false,
      error: senderCheck.error.replace(/Mill Nostr/g, 'Mill Scruple'),
    };
  }

  const validated = validateScruplePageRequest(rawMsg);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }

  try {
    return await scruplePromptManager.handlePageRequest({
      origin: senderCheck.origin,
      tabId: typeof sender.tab?.id === 'number' ? sender.tab.id : null,
      windowId: typeof sender.tab?.windowId === 'number' ? sender.tab.windowId : null,
      ...validated.request,
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Scruple request failed',
    };
  }
}

async function handleNostrPageRequest(
  rawMsg: RawPageRequest,
  sender: chrome.runtime.MessageSender,
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const senderCheck = validateNostrMessageSender(sender);
  if (!senderCheck.ok) {
    return { ok: false, error: senderCheck.error };
  }

  // Reject malformed or oversized requests before policy, threat inspection, or prompts.
  const validated = validatePageRequest(rawMsg);
  if (!validated.ok) {
    return { ok: false, error: validated.error };
  }

  try {
    return await promptManager.handlePageRequest({
      origin: senderCheck.origin,
      tabId: typeof sender.tab?.id === 'number' ? sender.tab.id : null,
      windowId: typeof sender.tab?.windowId === 'number' ? sender.tab.windowId : null,
      ...validated.request,
    });
  } catch (err) {
    // Always answer the page; an unanswered request would hang until the 5-minute timeout.
    return { ok: false, error: err instanceof Error ? err.message : 'Nostr request failed' };
  }
}

function setupBackgroundListeners(): void {
  const runtime = getRuntime();
  const sidePanel = getSidePanel();
  const action = getAction();
  const alarms = getAlarms();
  const sidebarAction = getSidebarAction();
  const windowsApi = getWindows();
  const tabsApi = getTabs();

  // Chrome: open Side Panel when the toolbar icon is clicked.
  if (sidePanel?.setPanelBehavior) {
    void sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

  // Firefox: toggle Sidebar Action when the toolbar icon is clicked.
  if (!sidePanel?.setPanelBehavior && action?.onClicked && sidebarAction?.toggle) {
    action.onClicked.addListener(() => {
      void sidebarAction.toggle?.();
    });
  }

  runtime?.onConnect.addListener((port) => {
    if (port.name === MILL_UI_PORT) {
      attachUiPort(port);
    } else if (port.name === MILL_PROMPT_PORT) {
      attachPromptPort(port);
    }
  });

  runtime?.onMessage.addListener((rawMsg: unknown, sender, sendResponse) => {
    if (!rawMsg || typeof rawMsg !== 'object' || !('channel' in rawMsg)) {
      return undefined;
    }

    const msg = rawMsg as Record<string, unknown>;
    if (msg.channel === 'mill-scruple-bg') {
      void handleScruplePageRequest(msg as RawScruplePageRequest, sender).then(sendResponse, (err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Scruple request failed',
        }),
      );
      return true;
    }

    if (msg.channel === 'mill-nostr-bg') {
      void handleNostrPageRequest(msg as RawPageRequest, sender).then(sendResponse, (err) =>
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Nostr request failed',
        }),
      );
      return true;
    }

    if (msg.channel === 'mill-prompt-bg') {
      // Strictly accept prompt decisions only from our own extension pages.
      if (sender.id && runtime?.id && sender.id !== runtime.id) {
        sendResponse({ ok: false, error: 'Unauthorized sender' });
        return false;
      }
      void promptManager.handlePromptRequest(msg as unknown as PromptBgRequest).then(sendResponse);
      return true;
    }

    return undefined;
  });

  windowsApi?.onRemoved.addListener((closedWindowId) => {
    promptManager.handleWindowRemoved(closedWindowId);
    scruplePromptManager.handleWindowRemoved(closedWindowId);
  });

  tabsApi?.onRemoved?.addListener((closedTabId) => {
    promptManager.handleTabClosed(closedTabId);
    scruplePromptManager.handleTabClosed(closedTabId);
  });

  tabsApi?.onUpdated?.addListener((tabId, changeInfo) => {
    if (typeof changeInfo.url === 'string') {
      promptManager.handleTabNavigated(tabId, changeInfo.url);
      scruplePromptManager.handleTabNavigated(tabId, changeInfo.url);
    }
  });

  alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === AUTO_LOCK_ALARM_NAME) {
      void dispatchToEngine({ type: 'VAULT_AUTO_LOCK_CHECK' }).catch(() => {});
      return;
    }
    if (alarm.name === SCANNED_SECRET_ALARM_NAME) {
      void discardExpiredScannedSecret().catch(() => {});
      return;
    }
    if (alarm.name === NOSTR_RELAX_ALARM_NAME) {
      void dispatchToEngine({ type: 'NOSTR_RELAX_PRUNE' })
        .then((res) => {
          const count = (res as { activeCount?: number })?.activeCount ?? 0;
          if (count <= 0) {
            void alarms.clear(NOSTR_RELAX_ALARM_NAME);
          }
        })
        .catch(() => {});
    }
  });

  runtime?.onInstalled.addListener(() => {
    void dispatchToEngine({ type: 'WALLET_STATUS' })
      .then((res) => {
        if (res && typeof res === 'object') {
          lastStatusSnapshot = res as EngineStatusSnapshot;
          void updateBadge(lastStatusSnapshot);
        }
      })
      .catch(() => {});
  });
}

setupBackgroundListeners();
