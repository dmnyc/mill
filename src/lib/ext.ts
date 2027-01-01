export type ExtensionTarget = 'chrome' | 'firefox';

export interface StorageAreaLike {
  get(keys?: string | string[] | Record<string, unknown> | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  clear?(): Promise<void>;
}

interface BrowserGlobalLike {
  runtime?: typeof chrome.runtime;
  storage?: {
    local?: StorageAreaLike;
    session?: StorageAreaLike;
    onChanged?: typeof chrome.storage.onChanged;
  };
  alarms?: typeof chrome.alarms;
  action?: typeof chrome.action;
  sidePanel?: typeof chrome.sidePanel;
  tabs?: typeof chrome.tabs;
  windows?: typeof chrome.windows;
  permissions?: typeof chrome.permissions;
  sidebarAction?: {
    open?: () => Promise<void>;
    toggle?: () => Promise<void>;
  };
}

function getRawApi(): BrowserGlobalLike | undefined {
  const g = globalThis as unknown as {
    browser?: BrowserGlobalLike;
    chrome?: BrowserGlobalLike;
  };
  return g.browser ?? g.chrome;
}

export function getExtensionTarget(): ExtensionTarget {
  if (typeof __MILL_TARGET__ !== 'undefined') {
    return __MILL_TARGET__;
  }
  const api = getRawApi();
  if (api?.sidebarAction) return 'firefox';
  return 'chrome';
}

export function hasExtensionRuntime(): boolean {
  const api = getRawApi();
  return Boolean(api?.runtime?.id);
}

export function supportsSidePanel(): boolean {
  const api = getRawApi();
  return Boolean(api?.sidePanel?.open || api?.sidebarAction?.open);
}

export function getRuntime(): typeof chrome.runtime | undefined {
  return getRawApi()?.runtime;
}

export function getAlarms(): typeof chrome.alarms | undefined {
  return getRawApi()?.alarms;
}

export function getAction(): typeof chrome.action | undefined {
  return getRawApi()?.action;
}

export function getSidePanel(): typeof chrome.sidePanel | undefined {
  return getRawApi()?.sidePanel;
}

export function getTabs(): typeof chrome.tabs | undefined {
  return getRawApi()?.tabs;
}

export function getWindows(): typeof chrome.windows | undefined {
  return getRawApi()?.windows;
}

export function getPermissions(): typeof chrome.permissions | undefined {
  return getRawApi()?.permissions;
}

export function getSidebarAction(): BrowserGlobalLike['sidebarAction'] | undefined {
  return getRawApi()?.sidebarAction;
}

/**
 * In-memory StorageArea fallback used in unit tests and standalone preview contexts
 * where `chrome.storage` is unavailable.
 */
export class MemoryStorageArea implements StorageAreaLike {
  private readonly data = new Map<string, unknown>();

  async get(
    keys?: string | string[] | Record<string, unknown> | null,
  ): Promise<Record<string, unknown>> {
    if (keys === null || keys === undefined) {
      return Object.fromEntries(this.data.entries());
    }
    if (typeof keys === 'string') {
      return this.data.has(keys) ? { [keys]: structuredClone(this.data.get(keys)) } : {};
    }
    if (Array.isArray(keys)) {
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        if (this.data.has(k)) {
          out[k] = structuredClone(this.data.get(k));
        }
      }
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const [k, fallback] of Object.entries(keys)) {
      out[k] = this.data.has(k) ? structuredClone(this.data.get(k)) : fallback;
    }
    return out;
  }

  async set(items: Record<string, unknown>): Promise<void> {
    for (const [k, v] of Object.entries(items)) {
      this.data.set(k, structuredClone(v));
    }
  }

  async remove(keys: string | string[]): Promise<void> {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const k of list) {
      this.data.delete(k);
    }
  }

  async clear(): Promise<void> {
    this.data.clear();
  }
}

const fallbackLocalStorage = new MemoryStorageArea();
const fallbackSessionStorage = new MemoryStorageArea();

export function getLocalStorageArea(): StorageAreaLike {
  return getRawApi()?.storage?.local ?? fallbackLocalStorage;
}

export function getSessionStorageArea(): StorageAreaLike {
  return getRawApi()?.storage?.session ?? fallbackSessionStorage;
}

export async function storageLocalGet<T>(
  key: string,
  area: StorageAreaLike = getLocalStorageArea(),
): Promise<T | undefined> {
  const result = await area.get(key);
  return result[key] as T | undefined;
}

export async function storageLocalSet(
  key: string,
  value: unknown,
  area: StorageAreaLike = getLocalStorageArea(),
): Promise<void> {
  await area.set({ [key]: value });
}

export async function storageLocalRemove(
  key: string,
  area: StorageAreaLike = getLocalStorageArea(),
): Promise<void> {
  await area.remove(key);
}

export async function storageSessionGet<T>(
  key: string,
  area: StorageAreaLike = getSessionStorageArea(),
): Promise<T | undefined> {
  const result = await area.get(key);
  return result[key] as T | undefined;
}

