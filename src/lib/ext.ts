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
  };
  alarms?: typeof chrome.alarms;
  action?: typeof chrome.action;
  sidePanel?: typeof chrome.sidePanel;
  offscreen?: typeof chrome.offscreen;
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

export function supportsOffscreenDocument(): boolean {
  const api = getRawApi();
  return getExtensionTarget() === 'chrome' && Boolean(api?.offscreen?.createDocument);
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

export function getOffscreen(): typeof chrome.offscreen | undefined {
  return getRawApi()?.offscreen;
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

export function getExtensionUrl(relPath: string): string {
  const runtime = getRuntime();
  if (runtime?.getURL) {
    return runtime.getURL(relPath);
  }
  return relPath.startsWith('/') ? relPath : `/${relPath}`;
}

/** Open the dice-roller tab, where a new recovery phrase is made from physical dice or coins. */
export async function openDiceTab(): Promise<void> {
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

export type ScannerPurpose = 'scruple-address' | 'nostr-secret' | 'seed-phrase';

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
 * Request optional MV3 host permission for a user-configured Scruple RPC URL.
 * Loopback hosts (`127.0.0.1` and `localhost`) are already granted statically.
 */
export async function requestHostPermissionForUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === 'localhost' ||
      (parsed.protocol === 'https:' && parsed.hostname === 'explorer.scruple.money')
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
