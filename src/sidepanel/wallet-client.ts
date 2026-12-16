import {
  MILL_UI_PORT,
  type BuildAndSignTxPayload,
  type EngineEvent,
  type EngineRequest,
  type EngineResponseMap,
  type EngineStatusSnapshot,
  type NostrApprovalGrant,
  type NostrProfileMetadata,
  type NostrRelayMap,
  type NostrTrustLevel,
  type PortEnvelope,
  type PortRequestEnvelope,
  type ScrupleNetwork,
  type SendTxPayload,
  type SettingsPatch,
} from '../engine/protocol';
import { getRuntime, getWindows, hasExtensionRuntime } from '../lib/ext';
import { buildDevGalleryState, type DevGalleryState } from './dev-gallery-fixture';
import type {
  PendingNostrPromptView,
  PortPromptActionEnvelope,
  PortPromptActionResponseEnvelope,
  PortPromptsEnvelope,
  PortUiHelloEnvelope,
  PromptBgRequest,
} from '../provider/prompt-protocol';

import type {
  PendingScruplePromptView,
  PortScruplePromptActionEnvelope,
  PortScruplePromptActionResponseEnvelope,
  PortScruplePromptsEnvelope,
  ScruplePromptBgRequest,
} from '../provider/scruple-protocol';

type EventHandler = (event: EngineEvent) => void;
type PromptsHandler = (prompts: PendingNostrPromptView[]) => void;
type ScruplePromptsHandler = (prompts: PendingScruplePromptView[]) => void;

interface PendingRequest {
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const LONG_TIMEOUT_TYPES = new Set<EngineRequest['type']>([
  'WALLET_SYNC',
  'TX_SEND',
  'NOSTR_PREVIEW_KEY',
  'NOSTR_IMPORT',
  'NOSTR_FETCH_PROFILE',
  'NOSTR_UPDATE_PROFILE',
  'NOSTR_PUBLISH_RELAYS',
  'NOSTR_BLOSSOM_UPLOAD',
  'NOSTR_EXPORT_NIP49',
  'NOSTR_PAPER_BACKUP_PDF',
  'SCRUPLE_PAPER_BACKUP_PDF',
  'VAULT_EXPORT_ARCHIVE',
  'VAULT_RESTORE_ARCHIVE',
  'VAULT_CHANGE_PASSWORD',
]);

class ExtensionWalletClient {
  private port: chrome.runtime.Port | null = null;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly pendingPromptActions = new Map<string, PendingRequest>();
  private readonly listeners = new Set<EventHandler>();
  private readonly promptListeners = new Set<PromptsHandler>();
  private readonly scruplePromptListeners = new Set<ScruplePromptsHandler>();
  private lastScruplePrompts: PendingScruplePromptView[] = [];
  private lastPrompts: PendingNostrPromptView[] = [];
  private reqCounter = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  /** Set once a port has dropped, so the next connect re-reads engine state. */
  private needsResync = false;
  private visibilityBound = false;
  private cachedWindowId: number | null = null;

  private sendUiHello(port: chrome.runtime.Port): void {
    const visible = typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : true;
    const post = (windowId: number | null) => {
      const hello: PortUiHelloEnvelope = { kind: 'ui-hello', windowId, visible };
      try {
        port.postMessage(hello);
      } catch {
        // Ignore if port closed before hello sent.
      }
    };

    if (this.cachedWindowId !== null) {
      post(this.cachedWindowId);
      return;
    }

    const windowsApi = getWindows();
    if (windowsApi?.getCurrent) {
      void Promise.resolve(windowsApi.getCurrent())
        .then((win) => {
          this.cachedWindowId = typeof win?.id === 'number' ? win.id : null;
          post(this.cachedWindowId);
        })
        .catch(() => post(null));
    } else {
      post(null);
    }
  }

  private bindVisibilityListener(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    this.visibilityBound = true;
    document.addEventListener('visibilitychange', () => {
      if (this.port) {
        this.sendUiHello(this.port);
      }
      // The vault may have auto-locked while the panel was hidden.
      if (document.visibilityState === 'visible') this.resyncStatus();
    });
  }

