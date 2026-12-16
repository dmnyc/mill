import type {
  EngineEvent,
  EngineRequest,
  ScrupleProviderEstimateTxResult,
  ScrupleProviderEvaluateResult,
} from '../engine/protocol';
import { formatScruple, parseScrupleToGrains } from '../lib/amount';
import { getTabs } from '../lib/ext';
import type {
  PendingScruplePromptView,
  PortScruplePromptsEnvelope,
  ScruplePromptBgRequest,
  ScruplePromptBgResponse,
  ScruplePromptTxPreview,
  ScrupleProviderMethod,
} from '../provider/scruple-protocol';
import { isInsecureHttpOrigin, normalizeScrupleOrigin } from '../scruple/permissions';
import type { PromptPortLike, PromptWindowsApiLike } from './nostr-prompt-manager';

export interface ScruplePageRequestInput {
  origin: string;
  tabId: number | null;
  windowId: number | null;
  method: ScrupleProviderMethod;
  message?: string;
  txParams?: Record<string, unknown>;
}

export interface ScruplePageRequestResult {
  ok: boolean;
  result?: unknown;
  error?: string;
}

interface PendingScruplePrompt {
  promptId: string;
  origin: string;
  tabId: number | null;
  windowId: number | null;
  method: ScrupleProviderMethod;
  message?: string;
  txPreview?: ScruplePromptTxPreview;
  selectedWalletId: string | null;
  evalResult: ScrupleProviderEvaluateResult;
  createdAt: number;
  timer: ReturnType<typeof setTimeout> | null;
  waiters: Array<(value: ScruplePageRequestResult) => void>;
}

export interface ScruplePromptManagerOptions {
  dispatch: (request: EngineRequest) => Promise<unknown>;
  getPromptUrl: () => string;
  windowsApi?: PromptWindowsApiLike;
  onQueueCountChange?: (count: number) => void;
  now?: () => number;
  maxQueueSize?: number;
  maxPerOriginQueueSize?: number;
  promptTtlMs?: number;
}

export const DEFAULT_MAX_PENDING_SCRUPLE_PROMPTS = 25;
export const DEFAULT_MAX_PENDING_SCRUPLE_PROMPTS_PER_ORIGIN = 4;
export const DEFAULT_SCRUPLE_PROMPT_TTL_MS = 5 * 60 * 1000;
const DEFAULT_DUST_FLOOR_GRAINS = 5_000n;
const MAX_AMOUNT_GRAINS = 21_000_000n * 100_000_000n;
const MAX_MESSAGE_PREVIEW_CHARS = 500;

export function hasBidiOrControlChars(value: string): boolean {
  // Bidi overrides/isolates/marks + ASCII/C1 control chars excluding \n, \r, \t.
  return /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/.test(
    value,
  );
}

