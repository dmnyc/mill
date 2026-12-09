import React, { useEffect, useState } from 'react';
import type { NostrApprovalGrant } from '../engine/protocol';
import { getRuntime } from '../lib/ext';
import type {
  PendingNostrPromptView,
  PromptBgRequest,
  PromptBgResponse,
} from '../provider/prompt-protocol';
import { MillLogo } from '../sidepanel/components/MillLogo';

function sendPromptMessage<T>(req: PromptBgRequest): Promise<T> {
  const runtime = getRuntime();
  if (!runtime) {
    return Promise.reject(new Error('Extension runtime unavailable'));
  }
  return new Promise<T>((resolve, reject) => {
    const maybePromise: unknown = runtime.sendMessage(req, (resp: PromptBgResponse<T>) => {
      if (runtime.lastError) {
        reject(new Error(runtime.lastError.message || 'Background communication error'));
        return;
      }
      if (!resp || !resp.ok) {
        reject(new Error(resp?.error || 'Request failed'));
        return;
      }
      resolve(resp.data as T);
    });
    if (
      maybePromise &&
      typeof (maybePromise as { then?: unknown }).then === 'function'
    ) {
      (maybePromise as Promise<PromptBgResponse<T>>)
        .then((resp) => {
          if (!resp || !resp.ok) {
            reject(new Error(resp?.error || 'Request failed'));
          } else {
            resolve(resp.data as T);
          }
        })
        .catch(reject);
    }
  });
}

function methodTitle(method: PendingNostrPromptView['method']): string {
  switch (method) {
    case 'getPublicKey':
      return 'Read Public Identity (npub)';
    case 'getRelays':
      return 'Read Relay Preferences';
    case 'signEvent':
      return 'Sign Nostr Event';
    case 'nip44.encrypt':
      return 'Encrypt Message (NIP-44)';
    case 'nip44.decrypt':
      return 'Decrypt Message (NIP-44)';
    case 'nip04.encrypt':
      return 'Encrypt Legacy Message (NIP-04)';
    case 'nip04.decrypt':
      return 'Decrypt Legacy Message (NIP-04)';
  }
}

function shortenKey(key: string): string {
  if (key.length <= 20) return key;
  return `${key.slice(0, 12)}…${key.slice(-8)}`;
}

