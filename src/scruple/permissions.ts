import {
  getLocalStorageArea,
  storageLocalGet,
  storageLocalSet,
  type StorageAreaLike,
} from '../lib/ext';

export const STORAGE_KEY_SCRUPLE_PERMS = 'mill:scruple_perms';
export const STORAGE_KEY_SCRUPLE_SITE_WALLET = 'mill:scruple_site_wallet';

/**
 * Normalize a Scruple web origin to canonical `scheme://host[:port]` (lowercase).
 * Only `http:` and `https:` origins are accepted so HTTP and HTTPS never share permissions.
 */
export function normalizeScrupleOrigin(originOrUrl: string): string {
  const trimmed = originOrUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin.toLowerCase();
  } catch {
    return '';
  }
}

export function isInsecureHttpOrigin(originOrUrl: string): boolean {
  const origin = normalizeScrupleOrigin(originOrUrl);
  if (!origin.startsWith('http://')) return false;
  try {
    const { hostname } = new URL(origin);
    return hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '[::1]';
  } catch {
    return true;
  }
}

export type ScrupleTrustLevel = 'blocked' | 'ask' | 'connected';

export interface ScrupleHostPermissionEntry {
  level: ScrupleTrustLevel;
  updatedAt: number;
}

/** Stored as `{ [walletId]: { [host]: ScrupleHostPermissionEntry } }`. */
export type ScruplePermissionsMap = Record<string, Record<string, ScrupleHostPermissionEntry>>;

/** Stored as `{ [host]: walletId }` remembering which Scruple wallet is bound to a site. */
export type ScrupleSiteWalletMap = Record<string, string>;

export interface ScrupleAuthorizedAppEntry {
  walletId: string;
  host: string;
  level: ScrupleTrustLevel;
  updatedAt: number;
  isDefaultForSite: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeTrustLevel(raw: unknown): ScrupleTrustLevel {
  if (raw === 'blocked' || raw === 'connected') return raw;
  return 'ask';
}

function sanitizePermissionsMap(raw: unknown): ScruplePermissionsMap {
  if (!isRecord(raw)) return {};
  const out: ScruplePermissionsMap = {};
  for (const [walletId, hostMap] of Object.entries(raw)) {
    if (!walletId.trim() || !isRecord(hostMap)) continue;
    const cleanedHosts: Record<string, ScrupleHostPermissionEntry> = {};
    for (const [host, entry] of Object.entries(hostMap)) {
      if (!isRecord(entry)) continue;
      const normHost = normalizeScrupleOrigin(host);
      if (!normHost) continue;
      cleanedHosts[normHost] = {
        level: normalizeTrustLevel(entry.level),
        updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now(),
      };
    }
    if (Object.keys(cleanedHosts).length > 0) {
      out[walletId] = cleanedHosts;
    }
  }
  return out;
}

function sanitizeSiteWalletMap(raw: unknown): ScrupleSiteWalletMap {
  if (!isRecord(raw)) return {};
  const out: ScrupleSiteWalletMap = {};
  for (const [host, walletId] of Object.entries(raw)) {
    const normHost = normalizeScrupleOrigin(host);
    if (!normHost || typeof walletId !== 'string' || !walletId.trim()) continue;
    out[normHost] = walletId.trim();
  }
  return out;
}

export class ScruplePermissionsStore {
  private readonly localArea: StorageAreaLike;

  constructor(options?: { localArea?: StorageAreaLike }) {
    this.localArea = options?.localArea ?? getLocalStorageArea();
  }

