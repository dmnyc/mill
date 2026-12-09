import { MillEngine } from '../engine/engine-core';
import {
  AUTO_LOCK_ALARM_NAME,
  MILL_UI_PORT,
  NOSTR_RELAX_ALARM_NAME,
  type EngineEvent,
  type EngineRequest,
  type EngineStatusSnapshot,
  type NostrProviderEvaluateResult,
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
  getWindows,
} from '../lib/ext';
import type {
  PendingNostrPromptView,
  PromptBgRequest,
  PromptBgResponse,
} from '../provider/prompt-protocol';

const uiPorts = new Set<chrome.runtime.Port>();

let engineInstance: MillEngine | null = null;
let engineInitPromise: Promise<MillEngine> | null = null;

interface PendingNostrPrompt {
  promptId: string;
  origin: string;
  method: NostrProviderMethod;
  event?: UnsignedNostrEvent;
  peerPubkey?: string;
  text?: string;
  evalResult: NostrProviderEvaluateResult;
  windowId: number | null;
  resolve: (value: { ok: boolean; result?: unknown; error?: string }) => void;
}

const pendingNostrPrompts = new Map<string, PendingNostrPrompt>();

function makePromptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `prompt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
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

function buildTextPreview(method: NostrProviderMethod, text?: string): string | undefined {
  if (typeof text !== 'string') return undefined;
  if (method === 'nip44.decrypt' || method === 'nip04.decrypt') {
    return `Encrypted payload (${text.length} chars)`;
  }
  const trimmed = text.trim();
  if (!trimmed) return '(empty message)';
  return trimmed.length > 160 ? `${trimmed.slice(0, 157)}…` : trimmed;
}

async function buildPromptView(pending: PendingNostrPrompt): Promise<PendingNostrPromptView> {
  const status = (await dispatchToEngine({ type: 'WALLET_STATUS' })) as EngineStatusSnapshot;
  return {
    promptId: pending.promptId,
    origin: pending.origin,
    host: pending.evalResult.host,
    method: pending.method,
    vaultState: pending.evalResult.vaultState,
    theme: status.metadata.theme,
    identity: pending.evalResult.identity,
    decision: pending.evalResult.decision,
    summary: pending.evalResult.summary,
    event: pending.event,
    peerPubkey: pending.peerPubkey,
    textPreview: buildTextPreview(pending.method, pending.text),
  };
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

  const event = rawMsg.params?.event;
  const peerPubkey = rawMsg.params?.peerPubkey;
  const text = rawMsg.params?.text;

  const evaluated = (await dispatchToEngine({
    type: 'NOSTR_PROVIDER_EVALUATE',
    payload: {
      origin,
      method: rawMsg.method,
      event,
    },
  })) as NostrProviderEvaluateResult;

  if (evaluated.decision.outcome === 'deny') {
    const reasonMsg =
      evaluated.decision.reason === 'no_identity'
        ? 'No Nostr identity configured in Mill'
        : evaluated.decision.reason === 'blocked'
          ? `Site ${evaluated.host} is blocked in Mill`
          : evaluated.decision.reason === 'author_mismatch'
            ? 'Event author pubkey does not match your active Mill Nostr identity'
            : `Request denied (${evaluated.decision.reason})`;
    return { ok: false, error: reasonMsg };
  }

  // Auto-allow immediately only when vault is unlocked and policy explicitly allows.
  if (evaluated.decision.outcome === 'allow' && evaluated.vaultState === 'unlocked') {
    try {
      const executed = (await dispatchToEngine({
        type: 'NOSTR_PROVIDER_EXECUTE',
        payload: {
          origin,
          method: rawMsg.method,
          pubkey: evaluated.identity?.pubkey,
          event,
          peerPubkey,
          text,
        },
      })) as { result: unknown };
      return { ok: true, result: executed.result };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Mill Nostr execution failed',
      };
    }
  }

  // Otherwise open a focused human-readable approval popup window.
  const windowsApi = getWindows();
  if (!windowsApi?.create) {
    return { ok: false, error: 'Browser windows API unavailable for Nostr approval prompt' };
  }

  const promptId = makePromptId();
  return new Promise<{ ok: boolean; result?: unknown; error?: string }>((resolve) => {
    const pending: PendingNostrPrompt = {
      promptId,
      origin,
      method: rawMsg.method,
      event,
      peerPubkey,
      text,
      evalResult: evaluated,
      windowId: null,
      resolve,
    };
    pendingNostrPrompts.set(promptId, pending);

    const url = `${getExtensionUrl('src/prompt/prompt.html')}?id=${encodeURIComponent(promptId)}`;
    void Promise.resolve(
      windowsApi.create({
        url,
        type: 'popup',
        width: 420,
        height: 640,
        focused: true,
      }),
    )
      .then((createdWin) => {
        if (createdWin && typeof createdWin.id === 'number') {
          pending.windowId = createdWin.id;
        }
      })
      .catch(() => {
        pendingNostrPrompts.delete(promptId);
        resolve({ ok: false, error: 'Failed to open Mill approval popup' });
      });
  });
}

async function handlePromptMessage(msg: PromptBgRequest): Promise<PromptBgResponse> {
  const pending = pendingNostrPrompts.get(msg.promptId);
  if (!pending) {
    return { ok: false, error: 'Approval prompt expired or already handled' };
  }

  if (msg.action === 'PROMPT_GET') {
    const view = await buildPromptView(pending);
    return { ok: true, data: view };
  }

  if (msg.action === 'PROMPT_UNLOCK') {
    try {
      await dispatchToEngine({
        type: 'VAULT_UNLOCK',
        payload: { password: msg.password },
      });
      pending.evalResult = (await dispatchToEngine({
        type: 'NOSTR_PROVIDER_EVALUATE',
        payload: {
          origin: pending.origin,
          method: pending.method,
          event: pending.event,
        },
      })) as NostrProviderEvaluateResult;
      const view = await buildPromptView(pending);
      return { ok: true, data: view };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Incorrect vault password',
      };
    }
  }

  if (msg.action === 'PROMPT_DECIDE') {
    if (msg.decision === 'deny') {
      pendingNostrPrompts.delete(msg.promptId);
      pending.resolve({ ok: false, error: 'User rejected the request' });
      return { ok: true };
    }

    if (msg.decision === 'block') {
      pendingNostrPrompts.delete(msg.promptId);
      if (pending.evalResult.identity?.pubkey) {
        try {
          await dispatchToEngine({
            type: 'NOSTR_PERMISSION_SET_TRUST',
            payload: {
              pubkey: pending.evalResult.identity.pubkey,
              host: pending.evalResult.host,
              level: 'blocked',
            },
          });
        } catch {
          // Proceed with rejection even if persistence fails.
        }
      }
      pending.resolve({ ok: false, error: `Site ${pending.evalResult.host} blocked by user` });
      return { ok: true };
    }

    // Approve & execute
    try {
      const executed = (await dispatchToEngine({
        type: 'NOSTR_PROVIDER_EXECUTE',
        payload: {
          origin: pending.origin,
          method: pending.method,
          pubkey: pending.evalResult.identity?.pubkey,
          event: pending.event,
          peerPubkey: pending.peerPubkey,
          text: pending.text,
          grant: msg.grant,
        },
      })) as { result: unknown };

      if (msg.grant?.relaxMinutes && msg.grant.relaxMinutes > 0) {
        void ensureRelaxAlarm();
      }

      pendingNostrPrompts.delete(msg.promptId);
      pending.resolve({ ok: true, result: executed.result });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to execute Nostr request',
      };
    }
  }

  return { ok: false, error: 'Unsupported prompt action' };
}

function setupBackgroundListeners(): void {
  const runtime = getRuntime();
  const sidePanel = getSidePanel();
  const action = getAction();
  const alarms = getAlarms();
  const sidebarAction = getSidebarAction();
  const windowsApi = getWindows();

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
      void handlePromptMessage(msg as unknown as PromptBgRequest).then(sendResponse);
      return true;
    }

    return undefined;
  });

  windowsApi?.onRemoved.addListener((closedWindowId) => {
    for (const [promptId, pending] of pendingNostrPrompts.entries()) {
      if (pending.windowId === closedWindowId) {
        pendingNostrPrompts.delete(promptId);
        pending.resolve({ ok: false, error: 'Approval window closed' });
      }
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
          void updateBadge(res as EngineStatusSnapshot);
        }
      })
      .catch(() => {});
  });
}

setupBackgroundListeners();