export async function storageSessionSet(
  key: string,
  value: unknown,
  area: StorageAreaLike = getSessionStorageArea(),
): Promise<void> {
  await area.set({ [key]: value });
}

export async function storageSessionRemove(
  key: string,
  area: StorageAreaLike = getSessionStorageArea(),
): Promise<void> {
  await area.remove(key);
}

/** Run `callback` whenever `key` changes in session storage. Returns an unsubscribe. */
export function onSessionStorageChange(key: string, callback: () => void): () => void {
  const onChanged = getRawApi()?.storage?.onChanged;
  if (!onChanged) return () => {};
  const listener = (changes: Record<string, unknown>, areaName: string) => {
    if (areaName === 'session' && key in changes) callback();
  };
  onChanged.addListener(listener);
  return () => onChanged.removeListener(listener);
}

export function getExtensionUrl(relPath: string): string {
  const runtime = getRuntime();
  if (runtime?.getURL) {
    return runtime.getURL(relPath);
  }
  return relPath.startsWith('/') ? relPath : `/${relPath}`;
}

/** Open the dice-roller tab, where a new recovery phrase is made from physical dice or coins. */
/** Channel the side panel uses to find an already-open dice tab. */
export const DICE_TAB_CHANNEL = 'mill:dice-tab';
export type DiceTabMessage = { type: 'focus-request' } | { type: 'focused' };

/**
 * Ask an open dice tab to bring itself forward. Resolves true if one answered.
 * The dice tab focuses its own tab and window, so no `tabs` permission is needed
 * to find it, and its rolls are never touched.
 */
async function focusOpenDiceTab(timeoutMs = 250): Promise<boolean> {
  if (typeof BroadcastChannel === 'undefined') return false;
  const channel = new BroadcastChannel(DICE_TAB_CHANNEL);
  try {
    return await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), timeoutMs);
      channel.onmessage = (event: MessageEvent<DiceTabMessage>) => {
        if (event.data?.type === 'focused') {
          clearTimeout(timer);
          resolve(true);
        }
      };
      channel.postMessage({ type: 'focus-request' } satisfies DiceTabMessage);
    });
  } finally {
    channel.close();
  }
}

/** Open the dice roller, or switch to it if a dice tab is already open. */
export async function openDiceTab(): Promise<void> {
  if (await focusOpenDiceTab()) return;
  const url = getExtensionUrl('src/dice/dice.html');
  const tabs = getTabs();
  if (tabs?.create) {
    await tabs.create({ url });
    return;
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

/**
 * Open Mill's side panel (Chrome) or sidebar (Firefox) from an extension tab. Both
 * browsers only allow this during a click, so call it synchronously from the
 * handler, with a window id looked up beforehand. Returns false if unsupported.
 */
export function openMillPanel(windowId: number | null): boolean {
  const api = getRawApi();
  try {
    if (api?.sidebarAction?.open) {
      void api.sidebarAction.open().catch(() => {});
      return true;
    }
    if (api?.sidePanel?.open && windowId !== null) {
      void api.sidePanel.open({ windowId }).catch(() => {});
      return true;
    }
  } catch {
    // Fall through: the caller shows instructions instead.
  }
  return false;
}

export type ScannerPurpose = 'scruple-address' | 'nostr-secret' | 'seed-phrase' | 'ecash-token';

export async function openScannerTab(purpose: ScannerPurpose = 'scruple-address'): Promise<void> {
  const url = `${getExtensionUrl('src/scanner/scanner.html')}?purpose=${encodeURIComponent(purpose)}`;
  const tabs = getTabs();
  if (tabs?.create) {
    await tabs.create({ url });
    return;
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
}

/**
 * Request several optional host permissions in one prompt. Call this straight from a click
 * handler with nothing awaited first: Firefox only allows the prompt during the click itself.
 * Resolves true without a prompt when everything is already granted.
 */
export async function requestHostPermissions(originPatterns: string[]): Promise<boolean> {
  const permissions = getPermissions();
  if (!permissions?.request) return true;
  try {
    return await permissions.request({ origins: originPatterns });
  } catch {
    return false;
  }
}

/**
 * Request optional MV3 host permission for a user-configured Scruple RPC URL.
 * Loopback hosts (`127.0.0.1` and `localhost`) and `https://electrum.scruple.money`
 * are already granted statically.
 */
export async function requestHostPermissionForUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      (parsed.protocol === 'https:' && parsed.hostname === 'electrum.scruple.money')
    ) {
      return true;
    }
    const permissions = getPermissions();
    if (!permissions?.request) {
      return true;
    }
    const originPattern = `${parsed.protocol}//${parsed.hostname}/*`;
    const already = await permissions.contains?.({ origins: [originPattern] });
    if (already) return true;
    return await permissions.request({ origins: [originPattern] });
  } catch {
    return false;
  }
}
