import { MillEngine } from '../engine/engine-core';
import {
  AUTO_LOCK_ALARM_NAME,
  MILL_ENGINE_PORT,
  MILL_UI_PORT,
  type EngineEvent,
  type EngineRequest,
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
  getOffscreen,
  getRuntime,
  getSidebarAction,
  getSidePanel,
  supportsOffscreenDocument,
} from '../lib/ext';

const OFFSCREEN_PATH = 'src/offscreen/offscreen.html';
const uiPorts = new Set<chrome.runtime.Port>();

let directEngine: MillEngine | null = null;
let offscreenPort: chrome.runtime.Port | null = null;
let offscreenConnectWaiters: Array<(port: chrome.runtime.Port) => void> = [];
let offscreenCreationPromise: Promise<void> | null = null;

interface PendingCall {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingEngineCalls = new Map<string, PendingCall>();
let requestCounter = 0;

function nextRequestId(): string {
  requestCounter += 1;
  return `bg-${Date.now()}-${requestCounter}`;
}

function broadcastEventToUi(event: EngineEvent): void {
  if (event.type === 'STATE_CHANGED') {
    void updateBadge(event.snapshot);
    void syncAutoLockAlarm(event.snapshot);
  }
  const envelope: PortEventEnvelope = { kind: 'event', event };
  for (const port of uiPorts) {
    try {
      port.postMessage(envelope);
    } catch {
      uiPorts.delete(port);
    }
  }
}

async function updateBadge(snapshot: EngineStatusSnapshot): Promise<void> {
  const action = getAction();
  if (!action) return;

  try {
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

function registerOffscreenPort(port: chrome.runtime.Port): void {
  offscreenPort = port;

  port.onMessage.addListener((raw: unknown) => {
    const envelope = raw as PortEnvelope | undefined;
    if (!envelope) return;

    if (envelope.kind === 'event') {
      broadcastEventToUi(envelope.event);
      return;
    }

    if (envelope.kind === 'response') {
      const pending = pendingEngineCalls.get(envelope.id);
      if (!pending) return;
      pendingEngineCalls.delete(envelope.id);
      clearTimeout(pending.timer);
      if (envelope.ok) {
        pending.resolve(envelope.data);
      } else {
        const err = new Error(envelope.error.message);
        (err as Error & { code?: string }).code = envelope.error.code;
        pending.reject(err);
      }
    }
  });

  port.onDisconnect.addListener(() => {
    if (offscreenPort === port) {
      offscreenPort = null;
    }
    for (const [id, pending] of pendingEngineCalls) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Offscreen engine port disconnected'));
      pendingEngineCalls.delete(id);
    }
  });

  const waiters = offscreenConnectWaiters;
  offscreenConnectWaiters = [];
  for (const resolve of waiters) {
    resolve(port);
  }
}

async function ensureOffscreenDocument(): Promise<void> {
  const offscreen = getOffscreen();
  if (!offscreen) return;

  if (offscreenCreationPromise) {
    await offscreenCreationPromise;
    return;
  }

  offscreenCreationPromise = (async () => {
    const runtime = getRuntime() as unknown as {
      getContexts?: (filter: {
        contextTypes?: string[];
        documentUrls?: string[];
      }) => Promise<Array<{ contextType: string }>>;
    };

    const offscreenUrl = getExtensionUrl(OFFSCREEN_PATH);
    if (runtime?.getContexts) {
      const existing = await runtime.getContexts({
        contextTypes: ['OFFSCREEN_DOCUMENT'],
        documentUrls: [offscreenUrl],
      });
      if (existing.length > 0) return;
    }

    try {
      await offscreen.createDocument({
        url: OFFSCREEN_PATH,
        reasons: [chrome.offscreen.Reason.WORKERS],
        justification: __MILL_MINING__
          ? 'Host Mill wallet engine and Web Worker pool for Scruple cryptography and RandomX mining.'
          : 'Host Mill wallet engine and Web Workers for Scruple post-quantum cryptography.',
      });
    } catch (err) {
      // Ignore if another concurrent wake-up already created the single offscreen document.
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes('single offscreen document')) {
        throw err;
      }
    }
  })();

  try {
    await offscreenCreationPromise;
  } finally {
    offscreenCreationPromise = null;
  }
}

async function ensureOffscreenPort(): Promise<chrome.runtime.Port> {
  if (offscreenPort) return offscreenPort;

  await ensureOffscreenDocument();
  if (offscreenPort) return offscreenPort;

  const runtime = getRuntime();

  return new Promise<chrome.runtime.Port>((resolve, reject) => {
    let settled = false;
    const finish = (port: chrome.runtime.Port) => {
      if (settled) return;
      settled = true;
      clearTimeout(connectFallbackTimer);
      clearTimeout(timeoutTimer);
      resolve(port);
    };

    offscreenConnectWaiters.push(finish);

    // If the offscreen document was already alive prior to SW wakeup, actively connect to it.
    const connectFallbackTimer = setTimeout(() => {
      if (settled || offscreenPort || !runtime?.connect) return;
      try {
        const port = runtime.connect({ name: MILL_ENGINE_PORT });
        registerOffscreenPort(port);
        finish(port);
      } catch {
        // Wait for incoming connection until timeout.
      }
    }, 300);

    const timeoutTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      offscreenConnectWaiters = offscreenConnectWaiters.filter((fn) => fn !== finish);
      reject(new Error('Timed out connecting to mill-engine offscreen host'));
    }, 5000);
  });
}

