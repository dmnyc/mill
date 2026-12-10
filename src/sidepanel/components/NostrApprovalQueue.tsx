import {
  AlertTriangle,
  Ban,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  Lock,
  Minus,
  Radio,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NostrApprovalGrant, NostrTrustLevel } from '../../engine/protocol';
import type { PendingNostrPromptView } from '../../provider/prompt-protocol';
import { MillLogo } from './MillLogo';
import { NostrAvatar } from './NostrAvatar';
import { Select } from './ui';

export interface NostrApprovalQueueProps {
  mode: 'panel' | 'popup';
  prompts: PendingNostrPromptView[];
  onUnlock: (password: string) => Promise<void>;
  onSelectIdentity: (promptId: string, pubkey: string) => Promise<void>;
  onDecide: (
    promptId: string,
    decision: 'approve' | 'deny' | 'block',
    grant?: NostrApprovalGrant,
  ) => Promise<void>;
  onDecideBulk: (params: {
    scope: 'all' | 'host';
    host?: string;
    decision: 'deny' | 'block';
    pubkey?: string;
  }) => Promise<void>;
  onMinimize?: () => void;
}

function methodTitle(method: PendingNostrPromptView['method']): string {
  switch (method) {
    case 'getPublicKey':
      return 'Read public key';
    case 'getRelays':
      return 'Read relay list';
    case 'signEvent':
      return 'Sign Nostr event';
    case 'nip44.encrypt':
      return 'Encrypt message (NIP-44)';
    case 'nip44.decrypt':
      return 'Decrypt message (NIP-44)';
    case 'nip04.encrypt':
      return 'Encrypt message (NIP-04)';
    case 'nip04.decrypt':
      return 'Decrypt message (NIP-04)';
  }
}

function shortMethodLabel(prompt: PendingNostrPromptView): string {
  if (prompt.method === 'signEvent' && prompt.event) {
    if (prompt.event.kind === 22242) return 'Relay auth (22242)';
    return `Kind ${prompt.event.kind}`;
  }
  switch (prompt.method) {
    case 'getPublicKey':
      return 'Public key';
    case 'getRelays':
      return 'Relays';
    case 'nip44.encrypt':
      return 'NIP-44 encrypt';
    case 'nip44.decrypt':
      return 'NIP-44 decrypt';
    case 'nip04.encrypt':
      return 'NIP-04 encrypt';
    case 'nip04.decrypt':
      return 'NIP-04 decrypt';
    default:
      return 'Sign event';
  }
}

function shortenKey(key: string): string {
  if (key.length <= 20) return key;
  return `${key.slice(0, 12)}…${key.slice(-8)}`;
}

function trustBadgeSuffix(level: NostrTrustLevel | undefined): string {
  switch (level) {
    case 'trusted':
      return ' · Trusted';
    case 'readonly':
      return ' · Read-Only';
    case 'blocked':
      return ' · Blocked';
    default:
      return '';
  }
}

