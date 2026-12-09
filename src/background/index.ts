import { MillEngine } from '../engine/engine-core';
import {
  AUTO_LOCK_ALARM_NAME,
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
  getRuntime,
  getSidebarAction,
  getSidePanel,
} from '../lib/ext';

const uiPorts = new Set<chrome.runtime.Port>();

let engineInstance: MillEngine | null = null;
let engineInitPromise: Promise<MillEngine> | null = null;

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

/**
 * Host `MillEngine` directly in the MV3 background runtime (Chrome Service Worker & Firefox
 * ES-module background page) so `storage.local`, `storage.session`, `alarms`, WebCrypto, and
 * `scruple-wasm` all execute natively with persistent storage and zero offscreen port races.
 *
 * Future `full`-flavor RandomX CPU mining workers can spin up the offscreen document on demand
 * without placing keystore or signing operations behind an offscreen document boundary.
 */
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
  return engine.handle(request);
}

function safePostMessage(port: chrome.runtime.Port, message: PortEnvelope): void {
  try {
    port.postMessage(message);
  } catch {
    uiPorts.delete(port);
  }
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