  /**
   * Re-read engine state and hand it to subscribers as a STATE_CHANGED event. Chrome stops the
   * background worker when idle; a restarted engine may come back locked (the session expired
   * while it was asleep) without emitting anything, so the panel must ask instead of assuming.
   */
  private resyncStatus(): void {
    if (this.listeners.size === 0) return;
    void this.request({ type: 'WALLET_STATUS' })
      .then((snapshot) => {
        for (const listener of this.listeners) {
          listener({ type: 'STATE_CHANGED', snapshot });
        }
      })
      .catch(() => {
        // Next reconnect or interaction retries.
      });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    if (!hasExtensionRuntime()) return;
    if (this.listeners.size === 0 && this.promptListeners.size === 0) return;

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.port) return;
      try {
        this.ensurePort();
      } catch {
        // Retry lazily on next interaction.
      }
    }, 300);
  }

  private ensurePort(): chrome.runtime.Port {
    if (this.port) return this.port;

    const runtime = getRuntime();
    if (!runtime?.connect) {
      throw new Error('Extension runtime is unavailable');
    }

    this.bindVisibilityListener();
    const port = runtime.connect({ name: MILL_UI_PORT });
    this.port = port;
    this.sendUiHello(port);

    port.onMessage.addListener((raw: unknown) => {
      if (!raw || typeof raw !== 'object' || !('kind' in raw)) return;
      const envelope = raw as
        | PortEnvelope
        | PortPromptsEnvelope
        | PortPromptActionResponseEnvelope
        | PortScruplePromptsEnvelope
        | PortScruplePromptActionResponseEnvelope;

      if (envelope.kind === 'prompts') {
        this.lastPrompts = envelope.prompts;
        for (const listener of this.promptListeners) {
          listener(envelope.prompts);
        }
        return;
      }

      if (envelope.kind === 'scruple-prompts') {
        this.lastScruplePrompts = envelope.prompts;
        for (const listener of this.scruplePromptListeners) {
          listener(envelope.prompts);
        }
        return;
      }

      if (envelope.kind === 'prompt-action-response' || envelope.kind === 'scruple-prompt-action-response') {
        const entry = this.pendingPromptActions.get(envelope.id);
        if (!entry) return;
        this.pendingPromptActions.delete(envelope.id);
        clearTimeout(entry.timer);
        if (envelope.ok) {
          entry.resolve(envelope.data);
        } else {
          entry.reject(new Error(envelope.error || 'Prompt action failed'));
        }
        return;
      }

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
      for (const [id, entry] of this.pendingPromptActions) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Background connection closed. Please retry.'));
        this.pendingPromptActions.delete(id);
      }
      this.needsResync = true;
      this.scheduleReconnect();
    });

    if (this.needsResync) {
      this.needsResync = false;
      queueMicrotask(() => this.resyncStatus());
    }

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

  subscribePrompts(handler: PromptsHandler): () => void {
    this.promptListeners.add(handler);
    handler(this.lastPrompts);
    if (hasExtensionRuntime()) {
      try {
        this.ensurePort();
      } catch {
        // Port will be established lazily on next call.
      }
    }
    return () => {
      this.promptListeners.delete(handler);
    };
  }

  subscribeScruplePrompts(handler: ScruplePromptsHandler): () => void {
    this.scruplePromptListeners.add(handler);
    handler(this.lastScruplePrompts);
    if (hasExtensionRuntime()) {
      try {
        this.ensurePort();
      } catch {
        // Port will be established lazily on next call.
      }
    }
    return () => {
      this.scruplePromptListeners.delete(handler);
    };
  }

  async sendScruplePromptAction<T = PendingScruplePromptView[]>(
    request: ScruplePromptBgRequest,
  ): Promise<T> {
    if (!hasExtensionRuntime()) {
      return [] as unknown as T;
    }

    let port = this.ensurePort();
    this.reqCounter += 1;
    const id = `scruple-prompt-${Date.now()}-${this.reqCounter}`;

    const timeoutMs =
      request.action === 'SCRUPLE_PROMPT_DECIDE' && request.decision === 'approve'
        ? 180_000
        : 25_000;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingPromptActions.delete(id);
        reject(new Error(`Scruple prompt request timed out: ${request.action}`));
      }, timeoutMs);

      this.pendingPromptActions.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });

      const envelope: PortScruplePromptActionEnvelope = {
        kind: 'scruple-prompt-action',
        id,
        request,
      };

      try {
        port.postMessage(envelope);
      } catch {
        this.port = null;
        try {
          port = this.ensurePort();
          port.postMessage(envelope);
        } catch (retryErr) {
          this.pendingPromptActions.delete(id);
          clearTimeout(timer);
          reject(
            retryErr instanceof Error
              ? retryErr
              : new Error('Unable to reach Mill background engine'),
          );
        }
      }
    });
  }

  unlockScruplePrompts(password: string): Promise<PendingScruplePromptView[]> {
    return this.sendScruplePromptAction<PendingScruplePromptView[]>({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_UNLOCK',
      password,
    });
  }

  setScruplePromptWallet(promptId: string, walletId: string): Promise<PendingScruplePromptView[]> {
    return this.sendScruplePromptAction<PendingScruplePromptView[]>({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_SET_WALLET',
      promptId,
      walletId,
    });
  }

  decideScruplePrompt(
    promptId: string,
    decision: 'approve' | 'deny' | 'block',
    feeRateGrainsPerByte?: number,
  ): Promise<PendingScruplePromptView[]> {
    return this.sendScruplePromptAction<PendingScruplePromptView[]>({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_DECIDE',
      promptId,
      decision,
      feeRateGrainsPerByte,
    });
  }

  decideScruplePromptsBulk(params: {
    scope: 'all' | 'host';
    host?: string;
    decision: 'deny' | 'block';
    walletId?: string;
  }): Promise<PendingScruplePromptView[]> {
    return this.sendScruplePromptAction<PendingScruplePromptView[]>({
      channel: 'mill-scruple-prompt-bg',
      action: 'SCRUPLE_PROMPT_DECIDE_BULK',
      ...params,
    });
  }

  getScruplePermissions() {
    return this.request({ type: 'SCRUPLE_PERMISSIONS_GET_ALL' });
  }

  removeScrupleHostPermission(walletId: string, host: string) {
    return this.request({
      type: 'SCRUPLE_PERMISSION_REMOVE_HOST',
      payload: { walletId, host },
    });
  }

  disconnectAllScrupleSites() {
    return this.request({ type: 'SCRUPLE_PERMISSIONS_DISCONNECT_ALL' });
  }

  async sendPromptAction<T = PendingNostrPromptView[]>(request: PromptBgRequest): Promise<T> {
    if (!hasExtensionRuntime()) {
      return [] as unknown as T;
    }

    let port = this.ensurePort();
    this.reqCounter += 1;
    const id = `prompt-${Date.now()}-${this.reqCounter}`;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingPromptActions.delete(id);
        reject(new Error(`Prompt request timed out: ${request.action}`));
      }, 25_000);

      this.pendingPromptActions.set(id, {
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });

      const envelope: PortPromptActionEnvelope = {
        kind: 'prompt-action',
        id,
        request,
      };

      try {
        port.postMessage(envelope);
      } catch {
        this.port = null;
        try {
          port = this.ensurePort();
          port.postMessage(envelope);
        } catch (retryErr) {
          this.pendingPromptActions.delete(id);
          clearTimeout(timer);
          reject(
            retryErr instanceof Error
              ? retryErr
              : new Error('Unable to reach Mill background engine'),
          );
        }
      }
    });
  }

  getPendingNostrPrompts(): Promise<PendingNostrPromptView[]> {
    return this.sendPromptAction<PendingNostrPromptView[]>({
      channel: 'mill-prompt-bg',
      action: 'PROMPT_LIST',
    });
  }

  unlockNostrPrompts(password: string): Promise<PendingNostrPromptView[]> {
    return this.sendPromptAction<PendingNostrPromptView[]>({
      channel: 'mill-prompt-bg',
      action: 'PROMPT_UNLOCK',
      password,
    });
  }

  setNostrPromptIdentity(promptId: string, pubkey: string): Promise<PendingNostrPromptView[]> {
    return this.sendPromptAction<PendingNostrPromptView[]>({
      channel: 'mill-prompt-bg',
      action: 'PROMPT_SET_IDENTITY',
      promptId,
      pubkey,
    });
  }

  decideNostrPrompt(
    promptId: string,
    decision: 'approve' | 'deny' | 'block',
    grant?: NostrApprovalGrant,
  ): Promise<PendingNostrPromptView[]> {
    return this.sendPromptAction<PendingNostrPromptView[]>({
      channel: 'mill-prompt-bg',
      action: 'PROMPT_DECIDE',
      promptId,
      decision,
      grant,
    });
  }

  decideNostrPromptsBulk(params: {
    scope: 'all' | 'host';
    host?: string;
    decision: 'deny' | 'block';
    pubkey?: string;
  }): Promise<PendingNostrPromptView[]> {
    return this.sendPromptAction<PendingNostrPromptView[]>({
      channel: 'mill-prompt-bg',
      action: 'PROMPT_DECIDE_BULK',
      ...params,
    });
  }

  async request<R extends EngineRequest>(
    request: R,
  ): Promise<EngineResponseMap[R['type']]> {
    if (!hasExtensionRuntime()) {
      return previewFallbackClient.request(request);
    }

    let port = this.ensurePort();
    this.reqCounter += 1;
    const id = `ui-${Date.now()}-${this.reqCounter}`;
    const timeoutMs = LONG_TIMEOUT_TYPES.has(request.type) ? 90_000 : 25_000;

    return new Promise<EngineResponseMap[R['type']]>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Request timed out: ${request.type}`));
      }, timeoutMs);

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

      try {
        port.postMessage(envelope);
      } catch {
        // Port may have gone stale after SW suspension; reconnect once and retry.
        this.port = null;
        try {
          port = this.ensurePort();
          port.postMessage(envelope);
        } catch (retryErr) {
          this.pending.delete(id);
          clearTimeout(timer);
          reject(
            retryErr instanceof Error
              ? retryErr
              : new Error('Unable to reach Mill background engine'),
          );
        }
      }
    });
  }

  getStatus(): Promise<EngineStatusSnapshot> {
    return this.request({ type: 'WALLET_STATUS' });
  }

  createVault(payload: {
    password: string;
    walletName?: string;
    recoveryWords?: string[];
    needsBackup?: boolean;
  }) {
    return this.request({ type: 'VAULT_CREATE', payload });
  }

  unlockVault(password: string) {
    return this.request({ type: 'VAULT_UNLOCK', payload: { password } });
  }

  lockVault() {
    return this.request({ type: 'VAULT_LOCK' });
  }

  changeVaultPassword(currentPassword: string, newPassword: string) {
    return this.request({
      type: 'VAULT_CHANGE_PASSWORD',
      payload: { currentPassword, newPassword },
    });
  }

  exportVaultArchive(payload: {
    exportPassword: string;
    includeScruple: boolean;
    includeNostr: boolean;
  }) {
    return this.request({ type: 'VAULT_EXPORT_ARCHIVE', payload });
  }

  restoreVaultArchive(archiveJson: string, exportPassword: string) {
    return this.request({
      type: 'VAULT_RESTORE_ARCHIVE',
      payload: { archiveJson, exportPassword },
    });
  }

  exportScruplePaperBackupPdf(payload: { walletId?: string; password: string }) {
    return this.request({ type: 'SCRUPLE_PAPER_BACKUP_PDF', payload });
  }

  listWallets() {
    return this.request({ type: 'WALLET_LIST' });
  }

  selectWallet(walletId: string) {
    return this.request({ type: 'WALLET_SELECT', payload: { walletId } });
  }

  addWallet(payload: { walletName?: string; recoveryWords?: string[]; needsBackup?: boolean }) {
    return this.request({ type: 'WALLET_ADD', payload });
  }

  deriveNextAddress(payload?: { walletId?: string; kind?: 'receive' | 'change' }) {
    return this.request({ type: 'WALLET_NEXT_ADDRESS', payload });
  }

  exportRecoveryWords(walletId?: string) {
    return this.request({ type: 'WALLET_EXPORT_WORDS', payload: { walletId } });
  }

  markWalletBackedUp(walletId?: string) {
    return this.request({ type: 'WALLET_MARK_BACKED_UP', payload: { walletId } });
  }

  syncWallet(payload?: { walletId?: string; rescan?: boolean; background?: boolean }) {
    return this.request({ type: 'WALLET_SYNC', payload });
  }

  validateAddress(address: string, expectedNetwork?: ScrupleNetwork) {
    return this.request({
      type: 'ADDRESS_VALIDATE',
      payload: { address, expectedNetwork },
    });
  }

  validateMnemonic(words: string[]) {
    return this.request({
      type: 'MNEMONIC_VALIDATE',
      payload: { words },
    });
  }

  buildAndSignTx(payload: BuildAndSignTxPayload) {
    return this.request({ type: 'TX_BUILD_AND_SIGN', payload });
  }

  sendTransaction(payload: SendTxPayload) {
    return this.request({ type: 'TX_SEND', payload });
  }

  createNostrIdentity(name?: string) {
    return this.request({ type: 'NOSTR_CREATE', payload: { name } });
  }

  previewNostrKey(payload: { secret: string; nip49Password?: string }) {
    return this.request({ type: 'NOSTR_PREVIEW_KEY', payload });
  }

  importNostrIdentity(payload: {
    name?: string;
    secret: string;
    nip49Password?: string;
    skipProfileFetch?: boolean;
    prefetchedProfile?: NostrProfileMetadata;
    prefetchedRelays?: NostrRelayMap;
  }) {
    return this.request({ type: 'NOSTR_IMPORT', payload });
  }

  selectNostrIdentity(identityId: string) {
    return this.request({ type: 'NOSTR_SELECT', payload: { identityId } });
  }

  renameWallet(walletId: string, name: string) {
    return this.request({ type: 'WALLET_RENAME', payload: { walletId, name } });
  }

  removeWallet(walletId: string) {
    return this.request({ type: 'WALLET_REMOVE', payload: { walletId, confirm: 'DELETE' } });
  }

  exportHistory(walletId?: string) {
    return this.request({ type: 'WALLET_EXPORT_HISTORY', payload: { walletId } });
  }

  renameNostrIdentity(identityId: string, name: string) {
    return this.request({ type: 'NOSTR_RENAME', payload: { identityId, name } });
  }

  reorderNostrIdentities(orderedIds: string[]) {
    return this.request({ type: 'NOSTR_REORDER', payload: { orderedIds } });
  }

  updateNostrRelays(identityId: string, relays: NostrRelayMap) {
    return this.request({ type: 'NOSTR_UPDATE_RELAYS', payload: { identityId, relays } });
  }

  fetchNostrProfile(payload?: {
    identityId?: string;
    applyRelays?: boolean;
    autoName?: boolean;
  }) {
    return this.request({ type: 'NOSTR_FETCH_PROFILE', payload });
  }

  lookupNostrProfiles(payload: { pubkeys: string[]; relayHints?: string[] }) {
    return this.request({ type: 'NOSTR_LOOKUP_PROFILES', payload });
  }

  updateNostrProfile(payload: {
    identityId?: string;
    profile: NostrProfileMetadata;
    publish?: boolean;
    syncLabel?: boolean;
  }) {
    return this.request({ type: 'NOSTR_UPDATE_PROFILE', payload });
  }

  publishNostrRelays(payload?: { identityId?: string; relays?: NostrRelayMap }) {
    return this.request({ type: 'NOSTR_PUBLISH_RELAYS', payload });
  }

  uploadNostrBlossomImage(payload: {
    identityId?: string;
    purpose: 'avatar' | 'banner';
    fileBase64: string;
    mimeType: string;
    approved: boolean;
  }) {
    return this.request({ type: 'NOSTR_BLOSSOM_UPLOAD', payload });
  }

  deleteNostrIdentity(identityId: string) {
    return this.request({ type: 'NOSTR_DELETE', payload: { identityId } });
  }

  exportNostrNsec(payload: { identityId?: string; password: string }) {
    return this.request({ type: 'NOSTR_EXPORT_NSEC', payload });
  }

  exportNostrNip49(payload: { identityId?: string; nip49Password: string }) {
    return this.request({ type: 'NOSTR_EXPORT_NIP49', payload });
  }

  exportNostrPaperBackupPdf(payload: {
    identityId?: string;
    mode: 'nsec' | 'ncryptsec';
    vaultPassword?: string;
    nip49Password?: string;
  }) {
    return this.request({ type: 'NOSTR_PAPER_BACKUP_PDF', payload });
  }

  getNostrPermissions(pubkey?: string) {
    return this.request({ type: 'NOSTR_PERMISSIONS_GET', payload: { pubkey } });
  }

  getAllNostrPermissions() {
    return this.request({ type: 'NOSTR_PERMISSIONS_GET_ALL' });
  }

  setNostrSiteIdentity(host: string, pubkey: string) {
    return this.request({
      type: 'NOSTR_SITE_IDENTITY_SET',
      payload: { host, pubkey },
    });
  }

  setNostrHostTrust(pubkey: string, host: string, level: NostrTrustLevel) {
    return this.request({
      type: 'NOSTR_PERMISSION_SET_TRUST',
      payload: { pubkey, host, level },
    });
  }

  revokeNostrStandingKind(pubkey: string, host: string, kind: number) {
    return this.request({
      type: 'NOSTR_PERMISSION_REVOKE_KIND',
      payload: { pubkey, host, kind },
    });
  }

  removeNostrHostPermission(pubkey: string, host: string) {
    return this.request({
      type: 'NOSTR_PERMISSION_REMOVE_HOST',
      payload: { pubkey, host },
    });
  }

  startNostrRelaxWindow(pubkey: string, host: string, durationMinutes: number) {
    return this.request({
      type: 'NOSTR_RELAX_START',
      payload: { pubkey, host, durationMinutes },
    });
  }

  clearNostrRelaxWindow(pubkey: string, host: string) {
    return this.request({
      type: 'NOSTR_RELAX_CLEAR',
      payload: { pubkey, host },
    });
  }

  getNostrSigningHistory(payload?: { pubkey?: string; host?: string; limit?: number }) {
    return this.request({ type: 'NOSTR_HISTORY_GET', payload });
  }

  clearNostrSigningHistory(payload?: { pubkey?: string; host?: string }) {
    return this.request({ type: 'NOSTR_HISTORY_CLEAR', payload });
  }

  updateSettings(patch: SettingsPatch) {
    return this.request({ type: 'SETTINGS_UPDATE', payload: patch });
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
 * outside Chrome/Firefox extension context. Never imports engine, keystore, or WASM code.
 */
const previewFallbackClient = (() => {
  const version = typeof __MILL_VERSION__ !== 'undefined' ? __MILL_VERSION__ : '0.1.0';

  const PREVIEW_WORDS = [
    'abandon', 'abandon', 'abandon', 'abandon', 'abandon', 'abandon',
    'abandon', 'abandon', 'abandon', 'abandon', 'abandon', 'abandon',
    'abandon', 'abandon', 'abandon', 'abandon', 'abandon', 'abandon',
    'abandon', 'abandon', 'abandon', 'abandon', 'abandon', 'art',
  ];

  let storedPassword: string | null = null;
  const walletWords = new Map<string, string[]>();

  function previewPrefix(network: ScrupleNetwork): string {
    return network === 'mainnet' ? 'xsl1p' : network === 'testnet' ? 'txsl1p' : 'dxsl1p';
  }

  let snapshot: EngineStatusSnapshot = {
    vaultState: 'uninitialized',
    activeWallet: null,
    activeWalletSync: null,
    wallets: [],
    activeNostrIdentity: null,
    nostrIdentities: [],
    metadata: {
      schemaVersion: 2,
      wallets: [],
      activeWalletId: null,
      nostrIdentities: [],
      activeNostrId: null,
      network: 'mainnet',
      theme: 'dark',
      unit: 'xsl',
      hideBalances: false,
      ambientScene: true,
      autoLockMinutes: 15,
      nodeProfiles: [
        {
          id: 'electrum-mainnet',
          label: 'Scruple Electrum',
          url: 'https://electrum.scruple.money',
          network: 'mainnet',
          mode: 'electrum',
        },
        {
          id: 'local-mainnet',
          label: 'Local Scruple Node',
          url: 'http://127.0.0.1:18332',
          network: 'mainnet',
          mode: 'rpc',
        },
        {
          id: 'local-testnet',
          label: 'Local Testnet Node',
          url: 'http://127.0.0.1:28332',
          network: 'testnet',
          mode: 'rpc',
        },
        {
          id: 'local-devnet',
          label: 'Local Devnet Node',
          url: 'http://127.0.0.1:38332',
          network: 'devnet',
          mode: 'rpc',
        },
      ],
      activeNodeId: 'electrum-mainnet',
    },
    node: {
      state: 'disconnected',
      profileId: 'electrum-mainnet',
      label: 'Scruple Electrum',
      url: 'https://electrum.scruple.money',
      network: 'mainnet',
      mode: 'electrum',
      blockHeight: null,
      peerCount: null,
      mempoolLen: null,
      coinbaseMaturity: null,
      dustFloorGrains: null,
      tipHash: null,
      lastCheckedAt: null,
      errorCode: null,
      errorMessage: null,
    },
    version,
    target: 'chrome',
    unlockedAt: null,
    lastActivityAt: null,
  };

  let devGallery: DevGalleryState | null = null;
  if (import.meta.env.DEV) {
    devGallery = buildDevGalleryState(snapshot);
    if (devGallery) {
      snapshot = devGallery.snapshot;
    }
  }

  async function request<R extends EngineRequest>(
    req: R,
  ): Promise<EngineResponseMap[R['type']]> {
    switch (req.type) {
      case 'WALLET_STATUS':
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      case 'VAULT_CREATE': {
        storedPassword = req.payload.password;
        const words =
          req.payload.recoveryWords?.length === 24
            ? req.payload.recoveryWords
            : [...PREVIEW_WORDS];
        const addr = `${previewPrefix(snapshot.metadata.network)}preview0millscruplehdv1sqisign000000000000000000000`;
        const now = Date.now();
        const isImported = req.payload.recoveryWords?.length === 24;
        const wallet = {
          id: 'xsl-w-preview-1',
          name: req.payload.walletName?.trim() || 'Primary Stash',
          createdAt: now,
          network: snapshot.metadata.network,
          derivationScheme: 'scruple-hd-v1' as const,
          primaryAddress: addr,
          addresses: [
            {
              index: 0,
              kind: 'receive' as const,
              addressHashHex: '00'.repeat(32),
              pubkeyHex: '00'.repeat(83),
              address: addr,
              createdAt: now,
            },
          ],
          nextReceiveIndex: 2,
          nextChangeIndex: 1,
          balanceGrains: '0',
          immatureBalanceGrains: '0',
          backedUpAt: isImported ? now : null,
        };
        walletWords.set(wallet.id, words);
        snapshot = {
          ...snapshot,
          vaultState: 'unlocked',
          activeWallet: wallet,
          wallets: [wallet],
          metadata: { ...snapshot.metadata, wallets: [wallet], activeWalletId: wallet.id },
          unlockedAt: now,
          lastActivityAt: now,
        };
        return {
          status: structuredClone(snapshot),
          recoveryWords: [...words],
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
        snapshot = {
          ...snapshot,
          vaultState: 'locked',
          activeWalletSync: null,
          unlockedAt: null,
          lastActivityAt: null,
        };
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
      case 'WALLET_ADD': {
        const isImported = req.payload.recoveryWords?.length === 24;
        const words = isImported ? req.payload.recoveryWords! : [...PREVIEW_WORDS];
        const idx = snapshot.wallets.length + 1;
        const addr = `${previewPrefix(snapshot.metadata.network)}preview${idx}millscruplehdv1sqisign00000000000000000000`;
        const now = Date.now();
        const wallet = {
          id: `xsl-w-preview-${idx}`,
          name: req.payload.walletName?.trim() || `Wallet ${idx}`,
          createdAt: now,
          network: snapshot.metadata.network,
          derivationScheme: 'scruple-hd-v1' as const,
          primaryAddress: addr,
          addresses: [
            {
              index: 0,
              kind: 'receive' as const,
              addressHashHex: '00'.repeat(32),
              pubkeyHex: '00'.repeat(83),
              address: addr,
              createdAt: now,
            },
          ],
          nextReceiveIndex: 2,
          nextChangeIndex: 1,
          balanceGrains: '0',
          immatureBalanceGrains: '0',
          backedUpAt: isImported ? now : null,
        };
        walletWords.set(wallet.id, words);
        const wallets = [...snapshot.wallets, wallet];
        snapshot = {
          ...snapshot,
          activeWallet: wallet,
          wallets,
          metadata: { ...snapshot.metadata, wallets, activeWalletId: wallet.id },
        };
        return {
          status: structuredClone(snapshot),
          wallet: structuredClone(wallet),
          recoveryWords: [...words],
        } as EngineResponseMap[R['type']];
      }
      case 'WALLET_NEXT_ADDRESS': {
        const target =
          snapshot.wallets.find((w) => w.id === (req.payload?.walletId ?? snapshot.activeWallet?.id)) ??
          snapshot.activeWallet;
        if (!target) throw new Error('No active wallet');
        const kind = req.payload?.kind ?? 'receive';
        const index = kind === 'change' ? target.nextChangeIndex : target.nextReceiveIndex;
        const derived = {
          index,
          kind,
          addressHashHex: '00'.repeat(32),
          pubkeyHex: '00'.repeat(83),
          address: `${previewPrefix(snapshot.metadata.network)}previewidx${index}millscruplehdv1sqisign000000000000000`,
          createdAt: Date.now(),
        };
        target.addresses = [...target.addresses, derived];
        if (kind === 'change') {
          target.nextChangeIndex = index + 2;
        } else {
          target.nextReceiveIndex = index + 2;
        }
        snapshot = {
          ...snapshot,
          wallets: [...snapshot.wallets],
          metadata: { ...snapshot.metadata, wallets: [...snapshot.wallets] },
        };
        return {
          status: structuredClone(snapshot),
          address: structuredClone(derived),
        } as EngineResponseMap[R['type']];
      }
      case 'WALLET_EXPORT_WORDS': {
        const walletId = req.payload?.walletId ?? snapshot.activeWallet?.id ?? 'xsl-w-preview-1';
        return {
          walletId,
          words: [...(walletWords.get(walletId) ?? PREVIEW_WORDS)],
        } as EngineResponseMap[R['type']];
      }
      case 'WALLET_MARK_BACKED_UP': {
        const walletId = req.payload?.walletId ?? snapshot.activeWallet?.id;
        const target = snapshot.wallets.find((w) => w.id === walletId) ?? snapshot.activeWallet;
        if (target) {
          target.backedUpAt = Date.now();
        }
        snapshot = {
          ...snapshot,
          activeWallet: target ? { ...target } : snapshot.activeWallet,
          wallets: [...snapshot.wallets],
          metadata: { ...snapshot.metadata, wallets: [...snapshot.wallets] },
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      }
      case 'WALLET_RENAME': {
        const nextName = req.payload.name.trim();
        if (!nextName) throw new Error('Wallet name cannot be empty');
        const wallets = snapshot.wallets.map((w) =>
          w.id === req.payload.walletId ? { ...w, name: nextName } : w,
        );
        const activeWallet = wallets.find((w) => w.id === snapshot.activeWallet?.id) ?? null;
        snapshot = {
          ...snapshot,
          activeWallet,
          wallets,
          metadata: { ...snapshot.metadata, wallets },
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      }
      case 'WALLET_REMOVE': {
        if (snapshot.wallets.length <= 1) {
          throw new Error('You can’t remove your only wallet. Reset the vault instead.');
        }
        const wallets = snapshot.wallets.filter((w) => w.id !== req.payload.walletId);
        const activeWallet =
          wallets.find((w) => w.id === snapshot.activeWallet?.id) ?? wallets[0] ?? null;
        snapshot = {
          ...snapshot,
          activeWallet,
          wallets,
          metadata: { ...snapshot.metadata, wallets, activeWalletId: activeWallet?.id ?? null },
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      }
      case 'WALLET_EXPORT_HISTORY': {
        const walletId = req.payload?.walletId ?? snapshot.activeWallet?.id ?? '';
        const wallet = snapshot.wallets.find((w) => w.id === walletId) ?? snapshot.activeWallet;
        const sync = snapshot.activeWalletSync;
        return {
          walletId: wallet?.id ?? walletId,
          walletName: wallet?.name ?? 'Wallet',
          network: snapshot.metadata.network,
          exportedAt: Date.now(),
          entries: structuredClone(sync?.history ?? []),
          truncated: false,
        } as EngineResponseMap[R['type']];
      }
      case 'WALLET_SYNC':
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      case 'ADDRESS_VALIDATE': {
        const raw = req.payload.address.trim().toLowerCase();
        const valid = /^(xsl1|txsl1|dxsl1)[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{50,}$/.test(raw);
        return {
          valid,
          canonical: valid ? raw : undefined,
          network: raw.startsWith('txsl1')
            ? 'testnet'
            : raw.startsWith('dxsl1')
              ? 'devnet'
              : 'mainnet',
          version: 1,
          kind: 'single_sig',
          error: valid ? undefined : 'Invalid Bech32m Scruple address (preview mode)',
        } as EngineResponseMap[R['type']];
      }
      case 'MNEMONIC_VALIDATE': {
        const valid = req.payload.words.length === 24;
        return {
          valid,
          wordCount: req.payload.words.length,
          error: valid ? undefined : 'Recovery phrase must contain 24 words',
        } as EngineResponseMap[R['type']];
      }
      case 'TX_BUILD_AND_SIGN':
      case 'TX_SEND':
        throw new Error('Transaction signing requires the Mill extension WASM engine');
      case 'SETTINGS_UPDATE': {
        const patch = { ...req.payload };
        if (patch.network && !patch.activeNodeId) {
          const profiles = patch.nodeProfiles ?? snapshot.metadata.nodeProfiles;
          const matchingNode = profiles.find((n) => n.network === patch.network);
          if (matchingNode) {
            patch.activeNodeId = matchingNode.id;
          }
        }
        const metadata = { ...snapshot.metadata, ...patch };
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
            mode: profile.mode === 'electrum' ? 'electrum' : 'rpc',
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
            errorCode: 'OFFLINE',
            errorMessage: 'Preview mode has no extension host permissions for live RPC',
          },
        };
        return structuredClone(snapshot.node) as EngineResponseMap[R['type']];
      case 'VAULT_RESET':
        storedPassword = null;
        walletWords.clear();
        snapshot = {
          ...snapshot,
          vaultState: 'uninitialized',
          activeWallet: null,
          activeWalletSync: null,
          wallets: [],
          metadata: { ...snapshot.metadata, wallets: [], activeWalletId: null },
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      case 'NOSTR_PERMISSIONS_GET': {
        const pubkey = req.payload?.pubkey ?? snapshot.activeNostrIdentity?.pubkey ?? '';
        const res: EngineResponseMap['NOSTR_PERMISSIONS_GET'] =
          devGallery?.permissionsByPubkey[pubkey] ?? {
            pubkey,
            hosts: [],
          };
        return structuredClone(res) as unknown as EngineResponseMap[R['type']];
      }
      case 'NOSTR_SELECT': {
        const nextIdentity =
          snapshot.nostrIdentities.find((n) => n.id === req.payload.identityId) ??
          snapshot.activeNostrIdentity;
        snapshot = {
          ...snapshot,
          activeNostrIdentity: nextIdentity,
          metadata: { ...snapshot.metadata, activeNostrId: nextIdentity?.id ?? null },
        };
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      }
      case 'NOSTR_RENAME':
      case 'NOSTR_UPDATE_RELAYS':
      case 'NOSTR_DELETE':
        return structuredClone(snapshot) as EngineResponseMap[R['type']];
      case 'NOSTR_PREVIEW_KEY': {
        const res: EngineResponseMap['NOSTR_PREVIEW_KEY'] = {
          pubkey: 'e469138e6d53c59573b3a6f7f1614c98e2524c2838c569dc41c1343e1b448b84',
          npub: 'npub1u3538rnda4ze2uanytmhzr2vnr39ynpg8rzkn8zpc26rux6y3wzq36x6e0',
          alreadyImported: false,
          profile: {
            displayName: 'Riley Mills',
            name: 'rileymills',
            about: 'Milling grain, signing notes.',
          },
          relays: {
            'wss://relay.btcforplebs.com': { read: true, write: true },
            'wss://nostr.data.haus': { read: true, write: true },
            'wss://nostr.bitcoiner.social': { read: true, write: true },
          },
          respondedRelays: ['wss://purplepag.es', 'wss://relay.primal.net'],
        };
        return res as unknown as EngineResponseMap[R['type']];
      }
      case 'NOSTR_FETCH_PROFILE': {
        const res: EngineResponseMap['NOSTR_FETCH_PROFILE'] = {
          status: structuredClone(snapshot),
          foundProfile: false,
          foundRelays: false,
          respondedRelays: [],
        };
        return res as unknown as EngineResponseMap[R['type']];
      }
      case 'NOSTR_LOOKUP_PROFILES': {
        const res: EngineResponseMap['NOSTR_LOOKUP_PROFILES'] = {
          profiles: {},
        };
        return res as unknown as EngineResponseMap[R['type']];
      }
      case 'NOSTR_UPDATE_PROFILE': {
        const res: EngineResponseMap['NOSTR_UPDATE_PROFILE'] = {
          status: structuredClone(snapshot),
          eventId: null,
          okRelays: [],
          failedRelays: [],
        };
        return res as unknown as EngineResponseMap[R['type']];
      }
      case 'NOSTR_PUBLISH_RELAYS': {
        const res: EngineResponseMap['NOSTR_PUBLISH_RELAYS'] = {
          status: structuredClone(snapshot),
          eventId: 'preview-nip65',
          okRelays: [],
          failedRelays: [],
        };
        return res as unknown as EngineResponseMap[R['type']];
      }
      case 'NOSTR_BLOSSOM_UPLOAD': {
        const ext = req.payload.mimeType.includes('png')
          ? 'png'
          : req.payload.mimeType.includes('webp')
            ? 'webp'
            : req.payload.mimeType.includes('gif')
              ? 'gif'
              : 'jpg';
        const res: EngineResponseMap['NOSTR_BLOSSOM_UPLOAD'] = {
          url: `https://blossom.nostr.build/preview-${req.payload.purpose}.${ext}`,
          sha256: '00'.repeat(32),
          size: Math.floor((req.payload.fileBase64.length * 3) / 4),
          type: req.payload.mimeType,
          server: 'blossom.nostr.build',
        };
        return res as unknown as EngineResponseMap[R['type']];
      }
      case 'NOSTR_PERMISSION_SET_TRUST':
      case 'NOSTR_PERMISSION_REVOKE_KIND':
      case 'NOSTR_PERMISSION_REMOVE_HOST':
      case 'NOSTR_RELAX_START':
      case 'NOSTR_RELAX_CLEAR': {
        const res: EngineResponseMap['NOSTR_PERMISSIONS_GET'] = {
          pubkey: req.payload.pubkey,
          hosts: [],
        };
        return res as unknown as EngineResponseMap[R['type']];
      }
      case 'NOSTR_PERMISSIONS_GET_ALL':
      case 'NOSTR_SITE_IDENTITY_SET':
        return {
          apps: structuredClone(devGallery?.authorizedApps ?? []),
        } as unknown as EngineResponseMap[R['type']];
      case 'NOSTR_HISTORY_GET':
        return {
          entries: structuredClone(devGallery?.signingHistory ?? []),
        } as unknown as EngineResponseMap[R['type']];
      case 'NOSTR_HISTORY_CLEAR':
        return { entries: [] } as unknown as EngineResponseMap[R['type']];
      default:
        throw new Error('Unsupported request in wallet-only build');
    }
  }

  return { request };
})();

export const walletClient = new ExtensionWalletClient();