async function dispatchToEngine(request: EngineRequest): Promise<unknown> {
  if (supportsOffscreenDocument()) {
    const port = await ensureOffscreenPort();
    const id = nextRequestId();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingEngineCalls.delete(id);
        reject(new Error(`Engine request timed out: ${request.type}`));
      }, 30_000);

      pendingEngineCalls.set(id, { resolve, reject, timer });
      const envelope: PortRequestEnvelope = {
        kind: 'request',
        id,
        request,
      };
      port.postMessage(envelope);
    });
  }

  // Firefox MV3 ES-module background event page hosts MillEngine directly.
  if (!directEngine) {
    directEngine = new MillEngine();
    directEngine.subscribe((event) => {
      broadcastEventToUi(event);
    });
    await directEngine.init();
  }
  return directEngine.handle(request);
}

function attachUiPort(port: chrome.runtime.Port): void {
  uiPorts.add(port);

  port.onMessage.addListener((raw: unknown) => {
    const envelope = raw as PortEnvelope | undefined;
    if (!envelope || envelope.kind !== 'request') return;

    const req = envelope as PortRequestEnvelope;
    void dispatchToEngine(req.request)
      .then((data) => {
        if (req.request.type === 'WALLET_STATUS' && data && typeof data === 'object') {
          const snapshot = data as EngineStatusSnapshot;
          void updateBadge(snapshot);
          void syncAutoLockAlarm(snapshot);
        }
        const response: PortResponseEnvelope = {
          kind: 'response',
          id: req.id,
          ok: true,
          data,
        };
        port.postMessage(response);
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
        port.postMessage(errorResponse);
      });
  });

  port.onDisconnect.addListener(() => {
    uiPorts.delete(port);
  });
}

function setupBackgroundListeners(): void {
  const runtime = getRuntime();
  const sidePanel = getSidePanel();
  const action = getAction();
  const alarms = getAlarms();
  const sidebarAction = getSidebarAction();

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
    if (port.name === MILL_ENGINE_PORT) {
      registerOffscreenPort(port);
      return;
    }
    if (port.name === MILL_UI_PORT) {
      attachUiPort(port);
    }
  });

  alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name !== AUTO_LOCK_ALARM_NAME) return;
    void dispatchToEngine({ type: 'VAULT_AUTO_LOCK_CHECK' }).catch(() => {});
  });

  runtime?.onInstalled.addListener(() => {
    void dispatchToEngine({ type: 'WALLET_STATUS' })
      .then((res) => {
        if (res && typeof res === 'object') {
          void updateBadge(res as EngineStatusSnapshot);
        }
      })
      .catch(() => {});
  });
}

setupBackgroundListeners();
