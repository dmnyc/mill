import {
  getLocalStorageArea,
  getSessionStorageArea,
  storageLocalGet,
  storageLocalSet,
  storageSessionGet,
  storageSessionSet,
  type StorageAreaLike,
} from '../lib/ext';
import {
  isHighRiskKind,
  MAX_RELAX_MS,
  normalizeOriginHost,
  type EphemeralRelaxWindow,
  type HostPermissionEntry,
  type NostrTrustLevel,
} from './policy';

export const STORAGE_KEY_NOSTR_PERMS = 'mill:nostr_perms';
export const STORAGE_KEY_NOSTR_RELAX = 'mill:nostr_relax';
export const NOSTR_RELAX_ALARM_NAME = 'mill-nostr-relax';

/** Stored as `{ [pubkey]: { [host]: HostPermissionEntry } }`. */
export type NostrPermissionsMap = Record<string, Record<string, HostPermissionEntry>>;

export interface IdentityPermissionsSnapshot {
  pubkey: string;
  hosts: Array<{
    host: string;
    level: NostrTrustLevel;
    updatedAt: number;
    allowedKinds: number[];
    relaxExpiresAt: number | null;
  }>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeTrustLevel(raw: unknown): NostrTrustLevel {
  if (raw === 'blocked' || raw === 'readonly' || raw === 'trusted') return raw;
  return 'ask';
}

function sanitizePermissionsMap(raw: unknown): NostrPermissionsMap {
  if (!isRecord(raw)) return {};
  const out: NostrPermissionsMap = {};
  for (const [pubkey, hostMap] of Object.entries(raw)) {
    if (!/^[0-9a-f]{64}$/i.test(pubkey) || !isRecord(hostMap)) continue;
    const normalizedPub = pubkey.toLowerCase();
    const cleanedHosts: Record<string, HostPermissionEntry> = {};
    for (const [host, entry] of Object.entries(hostMap)) {
      if (!isRecord(entry)) continue;
      const normHost = normalizeOriginHost(host);
      if (!normHost) continue;
      const allowedKinds = Array.isArray(entry.allowedKinds)
        ? [...new Set(
            entry.allowedKinds.filter(
              (k): k is number => typeof k === 'number' && Number.isInteger(k) && !isHighRiskKind(k),
            ),
          )].sort((a, b) => a - b)
        : [];
      cleanedHosts[normHost] = {
        level: normalizeTrustLevel(entry.level),
        updatedAt: typeof entry.updatedAt === 'number' ? entry.updatedAt : Date.now(),
        allowedKinds,
      };
    }
    if (Object.keys(cleanedHosts).length > 0) {
      out[normalizedPub] = cleanedHosts;
    }
  }
  return out;
}

function sanitizeRelaxWindows(raw: unknown, nowMs: number): EphemeralRelaxWindow[] {
  if (!Array.isArray(raw)) return [];
  const out: EphemeralRelaxWindow[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      typeof item.pubkey !== 'string' ||
      !/^[0-9a-f]{64}$/i.test(item.pubkey) ||
      typeof item.host !== 'string' ||
      typeof item.expiresAt !== 'number' ||
      item.expiresAt <= nowMs
    ) {
      continue;
    }
    out.push({
      pubkey: item.pubkey.toLowerCase(),
      host: normalizeOriginHost(item.host),
      createdAt: typeof item.createdAt === 'number' ? item.createdAt : nowMs,
      expiresAt: item.expiresAt,
    });
  }
  return out;
}

export class NostrPermissionsStore {
  private readonly localArea: StorageAreaLike;
  private readonly sessionArea: StorageAreaLike;

  constructor(options?: { localArea?: StorageAreaLike; sessionArea?: StorageAreaLike }) {
    this.localArea = options?.localArea ?? getLocalStorageArea();
    this.sessionArea = options?.sessionArea ?? getSessionStorageArea();
  }

