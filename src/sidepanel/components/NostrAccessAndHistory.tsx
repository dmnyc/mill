import {
  ChevronRight,
  Clock,
  Filter,
  History,
  Trash2,
  X,
} from 'lucide-react';
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AuthorizedAppEntry,
  NostrIdentitySummary,
  NostrProviderMethod,
  NostrSigningHistoryEntry,
  NostrSigningHistoryOutcome,
  NostrTrustLevel,
} from '../../engine/protocol';
import { classifyEventKind } from '../../nostr/policy';
import { walletClient } from '../wallet-client';
import { useToast } from './Toast';
import { Button, CopyButton, Select, StatusDot, type StatusTone } from './ui';

export interface NostrAccessAndHistoryProps {
  identities: NostrIdentitySummary[];
  activeIdentity: NostrIdentitySummary;
}

const TRUST_LEVEL_LABELS: Record<NostrTrustLevel, string> = {
  ask: 'Ask every time',
  readonly: 'Read-only',
  trusted: 'Trusted (non-high-risk)',
  blocked: 'Blocked',
};

const TRUST_LEVEL_SHORT: Record<NostrTrustLevel, string> = {
  ask: 'Ask',
  readonly: 'Read-Only',
  trusted: 'Trusted',
  blocked: 'Blocked',
};

type IdentityScope = 'all' | 'active';
type HistoryOutcomeFilter = 'all' | 'signed' | 'denied';

function shortenHex(value: string, lead = 8, tail = 6): string {
  if (value.length <= lead + tail + 3) return value;
  return `${value.slice(0, lead)}…${value.slice(-tail)}`;
}

function hostMonogram(host: string): string {
  const cleaned = host.replace(/^www\./i, '').trim();
  const match = /[a-z0-9]/i.exec(cleaned);
  return (match?.[0] ?? '?').toUpperCase();
}