  async loadAll(): Promise<ScruplePermissionsMap> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_SCRUPLE_PERMS, this.localArea);
    return sanitizePermissionsMap(raw);
  }

  private async saveAll(map: ScruplePermissionsMap): Promise<void> {
    await storageLocalSet(STORAGE_KEY_SCRUPLE_PERMS, map, this.localArea);
  }

  async loadSiteWallets(): Promise<ScrupleSiteWalletMap> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_SCRUPLE_SITE_WALLET, this.localArea);
    return sanitizeSiteWalletMap(raw);
  }

  private async saveSiteWallets(map: ScrupleSiteWalletMap): Promise<void> {
    await storageLocalSet(STORAGE_KEY_SCRUPLE_SITE_WALLET, map, this.localArea);
  }

  async getSiteWallet(host: string): Promise<string | null> {
    const normHost = normalizeScrupleOrigin(host);
    if (!normHost) return null;
    const map = await this.loadSiteWallets();
    return map[normHost] ?? null;
  }

  async setSiteWallet(host: string, walletId: string): Promise<void> {
    const normHost = normalizeScrupleOrigin(host);
    const trimmed = walletId.trim();
    if (!normHost || !trimmed) return;
    const map = await this.loadSiteWallets();
    if (map[normHost] === trimmed) return;
    map[normHost] = trimmed;
    await this.saveSiteWallets(map);
  }

  async clearSiteWallet(host: string, expectedWalletId?: string): Promise<void> {
    const normHost = normalizeScrupleOrigin(host);
    if (!normHost) return;
    const map = await this.loadSiteWallets();
    if (!(normHost in map)) return;
    if (expectedWalletId && map[normHost] !== expectedWalletId) return;
    delete map[normHost];
    await this.saveSiteWallets(map);
  }

  async getHostPermission(walletId: string, host: string): Promise<ScrupleHostPermissionEntry | null> {
    const normHost = normalizeScrupleOrigin(host);
    if (!walletId || !normHost) return null;
    const all = await this.loadAll();
    return all[walletId]?.[normHost] ?? null;
  }

  async setHostLevel(
    walletId: string,
    host: string,
    level: ScrupleTrustLevel,
    nowMs = Date.now(),
  ): Promise<void> {
    const normHost = normalizeScrupleOrigin(host);
    if (!walletId || !normHost) return;
    const all = await this.loadAll();
    const walletMap = { ...(all[walletId] ?? {}) };
    if (level === 'ask') {
      delete walletMap[normHost];
    } else {
      walletMap[normHost] = { level, updatedAt: nowMs };
    }
    if (Object.keys(walletMap).length === 0) {
      delete all[walletId];
    } else {
      all[walletId] = walletMap;
    }
    await this.saveAll(all);
  }

  async removeHostPermission(walletId: string, host: string): Promise<void> {
    const normHost = normalizeScrupleOrigin(host);
    if (!walletId || !normHost) return;
    const all = await this.loadAll();
    if (all[walletId]) {
      delete all[walletId][normHost];
      if (Object.keys(all[walletId]).length === 0) {
        delete all[walletId];
      }
      await this.saveAll(all);
    }
    await this.clearSiteWallet(normHost, walletId);
  }

  async listAuthorizedApps(): Promise<ScrupleAuthorizedAppEntry[]> {
    const [all, siteWallets] = await Promise.all([this.loadAll(), this.loadSiteWallets()]);
    const entries: ScrupleAuthorizedAppEntry[] = [];
    for (const [walletId, hostMap] of Object.entries(all)) {
      for (const [host, entry] of Object.entries(hostMap)) {
        entries.push({
          walletId,
          host,
          level: entry.level,
          updatedAt: entry.updatedAt,
          isDefaultForSite: siteWallets[host] === walletId,
        });
      }
    }
    entries.sort((a, b) => b.updatedAt - a.updatedAt);
    return entries;
  }

  async purgeWallet(walletId: string): Promise<void> {
    if (!walletId) return;
    const [all, siteWallets] = await Promise.all([this.loadAll(), this.loadSiteWallets()]);
    if (walletId in all) {
      delete all[walletId];
      await this.saveAll(all);
    }
    let siteChanged = false;
    for (const [host, bound] of Object.entries(siteWallets)) {
      if (bound === walletId) {
        delete siteWallets[host];
        siteChanged = true;
      }
    }
    if (siteChanged) {
      await this.saveSiteWallets(siteWallets);
    }
  }

  async disconnectAllConnected(): Promise<string[]> {
    const [all, siteWallets] = await Promise.all([this.loadAll(), this.loadSiteWallets()]);
    const disconnectedOrigins = new Set<string>();
    let permsChanged = false;

    for (const [walletId, hostMap] of Object.entries(all)) {
      for (const [origin, entry] of Object.entries(hostMap)) {
        if (entry.level === 'connected') {
          delete hostMap[origin];
          disconnectedOrigins.add(origin);
          permsChanged = true;
        }
      }
      if (Object.keys(hostMap).length === 0) {
        delete all[walletId];
      }
    }

    let siteChanged = false;
    for (const [origin, boundWalletId] of Object.entries(siteWallets)) {
      if (all[boundWalletId]?.[origin]?.level !== 'connected') {
        delete siteWallets[origin];
        siteChanged = true;
      }
    }

    if (permsChanged) {
      await this.saveAll(all);
    }
    if (siteChanged) {
      await this.saveSiteWallets(siteWallets);
    }
    return Array.from(disconnectedOrigins);
  }

  async purgeAll(): Promise<void> {
    await Promise.all([this.saveAll({}), this.saveSiteWallets({})]);
  }
}
