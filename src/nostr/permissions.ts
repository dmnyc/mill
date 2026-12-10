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
  type NostrProviderMethod,
  type NostrTrustLevel,
} from './policy';

export const STORAGE_KEY_NOSTR_PERMS = 'mill:nostr_perms';
export const STORAGE_KEY_NOSTR_RELAX = 'mill:nostr_relax';
export const STORAGE_KEY_NOSTR_SITE_IDENTITY = 'mill:nostr_site_identity';
export const STORAGE_KEY_NOSTR_HISTORY = 'mill:nostr_history';
export const NOSTR_RELAX_ALARM_NAME = 'mill-nostr-relax';
export const MAX_NOSTR_HISTORY_ENTRIES = 100;

/** Stored as `{ [pubkey]: { [host]: HostPermissionEntry } }`. */
export type NostrPermissionsMap = Record<string, Record<string, HostPermissionEntry>>;

/** Stored as `{ [host]: pubkey }` remembering which identity is bound to a site by default. */
export type NostrSiteIdentityMap = Record<string, string>;

export type NostrSigningHistoryOutcome = 'approved' | 'auto_allowed' | 'denied' | 'blocked';

export interface NostrSigningHistoryEntry {
  id: string;
  timestamp: number;
  host: string;
  pubkey: string | null;
  method: NostrProviderMethod;
  outcome: NostrSigningHistoryOutcome;
  eventKind?: number;
  eventId?: string;
  peerPubkey?: string;
  summary?: string;
  reason?: string;
}

export interface AuthorizedAppEntry {
  pubkey: string;
  host: string;
  level: NostrTrustLevel;
  updatedAt: number;
  allowedKinds: number[];
  relaxExpiresAt: number | null;
  isDefaultForSite: boolean;
}

export interface IdentityPermissionsSnapshot {
  pubkey: string;
  hosts: Array<{
    host: string;
    level: NostrTrustLevel;
    updatedAt: number;
    allowedKinds: number[];
    relaxExpiresAt: number | null;
    isDefaultForSite?: boolean;
  }>;
}

const VALID_METHODS = new Set<NostrProviderMethod>([
  'getPublicKey',
  'getRelays',
  'signEvent',
  'nip44.encrypt',
  'nip44.decrypt',
  'nip04.encrypt',
  'nip04.decrypt',
]);

