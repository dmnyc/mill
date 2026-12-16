import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MILL_PROMPT_PORT, type NostrApprovalGrant } from '../engine/protocol';
import { getRuntime } from '../lib/ext';
import type {
  PendingNostrPromptView,
  PortPromptActionEnvelope,
  PortPromptActionResponseEnvelope,
  PortPromptsEnvelope,
  PromptBgRequest,
} from '../provider/prompt-protocol';
import type {
  PendingScruplePromptView,
  PortScruplePromptActionEnvelope,
  PortScruplePromptActionResponseEnvelope,
  PortScruplePromptsEnvelope,
  ScruplePromptBgRequest,
} from '../provider/scruple-protocol';
import { MillLogo } from '../sidepanel/components/MillLogo';
import { NostrApprovalQueue } from '../sidepanel/components/NostrApprovalQueue';
import { ScrupleApprovalQueue } from '../sidepanel/components/ScrupleApprovalQueue';
import { Button, Spinner } from '../sidepanel/components/ui';

interface PendingAction {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const ACTION_TIMEOUT_MS = 60_000;
const SEND_APPROVE_TIMEOUT_MS = 180_000;

export const PromptApp: React.FC = () => {
  const isScrupleMode = new URLSearchParams(window.location.search).get('mode') === 'scruple';

  const [prompts, setPrompts] = useState<PendingNostrPromptView[]>([]);
  const [scruplePrompts, setScruplePrompts] = useState<PendingScruplePromptView[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const portRef = useRef<chrome.runtime.Port | null>(null);
  const pendingActionsRef = useRef<Map<string, PendingAction>>(new Map());
  const nextIdRef = useRef(0);
  const hadPromptsRef = useRef(false);

  const rejectAllPending = useCallback((reason: string) => {
    for (const entry of pendingActionsRef.current.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pendingActionsRef.current.clear();
  }, []);

  const connectPort = useCallback(() => {
    const runtime = getRuntime();
    if (!runtime) {
      setConnectionError('Extension runtime unavailable.');
      setLoaded(true);
      return null;
    }

    const port = runtime.connect({ name: MILL_PROMPT_PORT });
    portRef.current = port;

    port.onMessage.addListener((raw: unknown) => {
      if (!raw || typeof raw !== 'object') return;
      const msg = raw as
        | PortPromptsEnvelope
        | PortPromptActionResponseEnvelope
        | PortScruplePromptsEnvelope
        | PortScruplePromptActionResponseEnvelope;

      if (msg.kind === 'prompts') {
        if (isScrupleMode) return;
        const next = Array.isArray(msg.prompts) ? msg.prompts : [];
        if (next.length > 0) {
          hadPromptsRef.current = true;
          document.documentElement.dataset.theme = next[0]!.theme || 'dark';
        }
        setPrompts(next);
        setLoaded(true);
        setConnectionError(null);
        if (next.length === 0 && hadPromptsRef.current) {
          window.close();
        }
        return;
      }

      if (msg.kind === 'scruple-prompts') {
        if (!isScrupleMode) return;
        const next = Array.isArray(msg.prompts) ? msg.prompts : [];
        if (next.length > 0) {
          hadPromptsRef.current = true;
          document.documentElement.dataset.theme = next[0]!.theme || 'dark';
        }
        setScruplePrompts(next);
        setLoaded(true);
        setConnectionError(null);
        if (next.length === 0 && hadPromptsRef.current) {
          window.close();
        }
        return;
      }

      if (
        msg.kind === 'prompt-action-response' ||
        msg.kind === 'scruple-prompt-action-response'
      ) {
        const entry = pendingActionsRef.current.get(msg.id);
        if (!entry) return;
        pendingActionsRef.current.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.ok) {
          entry.resolve(msg.data);
        } else {
          entry.reject(new Error(msg.error || 'Request failed'));
        }
      }
    });

    port.onDisconnect.addListener(() => {
      if (portRef.current === port) {
        portRef.current = null;
      }
      rejectAllPending('Disconnected from Mill background worker');
    });

    return port;
  }, [isScrupleMode, rejectAllPending]);

  useEffect(() => {
    const port = connectPort();
    return () => {
      rejectAllPending('Approval window closed');
      if (port) {
        try {
          port.disconnect();
        } catch {
          // Ignore disconnect errors on unload.
        }
      }
      portRef.current = null;
    };
  }, [connectPort, rejectAllPending]);

  const sendEnvelope = useCallback(
    <T,>(envelope: Omit<PortPromptActionEnvelope | PortScruplePromptActionEnvelope, 'id'>): Promise<T> => {
      let port = portRef.current;
      if (!port) {
        port = connectPort();
      }
      if (!port) {
        return Promise.reject(new Error('Extension runtime unavailable'));
      }

      const id = `pa-${Date.now()}-${++nextIdRef.current}`;
      const fullEnvelope = { ...envelope, id };
      // Approving a send waits on broadcast, which can outlast the default action timeout.
      const request = (envelope as Partial<PortScruplePromptActionEnvelope>).request;
      const isScrupleApprove =
        request?.action === 'SCRUPLE_PROMPT_DECIDE' && request.decision === 'approve';
      const timeoutMs = isScrupleApprove ? SEND_APPROVE_TIMEOUT_MS : ACTION_TIMEOUT_MS;

      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingActionsRef.current.delete(id);
          reject(new Error('Approval action timed out'));
        }, timeoutMs);

        pendingActionsRef.current.set(id, {
          resolve: resolve as (value: unknown) => void,
          reject,
          timer,
        });

        try {
          port!.postMessage(fullEnvelope);
        } catch (err) {
          pendingActionsRef.current.delete(id);
          clearTimeout(timer);
          reject(err instanceof Error ? err : new Error('Failed to send approval action'));
        }
      });
    },
    [connectPort],
  );

  const sendAction = useCallback(
    <T,>(request: PromptBgRequest): Promise<T> =>
      sendEnvelope<T>({ kind: 'prompt-action', request }),
    [sendEnvelope],
  );

  const sendScrupleAction = useCallback(
    <T,>(request: ScruplePromptBgRequest): Promise<T> =>
      sendEnvelope<T>({ kind: 'scruple-prompt-action', request }),
    [sendEnvelope],
  );

  const applyQueueUpdate = useCallback((next: PendingNostrPromptView[]) => {
    if (next.length > 0) {
      hadPromptsRef.current = true;
      document.documentElement.dataset.theme = next[0]!.theme || 'dark';
    }
    setPrompts(next);
    if (next.length === 0) {
      window.close();
    }
  }, []);

  const applyScrupleQueueUpdate = useCallback((next: PendingScruplePromptView[]) => {
    if (next.length > 0) {
      hadPromptsRef.current = true;
      document.documentElement.dataset.theme = next[0]!.theme || 'dark';
    }
    setScruplePrompts(next);
    if (next.length === 0) {
      window.close();
    }
  }, []);

  const handleUnlock = useCallback(
    async (password: string) => {
      const remaining = await sendAction<PendingNostrPromptView[]>({
        channel: 'mill-prompt-bg',
        action: 'PROMPT_UNLOCK',
        password,
      });
      applyQueueUpdate(remaining);
    },
    [sendAction, applyQueueUpdate],
  );

  const handleSelectIdentity = useCallback(
    async (promptId: string, pubkey: string) => {
      const updated = await sendAction<PendingNostrPromptView[]>({
        channel: 'mill-prompt-bg',
        action: 'PROMPT_SET_IDENTITY',
        promptId,
        pubkey,
      });
      applyQueueUpdate(updated);
    },
    [sendAction, applyQueueUpdate],
  );

  const handleDecide = useCallback(
    async (
      promptId: string,
      decision: 'approve' | 'deny' | 'block',
      grant?: NostrApprovalGrant,
    ) => {
      const remaining = await sendAction<PendingNostrPromptView[]>({
        channel: 'mill-prompt-bg',
        action: 'PROMPT_DECIDE',
        promptId,
        decision,
        grant,
      });
      applyQueueUpdate(remaining);
    },
    [sendAction, applyQueueUpdate],
  );

  const handleDecideBulk = useCallback(
    async (params: {
      scope: 'all' | 'host';
      host?: string;
      decision: 'deny' | 'block';
      pubkey?: string;
    }) => {
      const remaining = await sendAction<PendingNostrPromptView[]>({
        channel: 'mill-prompt-bg',
        action: 'PROMPT_DECIDE_BULK',
        ...params,
      });
      applyQueueUpdate(remaining);
    },
    [sendAction, applyQueueUpdate],
  );

  const handleScrupleUnlock = useCallback(
    async (password: string) => {
      const remaining = await sendScrupleAction<PendingScruplePromptView[]>({
        channel: 'mill-scruple-prompt-bg',
        action: 'SCRUPLE_PROMPT_UNLOCK',
        password,
      });
      applyScrupleQueueUpdate(remaining);
    },
    [sendScrupleAction, applyScrupleQueueUpdate],
  );

  const handleScrupleSelectWallet = useCallback(
    async (promptId: string, walletId: string) => {
      const updated = await sendScrupleAction<PendingScruplePromptView[]>({
        channel: 'mill-scruple-prompt-bg',
        action: 'SCRUPLE_PROMPT_SET_WALLET',
        promptId,
        walletId,
      });
      applyScrupleQueueUpdate(updated);
    },
    [sendScrupleAction, applyScrupleQueueUpdate],
  );

  const handleScrupleDecide = useCallback(
    async (
      promptId: string,
      decision: 'approve' | 'deny' | 'block',
      feeRateGrainsPerByte?: number,
    ) => {
      const remaining = await sendScrupleAction<PendingScruplePromptView[]>({
        channel: 'mill-scruple-prompt-bg',
        action: 'SCRUPLE_PROMPT_DECIDE',
        promptId,
        decision,
        feeRateGrainsPerByte,
      });
      applyScrupleQueueUpdate(remaining);
    },
    [sendScrupleAction, applyScrupleQueueUpdate],
  );

  const handleScrupleDecideBulk = useCallback(
    async (params: {
      scope: 'all' | 'host';
      host?: string;
      decision: 'deny' | 'block';
      walletId?: string;
    }) => {
      const remaining = await sendScrupleAction<PendingScruplePromptView[]>({
        channel: 'mill-scruple-prompt-bg',
        action: 'SCRUPLE_PROMPT_DECIDE_BULK',
        ...params,
      });
      applyScrupleQueueUpdate(remaining);
    },
    [sendScrupleAction, applyScrupleQueueUpdate],
  );

  if (!loaded) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center"
        style={{ backgroundColor: 'var(--page-bg)', color: 'var(--text-secondary)' }}
      >
        <MillLogo className="h-7 w-auto" accentStalk />
        <div className="inline-flex items-center gap-2 text-xs" style={{ color: 'var(--text-subtle)' }}>
          <Spinner size="sm" />
          <span>{isScrupleMode ? 'Loading Scruple request…' : 'Loading signing request…'}</span>
        </div>
      </div>
    );
  }

  if (isScrupleMode) {
    if (scruplePrompts.length === 0) {
      return (
        <div
          className="min-h-screen flex flex-col items-center justify-center gap-3.5 p-6 text-center"
          style={{ backgroundColor: 'var(--page-bg)', color: 'var(--text-strong)' }}
        >
          <MillLogo className="h-7 w-auto" accentStalk />
          <p
            className="text-xs leading-relaxed max-w-[240px]"
            style={{ color: connectionError ? 'var(--danger-text)' : 'var(--text-secondary)' }}
          >
            {connectionError ?? 'No pending Scruple approval requests.'}
          </p>
          <Button variant="secondary" size="sm" onClick={() => window.close()}>
            Close window
          </Button>
        </div>
      );
    }

    return (
      <div className="min-h-screen flex flex-col">
        <ScrupleApprovalQueue
          mode="popup"
          prompts={scruplePrompts}
          onUnlock={handleScrupleUnlock}
          onSelectWallet={handleScrupleSelectWallet}
          onDecide={handleScrupleDecide}
          onDecideBulk={handleScrupleDecideBulk}
        />
      </div>
    );
  }

  if (prompts.length === 0) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center gap-3.5 p-6 text-center"
        style={{ backgroundColor: 'var(--page-bg)', color: 'var(--text-strong)' }}
      >
        <MillLogo className="h-7 w-auto" accentStalk />
        <p
          className="text-xs leading-relaxed max-w-[240px]"
          style={{ color: connectionError ? 'var(--danger-text)' : 'var(--text-secondary)' }}
        >
          {connectionError ?? 'No pending Nostr approval requests.'}
        </p>
        <Button variant="secondary" size="sm" onClick={() => window.close()}>
          Close window
        </Button>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      <NostrApprovalQueue
        mode="popup"
        prompts={prompts}
        onUnlock={handleUnlock}
        onSelectIdentity={handleSelectIdentity}
        onDecide={handleDecide}
        onDecideBulk={handleDecideBulk}
      />
    </div>
  );
};