function makePromptId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `scruple-${crypto.randomUUID()}`;
  }
  return `scruple-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface ParsedSendTxInput {
  toAddress: string;
  amountGrains: bigint;
  feeRateGrainsPerByte: number;
  fastFluff: boolean;
  label?: string;
  message?: string;
}

export function parseSendTransactionParams(
  params: Record<string, unknown>,
  dustFloorGrains: bigint,
): { ok: true; value: ParsedSendTxInput } | { ok: false; error: string } {
  let uriAddress: string | undefined;
  let uriAmountXsl: string | undefined;
  let uriLabel: string | undefined;
  let uriMessage: string | undefined;

  if (typeof params.uri === 'string' && params.uri.trim()) {
    const rawUri = params.uri.trim();
    const stripped = /^scruple:/i.test(rawUri) ? rawUri.slice('scruple:'.length) : rawUri;
    const [addrPart, queryPart] = stripped.split('?');
    uriAddress = (addrPart ?? '').trim();
    if (queryPart) {
      const qs = new URLSearchParams(queryPart);
      uriAmountXsl = qs.get('amount') ?? undefined;
      uriLabel = qs.get('label') ?? undefined;
      uriMessage = qs.get('message') ?? undefined;
    }
  }

  const explicitToCandidates = [
    typeof params.to === 'string' ? params.to.trim() : '',
    typeof params.toAddress === 'string' ? params.toAddress.trim() : '',
    typeof params.address === 'string' ? params.address.trim() : '',
  ].filter(Boolean);

  if (uriAddress && explicitToCandidates.some((c) => c.toLowerCase() !== uriAddress!.toLowerCase())) {
    return { ok: false, error: 'Conflicting recipient addresses in sendTransaction request.' };
  }
  if (
    explicitToCandidates.length > 1 &&
    explicitToCandidates.some((c) => c.toLowerCase() !== explicitToCandidates[0]!.toLowerCase())
  ) {
    return { ok: false, error: 'Conflicting recipient addresses in sendTransaction request.' };
  }

  const rawTo = explicitToCandidates[0] || uriAddress || '';

  if (!rawTo) {
    return { ok: false, error: 'Missing recipient Scruple address (`to`).' };
  }

  let grainsFromGrainsField: bigint | null = null;
  if (params.amountGrains !== undefined && params.amountGrains !== null && params.amountGrains !== '') {
    let rawGrainsStr: string;
    if (typeof params.amountGrains === 'string') {
      rawGrainsStr = params.amountGrains.trim();
    } else if (typeof params.amountGrains === 'bigint') {
      rawGrainsStr = params.amountGrains.toString();
    } else {
      return {
        ok: false,
        error: '`amountGrains` must be an integer string or bigint.',
      };
    }
    try {
      grainsFromGrainsField = parseScrupleToGrains(rawGrainsStr, 'grains');
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid `amountGrains` value.',
      };
    }
  }

  let grainsFromXslField: bigint | null = null;
  if (
    params.amountXsl !== undefined &&
    params.amountXsl !== null &&
    params.amountXsl !== '' &&
    uriAmountXsl !== undefined &&
    uriAmountXsl !== ''
  ) {
    if (typeof params.amountXsl !== 'string') {
      return { ok: false, error: '`amountXsl` must be a decimal string.' };
    }
    try {
      const a = parseScrupleToGrains(params.amountXsl.trim(), 'xsl');
      const b = parseScrupleToGrains(uriAmountXsl.trim(), 'xsl');
      if (a !== b) {
        return { ok: false, error: 'Conflicting `amountXsl` and URI `amount` values.' };
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid `amountXsl` value.',
      };
    }
  }
  const rawXsl = params.amountXsl ?? uriAmountXsl;
  if (rawXsl !== undefined && rawXsl !== null && rawXsl !== '') {
    if (typeof rawXsl !== 'string') {
      return {
        ok: false,
        error: '`amountXsl` must be a decimal string (e.g. "1.5") to avoid precision loss.',
      };
    }
    const rawXslStr = rawXsl.trim();
    try {
      grainsFromXslField = parseScrupleToGrains(rawXslStr, 'xsl');
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Invalid `amountXsl` value.',
      };
    }
  }

  if (grainsFromGrainsField !== null && grainsFromXslField !== null) {
    if (grainsFromGrainsField !== grainsFromXslField) {
      return {
        ok: false,
        error: 'Conflicting `amountGrains` and `amountXsl` values in sendTransaction request.',
      };
    }
  }

  const amountGrains = grainsFromGrainsField ?? grainsFromXslField;
  if (amountGrains === null) {
    return {
      ok: false,
      error: 'Specify `amountXsl` or `amountGrains` in sendTransaction request.',
    };
  }
  if (amountGrains <= 0n) {
    return { ok: false, error: 'Transaction amount must be greater than zero.' };
  }
  if (amountGrains > MAX_AMOUNT_GRAINS) {
    return { ok: false, error: 'Transaction amount exceeds maximum Scruple supply.' };
  }
  if (amountGrains < dustFloorGrains) {
    return {
      ok: false,
      error: `Amount is below the dust floor (${formatScruple(dustFloorGrains, { unit: 'xsl', minDecimals: 2 })} / ${dustFloorGrains.toString()} grains).`,
    };
  }

  let feeRateGrainsPerByte = 1;
  if (params.feeRateGrainsPerByte !== undefined && params.feeRateGrainsPerByte !== null) {
    const rawRate = Number(params.feeRateGrainsPerByte);
    if (!Number.isFinite(rawRate) || rawRate < 1 || rawRate > 1_000) {
      return { ok: false, error: '`feeRateGrainsPerByte` must be between 1 and 1000.' };
    }
    feeRateGrainsPerByte = Math.round(rawRate);
  }

  const fastFluff = Boolean(params.fastFluff);
  const label =
    typeof params.label === 'string' && params.label.trim()
      ? params.label.trim().slice(0, 120)
      : uriLabel?.trim().slice(0, 120) || undefined;
  const message =
    typeof params.message === 'string' && params.message.trim()
      ? params.message.trim().slice(0, 240)
      : uriMessage?.trim().slice(0, 240) || undefined;

  return {
    ok: true,
    value: {
      toAddress: rawTo,
      amountGrains,
      feeRateGrainsPerByte,
      fastFluff,
      label,
      message,
    },
  };
}

export async function broadcastScrupleProviderEvent(
  event: 'accountsChanged' | 'networkChanged',
  payload: unknown,
  allowedOrigins: string[],
): Promise<void> {
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) return;
  const tabsApi = getTabs();
  if (!tabsApi?.query || !tabsApi?.sendMessage) return;

  const normalizedOrigins = allowedOrigins.map((o) => normalizeScrupleOrigin(o)).filter(Boolean);
  if (normalizedOrigins.length === 0) return;

  try {
    const tabs = await tabsApi.query({});
    for (const tab of tabs) {
      if (typeof tab.id === 'number') {
        void tabsApi
          .sendMessage(tab.id, {
            channel: 'mill-scruple-event',
            event,
            payload,
            allowedOrigins: normalizedOrigins,
          })
          .catch(() => {});
      }
    }
  } catch {
    // Ignore tab broadcast errors.
  }
}

export class ScruplePromptManager {
  private readonly dispatch: (request: EngineRequest) => Promise<unknown>;
  private readonly getPromptUrl: () => string;
  private readonly windowsApi?: PromptWindowsApiLike;
  private readonly onQueueCountChange?: (count: number) => void;
  private readonly now: () => number;
  private readonly maxQueueSize: number;
  private readonly maxPerOriginQueueSize: number;
  private readonly promptTtlMs: number;

  private readonly queue: PendingScruplePrompt[] = [];
  private readonly panelPorts = new Set<PromptPortLike>();
  private readonly popupPorts = new Set<PromptPortLike>();

  private promptWindowId: number | null = null;
  private creatingPopupWindow = false;
  private readonly intentionallyClosedWindows = new Set<number>();
  private reevaluatePromise: Promise<void> | null = null;
  private reevaluateAgain = false;
  private suppressEngineEvents = 0;
  private lastReportedCount = 0;

  constructor(options: ScruplePromptManagerOptions) {
    this.dispatch = options.dispatch;
    this.getPromptUrl = options.getPromptUrl;
    this.windowsApi = options.windowsApi;
    this.onQueueCountChange = options.onQueueCountChange;
    this.now = options.now ?? (() => Date.now());
    this.maxQueueSize = options.maxQueueSize ?? DEFAULT_MAX_PENDING_SCRUPLE_PROMPTS;
    this.maxPerOriginQueueSize =
      options.maxPerOriginQueueSize ?? DEFAULT_MAX_PENDING_SCRUPLE_PROMPTS_PER_ORIGIN;
    this.promptTtlMs = options.promptTtlMs ?? DEFAULT_SCRUPLE_PROMPT_TTL_MS;
  }

  getPendingCount(): number {
    return this.queue.length;
  }

  registerPanelPort(port: PromptPortLike): void {
    this.panelPorts.add(port);
    void this.pushQueueToPort(port);

    if (this.promptWindowId !== null) {
      void this.closeFallbackPopup();
    }
  }

  updatePanelMeta(
    _port: PromptPortLike,
    _meta: { windowId?: number | null; visible?: boolean },
  ): void {
    // Panel metadata is tracked for parity with NostrPromptManager.
  }

  unregisterPanelPort(port: PromptPortLike): void {
    this.panelPorts.delete(port);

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
      event.type === 'SCRUPLE_PERMISSIONS_CHANGED'
    ) {
      void this.reevaluateQueue();
    }
  }

  async handlePageRequest(input: ScruplePageRequestInput): Promise<ScruplePageRequestResult> {
    const normalizedOrigin = normalizeScrupleOrigin(input.origin);
    if (!normalizedOrigin) {
      return { ok: false, error: 'Invalid or unsupported site origin.' };
    }

    const evaluated = (await this.dispatch({
      type: 'SCRUPLE_PROVIDER_EVALUATE',
      payload: {
        origin: normalizedOrigin,
        method: input.method,
      },
    })) as ScrupleProviderEvaluateResult;

    if (evaluated.decision === 'deny') {
      return {
        ok: false,
        error: evaluated.denyReason || 'Request denied by Mill Scruple policy.',
      };
    }

    // Passive network read does not require unlocking or touching activity.
    if (input.method === 'scruple_getNetwork') {
      return { ok: true, result: { network: evaluated.network } };
    }

    // Passive node-info read must never open an unlock prompt.
    if (input.method === 'scruple_getNodeInfo' && evaluated.vaultState !== 'unlocked') {
      return { ok: false, error: 'Mill is locked' };
    }

    let txPreview: ScruplePromptTxPreview | undefined;
    if (input.method === 'scruple_sendTransaction') {
      const dustFloor = evaluated.node.dustFloorGrains
        ? BigInt(evaluated.node.dustFloorGrains)
        : DEFAULT_DUST_FLOOR_GRAINS;
      const parsed = parseSendTransactionParams(input.txParams ?? {}, dustFloor);
      if (!parsed.ok) {
        return { ok: false, error: parsed.error };
      }

      const addrCheck = (await this.dispatch({
        type: 'ADDRESS_VALIDATE',
        payload: {
          address: parsed.value.toAddress,
          expectedNetwork: evaluated.network,
        },
      })) as {
        valid: boolean;
        canonical?: string;
        kind?: 'single_sig' | 'multisig';
        isLegacy?: boolean;
        error?: string;
      };
      if (!addrCheck.valid || !addrCheck.canonical) {
        return {
          ok: false,
          error: addrCheck.error ?? `Invalid ${evaluated.network} Scruple address.`,
        };
      }
      if (addrCheck.isLegacy) {
        return {
          ok: false,
          error: `Legacy hex addresses are not supported in sendTransaction. Provide a ${evaluated.network} Bech32m address.`,
        };
      }

      txPreview = {
        toAddress: addrCheck.canonical,
        addressKind: addrCheck.kind === 'multisig' ? 'multisig' : 'single-sig',
        amountGrains: parsed.value.amountGrains.toString(),
        amountXslFormatted: formatScruple(parsed.value.amountGrains, {
          unit: 'xsl',
          minDecimals: 2,
          maxDecimals: 8,
        }),
        amountGrainsFormatted: formatScruple(parsed.value.amountGrains, {
          unit: 'grains',
        }),
        feeRateGrainsPerByte: parsed.value.feeRateGrainsPerByte,
        fastFluff: parsed.value.fastFluff,
        label: parsed.value.label,
        message: parsed.value.message,
      };

      if (evaluated.vaultState === 'unlocked') {
        await this.populateTxEstimate(txPreview, evaluated.wallet?.id);
      }
    }

    // Auto-allow ONLY when vault is unlocked and policy explicitly allows.
    if (evaluated.decision === 'allow' && evaluated.vaultState === 'unlocked') {
      try {
        const executed = (await this.dispatch({
          type: 'SCRUPLE_PROVIDER_EXECUTE',
          payload: {
            origin: normalizedOrigin,
            method: input.method,
            walletId: evaluated.wallet?.id,
          },
        })) as { result: unknown };
        return { ok: true, result: executed.result };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Mill Scruple execution failed',
        };
      }
    }

    // Coalesce identical concurrent read-only discovery requests from the same origin & tab.
    if (
      input.method === 'scruple_connect' ||
      input.method === 'scruple_getAddress' ||
      input.method === 'scruple_getPublicKey' ||
      input.method === 'scruple_getNodeInfo'
    ) {
      const existing = this.queue.find(
        (item) =>
          item.origin === normalizedOrigin &&
          item.tabId === input.tabId &&
          item.method === input.method,
      );
      if (existing) {
        return new Promise<ScruplePageRequestResult>((resolve) => {
          existing.waiters.push(resolve);
        });
      }
    }

    const originPendingCount = this.queue.filter((item) => item.origin === normalizedOrigin).length;
    if (originPendingCount >= this.maxPerOriginQueueSize) {
      return { ok: false, error: 'Too many pending Mill Scruple requests for this site' };
    }

    if (this.queue.length >= this.maxQueueSize) {
      return { ok: false, error: 'Too many pending Mill Scruple requests' };
    }

    const promptId = makePromptId();
    return new Promise<ScruplePageRequestResult>((resolve) => {
      const pending: PendingScruplePrompt = {
        promptId,
        origin: normalizedOrigin,
        tabId: input.tabId,
        windowId: input.windowId,
        method: input.method,
        message: input.message,
        txPreview,
        selectedWalletId: null,
        evalResult: evaluated,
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
            this.resolveWaiters(pending, { ok: false, error: 'Mill Scruple approval timed out' });
            void this.syncSurfaceAndBroadcast(false);
          }
        }, this.promptTtlMs);
      }

      this.queue.push(pending);
      void this.syncSurfaceAndBroadcast(false);
    });
  }

  getPromptViews(): PendingScruplePromptView[] {
    return this.queue.map((item) => this.toPromptView(item));
  }

  async handlePromptRequest(msg: ScruplePromptBgRequest): Promise<ScruplePromptBgResponse> {
    switch (msg.action) {
      case 'SCRUPLE_PROMPT_LIST': {
        return { ok: true, data: this.getPromptViews() };
      }

      case 'SCRUPLE_PROMPT_UNLOCK': {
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
        return { ok: true, data: this.getPromptViews() };
      }

      case 'SCRUPLE_PROMPT_SET_WALLET': {
        const pending = this.queue.find((item) => item.promptId === msg.promptId);
        if (!pending) {
          return { ok: false, error: 'Approval prompt expired or already handled' };
        }
        const nextEval = (await this.dispatch({
          type: 'SCRUPLE_PROVIDER_EVALUATE',
          payload: {
            origin: pending.origin,
            method: pending.method,
            walletId: msg.walletId,
          },
        })) as ScrupleProviderEvaluateResult;

        pending.selectedWalletId = msg.walletId;
        pending.evalResult = nextEval;
        if (pending.txPreview && nextEval.vaultState === 'unlocked') {
          await this.populateTxEstimate(pending.txPreview, nextEval.wallet?.id);
        }
        await this.broadcastQueue();
        return { ok: true, data: this.getPromptViews() };
      }

      case 'SCRUPLE_PROMPT_DECIDE': {
        const idx = this.queue.findIndex((item) => item.promptId === msg.promptId);
        if (idx === -1) {
          return { ok: false, error: 'Approval prompt expired or already handled' };
        }
        const pending = this.queue[idx]!;

        if (msg.decision === 'deny') {
          this.queue.splice(idx, 1);
          this.clearTimer(pending);
          this.resolveWaiters(pending, { ok: false, error: 'User rejected the request' });
          await this.syncSurfaceAndBroadcast();
          return { ok: true, data: this.getPromptViews() };
        }

        if (msg.decision === 'block') {
          this.queue.splice(idx, 1);
          this.clearTimer(pending);
          const blockWalletId = pending.evalResult.wallet?.id;
          if (blockWalletId) {
            this.suppressEngineEvents += 1;
            try {
              await this.dispatch({
                type: 'SCRUPLE_PERMISSION_SET_TRUST',
                payload: {
                  walletId: blockWalletId,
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
          await this.reevaluateQueue();
          return { ok: true, data: this.getPromptViews() };
        }

        // Approve & execute
        if (pending.evalResult.decision === 'deny') {
          this.queue.splice(idx, 1);
          this.clearTimer(pending);
          const denyReason =
            pending.evalResult.denyReason || 'Request denied by Mill Scruple policy.';
          this.resolveWaiters(pending, { ok: false, error: denyReason });
          await this.syncSurfaceAndBroadcast();
          return {
            ok: false,
            error: denyReason,
          };
        }

        // Remove from queue and clear timer BEFORE dispatching execute so concurrent
        // panels, deny/block, tab close, TTL expiry, or reevaluateQueue cannot act on it.
        this.queue.splice(idx, 1);
        this.clearTimer(pending);
        void this.broadcastQueue();

        let effectiveFeeRate = pending.txPreview?.feeRateGrainsPerByte;
        if (
          pending.txPreview &&
          typeof msg.feeRateGrainsPerByte === 'number' &&
          Number.isFinite(msg.feeRateGrainsPerByte) &&
          msg.feeRateGrainsPerByte >= 1 &&
          msg.feeRateGrainsPerByte <= pending.txPreview.feeRateGrainsPerByte
        ) {
          effectiveFeeRate = Math.round(msg.feeRateGrainsPerByte);
        }

        this.suppressEngineEvents += 1;
        try {
          const executed = (await this.dispatch({
            type: 'SCRUPLE_PROVIDER_EXECUTE',
            payload: {
              origin: pending.origin,
              method: pending.method,
              walletId: pending.evalResult.wallet?.id,
              message: pending.message,
              toAddress: pending.txPreview?.toAddress,
              amountGrains: pending.txPreview?.amountGrains,
              feeRateGrainsPerByte: effectiveFeeRate,
              fastFluff: pending.txPreview?.fastFluff,
              rememberConnection: pending.method === 'scruple_connect',
              userApproved: true,
            },
          })) as { result: unknown };

          this.resolveWaiters(pending, { ok: true, result: executed.result });
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Failed to execute Scruple request';
          this.resolveWaiters(pending, { ok: false, error: errMsg });
          return {
            ok: false,
            error: errMsg,
          };
        } finally {
          this.suppressEngineEvents -= 1;
          await this.syncSurfaceAndBroadcast();
        }

        if (this.queue.length > 0) {
          await this.reevaluateQueue();
        }
        return { ok: true, data: this.getPromptViews() };
      }

      case 'SCRUPLE_PROMPT_DECIDE_BULK': {
        if (this.queue.length === 0) {
          return { ok: true, data: [] };
        }

        if (msg.scope === 'all') {
          this.rejectAllInternal('User rejected all pending requests');
          await this.syncSurfaceAndBroadcast();
          return { ok: true, data: [] };
        }

        if (msg.scope === 'host' && msg.host) {
          const targetHost = msg.host.toLowerCase();
          if (msg.decision === 'block' && msg.walletId) {
            this.suppressEngineEvents += 1;
            try {
              await this.dispatch({
                type: 'SCRUPLE_PERMISSION_SET_TRUST',
                payload: {
                  walletId: msg.walletId,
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
            }
          }

          if (this.queue.length > 0 && msg.decision === 'block') {
            await this.reevaluateQueue();
          } else {
            await this.syncSurfaceAndBroadcast();
          }
          return { ok: true, data: this.getPromptViews() };
        }

        return { ok: false, error: 'Invalid bulk prompt decision' };
      }

      default:
        return { ok: false, error: 'Unsupported Scruple prompt action' };
    }
  }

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
            let evaluated: ScrupleProviderEvaluateResult;
            try {
              evaluated = (await this.dispatch({
                type: 'SCRUPLE_PROVIDER_EVALUATE',
                payload: {
                  origin: item.origin,
                  method: item.method,
                  walletId: item.selectedWalletId ?? undefined,
                },
              })) as ScrupleProviderEvaluateResult;
            } catch {
              i += 1;
              continue;
            }

            if (evaluated.decision === 'deny') {
              item.evalResult = evaluated;
            if (item.txPreview && evaluated.vaultState === 'unlocked' && !item.txPreview.estimatedFeeGrains) {
              await this.populateTxEstimate(item.txPreview, evaluated.wallet?.id);
            }
              this.queue.splice(i, 1);
              this.clearTimer(item);
              this.resolveWaiters(item, {
                ok: false,
                error: evaluated.denyReason || 'Request denied by Mill Scruple policy.',
              });
              continue;
            }

            item.evalResult = evaluated;
            if (item.txPreview && evaluated.vaultState === 'unlocked' && !item.txPreview.estimatedFeeGrains) {
              await this.populateTxEstimate(item.txPreview, evaluated.wallet?.id);
            }

            if (evaluated.decision === 'allow' && evaluated.vaultState === 'unlocked') {
              try {
                const executed = (await this.dispatch({
                  type: 'SCRUPLE_PROVIDER_EXECUTE',
                  payload: {
                    origin: item.origin,
                    method: item.method,
                    walletId: evaluated.wallet?.id,
                  },
                })) as { result: unknown };

                this.queue.splice(i, 1);
                this.clearTimer(item);
                this.resolveWaiters(item, { ok: true, result: executed.result });
                continue;
              } catch (err) {
                this.queue.splice(i, 1);
                this.clearTimer(item);
                this.resolveWaiters(item, {
                  ok: false,
                  error: err instanceof Error ? err.message : 'Mill Scruple execution failed',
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

  private async populateTxEstimate(
    txPreview: ScruplePromptTxPreview,
    walletId?: string,
  ): Promise<void> {
    try {
      const est = (await this.dispatch({
        type: 'SCRUPLE_PROVIDER_ESTIMATE_TX',
        payload: {
          walletId,
          toAddress: txPreview.toAddress,
          amountGrains: txPreview.amountGrains,
          feeRateGrainsPerByte: txPreview.feeRateGrainsPerByte,
        },
      })) as ScrupleProviderEstimateTxResult | undefined;
      if (!est || typeof est.estimatedFeeGrains !== 'string') return;
      const feeBig = BigInt(est.estimatedFeeGrains);
      const totalBig = BigInt(est.estimatedTotalGrains);
      const spendableBig = BigInt(est.spendableGrains);
      txPreview.estimatedFeeGrains = est.estimatedFeeGrains;
      txPreview.estimatedBytes = est.estimatedBytes;
      txPreview.estimatedFeeXslFormatted = formatScruple(feeBig, {
        unit: 'xsl',
        minDecimals: 2,
        maxDecimals: 8,
      });
      txPreview.estimatedTotalGrains = est.estimatedTotalGrains;
      txPreview.estimatedTotalXslFormatted = formatScruple(totalBig, {
        unit: 'xsl',
        minDecimals: 2,
        maxDecimals: 8,
      });
      txPreview.spendableGrains = est.spendableGrains;
      txPreview.spendableXslFormatted = formatScruple(spendableBig, {
        unit: 'xsl',
        minDecimals: 2,
        maxDecimals: 8,
      });
      txPreview.sufficientFunds = est.sufficientFunds;
      txPreview.estimateError = est.error;
    } catch {
      // Leave estimate fields unset if engine estimate is unavailable.
    }
  }

  private toPromptView(pending: PendingScruplePrompt): PendingScruplePromptView {
    return {
      promptId: pending.promptId,
      origin: pending.origin,
      host: pending.evalResult.host,
      insecureOrigin: isInsecureHttpOrigin(pending.origin),
      method: pending.method,
      vaultState: pending.evalResult.vaultState,
      theme: pending.evalResult.theme,
      hideBalances: pending.evalResult.hideBalances,
      network: pending.evalResult.network,
      wallet: pending.evalResult.wallet,
      walletSource: pending.evalResult.walletSource,
      activeWalletId: pending.evalResult.activeWalletId,
      availableWallets: pending.evalResult.availableWallets,
      hostTrustByWalletId: pending.evalResult.hostTrustByWalletId,
      blocked:
        pending.evalResult.decision === 'deny' && pending.evalResult.denyCode === 'blocked',
      messagePreview:
        pending.message !== undefined
          ? pending.message.slice(0, MAX_MESSAGE_PREVIEW_CHARS)
          : undefined,
      messageFull: pending.message,
      messageTruncated:
        pending.message !== undefined && pending.message.length > MAX_MESSAGE_PREVIEW_CHARS,
      messageHasUnsafeChars:
        pending.message !== undefined ? hasBidiOrControlChars(pending.message) : false,
      tx: pending.txPreview,
      createdAt: pending.createdAt,
    };
  }

  private clearTimer(pending: PendingScruplePrompt): void {
    if (pending.timer !== null) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
  }

  private resolveWaiters(pending: PendingScruplePrompt, value: ScruplePageRequestResult): void {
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

  private async syncSurfaceAndBroadcast(focusIfAlreadyOpen = false): Promise<void> {
    this.reportQueueCount();
    await this.broadcastQueue();

    if (this.queue.length === 0) {
      if (this.promptWindowId !== null) {
        await this.closeFallbackPopup();
      }
      return;
    }

    if (this.panelPorts.size === 0) {
      await this.ensureFallbackPopup(focusIfAlreadyOpen);
    } else if (this.promptWindowId !== null) {
      await this.closeFallbackPopup();
    }
  }

  private async pushQueueToPort(port: PromptPortLike): Promise<void> {
    const envelope: PortScruplePromptsEnvelope = {
      kind: 'scruple-prompts',
      prompts: this.getPromptViews(),
    };
    try {
      port.postMessage(envelope);
    } catch {
      this.panelPorts.delete(port);
      this.popupPorts.delete(port);
    }
  }

  private async broadcastQueue(): Promise<void> {
    const envelope: PortScruplePromptsEnvelope = {
      kind: 'scruple-prompts',
      prompts: this.getPromptViews(),
    };

    for (const port of [...this.panelPorts]) {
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

  private async ensureFallbackPopup(focusIfAlreadyOpen = false): Promise<void> {
    if (this.queue.length === 0 || this.panelPorts.size > 0) return;

    if (this.promptWindowId !== null) {
      if (focusIfAlreadyOpen && this.windowsApi?.update) {
        try {
          await Promise.resolve(this.windowsApi.update(this.promptWindowId, { focused: true }));
          return;
        } catch {
          this.promptWindowId = null;
        }
      } else {
        return;
      }
    }

    if (this.creatingPopupWindow) return;

    if (!this.windowsApi?.create) {
      this.rejectAllInternal('Browser windows API unavailable for Scruple approval prompt');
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