const VALID_OUTCOMES = new Set<NostrSigningHistoryOutcome>([
  'approved',
  'auto_allowed',
  'denied',
  'blocked',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeTrustLevel(raw: unknown): NostrTrustLevel {
  if (raw === 'blocked' || raw === 'readonly' || raw === 'trusted') return raw;
  return 'ask';
}

function makeHistoryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `nh-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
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

function sanitizeSiteIdentityMap(raw: unknown): NostrSiteIdentityMap {
  if (!isRecord(raw)) return {};
  const out: NostrSiteIdentityMap = {};
  for (const [host, pubkey] of Object.entries(raw)) {
    const normHost = normalizeOriginHost(host);
    if (!normHost || typeof pubkey !== 'string' || !/^[0-9a-f]{64}$/i.test(pubkey)) continue;
    out[normHost] = pubkey.toLowerCase();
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

function sanitizeSigningHistory(raw: unknown): NostrSigningHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: NostrSigningHistoryEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (
      typeof item.id !== 'string' ||
      !item.id ||
      typeof item.timestamp !== 'number' ||
      typeof item.host !== 'string' ||
      typeof item.method !== 'string' ||
      !VALID_METHODS.has(item.method as NostrProviderMethod) ||
      typeof item.outcome !== 'string' ||
      !VALID_OUTCOMES.has(item.outcome as NostrSigningHistoryOutcome)
    ) {
      continue;
    }
    const normHost = normalizeOriginHost(item.host);
    if (!normHost) continue;
    const pubkey =
      typeof item.pubkey === 'string' && /^[0-9a-f]{64}$/i.test(item.pubkey)
        ? item.pubkey.toLowerCase()
        : null;
    const entry: NostrSigningHistoryEntry = {
      id: item.id,
      timestamp: item.timestamp,
      host: normHost,
      pubkey,
      method: item.method as NostrProviderMethod,
      outcome: item.outcome as NostrSigningHistoryOutcome,
    };
    if (typeof item.eventKind === 'number' && Number.isInteger(item.eventKind)) {
      entry.eventKind = item.eventKind;
    }
    if (typeof item.eventId === 'string' && /^[0-9a-f]{64}$/i.test(item.eventId)) {
      entry.eventId = item.eventId.toLowerCase();
    }
    if (typeof item.peerPubkey === 'string' && /^[0-9a-f]{64}$/i.test(item.peerPubkey)) {
      entry.peerPubkey = item.peerPubkey.toLowerCase();
    }
    if (typeof item.summary === 'string' && item.summary.trim().length > 0) {
      entry.summary = item.summary.trim().slice(0, 140);
    }
    if (typeof item.reason === 'string' && item.reason.trim().length > 0) {
      entry.reason = item.reason.trim().slice(0, 140);
    }
    out.push(entry);
    if (out.length >= MAX_NOSTR_HISTORY_ENTRIES) break;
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

  async loadSiteIdentities(): Promise<NostrSiteIdentityMap> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_NOSTR_SITE_IDENTITY, this.localArea);
    return sanitizeSiteIdentityMap(raw);
  }

  private async saveSiteIdentities(map: NostrSiteIdentityMap): Promise<void> {
    await storageLocalSet(STORAGE_KEY_NOSTR_SITE_IDENTITY, map, this.localArea);
  }

  async getSiteIdentity(host: string): Promise<string | null> {
    const normHost = normalizeOriginHost(host);
    if (!normHost) return null;
    const map = await this.loadSiteIdentities();
    return map[normHost] ?? null;
  }

  async setSiteIdentity(host: string, pubkey: string): Promise<void> {
    const normHost = normalizeOriginHost(host);
    const normPub = pubkey.trim().toLowerCase();
    if (!normHost || !/^[0-9a-f]{64}$/.test(normPub)) return;
    const map = await this.loadSiteIdentities();
    if (map[normHost] === normPub) return;
    map[normHost] = normPub;
    await this.saveSiteIdentities(map);
  }

  async clearSiteIdentity(host: string, expectedPubkey?: string): Promise<void> {
    const normHost = normalizeOriginHost(host);
    if (!normHost) return;
    const map = await this.loadSiteIdentities();
    if (!map[normHost]) return;
    if (expectedPubkey && map[normHost] !== expectedPubkey.toLowerCase()) return;
    delete map[normHost];
    await this.saveSiteIdentities(map);
  }

  async loadSigningHistory(): Promise<NostrSigningHistoryEntry[]> {
    const raw = await storageLocalGet<unknown>(STORAGE_KEY_NOSTR_HISTORY, this.localArea);
    return sanitizeSigningHistory(raw);
  }

  private async saveSigningHistory(entries: NostrSigningHistoryEntry[]): Promise<void> {
    await storageLocalSet(
      STORAGE_KEY_NOSTR_HISTORY,
      entries.slice(0, MAX_NOSTR_HISTORY_ENTRIES),
      this.localArea,
    );
  }

  async recordSigningHistory(
    input: Omit<NostrSigningHistoryEntry, 'id'> & { id?: string },
  ): Promise<NostrSigningHistoryEntry> {
    const normHost = normalizeOriginHost(input.host) || input.host.trim().toLowerCase();
    const normPub =
      typeof input.pubkey === 'string' && /^[0-9a-f]{64}$/i.test(input.pubkey)
        ? input.pubkey.toLowerCase()
        : null;
    const entry: NostrSigningHistoryEntry = {
      id: input.id || makeHistoryId(),
      timestamp: typeof input.timestamp === 'number' ? input.timestamp : Date.now(),
      host: normHost,
      pubkey: normPub,
      method: input.method,
      outcome: input.outcome,
    };
    if (typeof input.eventKind === 'number' && Number.isInteger(input.eventKind)) {
      entry.eventKind = input.eventKind;
    }
    if (typeof input.eventId === 'string' && /^[0-9a-f]{64}$/i.test(input.eventId)) {
      entry.eventId = input.eventId.toLowerCase();
    }
    if (typeof input.peerPubkey === 'string' && /^[0-9a-f]{64}$/i.test(input.peerPubkey)) {
      entry.peerPubkey = input.peerPubkey.toLowerCase();
    }
    if (typeof input.summary === 'string' && input.summary.trim().length > 0) {
      entry.summary = input.summary.trim().slice(0, 140);
    }
    if (typeof input.reason === 'string' && input.reason.trim().length > 0) {
      entry.reason = input.reason.trim().slice(0, 140);
    }

    const existing = await this.loadSigningHistory();
    const next = [entry, ...existing].slice(0, MAX_NOSTR_HISTORY_ENTRIES);
    await this.saveSigningHistory(next);
    return entry;
  }

  async getSigningHistory(options?: {
    pubkey?: string;
    host?: string;
    limit?: number;
  }): Promise<NostrSigningHistoryEntry[]> {
    const all = await this.loadSigningHistory();
    const normPub = options?.pubkey?.trim().toLowerCase();
    const normHost = options?.host ? normalizeOriginHost(options.host) : undefined;
    let filtered = all;
    if (normPub) {
      filtered = filtered.filter((e) => e.pubkey === normPub);
    }
    if (normHost) {
      filtered = filtered.filter((e) => e.host === normHost);
    }
    const limit =
      typeof options?.limit === 'number' && options.limit > 0
        ? Math.min(options.limit, MAX_NOSTR_HISTORY_ENTRIES)
        : MAX_NOSTR_HISTORY_ENTRIES;
    return filtered.slice(0, limit);
  }

  async clearSigningHistory(options?: { pubkey?: string; host?: string }): Promise<void> {
    const normPub = options?.pubkey?.trim().toLowerCase();
    const normHost = options?.host ? normalizeOriginHost(options.host) : undefined;
    if (!normPub && !normHost) {
      await this.saveSigningHistory([]);
      return;
    }
    const existing = await this.loadSigningHistory();
    const remaining = existing.filter((entry) => {
      const pubMatch = normPub ? entry.pubkey === normPub : true;
      const hostMatch = normHost ? entry.host === normHost : true;
      return !(pubMatch && hostMatch);
    });
    await this.saveSigningHistory(remaining);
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
    // A standing kind grant only auto-allows that kind. It must not raise the host's
    // trust level: Read-Only would also expose getPublicKey/getRelays and auto-sign
    // NIP-42 relay auth, which the "Allow kind N" button does not say.
    const existing = byPub[normHost] ?? {
      level: 'ask' as NostrTrustLevel,
      updatedAt: nowMs,
      allowedKinds: [],
    };
    const nextKinds = [...new Set([...existing.allowedKinds, kind])].sort((a, b) => a - b);
    byPub[normHost] = {
      level: existing.level,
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
    await this.clearSiteIdentity(normHost, normPub);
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
   * Purge all persistent permissions, site identity bindings, standing kind grants,
   * signing history, and ephemeral relax windows belonging to a deleted Nostr identity.
   */
  async purgeIdentity(pubkey: string): Promise<void> {
    const normPub = pubkey.toLowerCase();
    const all = await this.loadAll();
    if (all[normPub]) {
      delete all[normPub];
      await this.saveAll(all);
    }
    const siteMap = await this.loadSiteIdentities();
    let siteChanged = false;
    for (const [host, boundPub] of Object.entries(siteMap)) {
      if (boundPub === normPub) {
        delete siteMap[host];
        siteChanged = true;
      }
    }
    if (siteChanged) {
      await this.saveSiteIdentities(siteMap);
    }
    await this.clearSigningHistory({ pubkey: normPub });
    const windows = await this.loadRelaxWindows();
    const filtered = windows.filter((w) => w.pubkey !== normPub);
    await storageSessionSet(STORAGE_KEY_NOSTR_RELAX, filtered, this.sessionArea);
  }

  async purgeAll(): Promise<void> {
    await this.saveAll({});
    await this.saveSiteIdentities({});
    await this.saveSigningHistory([]);
    await this.clearAllRelaxWindows();
  }

  async getSnapshotForIdentity(
    pubkey: string,
    nowMs: number = Date.now(),
  ): Promise<IdentityPermissionsSnapshot> {
    const normPub = pubkey.toLowerCase();
    const [all, windows, siteMap] = await Promise.all([
      this.loadAll(),
      this.loadRelaxWindows(nowMs),
      this.loadSiteIdentities(),
    ]);
    const byHost = all[normPub] ?? {};
    const relaxByHost = new Map<string, number>();
    for (const w of windows) {
      if (w.pubkey === normPub && w.expiresAt > nowMs) {
        relaxByHost.set(w.host, w.expiresAt);
      }
    }

    const boundHosts = Object.entries(siteMap)
      .filter(([, boundPub]) => boundPub === normPub)
      .map(([host]) => host);

    const hostNames = new Set([...Object.keys(byHost), ...relaxByHost.keys(), ...boundHosts]);
    const hosts = [...hostNames]
      .map((host) => {
        const entry = byHost[host];
        return {
          host,
          level: entry?.level ?? ('ask' as NostrTrustLevel),
          updatedAt: entry?.updatedAt ?? nowMs,
          allowedKinds: entry?.allowedKinds ?? [],
          relaxExpiresAt: relaxByHost.get(host) ?? null,
          isDefaultForSite: siteMap[host] === normPub,
        };
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);

    return { pubkey: normPub, hosts };
  }

  /**
   * Returns all authorized/configured (pubkey, host) records across every identity.
   */
  async getAllHostPermissions(nowMs: number = Date.now()): Promise<AuthorizedAppEntry[]> {
    const [all, windows, siteMap] = await Promise.all([
      this.loadAll(),
      this.loadRelaxWindows(nowMs),
      this.loadSiteIdentities(),
    ]);

    const relaxByPair = new Map<string, number>();
    const pubkeys = new Set<string>(Object.keys(all));
    for (const w of windows) {
      if (w.expiresAt > nowMs) {
        pubkeys.add(w.pubkey);
        relaxByPair.set(`${w.pubkey}|${w.host}`, w.expiresAt);
      }
    }
    for (const boundPub of Object.values(siteMap)) {
      pubkeys.add(boundPub);
    }

    const entries: AuthorizedAppEntry[] = [];
    for (const normPub of pubkeys) {
      const byHost = all[normPub] ?? {};
      const hostNames = new Set<string>(Object.keys(byHost));
      for (const w of windows) {
        if (w.pubkey === normPub && w.expiresAt > nowMs) {
          hostNames.add(w.host);
        }
      }
      for (const [host, boundPub] of Object.entries(siteMap)) {
        if (boundPub === normPub) {
          hostNames.add(host);
        }
      }

      for (const host of hostNames) {
        const record = byHost[host];
        entries.push({
          pubkey: normPub,
          host,
          level: record?.level ?? 'ask',
          updatedAt: record?.updatedAt ?? nowMs,
          allowedKinds: record?.allowedKinds ?? [],
          relaxExpiresAt: relaxByPair.get(`${normPub}|${host}`) ?? null,
          isDefaultForSite: siteMap[host] === normPub,
        });
      }
    }

    return entries.sort((a, b) => b.updatedAt - a.updatedAt || a.host.localeCompare(b.host));
  }
}