  async loadAll(): Promise<NostrPermissionsMap> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_NOSTR_PERMS, this.localArea);
    return sanitizePermissionsMap(raw);
  }

  private async saveAll(map: NostrPermissionsMap): Promise<void> {
    await storageLocalSet(STORAGE_KEY_NOSTR_PERMS, map, this.localArea);
  }

  async loadRelaxWindows(nowMs: number = Date.now()): Promise<EphemeralRelaxWindow[]> {
    const raw = await storageSessionGet<unknown>(STORAGE_KEY_NOSTR_RELAX, this.sessionArea);
    const active = sanitizeRelaxWindows(raw, nowMs);
    if (Array.isArray(raw) && active.length !== raw.length) {
      await storageSessionSet(STORAGE_KEY_NOSTR_RELAX, active, this.sessionArea);
    }
    return active;
  }

  async getHostPermission(pubkey: string, host: string): Promise<HostPermissionEntry | null> {
    const all = await this.loadAll();
    const normHost = normalizeOriginHost(host);
    return all[pubkey.toLowerCase()]?.[normHost] ?? null;
  }

  /**
   * Returns true if more than one distinct Nostr pubkey has a permission record for `host`.
   * Standing per-kind grants are suppressed on shared multi-account hosts.
   */
  async isMultiAccountHost(host: string): Promise<boolean> {
    const all = await this.loadAll();
    const normHost = normalizeOriginHost(host);
    let count = 0;
    for (const hostMap of Object.values(all)) {
      if (hostMap[normHost]) {
        count += 1;
        if (count > 1) return true;
      }
    }
    return false;
  }

  async getActiveRelaxWindow(
    pubkey: string,
    host: string,
    nowMs: number = Date.now(),
  ): Promise<EphemeralRelaxWindow | null> {
    const windows = await this.loadRelaxWindows(nowMs);
    const normPub = pubkey.toLowerCase();
    const normHost = normalizeOriginHost(host);
    return windows.find((w) => w.pubkey === normPub && w.host === normHost && w.expiresAt > nowMs) ?? null;
  }

  async setHostTrustLevel(
    pubkey: string,
    host: string,
    level: NostrTrustLevel,
    nowMs: number = Date.now(),
  ): Promise<void> {
    const all = await this.loadAll();
    const normPub = pubkey.toLowerCase();
    const normHost = normalizeOriginHost(host);
    const byPub = all[normPub] ?? {};
    const existing = byPub[normHost];

    byPub[normHost] = {
      level,
      updatedAt: nowMs,
      allowedKinds: level === 'blocked' ? [] : existing?.allowedKinds ?? [],
    };
    all[normPub] = byPub;
    await this.saveAll(all);

    if (level === 'blocked') {
      await this.clearRelaxWindow(normPub, normHost);
    }
  }

  async grantStandingKind(
    pubkey: string,
    host: string,
    kind: number,
    nowMs: number = Date.now(),
  ): Promise<void> {
    if (isHighRiskKind(kind)) {
      throw new Error(`High-risk event kind ${kind} cannot receive a standing grant`);
    }
    const all = await this.loadAll();
    const normPub = pubkey.toLowerCase();
    const normHost = normalizeOriginHost(host);
    const byPub = all[normPub] ?? {};
    const existing = byPub[normHost] ?? {
      level: 'readonly' as NostrTrustLevel,
      updatedAt: nowMs,
      allowedKinds: [],
    };
    const nextKinds = [...new Set([...existing.allowedKinds, kind])].sort((a, b) => a - b);
    byPub[normHost] = {
      level: existing.level === 'ask' ? 'readonly' : existing.level,
      updatedAt: nowMs,
      allowedKinds: nextKinds,
    };
    all[normPub] = byPub;
    await this.saveAll(all);
  }

  async revokeStandingKind(
    pubkey: string,
    host: string,
    kind: number,
    nowMs: number = Date.now(),
  ): Promise<void> {
    const all = await this.loadAll();
    const normPub = pubkey.toLowerCase();
    const normHost = normalizeOriginHost(host);
    const existing = all[normPub]?.[normHost];
    if (!existing) return;
    existing.allowedKinds = existing.allowedKinds.filter((k) => k !== kind);
    existing.updatedAt = nowMs;
    await this.saveAll(all);
  }

  async removeHostPermission(pubkey: string, host: string): Promise<void> {
    const all = await this.loadAll();
    const normPub = pubkey.toLowerCase();
    const normHost = normalizeOriginHost(host);
    if (all[normPub]?.[normHost]) {
      delete all[normPub]![normHost];
      if (Object.keys(all[normPub]!).length === 0) {
        delete all[normPub];
      }
      await this.saveAll(all);
    }
    await this.clearRelaxWindow(normPub, normHost);
  }

  async startRelaxWindow(
    pubkey: string,
    host: string,
    durationMinutes: number,
    nowMs: number = Date.now(),
  ): Promise<EphemeralRelaxWindow> {
    const clampedMs = Math.max(60_000, Math.min(MAX_RELAX_MS, Math.round(durationMinutes * 60_000)));
    const normPub = pubkey.toLowerCase();
    const normHost = normalizeOriginHost(host);
    const windows = await this.loadRelaxWindows(nowMs);
    const filtered = windows.filter((w) => !(w.pubkey === normPub && w.host === normHost));
    const created: EphemeralRelaxWindow = {
      pubkey: normPub,
      host: normHost,
      createdAt: nowMs,
      expiresAt: nowMs + clampedMs,
    };
    filtered.push(created);
    await storageSessionSet(STORAGE_KEY_NOSTR_RELAX, filtered, this.sessionArea);
    return created;
  }

  async clearRelaxWindow(pubkey: string, host: string): Promise<void> {
    const normPub = pubkey.toLowerCase();
    const normHost = normalizeOriginHost(host);
    const windows = await this.loadRelaxWindows();
    const filtered = windows.filter((w) => !(w.pubkey === normPub && w.host === normHost));
    await storageSessionSet(STORAGE_KEY_NOSTR_RELAX, filtered, this.sessionArea);
  }

  async clearAllRelaxWindows(): Promise<void> {
    await storageSessionSet(STORAGE_KEY_NOSTR_RELAX, [], this.sessionArea);
  }

  async pruneExpiredRelaxWindows(nowMs: number = Date.now()): Promise<number> {
    const raw = await storageSessionGet<unknown>(STORAGE_KEY_NOSTR_RELAX, this.sessionArea);
    const active = sanitizeRelaxWindows(raw, nowMs);
    await storageSessionSet(STORAGE_KEY_NOSTR_RELAX, active, this.sessionArea);
    return active.length;
  }

  /**
   * Purge all persistent permissions, standing kind grants, and ephemeral relax windows
   * belonging to a deleted Nostr identity.
   */
  async purgeIdentity(pubkey: string): Promise<void> {
    const normPub = pubkey.toLowerCase();
    const all = await this.loadAll();
    if (all[normPub]) {
      delete all[normPub];
      await this.saveAll(all);
    }
    const windows = await this.loadRelaxWindows();
    const filtered = windows.filter((w) => w.pubkey !== normPub);
    await storageSessionSet(STORAGE_KEY_NOSTR_RELAX, filtered, this.sessionArea);
  }

  async purgeAll(): Promise<void> {
    await this.saveAll({});
    await this.clearAllRelaxWindows();
  }

  async getSnapshotForIdentity(
    pubkey: string,
    nowMs: number = Date.now(),
  ): Promise<IdentityPermissionsSnapshot> {
    const normPub = pubkey.toLowerCase();
    const [all, windows] = await Promise.all([this.loadAll(), this.loadRelaxWindows(nowMs)]);
    const byHost = all[normPub] ?? {};
    const relaxByHost = new Map<string, number>();
    for (const w of windows) {
      if (w.pubkey === normPub && w.expiresAt > nowMs) {
        relaxByHost.set(w.host, w.expiresAt);
      }
    }

    const hostNames = new Set([...Object.keys(byHost), ...relaxByHost.keys()]);
    const hosts = [...hostNames]
      .map((host) => {
        const entry = byHost[host];
        return {
          host,
          level: entry?.level ?? ('ask' as NostrTrustLevel),
          updatedAt: entry?.updatedAt ?? nowMs,
          allowedKinds: entry?.allowedKinds ?? [],
          relaxExpiresAt: relaxByHost.get(host) ?? null,
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);

    return { pubkey: normPub, hosts };
  }
}
