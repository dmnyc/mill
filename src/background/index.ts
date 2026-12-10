import { MillEngine } from '../engine/engine-core';
import {
  AUTO_LOCK_ALARM_NAME,
  MILL_PROMPT_PORT,
  MILL_UI_PORT,
  NOSTR_RELAX_ALARM_NAME,
  type EngineEvent,
  type EngineRequest,
  type EngineStatusSnapshot,
  type NostrProviderMethod,
  type PortEnvelope,
  type PortErrorEnvelope,
  type PortEventEnvelope,
  type PortRequestEnvelope,
  type PortResponseEnvelope,
  type UnsignedNostrEvent,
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
import type {
  PortPromptActionEnvelope,
  PortPromptActionResponseEnvelope,
  PortUiHelloEnvelope,
  PromptBgRequest,
} from '../provider/prompt-protocol';
import { NostrPromptManager } from './nostr-prompt-manager';

const uiPorts = new Set<chrome.runtime.Port>();

let engineInstance: MillEngine | null = null;
let engineInitPromise: Promise<MillEngine> | null = null;
let lastStatusSnapshot: EngineStatusSnapshot | null = null;

function broadcastEventToUi(event: EngineEvent): void {
  if (event.type === 'STATE_CHANGED') {
    lastStatusSnapshot = event.snapshot;
    void updateBadge(event.snapshot);
    void syncAutoLockAlarm(event.snapshot);
  }
  promptManager.handleEngineEvent(event);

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
    const pendingCount = promptManager.getPendingCount();
    if (pendingCount > 0) {
      await action.setBadgeText({ text: pendingCount > 99 ? '99+' : String(pendingCount) });
      await action.setBadgeBackgroundColor({ color: '#c4923f' });
      return;
    }

    if (!snapshot) {
      await action.setBadgeText({ text: '' });
      return;
    }

    if (__MILL_MINING__ && snapshot.miner?.state === 'mining') {
      await action.setBadgeText({ text: 'M' });
      await action.setBadgeBackgroundColor({ color: '#c4923f' });
    } else if (snapshot.vaultState === 'unlocked') {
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

function safePostMessage(port: chrome.runtime.Port, message: unknown): void {
  try {
    port.postMessage(message);
  } catch {
    uiPorts.delete(port);
    promptManager.unregisterPanelPort(port);
    promptManager.unregisterPopupPort(port);
  }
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

  port.onMessage.addListener((raw: unknown) => {
    if (!raw || typeof raw !== 'object' || !('kind' in raw)) return;
    const envelope = raw as
      | PortEnvelope
      | PortUiHelloEnvelope
      | PortPromptActionEnvelope;

    if (envelope.kind === 'ui-hello') {
      promptManager.updatePanelMeta(port, {
        windowId: envelope.windowId,
        visible: envelope.visible,
      });
      return;
    }

    if (envelope.kind === 'prompt-action') {
      handlePortPromptAction(port, envelope);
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
  });
}

function attachPromptPort(port: chrome.runtime.Port): void {
  promptManager.registerPopupPort(port);

  port.onMessage.addListener((raw: unknown) => {
    if (!raw || typeof raw !== 'object' || !('kind' in raw)) return;
    const envelope = raw as PortPromptActionEnvelope;
    if (envelope.kind === 'prompt-action') {
      handlePortPromptAction(port, envelope);
    }
  });

  port.onDisconnect.addListener(() => {
    promptManager.unregisterPopupPort(port);
  });
}

function deriveSenderOrigin(sender: chrome.runtime.MessageSender): string | null {
  if (typeof sender.origin === 'string' && /^https?:\/\//i.test(sender.origin)) {
    return sender.origin;
  }
  const url = sender.url ?? sender.tab?.url;
  if (typeof url === 'string') {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      return null;
    }
  }
  return null;
}

async function handleNostrPageRequest(
  rawMsg: {
    method: NostrProviderMethod;
    params?: {
      event?: UnsignedNostrEvent;
      peerPubkey?: string;
      text?: string;
    };
  },
  sender: chrome.runtime.MessageSender,
): Promise<{ ok: boolean; result?: unknown; error?: string }> {
  const origin = deriveSenderOrigin(sender);
  if (!origin) {
    return { ok: false, error: 'Mill Nostr requests are only allowed on http/https origins' };
  }

  return promptManager.handlePageRequest({
    origin,
    tabId: typeof sender.tab?.id === 'number' ? sender.tab.id : null,
    windowId: typeof sender.tab?.windowId === 'number' ? sender.tab.windowId : null,
    method: rawMsg.method,
    event: rawMsg.params?.event,
    peerPubkey: rawMsg.params?.peerPubkey,
    text: rawMsg.params?.text,
  });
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
    if (msg.channel === 'mill-nostr-bg') {
      void handleNostrPageRequest(
        msg as {
          method: NostrProviderMethod;
          params?: { event?: UnsignedNostrEvent; peerPubkey?: string; text?: string };
        },
        sender,
      ).then(sendResponse);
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
  });

  tabsApi?.onRemoved?.addListener((closedTabId) => {
    promptManager.handleTabClosed(closedTabId);
  });

  tabsApi?.onUpdated?.addListener((tabId, changeInfo) => {
    if (typeof changeInfo.url === 'string') {
      promptManager.handleTabNavigated(tabId, changeInfo.url);
    }
  });

  alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === AUTO_LOCK_ALARM_NAME) {
      void dispatchToEngine({ type: 'VAULT_AUTO_LOCK_CHECK' }).catch(() => {});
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