export const PromptApp: React.FC = () => {
  const promptId = new URLSearchParams(window.location.search).get('id') ?? '';
  const [prompt, setPrompt] = useState<PendingNostrPromptView | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [showRawJson, setShowRawJson] = useState(false);

  useEffect(() => {
    if (!promptId) {
      setError('Missing prompt request ID.');
      setLoading(false);
      return;
    }
    void sendPromptMessage<PendingNostrPromptView>({
      channel: 'mill-prompt-bg',
      action: 'PROMPT_GET',
      promptId,
    })
      .then((view) => {
        setPrompt(view);
        document.documentElement.dataset.theme = view.theme || 'dark';
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Prompt expired or not found.');
      })
      .finally(() => setLoading(false));
  }, [promptId]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await sendPromptMessage<PendingNostrPromptView>({
        channel: 'mill-prompt-bg',
        action: 'PROMPT_UNLOCK',
        promptId,
        password,
      });
      setPassword('');
      setPrompt(updated);
      document.documentElement.dataset.theme = updated.theme || 'dark';
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlock vault');
    } finally {
      setBusy(false);
    }
  };

  const handleDecide = async (
    decision: 'approve' | 'deny' | 'block',
    grant?: NostrApprovalGrant,
  ) => {
    setBusy(true);
    setError(null);
    try {
      await sendPromptMessage({
        channel: 'mill-prompt-bg',
        action: 'PROMPT_DECIDE',
        promptId,
        decision,
        grant,
      });
      window.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to complete request');
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center p-6"
        style={{ backgroundColor: 'var(--page-bg)', color: 'var(--text-secondary)' }}
      >
        <p className="text-sm">Loading Nostr request…</p>
      </div>
    );
  }

  if (!prompt) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center"
        style={{ backgroundColor: 'var(--page-bg)', color: 'var(--text-strong)' }}
      >
        <MillLogo className="h-7 w-auto" accentStalk />
        <p className="text-sm" style={{ color: 'var(--danger-text)' }}>
          {error ?? 'Request no longer pending.'}
        </p>
        <button
          type="button"
          onClick={() => window.close()}
          className="px-4 py-2 rounded-xl text-sm font-medium border cursor-pointer"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
            color: 'var(--text-strong)',
          }}
        >
          Close Window
        </button>
      </div>
    );
  }

  const classification = prompt.decision.classification;
  const isHighRisk = Boolean(classification?.highRisk);
  const canGrantKind =
    prompt.decision.outcome === 'prompt' &&
    prompt.decision.allowStandingKindGrant &&
    prompt.method === 'signEvent' &&
    typeof prompt.event?.kind === 'number';
  const canRelax = prompt.decision.outcome === 'prompt' && prompt.decision.allowTimedRelax;
  const canTrust = !isHighRisk;

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--page-bg)', color: 'var(--text-strong)' }}
    >
      <header
        className="px-4 py-3 border-b flex items-center justify-between"
        style={{
          backgroundColor: 'var(--surface-card)',
          borderColor: 'var(--border-default)',
        }}
      >
        <MillLogo className="h-5 w-auto" accentStalk />
        <span
          className="text-[10px] font-mono font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full"
          style={{
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--accent-strong)',
          }}
        >
          Nostr Approval
        </span>
      </header>

      <main className="flex-1 p-4 space-y-3 overflow-y-auto">
        <section
          className="rounded-xl border p-3.5 space-y-2"
          style={{
            backgroundColor: 'var(--surface-card)',
            borderColor: 'var(--border-default)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs" style={{ color: 'var(--text-subtle)' }}>
              Requesting site
            </span>
            <span className="text-xs font-mono font-semibold truncate">{prompt.host}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs" style={{ color: 'var(--text-subtle)' }}>
              Action
            </span>
            <span className="text-xs font-semibold" style={{ color: 'var(--accent-strong)' }}>
              {methodTitle(prompt.method)}
            </span>
          </div>
          {prompt.identity && (
            <div
              className="flex items-center justify-between gap-2 pt-2 border-t"
              style={{ borderColor: 'var(--border-default)' }}
            >
              <span className="text-xs" style={{ color: 'var(--text-subtle)' }}>
                Active identity
              </span>
              <div className="text-right min-w-0">
                <div className="text-xs font-semibold truncate">{prompt.identity.name}</div>
                <div className="text-[11px] font-mono" style={{ color: 'var(--text-secondary)' }}>
                  {shortenKey(prompt.identity.npub)}
                </div>
              </div>
            </div>
          )}
        </section>

        {prompt.vaultState !== 'unlocked' ? (
          <form
            onSubmit={handleUnlock}
            className="rounded-xl border p-4 space-y-3"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-default)',
            }}
          >
            <div className="space-y-1">
              <h2 className="text-sm font-semibold">Unlock Mill to Review</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Your vault is locked. Enter your Mill vault password to inspect and approve or deny
                this request from <span className="font-mono">{prompt.host}</span>.
              </p>
            </div>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Vault password"
              autoFocus
              className="w-full h-10 px-3 rounded-xl text-sm border"
              style={{
                backgroundColor: 'var(--surface-input)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-strong)',
              }}
            />
            {error && (
              <p className="text-xs" style={{ color: 'var(--danger-text)' }}>
                {error}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDecide('deny')}
                className="flex-1 h-9 rounded-xl text-xs font-medium border cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-soft)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-secondary)',
                }}
              >
                Deny
              </button>
              <button
                type="submit"
                disabled={busy || !password}
                className="flex-1 h-9 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                {busy ? 'Unlocking…' : 'Unlock'}
              </button>
            </div>
          </form>
        ) : !prompt.identity ? (
          <section
            className="rounded-xl border p-4 space-y-2 text-center"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-default)',
            }}
          >
            <h2 className="text-sm font-semibold">No Nostr Identity Yet</h2>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Open Mill&apos;s side panel and create or import a Nostr identity in the Nostr tab
              before connecting to Nostr apps.
            </p>
            <button
              type="button"
              onClick={() => void handleDecide('deny')}
              className="mt-2 px-4 h-9 rounded-xl text-xs font-medium border cursor-pointer"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
                color: 'var(--text-strong)',
              }}
            >
              Close
            </button>
          </section>
        ) : (
          <>
            {isHighRisk && classification && (
              <section
                className="rounded-xl border p-3 space-y-1"
                style={{
                  backgroundColor: 'var(--warning-soft)',
                  borderColor: 'var(--warning-text)',
                }}
              >
                <div className="text-xs font-semibold" style={{ color: 'var(--warning-text)' }}>
                  High-Risk Event: {classification.label} (kind {classification.kind})
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-strong)' }}>
                  This event can modify your profile, follow list, relays, or authorize remote
                  control/payments. Mill always requires explicit per-event confirmation and disables
                  standing grants for this kind.
                </p>
              </section>
            )}

            {prompt.method === 'signEvent' && prompt.event && (
              <section
                className="rounded-xl border p-3.5 space-y-2"
                style={{
                  backgroundColor: 'var(--surface-card)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">
                    {classification?.label ?? `Event Kind ${prompt.event.kind}`}
                  </span>
                  <span
                    className="text-[11px] font-mono px-1.5 py-0.5 rounded"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    kind {prompt.event.kind}
                  </span>
                </div>
                {prompt.summary && (
                  <p
                    className="text-xs rounded-lg p-2.5 whitespace-pre-wrap break-words"
                    style={{
                      backgroundColor: 'var(--surface-soft)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {prompt.summary}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setShowRawJson((v) => !v)}
                  className="text-[11px] font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--accent-strong)' }}
                >
                  {showRawJson ? 'Hide raw event JSON' : 'Inspect raw event JSON'}
                </button>
                {showRawJson && (
                  <pre
                    className="text-[10px] font-mono rounded-lg border p-2.5 overflow-x-auto max-h-40"
                    style={{
                      backgroundColor: 'var(--surface-input)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {JSON.stringify(prompt.event, null, 2)}
                  </pre>
                )}
              </section>
            )}

            {(prompt.method === 'nip44.encrypt' ||
              prompt.method === 'nip44.decrypt' ||
              prompt.method === 'nip04.encrypt' ||
              prompt.method === 'nip04.decrypt') && (
              <section
                className="rounded-xl border p-3.5 space-y-2"
                style={{
                  backgroundColor: 'var(--surface-card)',
                  borderColor: 'var(--border-default)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs" style={{ color: 'var(--text-subtle)' }}>
                    Peer pubkey
                  </span>
                  <span className="text-xs font-mono">
                    {prompt.peerPubkey ? shortenKey(prompt.peerPubkey) : 'Unknown'}
                  </span>
                </div>
                {prompt.textPreview && (
                  <p
                    className="text-xs rounded-lg p-2.5 break-words"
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

            <section className="space-y-2 pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDecide('approve')}
                className="w-full h-10 rounded-xl text-sm font-semibold cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--accent-fg)',
                }}
              >
                {busy ? 'Processing…' : 'Approve Once'}
              </button>

              <div className="grid grid-cols-2 gap-2">
                {canGrantKind && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void handleDecide('approve', { standingKind: prompt.event!.kind })
                    }
                    className="h-9 px-2.5 rounded-xl text-xs font-medium border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-card)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-strong)',
                    }}
                  >
                    Allow kind {prompt.event!.kind}
                  </button>
                )}

                {canRelax && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDecide('approve', { relaxMinutes: 15 })}
                    className="h-9 px-2.5 rounded-xl text-xs font-medium border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--surface-card)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-strong)',
                    }}
                  >
                    Relax 15 min
                  </button>
                )}

                {prompt.method === 'getPublicKey' || prompt.method === 'getRelays' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDecide('approve', { trustLevel: 'readonly' })}
                    className="h-9 px-2.5 rounded-xl text-xs font-medium border cursor-pointer col-span-2"
                    style={{
                      backgroundColor: 'var(--surface-card)',
                      borderColor: 'var(--border-default)',
                      color: 'var(--text-strong)',
                    }}
                  >
                    Allow Read-Only on {prompt.host}
                  </button>
                ) : (
                  canTrust && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDecide('approve', { trustLevel: 'trusted' })}
                      className="h-9 px-2.5 rounded-xl text-xs font-medium border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--surface-card)',
                        borderColor: 'var(--border-default)',
                        color: 'var(--text-strong)',
                      }}
                    >
                      Trust site
                    </button>
                  )
                )}
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDecide('deny')}
                  className="flex-1 h-9 rounded-xl text-xs font-medium border cursor-pointer"
                  style={{
                    backgroundColor: 'var(--surface-soft)',
                    borderColor: 'var(--border-default)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  Deny
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDecide('block')}
                  className="flex-1 h-9 rounded-xl text-xs font-medium border cursor-pointer"
                  style={{
                    backgroundColor: 'var(--danger-soft)',
                    borderColor: 'var(--danger-text)',
                    color: 'var(--danger-text)',
                  }}
                >
                  Block {prompt.host}
                </button>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
};