export const NostrApprovalQueue: React.FC<NostrApprovalQueueProps> = ({
  mode,
  prompts,
  onUnlock,
  onSelectIdentity,
  onDecide,
  onDecideBulk,
  onMinimize,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [queueExpanded, setQueueExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [unlockShaking, setUnlockShaking] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);
  const unlockShakeRef = useRef<HTMLDivElement | null>(null);
  const unlockRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (unlockRafRef.current !== null) {
        window.cancelAnimationFrame(unlockRafRef.current);
      }
    };
  }, []);

  const triggerUnlockShake = useCallback(() => {
    if (unlockRafRef.current !== null) {
      window.cancelAnimationFrame(unlockRafRef.current);
    }
    const el = unlockShakeRef.current;
    if (el) {
      el.classList.remove('mill-shake');
      void el.offsetWidth;
    }
    setUnlockShaking(false);
    unlockRafRef.current = window.requestAnimationFrame(() => {
      unlockRafRef.current = null;
      setUnlockShaking(true);
    });
  }, []);

  const safeIndex = prompts.length === 0 ? 0 : Math.min(activeIndex, prompts.length - 1);
  const prompt = prompts[safeIndex] ?? null;

  useEffect(() => {
    if (activeIndex >= prompts.length && prompts.length > 0) {
      setActiveIndex(prompts.length - 1);
    }
  }, [activeIndex, prompts.length]);

  useEffect(() => {
    setShowRawJson(false);
    setError(null);
  }, [prompt?.promptId]);

  const sameHostCount = useMemo(() => {
    if (!prompt) return 0;
    return prompts.filter((p) => p.host === prompt.host).length;
  }, [prompt, prompts]);

  const distinctHostCount = useMemo(() => {
    return new Set(prompts.map((p) => p.host)).size;
  }, [prompts]);

  const matchingNip42Count = useMemo(() => {
    if (
      !prompt ||
      prompt.method !== 'signEvent' ||
      prompt.event?.kind !== 22242 ||
      prompt.decision.outcome !== 'prompt' ||
      !prompt.decision.allowReadOnlyUpgrade
    ) {
      return 0;
    }
    return prompts.filter(
      (p) =>
        p.host === prompt.host &&
        p.identity?.pubkey === prompt.identity?.pubkey &&
        p.method === 'signEvent' &&
        p.event?.kind === 22242 &&
        p.decision.outcome === 'prompt' &&
        Boolean(p.decision.allowReadOnlyUpgrade),
    ).length;
  }, [prompt, prompts]);

  if (!prompt) {
    return null;
  }

  const classification = prompt.decision.classification;
  const securityAlerts =
    prompt.decision.outcome === 'prompt' ? (prompt.decision.securityAlerts ?? []) : [];
  const hasSecurityAlert = securityAlerts.length > 0;
  const hasDangerAlert = securityAlerts.some((a) => a.severity === 'danger');
  const currentHostTrust = prompt.identity
    ? prompt.hostTrustByPubkey[prompt.identity.pubkey.toLowerCase()]
    : undefined;
  const isSelfCrypto =
    Boolean(prompt.peerPubkey) &&
    Boolean(prompt.identity?.pubkey) &&
    prompt.peerPubkey!.trim().toLowerCase() === prompt.identity!.pubkey.trim().toLowerCase();
  const isRelayAuth = classification?.category === 'relay_auth';
  const isHighRisk = Boolean(classification?.highRisk);
  const isBlockedSelection =
    prompt.decision.outcome === 'deny' && prompt.decision.code === 'blocked';
  const canGrantKind =
    !hasSecurityAlert &&
    prompt.decision.outcome === 'prompt' &&
    prompt.decision.allowStandingKindGrant &&
    prompt.method === 'signEvent' &&
    typeof prompt.event?.kind === 'number';
  const canRelax =
    !hasSecurityAlert && prompt.decision.outcome === 'prompt' && prompt.decision.allowTimedRelax;
  const canReadOnlyUpgrade =
    !hasSecurityAlert &&
    prompt.decision.outcome === 'prompt' &&
    Boolean(prompt.decision.allowReadOnlyUpgrade);
  const canTrust = !isHighRisk && !hasSecurityAlert && prompt.decision.outcome === 'prompt';
  const canSwitchIdentity =
    prompt.vaultState === 'unlocked' &&
    !prompt.identityLocked &&
    prompt.availableIdentities.length > 1;
  const differsFromActive = Boolean(
    prompt.identity &&
      prompt.activeIdentityPubkey &&
      prompt.identity.pubkey.toLowerCase() !== prompt.activeIdentityPubkey.toLowerCase(),
  );

  const identityContextNote = prompt.identityLocked
    ? differsFromActive
      ? 'Event author · differs from active'
      : 'Specified by event'
    : prompt.identitySource === 'site_binding' && differsFromActive
      ? `Remembered for ${prompt.host}`
      : prompt.identitySource === 'user_selected'
        ? 'Selected for request'
        : null;

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!password) {
      setError('Enter your vault password.');
      triggerUnlockShake();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onUnlock(password);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlock vault');
      triggerUnlockShake();
    } finally {
      setBusy(false);
    }
  };

  const handleIdentityChange = async (nextPubkey: string) => {
    if (busy || !nextPubkey || nextPubkey === prompt.identity?.pubkey) return;
    setBusy(true);
    setError(null);
    try {
      await onSelectIdentity(prompt.promptId, nextPubkey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch identity');
    } finally {
      setBusy(false);
    }
  };

  const handleAction = async (
    decision: 'approve' | 'deny' | 'block',
    grant?: NostrApprovalGrant,
  ) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDecide(prompt.promptId, decision, grant);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete request');
    } finally {
      setBusy(false);
    }
  };

  const handleBulkAction = async (scope: 'all' | 'host', decision: 'deny' | 'block') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDecideBulk({
        scope,
        host: scope === 'host' ? prompt.host : undefined,
        decision,
        pubkey: prompt.identity?.pubkey,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pending requests');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      style={{ backgroundColor: 'var(--page-bg)', color: 'var(--text-strong)' }}
    >
      {/* Translucent Header */}
      <header
        className="mill-chrome shrink-0 px-3.5 py-2.5 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--border-default)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          {mode === 'popup' ? (
            <MillLogo className="h-5 w-auto shrink-0" accentStalk />
          ) : (
            <Radio className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-strong)' }} />
          )}
          <span
            className="text-xs font-semibold tracking-tight truncate"
            style={{ color: 'var(--text-strong)' }}
          >
            Signing request
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {prompts.length > 1 && (
            <span
              className="font-mono text-[10px] font-semibold px-2 py-0.5 rounded-full border"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent-border)',
                color: 'var(--accent-strong)',
              }}
            >
              {safeIndex + 1} / {prompts.length}
            </span>
          )}
          {mode === 'panel' && onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              title="Minimize to banner"
              aria-label="Minimize approval dialog"
              className="mill-icon-btn-quiet flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Stacked Queue Bar (shown whenever > 1 request is queued) */}
      {prompts.length > 1 && (
        <section
          className="shrink-0 border-b px-3.5 py-2"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setQueueExpanded((v) => !v)}
              className="flex items-center gap-1.5 text-left text-xs font-medium cursor-pointer min-w-0"
              style={{ color: 'var(--text-strong)' }}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-strong)' }} />
              <span className="truncate">
                {distinctHostCount === 1
                  ? `${prompts.length} queued from ${prompt.host}`
                  : `${prompts.length} queued across ${distinctHostCount} sites`}
              </span>
              <ChevronDown
                className="h-3.5 w-3.5 shrink-0 transition-transform duration-150"
                style={{
                  color: 'var(--text-subtle)',
                  transform: queueExpanded ? 'rotate(180deg)' : 'rotate(0deg)',
                }}
              />
            </button>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                aria-label="Previous queued request"
                className="mill-icon-btn flex h-6 w-6 items-center justify-center rounded-[var(--radius-chip)] border cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={safeIndex >= prompts.length - 1}
                onClick={() => setActiveIndex((i) => Math.min(prompts.length - 1, i + 1))}
                aria-label="Next queued request"
                className="mill-icon-btn flex h-6 w-6 items-center justify-center rounded-[var(--radius-chip)] border cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mill-collapse" data-open={queueExpanded ? 'true' : 'false'}>
            <div className="mill-collapse-inner">
              <div className="max-h-36 overflow-y-auto mill-list mt-2">
                {prompts.map((item, idx) => {
                  const selected = idx === safeIndex;
                  const itemHasSecurityAlert =
                    item.decision.outcome === 'prompt' &&
                    (item.decision.securityAlerts?.length ?? 0) > 0;
                  const itemHighRisk =
                    Boolean(item.decision.classification?.highRisk) &&
                    item.decision.classification?.category !== 'relay_auth';
                  return (
                    <button
                      key={item.promptId}
                      type="button"
                      onClick={() => setActiveIndex(idx)}
                      className="mill-row-interactive w-full px-1.5 py-1.5 text-left cursor-pointer flex items-center justify-between gap-2"
                      style={{
                        backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="font-mono text-[10px] shrink-0"
                            style={{ color: 'var(--text-subtle)' }}
                          >
                            #{idx + 1}
                          </span>
                          <span
                            className="truncate text-[11px] font-semibold"
                            style={{ color: 'var(--text-strong)' }}
                          >
                            {shortMethodLabel(item)}
                          </span>
                          {itemHasSecurityAlert ? (
                            <ShieldAlert
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--danger-text)' }}
                            />
                          ) : itemHighRisk ? (
                            <AlertTriangle
                              className="h-3 w-3 shrink-0"
                              style={{ color: 'var(--warning-text)' }}
                            />
                          ) : null}
                        </div>
                        <p
                          className="truncate text-[10px] font-mono"
                          style={{ color: 'var(--text-subtle)' }}
                        >
                          {item.summary ?? item.host}
                        </p>
                      </div>
                      {item.identity && (
                        <span
                          className="shrink-0 text-[10px] font-medium truncate max-w-[92px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {item.identity.name}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Main Scrollable Content */}
      <main className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
        {/* Requesting Site & Identity Hero */}
        <section className="mill-hero p-3.5 space-y-3">
          <div className="space-y-0.5">
            <p className="font-mono text-xs font-semibold truncate">{prompt.host}</p>
            <p className="text-sm font-semibold tracking-tight" style={{ color: 'var(--accent-strong)' }}>
              {methodTitle(prompt.method)}
            </p>
          </div>

          {prompt.identity && (
            <div
              className="pt-3 border-t space-y-2"
              style={{ borderColor: 'var(--divider)' }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <NostrAvatar pubkey={prompt.identity.pubkey} size="md" className="shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold truncate">{prompt.identity.name}</span>
                    {prompt.identityLocked ? (
                      <Lock
                        className="h-3 w-3 shrink-0"
                        style={{
                          color: differsFromActive ? 'var(--warning-text)' : 'var(--text-subtle)',
                        }}
                      />
                    ) : null}
                  </div>
                  <p className="font-mono text-[10px] truncate" style={{ color: 'var(--text-subtle)' }}>
                    {shortenKey(prompt.identity.npub)}
                    {identityContextNote ? ` · ${identityContextNote}` : ''}
                  </p>
                </div>
              </div>

              {canSwitchIdentity && (
                <Select
                  aria-label="Signing Nostr identity"
                  size="sm"
                  disabled={busy}
                  hasError={isBlockedSelection}
                  value={prompt.identity.pubkey}
                  onChange={(e) => void handleIdentityChange(e.target.value)}
                >
                  {prompt.availableIdentities.map((idItem) => {
                    const trust = prompt.hostTrustByPubkey[idItem.pubkey.toLowerCase()];
                    return (
                      <option key={idItem.id} value={idItem.pubkey}>
                        {idItem.name} ({shortenKey(idItem.npub)})
                        {trustBadgeSuffix(trust)}
                      </option>
                    );
                  })}
                </Select>
              )}
            </div>
          )}
        </section>

        {prompt.vaultState !== 'unlocked' ? (
          <form onSubmit={handleUnlockSubmit} className="mill-panel p-4 space-y-3">
            <div className="space-y-1">
              <h2 className="mill-section-title">Unlock Mill to review</h2>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Enter your password to inspect{' '}
                {prompts.length > 1 ? `${prompts.length} pending requests` : 'this request'} from{' '}
                <span className="font-mono">{prompt.host}</span>.
              </p>
            </div>
            <div
              ref={unlockShakeRef}
              className={unlockShaking ? 'mill-shake' : undefined}
              onAnimationEnd={() => setUnlockShaking(false)}
            >
              <input
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Vault password"
                autoFocus
                data-error={error ? 'true' : undefined}
                className="mill-input w-full h-10 px-3 rounded-[var(--radius-control)] text-sm border"
              />
            </div>
            {error && (
              <p className="text-xs" style={{ color: 'var(--danger-text)' }}>
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void (prompts.length > 1
                    ? handleBulkAction('all', 'deny')
                    : handleAction('deny'))
                }
                className="mill-btn-secondary flex-1 h-9 rounded-[var(--radius-control)] text-xs font-semibold border cursor-pointer disabled:opacity-50"
              >
                {prompts.length > 1 ? `Deny all (${prompts.length})` : 'Deny'}
              </button>
              <button
                type="submit"
                disabled={busy || !password}
                className="mill-btn-primary flex-1 h-9 rounded-[var(--radius-control)] text-xs font-semibold border cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Unlocking…' : 'Unlock'}
              </button>
            </div>
          </form>
        ) : !prompt.identity ? (
          <section className="mill-panel p-4 space-y-2.5 text-center">
            <h2 className="mill-section-title">No Nostr identity yet</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Create or import a Nostr identity in the Nostr tab first.
            </p>
            <button
              type="button"
              onClick={() => void handleAction('deny')}
              className="mill-btn-secondary px-4 h-9 rounded-[var(--radius-control)] text-xs font-semibold border cursor-pointer"
            >
              Close
            </button>
          </section>
        ) : (
          <>
            {/* Blocked Identity Notice */}
            {isBlockedSelection && (
              <section
                className="mill-notice px-3 py-2.5 space-y-0.5"
                style={{ borderLeftColor: 'var(--danger-text)' }}
              >
                <div className="text-xs font-semibold" style={{ color: 'var(--danger-text)' }}>
                  Blocked for {prompt.identity.name}
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Switch to another identity above or deny this request.
                </p>
              </section>
            )}

            {/* Security Guard Alerts (override Trusted, standing grants, and timed relax) */}
            {!isBlockedSelection && hasSecurityAlert && (
              <section className="space-y-2">
                {securityAlerts.map((alert) => {
                  const isDanger = alert.severity === 'danger';
                  return (
                    <div
                      key={`${alert.code}-${alert.title}`}
                      className="mill-notice px-3 py-2.5 space-y-1"
                      style={{
                        borderLeftColor: isDanger ? 'var(--danger-text)' : 'var(--warning-text)',
                        backgroundColor: isDanger ? 'var(--danger-soft)' : 'var(--warning-soft)',
                      }}
                    >
                      <div
                        className="flex items-center gap-1.5 text-xs font-semibold"
                        style={{ color: isDanger ? 'var(--danger-text)' : 'var(--warning-text)' }}
                      >
                        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                        <span>{alert.title}</span>
                      </div>
                      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-strong)' }}>
                        {alert.detail}
                      </p>
                    </div>
                  );
                })}
                {currentHostTrust === 'trusted' && (
                  <p className="text-[11px] px-0.5" style={{ color: 'var(--text-subtle)' }}>
                    Standing Trusted access for {prompt.host} was overridden for this request.
                  </p>
                )}
              </section>
            )}

            {/* Relay Auth (NIP-42) Notice */}
            {!isBlockedSelection && !hasSecurityAlert && isRelayAuth && classification && (
              <section
                className="mill-notice px-3 py-2.5 space-y-1"
                style={{
                  borderLeftColor: canReadOnlyUpgrade ? 'var(--accent)' : 'var(--warning-text)',
                }}
              >
                <div
                  className="flex items-center gap-1.5 text-xs font-semibold"
                  style={{
                    color: canReadOnlyUpgrade ? 'var(--accent-strong)' : 'var(--warning-text)',
                  }}
                >
                  {canReadOnlyUpgrade ? (
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  ) : (
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  )}
                  <span>Relay authentication (NIP-42)</span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {prompt.decision.reason}
                </p>
              </section>
            )}

            {/* High-Risk Event Notice (non-NIP-42) */}
            {!isBlockedSelection && isHighRisk && !isRelayAuth && classification && (
              <section
                className="mill-notice px-3 py-2.5 space-y-1"
                style={{ borderLeftColor: 'var(--warning-text)' }}
              >
                <div
                  className="flex items-center gap-1.5 text-xs font-semibold"
                  style={{ color: 'var(--warning-text)' }}
                >
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                  <span>High-risk · {classification.label}</span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {classification.warning ?? 'Requires explicit per-event confirmation.'}
                </p>
              </section>
            )}

            {/* Hairline-Divided Event Details */}
            {prompt.method === 'signEvent' && prompt.event && (
              <section
                className="border-t border-b py-3 space-y-2.5"
                style={{ borderColor: 'var(--divider)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">
                    {classification?.label ?? `Event kind ${prompt.event.kind}`}
                  </span>
                  <span
                    className="font-mono text-[10px] shrink-0"
                    style={{ color: 'var(--text-subtle)' }}
                  >
                    kind {prompt.event.kind}
                  </span>
                </div>
                {prompt.summary && (
                  <p
                    className="text-xs rounded-[var(--radius-control)] px-2.5 py-2 whitespace-pre-wrap break-words"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {prompt.summary}
                  </p>
                )}
                <div>
                  <button
                    type="button"
                    onClick={() => setShowRawJson((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer hover:underline"
                    style={{ color: 'var(--accent-strong)' }}
                  >
                    <span>{showRawJson ? 'Hide raw JSON' : 'Inspect raw JSON'}</span>
                    <ChevronDown
                      className="h-3 w-3 transition-transform duration-150"
                      style={{ transform: showRawJson ? 'rotate(180deg)' : 'rotate(0deg)' }}
                    />
                  </button>
                  <div className="mill-collapse" data-open={showRawJson ? 'true' : 'false'}>
                    <div className="mill-collapse-inner">
                      <pre
                        className="mt-2 text-[10px] font-mono rounded-[var(--radius-control)] border p-2.5 overflow-x-auto max-h-40 select-text cursor-text"
                        style={{
                          backgroundColor: 'var(--surface-input)',
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        {JSON.stringify(prompt.event, null, 2)}
                      </pre>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* Hairline-Divided NIP-44 / NIP-04 Details */}
            {(prompt.method === 'nip44.encrypt' ||
              prompt.method === 'nip44.decrypt' ||
              prompt.method === 'nip04.encrypt' ||
              prompt.method === 'nip04.decrypt') && (
              <section
                className="border-t border-b py-3 space-y-2"
                style={{ borderColor: 'var(--divider)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs" style={{ color: 'var(--text-subtle)' }}>
                    Peer pubkey
                  </span>
                  <span className="text-xs font-mono">
                    {prompt.peerPubkey
                      ? isSelfCrypto
                        ? `Self (${shortenKey(prompt.peerPubkey)})`
                        : shortenKey(prompt.peerPubkey)
                      : 'Unknown'}
                  </span>
                </div>
                {prompt.textPreview && (
                  <p
                    className="text-xs rounded-[var(--radius-control)] px-2.5 py-2 break-words"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {prompt.textPreview}
                  </p>
                )}
              </section>
            )}

            {error && (
              <p className="text-xs" style={{ color: 'var(--danger-text)' }}>
                {error}
              </p>
            )}

            {/* Balanced Action Buttons (danger alerts elevate Deny/Block as default safe actions) */}
            {(() => {
              if (hasDangerAlert && !isBlockedSelection) {
                return (
                  <section className="space-y-2 pt-0.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction('deny')}
                      className="mill-btn-primary w-full h-10 rounded-[var(--radius-inset)] border text-sm font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {busy ? 'Processing…' : 'Deny Request'}
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction('block')}
                      className="mill-btn-danger w-full h-9 px-3 rounded-[var(--radius-control)] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Ban className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Block {prompt.host}</span>
                    </button>

                    {prompts.length > 1 && (
                      <div className="flex gap-2">
                        {sameHostCount > 1 && sameHostCount < prompts.length && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleBulkAction('host', 'deny')}
                            className="mill-btn-ghost flex-1 h-8 rounded-[var(--radius-control)] text-[11px] font-medium border cursor-pointer disabled:opacity-50 truncate px-2"
                            style={{
                              borderColor: 'var(--border-default)',
                              color: 'var(--text-subtle)',
                            }}
                          >
                            Deny {prompt.host} ({sameHostCount})
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleBulkAction('all', 'deny')}
                          className="mill-btn-ghost flex-1 h-8 rounded-[var(--radius-control)] text-[11px] font-medium border cursor-pointer disabled:opacity-50"
                          style={{
                            borderColor: 'var(--border-default)',
                            color: 'var(--text-subtle)',
                          }}
                        >
                          Deny All ({prompts.length})
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction('approve')}
                      className="mill-btn-ghost w-full h-8 rounded-[var(--radius-control)] border text-xs font-medium cursor-pointer disabled:opacity-50"
                      style={{
                        borderColor: 'var(--border-default)',
                        color: 'var(--danger-text)',
                      }}
                    >
                      Approve Once Anyway
                    </button>
                  </section>
                );
              }

              const compactGrants: Array<{
                key: string;
                label: string;
                grant: NostrApprovalGrant;
              }> = [];
              if (!isBlockedSelection) {
                if (canGrantKind && prompt.event) {
                  compactGrants.push({
                    key: 'kind',
                    label: `Allow kind ${prompt.event.kind}`,
                    grant: { standingKind: prompt.event.kind },
                  });
                }
                if (canRelax) {
                  compactGrants.push({
                    key: 'relax',
                    label: 'Relax 15 min',
                    grant: { relaxMinutes: 15 },
                  });
                }
                if (!canReadOnlyUpgrade && canTrust) {
                  compactGrants.push({
                    key: 'trust',
                    label: 'Trust site',
                    grant: { trustLevel: 'trusted' },
                  });
                }
              }

              const compactGridCols =
                compactGrants.length >= 3
                  ? 'grid-cols-3'
                  : compactGrants.length === 2
                    ? 'grid-cols-2'
                    : 'grid-cols-1';

              return (
                <section className="space-y-2 pt-0.5">
                  <button
                    type="button"
                    disabled={busy || isBlockedSelection}
                    onClick={() => void handleAction('approve')}
                    className="mill-btn-primary w-full h-10 rounded-[var(--radius-inset)] border text-sm font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {busy ? 'Processing…' : 'Approve Once'}
                  </button>

                  {!isBlockedSelection && canReadOnlyUpgrade && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction('approve', { trustLevel: 'readonly' })}
                      className="mill-btn-secondary w-full h-9 px-2.5 rounded-[var(--radius-control)] text-xs font-medium border cursor-pointer disabled:opacity-50"
                      style={{ borderColor: 'var(--accent-border)' }}
                    >
                      {isRelayAuth
                        ? matchingNip42Count > 1
                          ? `Allow Relay Auth & Read-Only (auto-approves ${matchingNip42Count})`
                          : `Allow Relay Auth & Read-Only on ${prompt.host}`
                        : `Allow Read-Only on ${prompt.host}`}
                    </button>
                  )}

                  {compactGrants.length > 0 && (
                    <div className={`grid ${compactGridCols} gap-1.5`}>
                      {compactGrants.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleAction('approve', item.grant)}
                          className="mill-btn-secondary h-9 px-2 rounded-[var(--radius-control)] text-[11px] font-medium border cursor-pointer whitespace-nowrap truncate disabled:opacity-50"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAction('deny')}
                    className="mill-btn-secondary w-full h-9 rounded-[var(--radius-control)] text-xs font-medium border cursor-pointer disabled:opacity-50"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Deny
                  </button>

                  {prompts.length > 1 && (
                    <div className="flex gap-2">
                      {sameHostCount > 1 && sameHostCount < prompts.length && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleBulkAction('host', 'deny')}
                          className="mill-btn-ghost flex-1 h-8 rounded-[var(--radius-control)] text-[11px] font-medium border cursor-pointer disabled:opacity-50 truncate px-2"
                          style={{
                            borderColor: 'var(--border-default)',
                            color: 'var(--text-subtle)',
                          }}
                        >
                          Deny {prompt.host} ({sameHostCount})
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleBulkAction('all', 'deny')}
                        className="mill-btn-ghost flex-1 h-8 rounded-[var(--radius-control)] text-[11px] font-medium border cursor-pointer disabled:opacity-50"
                        style={{
                          borderColor: 'var(--border-default)',
                          color: 'var(--text-subtle)',
                        }}
                      >
                        Deny All ({prompts.length})
                      </button>
                    </div>
                  )}

                  {!isBlockedSelection && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleAction('block')}
                        className="mill-block-link inline-flex items-center justify-center gap-1.5 h-7 px-3 rounded-[var(--radius-control)] text-[11px] font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed max-w-full"
                      >
                        <Ban className="h-3 w-3 shrink-0" />
                        <span className="truncate">Block {prompt.host}</span>
                      </button>
                    </div>
                  )}
                </section>
              );
            })()}
          </>
        )}
      </main>
    </div>
  );
};

