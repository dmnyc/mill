import {
  Ban,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Layers,
  Link2,
  Minus,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatScruple } from '../../lib/amount';
import type {
  PendingScruplePromptView,
  ScrupleProviderMethod,
} from '../../provider/scruple-protocol';
import { HiddenValue } from './HiddenValue';
import { MillLogo, MillMark } from './MillLogo';
import { Button, Input, Select } from './ui';

export interface ScrupleApprovalQueueProps {
  mode: 'panel' | 'popup';
  prompts: PendingScruplePromptView[];
  onUnlock: (password: string) => Promise<void>;
  onSelectWallet: (promptId: string, walletId: string) => Promise<void>;
  onDecide: (
    promptId: string,
    decision: 'approve' | 'deny' | 'block',
    feeRateGrainsPerByte?: number,
  ) => Promise<void>;
  onDecideBulk: (params: {
    scope: 'all' | 'host';
    host?: string;
    decision: 'deny' | 'block';
    walletId?: string;
  }) => Promise<void>;
  onMinimize?: () => void;
}

function methodTitle(method: ScrupleProviderMethod): string {
  switch (method) {
    case 'scruple_connect':
      return 'Connect Scruple wallet';
    case 'scruple_getAddress':
      return 'Read Scruple address';
    case 'scruple_getPublicKey':
      return 'Read SQIsign public key';
    case 'scruple_getNetwork':
      return 'Read Scruple network';
    case 'scruple_getNodeInfo':
      return 'Read node status';
    case 'scruple_signMessage':
      return 'Sign Scruple message';
    case 'scruple_sendTransaction':
      return 'Send Scruple payment';
  }
}

function shortMethodLabel(method: ScrupleProviderMethod): string {
  switch (method) {
    case 'scruple_connect':
      return 'Connect';
    case 'scruple_getAddress':
      return 'Address';
    case 'scruple_getPublicKey':
      return 'Public key';
    case 'scruple_getNetwork':
      return 'Network';
    case 'scruple_getNodeInfo':
      return 'Node info';
    case 'scruple_signMessage':
      return 'Sign message';
    case 'scruple_sendTransaction':
      return 'Send XSL';
  }
}

function approveLabel(method: ScrupleProviderMethod): string {
  switch (method) {
    case 'scruple_connect':
      return 'Connect';
    case 'scruple_signMessage':
      return 'Sign';
    case 'scruple_sendTransaction':
      return 'Send';
    default:
      return 'Allow';
  }
}