function formatRelativeTime(timestamp: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
  if (diffSec < 45) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d`;
  return new Date(timestamp).toLocaleDateString();
}

function formatMethodLabel(method: NostrProviderMethod, eventKind?: number): string {
  if (method === 'signEvent' && typeof eventKind === 'number') {
    if (eventKind === 22242) return 'Relay Auth (22242)';
    const cls = classifyEventKind(eventKind);
    return cls.label;
  }
  switch (method) {
    case 'getPublicKey':
      return 'Public Key';
    case 'getRelays':
      return 'Relay List';
    case 'signEvent':
      return 'Sign Event';
    case 'nip44.encrypt':
      return 'NIP-44 Encrypt';
    case 'nip44.decrypt':
      return 'NIP-44 Decrypt';
    case 'nip04.encrypt':
      return 'NIP-04 Encrypt';
    case 'nip04.decrypt':
      return 'NIP-04 Decrypt';
  }
}

function trustLevelTone(level: NostrTrustLevel): {
  bg: string;
  color: string;
  textColor: string;
} {
  switch (level) {
    case 'trusted':
      return {
        bg: 'var(--success-soft)',
        color: 'var(--success-text)',
        textColor: 'var(--success-text)',
      };
    case 'readonly':
      return {
        bg: 'var(--accent-soft)',
        color: 'var(--accent-strong)',
        textColor: 'var(--accent-strong)',
      };
    case 'blocked':
      return {
        bg: 'var(--danger-soft)',
        color: 'var(--danger-text)',
        textColor: 'var(--danger-text)',
      };
    default:
      return {
        bg: 'var(--surface-soft)',
        color: 'var(--text-secondary)',
        textColor: 'var(--text-subtle)',
      };
  }
}

function outcomeDotMeta(outcome: NostrSigningHistoryOutcome): {
  label: string;
  tone: StatusTone;
} {
  switch (outcome) {
    case 'approved':
      return { label: 'Signed', tone: 'success' };
    case 'auto_allowed':
      return { label: 'Auto-signed', tone: 'accent' };
    case 'blocked':
      return { label: 'Blocked', tone: 'danger' };
    case 'denied':
      return { label: 'Denied', tone: 'warning' };
  }
}

export function NostrAccessAndHistory({
  identities,
  activeIdentity,
}: NostrAccessAndHistoryProps) {
  const { pushToast } = useToast();
  const hasMultipleIdentities = identities.length > 1;

  const [apps, setApps] = useState<AuthorizedAppEntry[]>([]);
  const [history, setHistory] = useState<NostrSigningHistoryEntry[]>([]);
  const [appsScope, setAppsScope] = useState<IdentityScope>('all');
  const [historyScope, setHistoryScope] = useState<IdentityScope>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<HistoryOutcomeFilter>('all');
  const [hostFilter, setHostFilter] = useState<string | null>(null);
  const [expandedAppKey, setExpandedAppKey] = useState<string | null>(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [showAllHistory, setShowAllHistory] = useState(false);
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const identityByPubkey = useMemo(() => {
    const map = new Map<string, NostrIdentitySummary>();
    for (const id of identities) {
      map.set(id.pubkey.toLowerCase(), id);
    }
    return map;
  }, [identities]);

  const refreshApps = useCallback(async () => {
    try {
      const res = await walletClient.getAllNostrPermissions();
      setApps(res.apps);
    } catch {
      // Ignore transient permission load errors.
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const res = await walletClient.getNostrSigningHistory({ limit: 100 });
      setHistory(res.entries);
    } catch {
      // Ignore transient history load errors.
    }
  }, []);

  useEffect(() => {
    void refreshApps();
    void refreshHistory();
    return walletClient.subscribe((event) => {
      if (event.type === 'NOSTR_PERMISSIONS_CHANGED' || event.type === 'STATE_CHANGED') {
        void refreshApps();
      }
      if (event.type === 'NOSTR_HISTORY_CHANGED' || event.type === 'STATE_CHANGED') {
        void refreshHistory();
      }
    });
  }, [refreshApps, refreshHistory]);

  // Reset revoke-all confirmation if scope or app list changes.
  useEffect(() => {
    setConfirmRevokeAll(false);
  }, [appsScope, apps.length]);

  const activePubLower = activeIdentity.pubkey.toLowerCase();

  const visibleApps = useMemo(() => {
    if (!hasMultipleIdentities || appsScope === 'active') {
      return apps.filter((a) => a.pubkey.toLowerCase() === activePubLower);
    }
    return apps;
  }, [apps, appsScope, hasMultipleIdentities, activePubLower]);

  const historyCountByHost = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of history) {
      counts.set(entry.host, (counts.get(entry.host) ?? 0) + 1);
    }
    return counts;
  }, [history]);

  const filteredHistory = useMemo(() => {
    return history.filter((entry) => {
      if ((historyScope === 'active' || !hasMultipleIdentities) && entry.pubkey) {
        if (entry.pubkey.toLowerCase() !== activePubLower) return false;
      }
      if (hostFilter && entry.host !== hostFilter) return false;
      if (outcomeFilter === 'signed') {
        return entry.outcome === 'approved' || entry.outcome === 'auto_allowed';
      }
      if (outcomeFilter === 'denied') {
        return entry.outcome === 'denied' || entry.outcome === 'blocked';
      }
      return true;
    });
  }, [history, historyScope, hasMultipleIdentities, activePubLower, hostFilter, outcomeFilter]);

  const displayedHistory = showAllHistory ? filteredHistory : filteredHistory.slice(0, 8);
  const nowMs = Date.now();

  async function handleTrustChange(app: AuthorizedAppEntry, level: NostrTrustLevel) {
    const key = `trust:${app.pubkey}:${app.host}`;
    setBusyKey(key);
    try {
      await walletClient.setNostrHostTrust(app.pubkey, app.host, level);
      await refreshApps();
      pushToast(`Updated ${app.host} to ${TRUST_LEVEL_SHORT[level]}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update access', 'danger');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRevokeApp(app: AuthorizedAppEntry) {
    const key = `revoke:${app.pubkey}:${app.host}`;
    setBusyKey(key);
    try {
      await walletClient.removeNostrHostPermission(app.pubkey, app.host);
      await refreshApps();
      setExpandedAppKey((prev) => (prev === `${app.pubkey}:${app.host}` ? null : prev));
      pushToast(`Revoked access for ${app.host}`, 'warning');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to revoke access', 'danger');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRevokeAllVisible() {
    if (!confirmRevokeAll) {
      setConfirmRevokeAll(true);
      return;
    }
    setBusyKey('revoke-all');
    try {
      for (const app of visibleApps) {
        await walletClient.removeNostrHostPermission(app.pubkey, app.host);
      }
      await refreshApps();
      setExpandedAppKey(null);
      setConfirmRevokeAll(false);
      pushToast(
        `Revoked ${visibleApps.length} authorized app${visibleApps.length === 1 ? '' : 's'}`,
        'warning',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to revoke apps', 'danger');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSetSiteDefault(app: AuthorizedAppEntry) {
    const key = `default:${app.pubkey}:${app.host}`;
    setBusyKey(key);
    try {
      const res = await walletClient.setNostrSiteIdentity(app.host, app.pubkey);
      setApps(res.apps);
      const idName = identityByPubkey.get(app.pubkey.toLowerCase())?.name ?? 'identity';
      pushToast(`${app.host} now defaults to ${idName}`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update site default', 'danger');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleStartRelax(app: AuthorizedAppEntry) {
    const key = `relax:${app.pubkey}:${app.host}`;
    setBusyKey(key);
    try {
      await walletClient.startNostrRelaxWindow(app.pubkey, app.host, 15);
      await refreshApps();
      pushToast(`Relaxed signing for ${app.host} (15m)`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to start relax window', 'danger');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleClearRelax(app: AuthorizedAppEntry) {
    const key = `relax:${app.pubkey}:${app.host}`;
    setBusyKey(key);
    try {
      await walletClient.clearNostrRelaxWindow(app.pubkey, app.host);
      await refreshApps();
      pushToast(`Stopped relax window for ${app.host}`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to clear relax window', 'danger');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRevokeKind(app: AuthorizedAppEntry, kind: number) {
    const key = `kind:${app.pubkey}:${app.host}:${kind}`;
    setBusyKey(key);
    try {
      await walletClient.revokeNostrStandingKind(app.pubkey, app.host, kind);
      await refreshApps();
      pushToast(`Revoked standing grant for kind ${kind} on ${app.host}`, 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to revoke kind grant', 'danger');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleClearHistory() {
    setBusyKey('clear-history');
    try {
      const clearPayload: { pubkey?: string; host?: string } = {};
      if (historyScope === 'active' || !hasMultipleIdentities) {
        clearPayload.pubkey = activePubLower;
      }
      if (hostFilter) {
        clearPayload.host = hostFilter;
      }
      await walletClient.clearNostrSigningHistory(clearPayload);
      await refreshHistory();
      setExpandedHistoryId(null);
      pushToast(
        hostFilter ? `Cleared history for ${hostFilter}` : 'Cleared Nostr signing history',
        'info',
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to clear history', 'danger');
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Authorized Apps — hairline-divided list directly on canvas */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <h3 className="mill-section-title truncate">Authorized apps</h3>
            <span className="font-mono text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              {visibleApps.length}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasMultipleIdentities && (
              <div
                className="inline-flex rounded-[var(--radius-control)] border p-0.5"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                {(['all', 'active'] as const).map((scope) => {
                  const selected = appsScope === scope;
                  return (
                    <button
                      key={scope}
                      type="button"
                      onClick={() => setAppsScope(scope)}
                      className="rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[10px] font-medium cursor-pointer transition-colors"
                      style={{
                        backgroundColor: selected ? 'var(--surface-card)' : 'transparent',
                        color: selected ? 'var(--accent-strong)' : 'var(--text-subtle)',
                      }}
                    >
                      {scope === 'all' ? 'All' : 'Active'}
                    </button>
                  );
                })}
              </div>
            )}

            {visibleApps.length > 1 && (
              <button
                type="button"
                disabled={busyKey === 'revoke-all'}
                onClick={() => void handleRevokeAllVisible()}
                className="text-[11px] font-medium cursor-pointer hover:underline disabled:opacity-50"
                style={{ color: 'var(--danger-text)' }}
              >
                {confirmRevokeAll ? 'Confirm revoke all?' : 'Revoke all'}
              </button>
            )}
          </div>
        </div>

        {visibleApps.length === 0 ? (
          <div className="mill-list">
            <p className="py-3 text-xs leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
              {hasMultipleIdentities && appsScope === 'active'
                ? `No apps authorized for ${activeIdentity.name} yet.`
                : 'No authorized apps yet. Connected window.nostr sites appear here.'}
            </p>
          </div>
        ) : (
          <div className="mill-list">
            {visibleApps.map((app) => {
              const pairKey = `${app.pubkey}:${app.host}`;
              const expanded = expandedAppKey === pairKey;
              const appIdentity = identityByPubkey.get(app.pubkey.toLowerCase());
              const relaxMinsLeft = app.relaxExpiresAt
                ? Math.max(1, Math.ceil((app.relaxExpiresAt - nowMs) / 60_000))
                : null;
              const tone = trustLevelTone(app.level);
              const hostHistoryCount = historyCountByHost.get(app.host) ?? 0;

              const statusMetaParts: string[] = [];
              if (app.isDefaultForSite) statusMetaParts.push('Default');
              if (relaxMinsLeft !== null) statusMetaParts.push(`Relax ${relaxMinsLeft}m`);
              if (hasMultipleIdentities && appsScope === 'all' && appIdentity) {
                statusMetaParts.push(appIdentity.name);
              }
              if (app.allowedKinds.length > 0) {
                statusMetaParts.push(
                  `${app.allowedKinds.length} ${app.allowedKinds.length === 1 ? 'kind' : 'kinds'}`,
                );
              }

              return (
                <div key={pairKey}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setExpandedAppKey(expanded ? null : pairKey)}
                    className="mill-row-interactive -mx-1.5 flex w-[calc(100%+12px)] items-center justify-between gap-2.5 rounded-[var(--radius-control)] px-1.5 py-2.5 text-left cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] font-mono text-xs font-semibold"
                        style={{
                          backgroundColor: tone.bg,
                          color: tone.color,
                        }}
                      >
                        {hostMonogram(app.host)}
                      </span>
                      <div className="min-w-0">
                        <p
                          className="truncate font-mono text-xs font-semibold"
                          style={{ color: 'var(--text-strong)' }}
                          title={app.host}
                        >
                          {app.host}
                        </p>
                        <p
                          className="truncate text-[11px]"
                          style={{ color: 'var(--text-subtle)' }}
                        >
                          <span className="font-medium" style={{ color: tone.textColor }}>
                            {TRUST_LEVEL_SHORT[app.level]}
                          </span>
                          {statusMetaParts.length > 0 ? (
                            <span> · {statusMetaParts.join(' · ')}</span>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    <ChevronRight
                      className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
                      style={{ color: 'var(--text-subtle)' }}
                    />
                  </button>

                  <div
                    className="mill-collapse"
                    data-open={expanded ? 'true' : 'false'}
                    aria-hidden={!expanded}
                    inert={!expanded}
                  >
                    <div className="mill-collapse-inner">
                      <div className="space-y-2.5 pb-3 pt-1 pl-9 pr-0.5">
                        <div className="flex items-center gap-1.5">
                          <Select
                            size="sm"
                            aria-label={`Trust level for ${app.host}`}
                            disabled={busyKey === `trust:${pairKey}`}
                            value={app.level}
                            onChange={(e) =>
                              void handleTrustChange(app, e.target.value as NostrTrustLevel)
                            }
                            wrapperClassName="flex-1 min-w-0"
                          >
                            {(Object.keys(TRUST_LEVEL_LABELS) as NostrTrustLevel[]).map((lvl) => (
                              <option key={lvl} value={lvl}>
                                {TRUST_LEVEL_LABELS[lvl]}
                              </option>
                            ))}
                          </Select>

                          {relaxMinsLeft !== null ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={busyKey === `relax:${pairKey}`}
                              onClick={() => void handleClearRelax(app)}
                            >
                              <Clock className="h-3 w-3" />
                              <span>{relaxMinsLeft}m · Stop</span>
                            </Button>
                          ) : (
                            app.level !== 'blocked' && (
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={busyKey === `relax:${pairKey}`}
                                onClick={() => void handleStartRelax(app)}
                              >
                                <Clock className="h-3 w-3" />
                                <span>Relax 15m</span>
                              </Button>
                            )
                          )}
                        </div>

                        {/* Standing kind revoke chips */}
                        {app.allowedKinds.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                              Kinds:
                            </span>
                            {app.allowedKinds.map((kind) => {
                              const cls = classifyEventKind(kind);
                              return (
                                <button
                                  key={kind}
                                  type="button"
                                  disabled={busyKey === `kind:${pairKey}:${kind}`}
                                  onClick={() => void handleRevokeKind(app, kind)}
                                  className="mill-pill-btn inline-flex items-center gap-1 rounded-[var(--radius-chip)] border px-1.5 py-0.5 font-mono text-[10px] cursor-pointer disabled:opacity-50"
                                  title={`Revoke standing grant for ${cls.label}`}
                                >
                                  <span>kind {kind}</span>
                                  <X className="h-2.5 w-2.5" />
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Secondary action bar: Set default · History · Revoke */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                          <div className="flex items-center gap-3">
                            {hasMultipleIdentities &&
                              !app.isDefaultForSite &&
                              app.level !== 'blocked' && (
                                <button
                                  type="button"
                                  disabled={busyKey === `default:${pairKey}`}
                                  onClick={() => void handleSetSiteDefault(app)}
                                  className="font-medium cursor-pointer hover:underline disabled:opacity-50"
                                  style={{ color: 'var(--accent-strong)' }}
                                >
                                  Set default
                                </button>
                              )}
                            {hostHistoryCount > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setHostFilter((prev) => (prev === app.host ? null : app.host))
                                }
                                className="inline-flex items-center gap-1 font-medium cursor-pointer hover:underline"
                                style={{
                                  color:
                                    hostFilter === app.host
                                      ? 'var(--accent-strong)'
                                      : 'var(--text-secondary)',
                                }}
                              >
                                <History className="h-3 w-3" />
                                <span>History ({hostHistoryCount})</span>
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={busyKey === `revoke:${pairKey}`}
                            aria-label={`Revoke ${app.host}`}
                            onClick={() => void handleRevokeApp(app)}
                            className="font-medium cursor-pointer hover:underline disabled:opacity-50"
                            style={{ color: 'var(--danger-text)' }}
                          >
                            Revoke
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Signing History — hairline-divided list directly on canvas */}
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-baseline gap-1.5 min-w-0">
            <h3 className="mill-section-title truncate">Recent signing</h3>
            <span className="font-mono text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              {filteredHistory.length}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasMultipleIdentities && (
              <div
                className="inline-flex rounded-[var(--radius-control)] border p-0.5"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                }}
              >
                {(['all', 'active'] as const).map((scope) => {
                  const selected = historyScope === scope;
                  return (
                    <button
                      key={scope}
                      type="button"
                      onClick={() => setHistoryScope(scope)}
                      className="rounded-[var(--radius-chip)] px-1.5 py-0.5 text-[10px] font-medium cursor-pointer transition-colors"
                      style={{
                        backgroundColor: selected ? 'var(--surface-card)' : 'transparent',
                        color: selected ? 'var(--accent-strong)' : 'var(--text-subtle)',
                      }}
                    >
                      {scope === 'all' ? 'All' : 'Active'}
                    </button>
                  );
                })}
              </div>
            )}

            {filteredHistory.length > 0 && (
              <button
                type="button"
                disabled={busyKey === 'clear-history'}
                onClick={() => void handleClearHistory()}
                aria-label="Clear signing history"
                title="Clear signing history"
                className="inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer hover:underline disabled:opacity-50"
                style={{ color: 'var(--text-subtle)' }}
              >
                <Trash2 className="h-3 w-3" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Outcome & host filter pills */}
        {(history.length > 0 || hostFilter) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'signed', 'denied'] as const).map((mode) => {
              const selected = outcomeFilter === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setOutcomeFilter(mode)}
                  className="mill-tactile rounded-[var(--radius-chip)] border px-2 py-0.5 text-[11px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                    borderColor: selected ? 'var(--accent-border)' : 'var(--border-default)',
                    color: selected ? 'var(--accent-strong)' : 'var(--text-secondary)',
                  }}
                >
                  {mode === 'all' ? 'All' : mode === 'signed' ? 'Signed' : 'Denied'}
                </button>
              );
            })}

            {hostFilter && (
              <button
                type="button"
                onClick={() => setHostFilter(null)}
                className="mill-tactile inline-flex items-center gap-1 rounded-[var(--radius-chip)] border px-2 py-0.5 font-mono text-[10px] cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent-strong)',
                }}
                title="Clear site filter"
              >
                <Filter className="h-2.5 w-2.5" />
                <span className="truncate max-w-[140px]">{hostFilter}</span>
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        )}

        {filteredHistory.length === 0 ? (
          <div className="mill-list">
            <p className="py-3 text-xs leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
              {history.length === 0
                ? 'No signing activity recorded yet.'
                : 'No signing history matches the active filter.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="mill-list">
              {displayedHistory.map((entry, index) => {
                const expanded = expandedHistoryId === entry.id;
                const dot = outcomeDotMeta(entry.outcome);
                const entryIdentity = entry.pubkey
                  ? identityByPubkey.get(entry.pubkey.toLowerCase())
                  : undefined;
                const actionSummary = formatMethodLabel(entry.method, entry.eventKind);

                return (
                  <div
                    key={entry.id}
                    className="mill-stagger-item"
                    style={{ '--stagger-index': index } as CSSProperties}
                  >
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setExpandedHistoryId(expanded ? null : entry.id)}
                      className="mill-row-interactive -mx-1.5 flex w-[calc(100%+12px)] items-center justify-between gap-2 rounded-[var(--radius-control)] px-1.5 py-2.5 text-left cursor-pointer"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span className="mt-1.5 shrink-0">
                          <StatusDot tone={dot.tone} label={dot.label} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p
                            className="truncate font-mono text-xs font-medium"
                            style={{ color: 'var(--text-strong)' }}
                          >
                            {entry.host}
                          </p>
                          <p
                            className="truncate text-[11px]"
                            style={{ color: 'var(--text-subtle)' }}
                          >
                            <span>{actionSummary}</span>
                            {hasMultipleIdentities && entryIdentity ? (
                              <span> · {entryIdentity.name}</span>
                            ) : null}
                            {entry.summary ? <span> · {entry.summary}</span> : null}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className="font-mono text-[10px]"
                          style={{ color: 'var(--text-subtle)' }}
                          title={new Date(entry.timestamp).toLocaleString()}
                        >
                          {formatRelativeTime(entry.timestamp, nowMs)}
                        </span>
                        <ChevronRight
                          className={`h-3 w-3 transition-transform duration-200 ${expanded ? 'rotate-90' : ''}`}
                          style={{ color: 'var(--text-subtle)' }}
                        />
                      </div>
                    </button>

                    <div
                      className="mill-collapse"
                      data-open={expanded ? 'true' : 'false'}
                      aria-hidden={!expanded}
                      inert={!expanded}
                    >
                      <div className="mill-collapse-inner">
                        <div
                          className="space-y-1.5 pb-3 pl-5 pr-0.5 text-[11px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span style={{ color: 'var(--text-subtle)' }}>Outcome</span>
                            <span className="font-medium" style={{ color: 'var(--text-strong)' }}>
                              {dot.label}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span style={{ color: 'var(--text-subtle)' }}>Time</span>
                            <span className="font-mono text-[10px]">
                              {new Date(entry.timestamp).toLocaleString()}
                            </span>
                          </div>
                          {entry.reason && (
                            <div className="flex items-start justify-between gap-2">
                              <span className="shrink-0" style={{ color: 'var(--text-subtle)' }}>
                                Decision
                              </span>
                              <span className="text-right break-words">{entry.reason}</span>
                            </div>
                          )}
                          {entry.pubkey && (
                            <div className="flex items-center justify-between gap-2">
                              <span style={{ color: 'var(--text-subtle)' }}>Identity</span>
                              <span className="font-mono text-[10px] truncate">
                                {entryIdentity ? `${entryIdentity.name} · ` : ''}
                                {shortenHex(entryIdentity?.npub ?? entry.pubkey, 10, 6)}
                              </span>
                            </div>
                          )}
                          {entry.peerPubkey && (
                            <div className="flex items-center justify-between gap-2">
                              <span style={{ color: 'var(--text-subtle)' }}>Peer</span>
                              <span className="font-mono text-[10px] select-text cursor-text">
                                {shortenHex(entry.peerPubkey, 10, 8)}
                              </span>
                            </div>
                          )}
                          {entry.eventId && (
                            <div className="flex items-center justify-between gap-2">
                              <span style={{ color: 'var(--text-subtle)' }}>Event ID</span>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <code className="font-mono text-[10px] truncate select-text cursor-text">
                                  {shortenHex(entry.eventId, 10, 8)}
                                </code>
                                <CopyButton
                                  value={entry.eventId}
                                  label="Copy event ID"
                                  compact
                                  onCopied={() => pushToast('Event ID copied', 'success')}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredHistory.length > 8 && (
              <button
                type="button"
                onClick={() => setShowAllHistory((v) => !v)}
                className="mill-btn-secondary w-full rounded-[var(--radius-control)] border py-1.5 text-[11px] font-medium cursor-pointer"
                style={{ color: 'var(--accent-strong)' }}
              >
                {showAllHistory ? 'Show fewer' : `Show all ${filteredHistory.length} events`}
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
