import type {
  EngineEvent,
  EngineRequest,
  EngineStatusSnapshot,
  NostrApprovalGrant,
  NostrProviderEvaluateResult,
  NostrProviderMethod,
  NostrSecurityAlert,
  NostrSigningHistoryOutcome,
  UnsignedNostrEvent,
} from '../engine/protocol';
import { detectSensitiveSecrets } from '../nostr/threat-guard';
import type {
  PendingNostrPromptView,
  PortPromptsEnvelope,
  PromptBgRequest,
  PromptBgResponse,
} from '../provider/prompt-protocol';

export interface PromptPortLike {
  postMessage(message: unknown): void;
}

export interface PromptWindowsApiLike {
  create?: (createData: chrome.windows.CreateData) => Promise<chrome.windows.Window | undefined> | void;
  update?: (
    windowId: number,
    updateInfo: chrome.windows.UpdateInfo,
  ) => Promise<chrome.windows.Window | undefined> | void;
  remove?: (windowId: number) => Promise<void> | void;
}

export interface NostrPageRequestInput {
  origin: string;
  tabId: number | null;
  windowId: number | null;
  method: NostrProviderMethod;
  event?: UnsignedNostrEvent;
  peerPubkey?: string;
  text?: string;
}

export interface NostrPageRequestResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

interface PendingNostrPrompt {
  promptId: string;
  origin: string;
  tabId: number | null;
  windowId: number | null;
  method: NostrProviderMethod;
  event?: UnsignedNostrEvent;
  peerPubkey?: string;
  text?: string;
  selectedPubkey: string | null;
  evalResult: NostrProviderEvaluateResult;
  escalatedAlerts?: NostrSecurityAlert[];
  createdAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  waiters: Array<(value: NostrPageRequestResult) => void>;
}

interface PanelPortMeta {
  windowId: number | null;
  visible: boolean;
}

export interface NostrPromptManagerOptions {
  dispatch: (request: EngineRequest) => Promise<unknown>;
  ensureRelaxAlarm?: () => Promise<void> | void;
  getPromptUrl: () => string;
  windowsApi?: PromptWindowsApiLike;
  onQueueCountChange?: (count: number) => void;
  now?: () => number;
  maxQueueSize?: number;
  promptTtlMs?: number;
  burstWindowMs?: number;
  maxAutoSignBurst?: number;
  maxAutoCryptoBurst?: number;
  maxAutoSelfDecryptBurst?: number;
}

export const DEFAULT_MAX_PENDING_PROMPTS = 25;
export const DEFAULT_PROMPT_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_BURST_WINDOW_MS = 30_000;
export const DEFAULT_MAX_AUTO_SIGN_BURST = 5;
export const DEFAULT_MAX_AUTO_CRYPTO_BURST = 20;
export const DEFAULT_MAX_AUTO_SELF_DECRYPT_BURST = 4;

function makePromptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `prompt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildTextPreview(method: NostrProviderMethod, text?: string): string | undefined {
  if (typeof text !== 'string') return undefined;
  if (method === 'nip44.decrypt' || method === 'nip04.decrypt') {
    return `Encrypted payload (${text.length} chars)`;
  }
  if (detectSensitiveSecrets(text).length > 0) {
    return 'Contains sensitive wallet or key credential (redacted)';
  }
  const trimmed = text.trim();
  if (!trimmed) return '(empty message)';
  return trimmed.length > 160 ? `${trimmed.slice(0, 157)}…` : trimmed;
}

export function formatPolicyDenyError(evaluated: NostrProviderEvaluateResult): string {
  if (evaluated.decision.outcome !== 'deny') {
    return 'Request denied by Mill Nostr policy';
  }
  switch (evaluated.decision.code) {
    case 'no_identity':
      return 'No Nostr identity configured in Mill';
    case 'blocked':
      return `Site ${evaluated.host} is blocked in Mill`;
    case 'author_mismatch':
      return evaluated.decision.reason || 'Event author pubkey does not match any Nostr identity in Mill';
    case 'malformed_event':
      return 'Malformed Nostr event payload';
    case 'unknown_identity':
      return 'Selected Nostr identity no longer exists in Mill';
    default:
      return evaluated.decision.reason || 'Request denied by Mill Nostr policy';
  }
}

export class NostrPromptManager {
  private readonly dispatch: (request: EngineRequest) => Promise<unknown>;
  private readonly ensureRelaxAlarm?: () => Promise<void> | void;
  private readonly getPromptUrl: () => string;
  private readonly windowsApi?: PromptWindowsApiLike;
  private readonly onQueueCountChange?: (count: number) => void;
  private readonly now: () => number;
  private readonly maxQueueSize: number;
  private readonly promptTtlMs: number;
  private readonly burstWindowMs: number;
  private readonly maxAutoSignBurst: number;
  private readonly maxAutoCryptoBurst: number;
  private readonly maxAutoSelfDecryptBurst: number;

  private readonly queue: PendingNostrPrompt[] = [];
  private readonly panelPorts = new Map<PromptPortLike, PanelPortMeta>();
  private readonly popupPorts = new Set<PromptPortLike>();
  private readonly autoAllowHistory = new Map<string, number[]>();

  private promptWindowId: number | null = null;
  private creatingPopupWindow = false;
  private readonly intentionallyClosedWindows = new Set<number>();
  private reevaluatePromise: Promise<void> | null = null;
  private reevaluateAgain = false;
  private suppressEngineEvents = 0;
  private lastReportedCount = 0;

  constructor(options: NostrPromptManagerOptions) {
    this.dispatch = options.dispatch;
    this.ensureRelaxAlarm = options.ensureRelaxAlarm;
    this.getPromptUrl = options.getPromptUrl;
    this.windowsApi = options.windowsApi;
    this.onQueueCountChange = options.onQueueCountChange;
    this.now = options.now ?? (() => Date.now());
    this.maxQueueSize = options.maxQueueSize ?? DEFAULT_MAX_PENDING_PROMPTS;
    this.promptTtlMs = options.promptTtlMs ?? DEFAULT_PROMPT_TTL_MS;
    this.burstWindowMs = options.burstWindowMs ?? DEFAULT_BURST_WINDOW_MS;
    this.maxAutoSignBurst = options.maxAutoSignBurst ?? DEFAULT_MAX_AUTO_SIGN_BURST;
    this.maxAutoCryptoBurst = options.maxAutoCryptoBurst ?? DEFAULT_MAX_AUTO_CRYPTO_BURST;
    this.maxAutoSelfDecryptBurst = options.maxAutoSelfDecryptBurst ?? DEFAULT_MAX_AUTO_SELF_DECRYPT_BURST;
  }

  getPendingCount(): number {
    return this.queue.length;
  }

  hasOpenPanel(): boolean {
    return this.panelPorts.size > 0;
  }

  getFallbackWindowId(): number | null {
    return this.promptWindowId;
  }

  registerPanelPort(port: PromptPortLike, meta: PanelPortMeta = { windowId: null, visible: true }): void {
    this.panelPorts.set(port, meta);
    void this.pushQueueToPort(port);

    // If a fallback popup window is open, hand off seamlessly to the side panel and close the popup.
    if (this.promptWindowId !== null) {
      void this.closeFallbackPopup();
    }
  }

  updatePanelMeta(port: PromptPortLike, meta: Partial<PanelPortMeta>): void {
    const existing = this.panelPorts.get(port);
    if (!existing) return;
    this.panelPorts.set(port, {
      windowId: meta.windowId !== undefined ? meta.windowId : existing.windowId,
      visible: meta.visible !== undefined ? meta.visible : existing.visible,
    });
  }

  unregisterPanelPort(port: PromptPortLike): void {
    this.panelPorts.delete(port);

    // If the last side panel closed while approval prompts are still pending,
    // surface them in a single fallback popup window so requests don't hang.
    if (this.panelPorts.size === 0 && this.queue.length > 0) {
      void this.ensureFallbackPopup();
    }
  }

  registerPopupPort(port: PromptPortLike): void {
    this.popupPorts.add(port);
    void this.pushQueueToPort(port);
  }

  unregisterPopupPort(port: PromptPortLike): void {
    this.popupPorts.delete(port);
  }

  handleWindowRemoved(closedWindowId: number): void {
    if (this.intentionallyClosedWindows.has(closedWindowId)) {
      this.intentionallyClosedWindows.delete(closedWindowId);
      if (this.promptWindowId === closedWindowId) {
        this.promptWindowId = null;
      }
      return;
    }

    if (this.promptWindowId !== closedWindowId) {
      return;
    }

    this.promptWindowId = null;

    // Only reject pending prompts if no side panel is open to handle them.
    if (this.panelPorts.size === 0 && this.queue.length > 0) {
      this.rejectAllInternal('Approval window closed');
      void this.syncSurfaceAndBroadcast();
    }
  }

  handleTabClosed(tabId: number): void {
    if (this.queue.length === 0) return;
    let removedAny = false;
    for (let i = this.queue.length - 1; i >= 0; i -= 1) {
      const item = this.queue[i]!;
      if (item.tabId === tabId) {
        this.queue.splice(i, 1);
        this.clearTimer(item);
        this.resolveWaiters(item, { ok: false, error: 'Requesting tab was closed' });
        removedAny = true;
      }
    }
    if (removedAny) {
      void this.syncSurfaceAndBroadcast();
    }
  }

  handleTabNavigated(tabId: number, newUrl: string): void {
    if (this.queue.length === 0) return;
    let nextOrigin: string | null = null;
    try {
      const parsed = new URL(newUrl);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        nextOrigin = parsed.origin;
      }
    } catch {
      nextOrigin = null;
    }

    let removedAny = false;
    for (let i = this.queue.length - 1; i >= 0; i -= 1) {
      const item = this.queue[i]!;
      if (item.tabId === tabId && item.origin !== nextOrigin) {
        this.queue.splice(i, 1);
        this.clearTimer(item);
        this.resolveWaiters(item, { ok: false, error: 'Requesting page navigated away' });
        removedAny = true;
      }
    }
    if (removedAny) {
      void this.syncSurfaceAndBroadcast();
    }
  }

  handleEngineEvent(event: EngineEvent): void {
    if (this.queue.length === 0) return;
    if (this.suppressEngineEvents > 0) return;
    if (
      event.type === 'STATE_CHANGED' ||
      event.type === 'AUTO_LOCKED' ||
      event.type === 'NOSTR_PERMISSIONS_CHANGED'
    ) {
      void this.reevaluateQueue();
    }
  }

  async handlePageRequest(input: NostrPageRequestInput): Promise<NostrPageRequestResult> {
    let evaluated = (await this.dispatch({
      type: 'NOSTR_PROVIDER_EVALUATE',
      payload: {
        origin: input.origin,
        method: input.method,
        event: input.event,
        peerPubkey: input.peerPubkey,
        text: input.text,
      },
    })) as NostrProviderEvaluateResult;

    if (evaluated.decision.outcome === 'deny') {
      const reason = formatPolicyDenyError(evaluated);
      await this.recordAuditEvent({
        host: evaluated.host,
        pubkey: evaluated.identity?.pubkey ?? null,
        method: input.method,
        outcome: evaluated.decision.code === 'blocked' ? 'blocked' : 'denied',
        eventKind: input.event?.kind,
        peerPubkey: input.peerPubkey,
        summary: evaluated.summary ?? undefined,
        reason,
      });
      return { ok: false, error: reason };
    }

    let escalatedAlerts: NostrSecurityAlert[] | undefined;

    // Auto-allow immediately only when vault is unlocked, policy explicitly allows,
    // burst limits have not been tripped, and post-decryption guard passes.
    if (evaluated.decision.outcome === 'allow' && evaluated.vaultState === 'unlocked') {
      const burstAlert = this.checkAutoAllowBurst(
        evaluated.host,
        evaluated.identity?.pubkey ?? null,
        input.method,
        input.event,
        input.peerPubkey,
      );

      if (burstAlert) {
        escalatedAlerts = [burstAlert];
        evaluated = this.applyEscalatedAlerts(evaluated, escalatedAlerts);
      } else {
        try {
          const executed = (await this.dispatch({
            type: 'NOSTR_PROVIDER_EXECUTE',
            payload: {
              origin: input.origin,
              method: input.method,
              pubkey: evaluated.identity?.pubkey,
              event: input.event,
              peerPubkey: input.peerPubkey,
              text: input.text,
              auditOutcome: 'auto_allowed',
              auditReason: evaluated.decision.reason,
            },
          })) as {
            result: unknown;
            blockedByGuard?: boolean;
            securityAlerts?: NostrSecurityAlert[];
          };

          if (executed.blockedByGuard && executed.securityAlerts?.length) {
            escalatedAlerts = executed.securityAlerts;
            evaluated = this.applyEscalatedAlerts(evaluated, escalatedAlerts);
          } else {
            this.recordAutoAllow(
              evaluated.host,
              evaluated.identity?.pubkey ?? null,
              input.method,
              input.event,
              input.peerPubkey,
            );
            return { ok: true, result: executed.result };
          }
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'Mill Nostr execution failed',
          };
        }
      }
    }

    // Coalesce identical concurrent read-only discovery requests from the same origin & tab.
    if (input.method === 'getPublicKey' || input.method === 'getRelays') {
      const existing = this.queue.find(
        (item) =>
          item.origin === input.origin &&
          item.tabId === input.tabId &&
          item.method === input.method,
      );
      if (existing) {
        return new Promise<NostrPageRequestResult>((resolve) => {
          existing.waiters.push(resolve);
        });
      }
    }

    if (this.queue.length >= this.maxQueueSize) {
      return { ok: false, error: 'Too many pending Mill Nostr requests' };
    }

    const promptId = makePromptId();
    return new Promise<NostrPageRequestResult>((resolve) => {
      const pending: PendingNostrPrompt = {
        promptId,
        origin: input.origin,
        tabId: input.tabId,
        windowId: input.windowId,
        method: input.method,
        event: input.event,
        peerPubkey: input.peerPubkey,
        text: input.text,
        selectedPubkey: null,
        evalResult: evaluated,
        escalatedAlerts,
        createdAt: this.now(),
        timer: null,
        waiters: [resolve],
      };

      if (this.promptTtlMs > 0) {
        pending.timer = setTimeout(() => {
          const idx = this.queue.indexOf(pending);
          if (idx !== -1) {
            this.queue.splice(idx, 1);
            this.clearTimer(pending);
            this.resolveWaiters(pending, { ok: false, error: 'Mill Nostr approval timed out' });
            void this.syncSurfaceAndBroadcast();
          }
        }, this.promptTtlMs);
      }

      this.queue.push(pending);
      void this.syncSurfaceAndBroadcast();
    });
  }

  async getPromptViews(): Promise<PendingNostrPromptView[]> {
    if (this.queue.length === 0) return [];
    const status = (await this.dispatch({ type: 'WALLET_STATUS' })) as EngineStatusSnapshot;
    const theme = status.metadata.theme;
    return this.queue.map((item) => this.toPromptView(item, theme));
  }

  async handlePromptRequest(msg: PromptBgRequest): Promise<PromptBgResponse> {
    switch (msg.action) {
      case 'PROMPT_LIST': {
        const views = await this.getPromptViews();
        return { ok: true, data: views };
      }

      case 'PROMPT_GET': {
        const pending = this.queue.find((item) => item.promptId === msg.promptId);
        if (!pending) {
          return { ok: false, error: 'Approval prompt expired or already handled' };
        }
        const status = (await this.dispatch({ type: 'WALLET_STATUS' })) as EngineStatusSnapshot;
        return { ok: true, data: this.toPromptView(pending, status.metadata.theme) };
      }

      case 'PROMPT_UNLOCK': {
        this.suppressEngineEvents += 1;
        try {
          await this.dispatch({
            type: 'VAULT_UNLOCK',
            payload: { password: msg.password },
          });
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'Incorrect vault password',
          };
        } finally {
          this.suppressEngineEvents -= 1;
        }
        await this.reevaluateQueue();
        const views = await this.getPromptViews();
        return { ok: true, data: views };
      }

      case 'PROMPT_SET_IDENTITY': {
        const pending = this.queue.find((item) => item.promptId === msg.promptId);
        if (!pending) {
          return { ok: false, error: 'Approval prompt expired or already handled' };
        }
        if (pending.evalResult.identityLocked) {
          return {
            ok: false,
            error: 'This event specifies a fixed author pubkey and cannot switch identities',
          };
        }

        const nextEval = (await this.dispatch({
          type: 'NOSTR_PROVIDER_EVALUATE',
          payload: {
            origin: pending.origin,
            method: pending.method,
            pubkey: msg.pubkey,
            event: pending.event,
            peerPubkey: pending.peerPubkey,
            text: pending.text,
          },
        })) as NostrProviderEvaluateResult;

        pending.selectedPubkey = msg.pubkey;
        pending.evalResult =
          pending.escalatedAlerts?.length && nextEval.decision.outcome !== 'deny'
            ? this.applyEscalatedAlerts(nextEval, pending.escalatedAlerts)
            : nextEval;
        await this.broadcastQueue();
        const views = await this.getPromptViews();
        return { ok: true, data: views };
      }

      case 'PROMPT_DECIDE': {
        const idx = this.queue.findIndex((item) => item.promptId === msg.promptId);
        if (idx === -1) {
          return { ok: false, error: 'Approval prompt expired or already handled' };
        }
        const pending = this.queue[idx]!;

        if (msg.decision === 'deny') {
          this.queue.splice(idx, 1);
          this.clearTimer(pending);
          this.resolveWaiters(pending, { ok: false, error: 'User rejected the request' });
          await this.recordAuditEvent({
            host: pending.evalResult.host,
            pubkey: pending.evalResult.identity?.pubkey ?? null,
            method: pending.method,
            outcome: 'denied',
            eventKind: pending.event?.kind,
            peerPubkey: pending.peerPubkey,
            summary: pending.evalResult.summary ?? undefined,
            reason: 'Rejected by user',
          });
          await this.syncSurfaceAndBroadcast();
          return { ok: true, data: await this.getPromptViews() };
        }

        if (msg.decision === 'block') {
          this.queue.splice(idx, 1);
          this.clearTimer(pending);
          const blockPubkey = pending.evalResult.identity?.pubkey;
          this.clearBurstHistory(pending.evalResult.host, blockPubkey ?? null);
          if (blockPubkey) {
            this.suppressEngineEvents += 1;
            try {
              await this.dispatch({
                type: 'NOSTR_PERMISSION_SET_TRUST',
                payload: {
                  pubkey: blockPubkey,
                  host: pending.evalResult.host,
                  level: 'blocked',
                },
              });
            } catch {
              // Proceed with rejection even if persistence fails.
            } finally {
              this.suppressEngineEvents -= 1;
            }
          }
          this.resolveWaiters(pending, {
            ok: false,
            error: `Site ${pending.evalResult.host} blocked by user`,
          });
          await this.recordAuditEvent({
            host: pending.evalResult.host,
            pubkey: blockPubkey ?? null,
            method: pending.method,
            outcome: 'blocked',
            eventKind: pending.event?.kind,
            peerPubkey: pending.peerPubkey,
            summary: pending.evalResult.summary ?? undefined,
            reason: 'Blocked by user',
          });
          await this.reevaluateQueue();
          return { ok: true, data: await this.getPromptViews() };
        }

        // Approve & execute
        if (pending.evalResult.decision.outcome === 'deny') {
          return { ok: false, error: formatPolicyDenyError(pending.evalResult) };
        }

        // Never attach standing trust, per-kind, or relax grants when security alerts are active.
        const hasSecurityAlerts =
          Boolean(pending.escalatedAlerts?.length) ||
          (pending.evalResult.decision.outcome === 'prompt' &&
            Boolean(pending.evalResult.decision.securityAlerts?.length));
        const effectiveGrant = hasSecurityAlerts ? undefined : msg.grant;

        this.suppressEngineEvents += 1;
        try {
          const executed = (await this.dispatch({
            type: 'NOSTR_PROVIDER_EXECUTE',
            payload: {
              origin: pending.origin,
              method: pending.method,
              pubkey: pending.evalResult.identity?.pubkey,
              event: pending.event,
              peerPubkey: pending.peerPubkey,
              text: pending.text,
              grant: effectiveGrant,
              rememberSiteIdentity: true,
              auditOutcome: 'approved',
              auditReason: this.describeGrantAuditReason(effectiveGrant),
            },
          })) as { result: unknown };

          if (effectiveGrant?.relaxMinutes && effectiveGrant.relaxMinutes > 0) {
            await this.ensureRelaxAlarm?.();
          }

          const currentIdx = this.queue.indexOf(pending);
          if (currentIdx !== -1) {
            this.queue.splice(currentIdx, 1);
          }
          this.clearTimer(pending);
          this.resolveWaiters(pending, { ok: true, result: executed.result });
        } catch (err) {
          return {
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to execute Nostr request',
          };
        } finally {
          this.suppressEngineEvents -= 1;
        }

        // Re-evaluate remaining queued prompts so newly granted permissions
        // (e.g. Read-Only / NIP-42 relay auth, Trusted, standing kind, or Relax)
        // cascade automatically across stacked requests.
        if (this.queue.length > 0) {
          await this.reevaluateQueue();
        } else {
          await this.syncSurfaceAndBroadcast();
        }
        return { ok: true, data: await this.getPromptViews() };
      }

      case 'PROMPT_DECIDE_BULK': {
        if (this.queue.length === 0) {
          return { ok: true, data: [] };
        }

        if (msg.scope === 'all') {
          const snapshot = [...this.queue];
          this.rejectAllInternal('User rejected all pending requests');
          for (const item of snapshot) {
            await this.recordAuditEvent({
              host: item.evalResult.host,
              pubkey: item.evalResult.identity?.pubkey ?? null,
              method: item.method,
              outcome: 'denied',
              eventKind: item.event?.kind,
              peerPubkey: item.peerPubkey,
              summary: item.evalResult.summary ?? undefined,
              reason: 'Rejected all pending requests',
            });
          }
          await this.syncSurfaceAndBroadcast();
          return { ok: true, data: [] };
        }

        if (msg.scope === 'host' && msg.host) {
          const targetHost = msg.host.toLowerCase();
          if (msg.decision === 'block' && msg.pubkey) {
            this.clearBurstHistory(targetHost, msg.pubkey);
            this.suppressEngineEvents += 1;
            try {
              await this.dispatch({
                type: 'NOSTR_PERMISSION_SET_TRUST',
                payload: {
                  pubkey: msg.pubkey,
                  host: targetHost,
                  level: 'blocked',
                },
              });
            } catch {
              // Proceed with rejection even if persistence fails.
            } finally {
              this.suppressEngineEvents -= 1;
            }
          }

          for (let i = this.queue.length - 1; i >= 0; i -= 1) {
            const item = this.queue[i]!;
            if (item.evalResult.host.toLowerCase() === targetHost) {
              this.queue.splice(i, 1);
              this.clearTimer(item);
              this.resolveWaiters(item, {
                ok: false,
                error:
                  msg.decision === 'block'
                    ? `Site ${item.evalResult.host} blocked by user`
                    : `User rejected pending requests from ${item.evalResult.host}`,
              });
              await this.recordAuditEvent({
                host: item.evalResult.host,
                pubkey: item.evalResult.identity?.pubkey ?? null,
                method: item.method,
                outcome: msg.decision === 'block' ? 'blocked' : 'denied',
                eventKind: item.event?.kind,
                peerPubkey: item.peerPubkey,
                summary: item.evalResult.summary ?? undefined,
                reason:
                  msg.decision === 'block'
                    ? `Blocked ${item.evalResult.host}`
                    : `Rejected requests from ${item.evalResult.host}`,
              });
            }
          }

          if (this.queue.length > 0 && msg.decision === 'block') {
            await this.reevaluateQueue();
          } else {
            await this.syncSurfaceAndBroadcast();
          }
          return { ok: true, data: await this.getPromptViews() };
        }

        return { ok: false, error: 'Invalid bulk prompt decision' };
      }

      default:
        return { ok: false, error: 'Unsupported prompt action' };
    }
  }

  /**
   * Re-evaluate every remaining queued prompt against current vault state, identities,
   * and site permissions. Auto-executes newly allowed prompts and auto-rejects newly
   * denied prompts. Coalesces concurrent invocations so callers always await completion.
   */
  reevaluateQueue(): Promise<void> {
    if (this.reevaluatePromise) {
      this.reevaluateAgain = true;
      return this.reevaluatePromise;
    }

    const run = (async () => {
      do {
        this.reevaluateAgain = false;
        if (this.queue.length === 0) {
          await this.syncSurfaceAndBroadcast();
          continue;
        }

        this.suppressEngineEvents += 1;
        try {
          let i = 0;
          while (i < this.queue.length) {
            const item = this.queue[i]!;
            let evaluated: NostrProviderEvaluateResult;
            try {
              evaluated = (await this.dispatch({
                type: 'NOSTR_PROVIDER_EVALUATE',
                payload: {
                  origin: item.origin,
                  method: item.method,
                  pubkey: item.selectedPubkey ?? undefined,
                  event: item.event,
                  peerPubkey: item.peerPubkey,
                  text: item.text,
                },
              })) as NostrProviderEvaluateResult;
            } catch {
              i += 1;
              continue;
            }

            if (evaluated.decision.outcome === 'deny') {
              item.evalResult = evaluated;
              const reason = formatPolicyDenyError(evaluated);
              this.queue.splice(i, 1);
              this.clearTimer(item);
              this.resolveWaiters(item, { ok: false, error: reason });
              await this.recordAuditEvent({
                host: evaluated.host,
                pubkey: evaluated.identity?.pubkey ?? null,
                method: item.method,
                outcome: evaluated.decision.code === 'blocked' ? 'blocked' : 'denied',
                eventKind: item.event?.kind,
                peerPubkey: item.peerPubkey,
                summary: evaluated.summary ?? undefined,
                reason,
              });
              continue;
            }

            // Never silently auto-allow a prompt that was previously escalated by a security guard.
            if (item.escalatedAlerts?.length) {
              item.evalResult = this.applyEscalatedAlerts(evaluated, item.escalatedAlerts);
              i += 1;
              continue;
            }

            item.evalResult = evaluated;

            if (evaluated.decision.outcome === 'allow' && evaluated.vaultState === 'unlocked') {
              const burstAlert = this.checkAutoAllowBurst(
                evaluated.host,
                evaluated.identity?.pubkey ?? null,
                item.method,
                item.event,
                item.peerPubkey,
              );
              if (burstAlert) {
                item.escalatedAlerts = [burstAlert];
                item.evalResult = this.applyEscalatedAlerts(evaluated, item.escalatedAlerts);
                i += 1;
                continue;
              }

              try {
                const executed = (await this.dispatch({
                  type: 'NOSTR_PROVIDER_EXECUTE',
                  payload: {
                    origin: item.origin,
                    method: item.method,
                    pubkey: evaluated.identity?.pubkey,
                    event: item.event,
                    peerPubkey: item.peerPubkey,
                    text: item.text,
                    auditOutcome: 'auto_allowed',
                    auditReason: evaluated.decision.reason,
                  },
                })) as {
                  result: unknown;
                  blockedByGuard?: boolean;
                  securityAlerts?: NostrSecurityAlert[];
                };

                if (executed.blockedByGuard && executed.securityAlerts?.length) {
                  item.escalatedAlerts = executed.securityAlerts;
                  item.evalResult = this.applyEscalatedAlerts(evaluated, item.escalatedAlerts);
                  i += 1;
                  continue;
                }

                this.recordAutoAllow(
                  evaluated.host,
                  evaluated.identity?.pubkey ?? null,
                  item.method,
                  item.event,
                  item.peerPubkey,
                );
                this.queue.splice(i, 1);
                this.clearTimer(item);
                this.resolveWaiters(item, { ok: true, result: executed.result });
                continue;
              } catch (err) {
                this.queue.splice(i, 1);
                this.clearTimer(item);
                this.resolveWaiters(item, {
                  ok: false,
                  error: err instanceof Error ? err.message : 'Mill Nostr execution failed',
                });
                continue;
              }
            }

            i += 1;
          }
        } finally {
          this.suppressEngineEvents -= 1;
        }

        await this.syncSurfaceAndBroadcast();
      } while (this.reevaluateAgain);
    })().finally(() => {
      this.reevaluatePromise = null;
    });

    this.reevaluatePromise = run;
    return run;
  }

  private applyEscalatedAlerts(
    evaluated: NostrProviderEvaluateResult,
    alerts: NostrSecurityAlert[],
  ): NostrProviderEvaluateResult {
    const existingAlerts =
      evaluated.decision.outcome === 'prompt' ? (evaluated.decision.securityAlerts ?? []) : [];
    const merged: NostrSecurityAlert[] = [...existingAlerts];
    for (const alert of alerts) {
      if (!merged.some((a) => a.code === alert.code && a.title === alert.title)) {
        merged.push(alert);
      }
    }
    return {
      ...evaluated,
      decision: {
        outcome: 'prompt',
        reason: merged[0]?.detail ?? evaluated.decision.reason,
        classification: evaluated.decision.classification,
        allowStandingKindGrant: false,
        allowTimedRelax: false,
        allowReadOnlyUpgrade: false,
        securityAlerts: merged,
      },
    };
  }

  private getBurstBuckets(
    method: NostrProviderMethod,
    event: UnsignedNostrEvent | undefined,
    peerPubkey: string | undefined,
    targetPubkey: string | null,
  ): Array<{ bucket: 'sign' | 'crypto' | 'self_decrypt'; limit: number }> {
    if (method === 'getPublicKey' || method === 'getRelays') {
      return [];
    }
    if (method === 'signEvent') {
      // Exclude NIP-42 relay auth (kind 22242) because clients legitimately auth to many relays on startup.
      if (event?.kind === 22242) {
        return [];
      }
      return this.maxAutoSignBurst > 0
        ? [{ bucket: 'sign', limit: this.maxAutoSignBurst }]
        : [];
    }
    const buckets: Array<{ bucket: 'sign' | 'crypto' | 'self_decrypt'; limit: number }> = [];
    const isSelfDecrypt =
      (method === 'nip04.decrypt' || method === 'nip44.decrypt') &&
      typeof peerPubkey === 'string' &&
      typeof targetPubkey === 'string' &&
      peerPubkey.trim().toLowerCase() === targetPubkey.trim().toLowerCase();
    if (isSelfDecrypt && this.maxAutoSelfDecryptBurst > 0) {
      buckets.push({ bucket: 'self_decrypt', limit: this.maxAutoSelfDecryptBurst });
    }
    if (this.maxAutoCryptoBurst > 0) {
      buckets.push({ bucket: 'crypto', limit: this.maxAutoCryptoBurst });
    }
    return buckets;
  }

  private getRecentBurstTimestamps(key: string, nowMs: number): number[] {
    const cutoff = nowMs - this.burstWindowMs;
    const prev = this.autoAllowHistory.get(key);
    if (!prev || prev.length === 0) return [];
    const recent = prev.filter((ts) => ts > cutoff);
    if (recent.length === 0) {
      this.autoAllowHistory.delete(key);
    } else if (recent.length !== prev.length) {
      this.autoAllowHistory.set(key, recent);
    }
    return recent;
  }

  private checkAutoAllowBurst(
    host: string,
    targetPubkey: string | null,
    method: NostrProviderMethod,
    event: UnsignedNostrEvent | undefined,
    peerPubkey: string | undefined,
  ): NostrSecurityAlert | null {
    if (this.burstWindowMs <= 0 || !targetPubkey) return null;
    const nowMs = this.now();
    const normHost = host.toLowerCase();
    const normPub = targetPubkey.toLowerCase();
    const windowSec = Math.max(1, Math.round(this.burstWindowMs / 1000));

    for (const { bucket, limit } of this.getBurstBuckets(method, event, peerPubkey, normPub)) {
      const key = `${normHost}::${normPub}::${bucket}`;
      const recent = this.getRecentBurstTimestamps(key, nowMs);
      if (recent.length >= limit) {
        if (bucket === 'self_decrypt') {
          return {
            code: 'burst_anomaly',
            severity: 'danger',
            title: 'Unusual burst of self-decryption requests',
            detail: `${host} automatically requested ${recent.length + 1} self-decryptions within ${windowSec} seconds. Compromised scripts use rapid self-decryption to harvest stored wallet connections and private settings.`,
          };
        }
        if (bucket === 'sign') {
          return {
            code: 'burst_anomaly',
            severity: 'danger',
            title: 'Unusual burst of background signing requests',
            detail: `${host} automatically requested ${recent.length + 1} event signatures within ${windowSec} seconds. Review carefully or block this site if you did not initiate this activity.`,
          };
        }
        return {
          code: 'burst_anomaly',
          severity: 'warning',
          title: 'Unusual burst of encryption requests',
          detail: `${host} automatically requested ${recent.length + 1} encryption or decryption calls within ${windowSec} seconds. Review carefully or block this site if you did not initiate this activity.`,
        };
      }
    }
    return null;
  }

  private recordAutoAllow(
    host: string,
    targetPubkey: string | null,
    method: NostrProviderMethod,
    event: UnsignedNostrEvent | undefined,
    peerPubkey: string | undefined,
  ): void {
    if (this.burstWindowMs <= 0 || !targetPubkey) return;
    const nowMs = this.now();
    const normHost = host.toLowerCase();
    const normPub = targetPubkey.toLowerCase();
    for (const { bucket } of this.getBurstBuckets(method, event, peerPubkey, normPub)) {
      const key = `${normHost}::${normPub}::${bucket}`;
      const recent = this.getRecentBurstTimestamps(key, nowMs);
      recent.push(nowMs);
      this.autoAllowHistory.set(key, recent);
    }
  }

  private clearBurstHistory(host: string, targetPubkey: string | null): void {
    const prefix = targetPubkey
      ? `${host.toLowerCase()}::${targetPubkey.toLowerCase()}::`
      : `${host.toLowerCase()}::`;
    for (const key of [...this.autoAllowHistory.keys()]) {
      if (key.startsWith(prefix)) {
        this.autoAllowHistory.delete(key);
      }
    }
  }

  private describeGrantAuditReason(grant?: NostrApprovalGrant): string {
    if (!grant) return 'Approved once';
    if (grant.trustLevel === 'trusted') return 'Approved & trusted site';
    if (grant.trustLevel === 'readonly') return 'Approved & granted Read-Only';
    if (typeof grant.standingKind === 'number') return `Approved & allowed kind ${grant.standingKind}`;
    if (typeof grant.relaxMinutes === 'number' && grant.relaxMinutes > 0) {
      return `Approved & relaxed ${grant.relaxMinutes}m`;
    }
    return 'Approved once';
  }

  private async recordAuditEvent(payload: {
    host: string;
    pubkey: string | null;
    method: NostrProviderMethod;
    outcome: NostrSigningHistoryOutcome;
    eventKind?: number;
    eventId?: string;
    peerPubkey?: string;
    summary?: string;
    reason?: string;
  }): Promise<void> {
    try {
      // Never persist DM/encryption content in history summaries.
      const safeSummary =
        payload.method === 'nip44.encrypt' ||
        payload.method === 'nip44.decrypt' ||
        payload.method === 'nip04.encrypt' ||
        payload.method === 'nip04.decrypt'
          ? undefined
          : payload.eventKind === 4 || payload.eventKind === 14 || payload.eventKind === 1059
            ? undefined
            : payload.summary;
      await this.dispatch({
        type: 'NOSTR_HISTORY_RECORD',
        payload: {
          ...payload,
          summary: safeSummary,
          timestamp: this.now(),
        },
      });
    } catch {
      // Never block request settlement on audit log persistence.
    }
  }

  private toPromptView(
    pending: PendingNostrPrompt,
    theme: EngineStatusSnapshot['metadata']['theme'],
  ): PendingNostrPromptView {
    return {
      promptId: pending.promptId,
      origin: pending.origin,
      host: pending.evalResult.host,
      method: pending.method,
      vaultState: pending.evalResult.vaultState,
      theme,
      identity: pending.evalResult.identity,
      identitySource: pending.evalResult.identitySource,
      identityLocked: pending.evalResult.identityLocked,
      isMultiAccountHost: pending.evalResult.isMultiAccountHost,
      activeIdentityPubkey: pending.evalResult.activeIdentityPubkey,
      availableIdentities: pending.evalResult.availableIdentities,
      hostTrustByPubkey: pending.evalResult.hostTrustByPubkey,
      decision: pending.evalResult.decision,
      summary: pending.evalResult.summary,
      event: pending.event,
      peerPubkey: pending.peerPubkey,
      textPreview: buildTextPreview(pending.method, pending.text),
      createdAt: pending.createdAt,
    };
  }

  private clearTimer(pending: PendingNostrPrompt): void {
    if (pending.timer !== null) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
  }

  private resolveWaiters(pending: PendingNostrPrompt, value: NostrPageRequestResult): void {
    const waiters = pending.waiters.splice(0, pending.waiters.length);
    for (const resolve of waiters) {
      try {
        resolve(value);
      } catch {
        // Ignore callback errors.
      }
    }
  }

  private rejectAllInternal(error: string): void {
    const items = this.queue.splice(0, this.queue.length);
    for (const item of items) {
      this.clearTimer(item);
      this.resolveWaiters(item, { ok: false, error });
    }
  }

  private reportQueueCount(): void {
    const count = this.queue.length;
    if (count !== this.lastReportedCount) {
      this.lastReportedCount = count;
      this.onQueueCountChange?.(count);
    }
  }

  private async syncSurfaceAndBroadcast(): Promise<void> {
    this.reportQueueCount();
    await this.broadcastQueue();

    if (this.queue.length === 0) {
      if (this.promptWindowId !== null) {
        await this.closeFallbackPopup();
      }
      return;
    }

    // Panel-first: only open/focus the single fallback popup when NO side panel is open.
    if (this.panelPorts.size === 0) {
      await this.ensureFallbackPopup();
    } else if (this.promptWindowId !== null) {
      await this.closeFallbackPopup();
    }
  }

  private async pushQueueToPort(port: PromptPortLike): Promise<void> {
    const prompts = await this.getPromptViews();
    const envelope: PortPromptsEnvelope = { kind: 'prompts', prompts };
    try {
      port.postMessage(envelope);
    } catch {
      this.panelPorts.delete(port);
      this.popupPorts.delete(port);
    }
  }

  private async broadcastQueue(): Promise<void> {
    const prompts = await this.getPromptViews();
    const envelope: PortPromptsEnvelope = { kind: 'prompts', prompts };

    for (const port of [...this.panelPorts.keys()]) {
      try {
        port.postMessage(envelope);
      } catch {
        this.panelPorts.delete(port);
      }
    }

    for (const port of [...this.popupPorts]) {
      try {
        port.postMessage(envelope);
      } catch {
        this.popupPorts.delete(port);
      }
    }
  }

  private async ensureFallbackPopup(): Promise<void> {
    if (this.queue.length === 0 || this.panelPorts.size > 0) return;

    // If a fallback popup already exists, focus it instead of spawning another window.
    if (this.promptWindowId !== null) {
      if (this.windowsApi?.update) {
        try {
          await Promise.resolve(this.windowsApi.update(this.promptWindowId, { focused: true }));
          return;
        } catch {
          // Existing popup window is gone; fall through to create a fresh single window.
          this.promptWindowId = null;
        }
      } else {
        return;
      }
    }

    if (this.creatingPopupWindow) {
      // Another concurrent request is already opening the single fallback popup.
      return;
    }

    if (!this.windowsApi?.create) {
      this.rejectAllInternal('Browser windows API unavailable for Nostr approval prompt');
      this.reportQueueCount();
      return;
    }

    this.creatingPopupWindow = true;
    try {
      const createdWin = await Promise.resolve(
        this.windowsApi.create({
          url: this.getPromptUrl(),
          type: 'popup',
          width: 420,
          height: 660,
          focused: true,
        }),
      );
      if (createdWin && typeof createdWin.id === 'number') {
        this.promptWindowId = createdWin.id;
      }
    } catch {
      this.rejectAllInternal('Failed to open Mill approval popup');
      this.reportQueueCount();
      return;
    } finally {
      this.creatingPopupWindow = false;
    }

    // If the queue drained or a side panel opened while the popup was being created, close it immediately.
    if ((this.queue.length === 0 || this.panelPorts.size > 0) && this.promptWindowId !== null) {
      await this.closeFallbackPopup();
    }
  }

  private async closeFallbackPopup(): Promise<void> {
    const winId = this.promptWindowId;
    if (winId === null) return;
    this.promptWindowId = null;
    this.intentionallyClosedWindows.add(winId);
    if (!this.windowsApi?.remove) return;
    try {
      await Promise.resolve(this.windowsApi.remove(winId));
    } catch {
      this.intentionallyClosedWindows.delete(winId);
    }
  }
}