function escapeUnsafeChars(value: string): string {
  return value.replace(
    /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

function shortenMiddle(value: string, head = 14, tail = 10): string {
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export const ScrupleApprovalQueue: React.FC<ScrupleApprovalQueueProps> = ({
  mode,
  prompts,
  onUnlock,
  onSelectWallet,
  onDecide,
  onDecideBulk,
  onMinimize,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [queueExpanded, setQueueExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [expandedMessages, setExpandedMessages] = useState<Record<string, boolean>>({});
  const [customFeeRates, setCustomFeeRates] = useState<Record<string, number>>({});
  const [unlockShaking, setUnlockShaking] = useState(false);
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
    setError(null);
  }, [prompt?.promptId]);

  const sameHostCount = useMemo(() => {
    if (!prompt) return 0;
    return prompts.filter((p) => p.host === prompt.host).length;
  }, [prompt, prompts]);

  const distinctHostCount = useMemo(() => {
    return new Set(prompts.map((p) => p.host)).size;
  }, [prompts]);

  if (!prompt) {
    return null;
  }

  const canSwitchWallet =
    prompt.vaultState === 'unlocked' && prompt.availableWallets.length > 1;
  const differsFromActive = Boolean(
    prompt.wallet &&
      prompt.activeWalletId &&
      prompt.wallet.id !== prompt.activeWalletId,
  );
  const walletContextNote =
    prompt.walletSource === 'site_binding' && differsFromActive
      ? `Remembered for ${prompt.host}`
      : prompt.walletSource === 'user_selected'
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

  const handleWalletChange = async (nextWalletId: string) => {
    if (busy || !nextWalletId || nextWalletId === prompt.wallet?.id) return;
    setBusy(true);
    setError(null);
    try {
      await onSelectWallet(prompt.promptId, nextWalletId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to switch wallet');
    } finally {
      setBusy(false);
    }
  };

  const effectiveFeeRate =
    prompt.tx !== undefined
      ? Math.min(
          prompt.tx.feeRateGrainsPerByte,
          customFeeRates[prompt.promptId] ?? prompt.tx.feeRateGrainsPerByte,
        )
      : undefined;
  // Fee, total and funds check track the rate the user has chosen, not the page's rate.
  const liveEstimate = (() => {
    const tx = prompt.tx;
    if (!tx || effectiveFeeRate === undefined) return null;
    if (tx.estimatedBytes === undefined || tx.spendableGrains === undefined) return null;
    const fee = BigInt(tx.estimatedBytes) * BigInt(effectiveFeeRate);
    const total = BigInt(tx.amountGrains) + fee;
    const spendable = BigInt(tx.spendableGrains);
    const fmt = (g: bigint) => formatScruple(g, { unit: 'xsl', minDecimals: 2, maxDecimals: 8 });
    return {
      feeText: fmt(fee),
      totalText: fmt(total),
      sufficient: spendable >= total,
    };
  })();
  const fundsInsufficient = liveEstimate
    ? !liveEstimate.sufficient
    : prompt.tx?.sufficientFunds === false;
  const isMessageExpanded = Boolean(expandedMessages[prompt.promptId]);
  const requiresMessageExpand =
    prompt.method === 'scruple_signMessage' && Boolean(prompt.messageTruncated) && !isMessageExpanded;

  const handleAction = async (decision: 'approve' | 'deny' | 'block') => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDecide(
        prompt.promptId,
        decision,
        decision === 'approve' && prompt.method === 'scruple_sendTransaction'
          ? effectiveFeeRate
          : undefined,
      );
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
        walletId: prompt.wallet?.id,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update pending requests');
    } finally {
      setBusy(false);
    }
  };

  const MethodIcon =
    prompt.method === 'scruple_sendTransaction'
      ? Send
      : prompt.method === 'scruple_signMessage'
        ? KeyRound
        : Link2;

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
            <MillMark className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-strong)' }} />
          )}
          <span
            className="text-xs font-semibold tracking-tight truncate"
            style={{ color: 'var(--text-strong)' }}
          >
            Scruple request
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {prompt.network !== 'mainnet' && (
            <span className="mill-network-badge shrink-0" data-network={prompt.network}>
              {prompt.network}
            </span>
          )}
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
              aria-label="Minimize Scruple approval dialog"
              className="mill-icon-btn-quiet flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border cursor-pointer"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </header>

      {/* Stacked Queue Bar */}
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
                            {shortMethodLabel(item.method)}
                          </span>
                        </div>
                        <p
                          className="truncate text-[10px] font-mono"
                          style={{ color: 'var(--text-subtle)' }}
                        >
                          {item.host}
                        </p>
                      </div>
                      {item.vaultState === 'unlocked' && item.wallet && (
                        <span
                          className="shrink-0 text-[10px] font-medium truncate max-w-[92px]"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {item.wallet.name}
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
        {/* Requesting Site & Wallet Hero */}
        <section className="mill-hero p-3.5 space-y-3">
          <div className="space-y-0.5">
            <p className="font-mono text-xs font-semibold truncate" title={prompt.origin}>
              {prompt.origin || prompt.host}
            </p>
            {prompt.insecureOrigin && (
              <p
                className="inline-flex items-center gap-1 text-[10.5px] font-semibold"
                style={{ color: 'var(--warning-text)' }}
              >
                <ShieldAlert className="h-3 w-3 shrink-0" />
                <span>Insecure HTTP connection</span>
              </p>
            )}
            <div className="flex items-center gap-1.5">
              <MethodIcon className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-strong)' }} />
              <p
                className="text-sm font-semibold tracking-tight"
                style={{ color: 'var(--accent-strong)' }}
              >
                {methodTitle(prompt.method)}
              </p>
            </div>
          </div>

          {/* Wallet details are hidden while locked, matching UnlockScreen privacy */}
          {prompt.vaultState === 'unlocked' && prompt.wallet && (
            <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--divider)' }}>
              <div className="min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold truncate">{prompt.wallet.name}</span>
                  <span className="font-mono text-[10px] shrink-0" style={{ color: 'var(--text-subtle)' }}>
                    {prompt.network}
                  </span>
                </div>
                <p
                  className="font-mono text-[10px] truncate"
                  style={{ color: 'var(--text-subtle)' }}
                  title={prompt.hideBalances ? undefined : prompt.wallet.primaryAddress}
                >
                  <HiddenValue hidden={prompt.hideBalances} grains={4} size="sm" label="Hidden address">
                    <span className="select-text">{shortenMiddle(prompt.wallet.primaryAddress)}</span>
                  </HiddenValue>
                  {walletContextNote ? ` · ${walletContextNote}` : ''}
                </p>
              </div>

              {canSwitchWallet && (
                <Select
                  aria-label="Active Scruple wallet"
                  size="sm"
                  disabled={busy}
                  hasError={prompt.blocked}
                  value={prompt.wallet.id}
                  onChange={(e) => void handleWalletChange(e.target.value)}
                >
                  {prompt.availableWallets.map((w) => {
                    const trust = prompt.hostTrustByWalletId[w.id];
                    const suffix =
                      trust === 'connected'
                        ? ' · Connected'
                        : trust === 'blocked'
                          ? ' · Blocked'
                          : '';
                    return (
                      <option key={w.id} value={w.id}>
                        {w.name} ({shortenMiddle(w.primaryAddress, 8, 6)})
                        {suffix}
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
              <Input
                type="password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Vault password"
                autoFocus
                hasError={Boolean(error)}
              />
            </div>
            {error && (
              <p className="text-xs" style={{ color: 'var(--danger-text)' }}>
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                className="flex-1"
                disabled={busy}
                onClick={() =>
                  void (prompts.length > 1
                    ? handleBulkAction('all', 'deny')
                    : handleAction('deny'))
                }
              >
                {prompts.length > 1 ? `Deny all (${prompts.length})` : 'Deny'}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                className="flex-1"
                loading={busy}
                disabled={!password}
              >
                Unlock
              </Button>
            </div>
          </form>
        ) : (
          <>
            {prompt.blocked && (
              <section className="mill-notice px-3 py-2.5 space-y-0.5">
                <div className="text-xs font-semibold" style={{ color: 'var(--danger-text)' }}>
                  Blocked for {prompt.wallet?.name ?? 'this wallet'}
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Switch to another wallet above or deny this request.
                </p>
              </section>
            )}

            {!prompt.blocked && prompt.method === 'scruple_connect' && (
              <section className="mill-notice px-3 py-2.5 space-y-1">
                <div
                  className="flex items-center gap-1.5 text-xs font-semibold"
                  style={{ color: 'var(--accent-strong)' }}
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                  <span>Read-only address access</span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  Allows <span className="font-mono">{prompt.host}</span> to read your Scruple
                  receiving address, public key, and network. Signing messages and sending XSL
                  always require separate confirmation.
                </p>
              </section>
            )}

            {!prompt.blocked && prompt.method === 'scruple_signMessage' && (
              <section
                className="border-t border-b py-3 space-y-2.5"
                style={{ borderColor: 'var(--divider)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">SQIsign message signature</span>
                  {prompt.messageTruncated && !isMessageExpanded ? (
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMessages((prev) => ({ ...prev, [prompt.promptId]: true }))
                      }
                      className="font-mono text-[10.5px] underline cursor-pointer"
                      style={{ color: 'var(--accent-strong)' }}
                    >
                      Show full message
                    </button>
                  ) : null}
                </div>
                {prompt.messageHasUnsafeChars && (
                  <p
                    className="flex items-center gap-1.5 text-[11px] font-medium"
                    style={{ color: 'var(--warning-text)' }}
                  >
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                    <span>Contains hidden bidirectional or control characters (escaped).</span>
                  </p>
                )}
                <pre
                  className="text-xs font-mono rounded-[var(--radius-control)] px-2.5 py-2 whitespace-pre-wrap break-words max-h-44 overflow-y-auto select-text cursor-text"
                  style={{
                    backgroundColor: 'var(--surface-soft)',
                    color: 'var(--text-strong)',
                  }}
                >
                  {(() => {
                    const rawText = isMessageExpanded
                      ? (prompt.messageFull ?? prompt.messagePreview ?? '')
                      : (prompt.messagePreview ?? '');
                    return prompt.messageHasUnsafeChars ? escapeUnsafeChars(rawText) : rawText;
                  })()}
                </pre>
                {requiresMessageExpand && (
                  <p className="text-[11px]" style={{ color: 'var(--warning-text)' }}>
                    Expand and review the full message before signing.
                  </p>
                )}
              </section>
            )}

            {!prompt.blocked && prompt.method === 'scruple_sendTransaction' && prompt.tx && (
              <>
                <section className="mill-notice px-3 py-2.5 space-y-1">
                  <div
                    className="flex items-center gap-1.5 text-xs font-semibold"
                    style={{ color: 'var(--warning-text)' }}
                  >
                    <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
                    <span>Irreversible on-chain payment</span>
                  </div>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    Verify the recipient address and amount before sending.
                  </p>
                </section>

                <section
                  className="border-t border-b py-3 space-y-3"
                  style={{ borderColor: 'var(--divider)' }}
                >
                  <div className="space-y-0.5">
                    <span
                      className="text-[10.5px] font-semibold uppercase tracking-[0.08em]"
                      style={{ color: 'var(--text-subtle)' }}
                    >
                      Amount
                    </span>
                    <p className="mill-telemetry font-mono text-lg font-bold tracking-tight">
                      {prompt.tx.amountXslFormatted}
                    </p>
                    <p className="font-mono text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                      {prompt.tx.amountGrainsFormatted}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[10.5px] font-semibold uppercase tracking-[0.08em]"
                        style={{ color: 'var(--text-subtle)' }}
                      >
                        Recipient
                      </span>
                      <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                        {prompt.tx.addressKind}
                      </span>
                    </div>
                    <p
                      className="font-mono text-[11px] leading-relaxed break-all rounded-[var(--radius-control)] px-2.5 py-2 select-text cursor-text"
                      style={{
                        backgroundColor: 'var(--surface-soft)',
                        color: 'var(--text-strong)',
                      }}
                    >
                      {prompt.tx.toAddress}
                    </p>
                  </div>

                  {(prompt.tx.label || prompt.tx.message) && (
                    <div
                      className="rounded-[var(--radius-control)] px-2.5 py-2 space-y-0.5 text-xs"
                      style={{ backgroundColor: 'var(--surface-soft)' }}
                    >
                      <p
                        className="text-[10px] font-medium"
                        style={{ color: 'var(--text-subtle)' }}
                      >
                        Note from {prompt.host} (not saved or sent on-chain)
                      </p>
                      {prompt.tx.label ? (
                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {prompt.tx.label}
                        </p>
                      ) : null}
                      {prompt.tx.message ? (
                        <p className="text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                          {prompt.tx.message}
                        </p>
                      ) : null}
                    </div>
                  )}

                  <div
                    className="space-y-1.5 text-[11px]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span>Fee rate</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          aria-label="Fee rate in grains per byte"
                          min={1}
                          max={prompt.tx.feeRateGrainsPerByte}
                          value={effectiveFeeRate ?? prompt.tx.feeRateGrainsPerByte}
                          disabled={busy}
                          onChange={(e) => {
                            const val = Math.max(
                              1,
                              Math.min(
                                prompt.tx!.feeRateGrainsPerByte,
                                Math.round(Number(e.target.value) || 1),
                              ),
                            );
                            setCustomFeeRates((prev) => ({ ...prev, [prompt.promptId]: val }));
                          }}
                          className="w-16 rounded px-1.5 py-0.5 text-right font-mono text-[11px] border"
                          style={{
                            backgroundColor: 'var(--surface-soft)',
                            borderColor: 'var(--divider)',
                            color: 'var(--text-strong)',
                          }}
                        />
                        <span className="font-mono">gr/B</span>
                      </div>
                    </div>

                    {(effectiveFeeRate ?? prompt.tx.feeRateGrainsPerByte) > 10 && (
                      <div
                        className="flex items-center justify-between gap-2 text-[10.5px]"
                        style={{ color: 'var(--warning-text)' }}
                      >
                        <span>High fee rate ({effectiveFeeRate} gr/B)</span>
                        <button
                          type="button"
                          onClick={() =>
                            setCustomFeeRates((prev) => ({ ...prev, [prompt.promptId]: 1 }))
                          }
                          className="underline cursor-pointer font-medium"
                        >
                          Lower to 1 gr/B
                        </button>
                      </div>
                    )}

                    {(liveEstimate?.feeText ?? prompt.tx.estimatedFeeXslFormatted) && (
                      <div className="flex items-center justify-between gap-2">
                        <span>Estimated fee</span>
                        <span className="font-mono" style={{ color: 'var(--text-strong)' }}>
                          {liveEstimate?.feeText ?? prompt.tx.estimatedFeeXslFormatted}
                        </span>
                      </div>
                    )}

                    {(liveEstimate?.totalText ?? prompt.tx.estimatedTotalXslFormatted) && (
                      <div className="flex items-center justify-between gap-2">
                        <span>Total spend</span>
                        <span className="font-mono font-semibold" style={{ color: 'var(--text-strong)' }}>
                          {liveEstimate?.totalText ?? prompt.tx.estimatedTotalXslFormatted}
                        </span>
                      </div>
                    )}

                    {prompt.tx.spendableXslFormatted && (
                      <div className="flex items-center justify-between gap-2">
                        <span>Spendable balance</span>
                        <span className="font-mono" style={{ color: 'var(--text-strong)' }}>
                          <HiddenValue hidden={prompt.hideBalances} grains={4} size="sm" label="Hidden balance">
                            {prompt.tx.spendableXslFormatted}
                          </HiddenValue>
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <span>Broadcast</span>
                      <span className="font-mono" style={{ color: 'var(--text-strong)' }}>
                        {prompt.tx.fastFluff ? 'Fast-fluff' : 'Dandelion++'}
                      </span>
                    </div>

                    {liveEstimate && !liveEstimate.sufficient ? (
                      <p className="text-[11px] font-medium" style={{ color: 'var(--danger-text)' }}>
                        Insufficient spendable balance for amount + estimated fee.
                      </p>
                    ) : !liveEstimate && prompt.tx.estimateError ? (
                      <p className="text-[11px] font-medium" style={{ color: 'var(--danger-text)' }}>
                        {prompt.tx.estimateError}
                      </p>
                    ) : null}
                  </div>
                </section>
              </>
            )}

            {error && (
              <p className="text-xs" style={{ color: 'var(--danger-text)' }}>
                {error}
              </p>
            )}

            <div className="space-y-2 pt-1">
              {!prompt.blocked && (
                <Button
                  variant="primary"
                  size="lg"
                  fullWidth
                  loading={busy}
                  disabled={
                    requiresMessageExpand ||
                    (prompt.method === 'scruple_sendTransaction' && fundsInsufficient)
                  }
                  onClick={() => void handleAction('approve')}
                >
                  {approveLabel(prompt.method)}
                </Button>
              )}

              <Button
                variant="secondary"
                size="md"
                fullWidth
                disabled={busy}
                onClick={() => void handleAction('deny')}
              >
                Deny
              </Button>

              {sameHostCount > 1 && (
                <Button
                  variant="ghost"
                  size="sm"
                  fullWidth
                  disabled={busy}
                  onClick={() => void handleBulkAction('host', 'deny')}
                >
                  Deny all from {prompt.host} ({sameHostCount})
                </Button>
              )}

              {prompts.length > 1 && prompts.length !== sameHostCount && (
                <Button
                  variant="ghost"
                  size="sm"
                  fullWidth
                  disabled={busy}
                  onClick={() => void handleBulkAction('all', 'deny')}
                >
                  Deny all pending ({prompts.length})
                </Button>
              )}

              {!prompt.blocked && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAction('block')}
                  className="mill-block-link w-full pt-1 inline-flex items-center justify-center gap-1 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                  style={{ color: 'var(--danger-text)' }}
                >
                  <Ban className="h-3 w-3" />
                  <span>Block {prompt.host} for this wallet</span>
                </button>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
};
