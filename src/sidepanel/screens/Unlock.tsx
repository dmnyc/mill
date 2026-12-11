import { Dices, LockOpen, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { EngineStatusSnapshot } from '../../engine/protocol';
import { useDicePhraseWaiting } from '../components/NewPhraseSource';
import { useToast } from '../components/Toast';
import {
  Button,
  ErrorText,
  Field,
  Input,
  LoadingPill,
  Modal,
  WelcomeShell,
} from '../components/ui';
import { walletClient } from '../wallet-client';

export interface UnlockScreenProps {
  walletCount: number;
  onUnlocked: (status: EngineStatusSnapshot) => void;
  onReset: (status: EngineStatusSnapshot) => void;
  autoFocus?: boolean;
}

export function UnlockScreen({
  walletCount,
  onUnlocked,
  onReset,
  autoFocus = true,
}: UnlockScreenProps) {
  const { pushToast } = useToast();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [diceWaiting, setDiceWaiting] = useState(false);
  useDicePhraseWaiting(() => setDiceWaiting(true));
  const shakeRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const triggerShake = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
    }
    const el = shakeRef.current;
    if (el) {
      el.classList.remove('mill-shake');
      void el.offsetWidth;
    }
    setShaking(false);
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setShaking(true);
    });
  }, []);

  async function handleUnlock(event: FormEvent) {
    event.preventDefault();
    if (!password) {
      setError('Enter your vault password.');
      triggerShake();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const status = await walletClient.unlockVault(password);
      setPassword('');
      onUnlocked(status);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlock vault');
      triggerShake();
    } finally {
      setBusy(false);
    }
  }

  async function handleResetVault() {
    setBusy(true);
    try {
      const status = await walletClient.resetVault();
      setConfirmResetOpen(false);
      pushToast('Vault wiped', 'warning');
      onReset(status);
    } finally {
      setBusy(false);
    }
  }

  return (
    <WelcomeShell
      subtitle={
        <span className="inline-flex flex-col items-center gap-0.5 font-mono leading-snug">
          <span
            className="whitespace-nowrap text-[12.5px] font-medium tracking-[-0.01em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            Vault locked
          </span>
          <span
            className="whitespace-nowrap text-[11.5px] tracking-[0.02em]"
            style={{ color: 'var(--text-subtle)' }}
          >
            {walletCount} {walletCount === 1 ? 'wallet' : 'wallets'} encrypted locally
          </span>
        </span>
      }
      footerItems={['RAM-only session key', 'Auto-locks on inactivity']}
    >
      {diceWaiting ? (
        <div className="mill-notice mill-attention flex items-start gap-2.5 px-3 py-2.5" role="status">
          <Dices className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <div className="space-y-0.5 text-[11px] leading-snug">
            <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
              Your dice phrase is ready
            </p>
            <p style={{ color: 'var(--text-secondary)' }}>
              Unlock to create the wallet with it.
            </p>
          </div>
        </div>
      ) : null}

      <form className="space-y-4" onSubmit={(e) => void handleUnlock(e)}>
        <Field label="Vault Password" htmlFor="mill-unlock-password">
          <div
            ref={shakeRef}
            className={shaking ? 'mill-shake' : undefined}
            onAnimationEnd={() => setShaking(false)}
          >
            <Input
              id="mill-unlock-password"
              type="password"
              autoComplete="current-password"
              autoFocus={autoFocus}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter password to unlock"
              disabled={busy}
              hasError={Boolean(error)}
            />
          </div>
        </Field>

        {error ? <ErrorText>{error}</ErrorText> : null}

        {busy ? (
          <div className="flex justify-center py-1">
            <LoadingPill label="Unlocking vault…" />
          </div>
        ) : null}

        <Button type="submit" fullWidth size="lg" loading={busy}>
          <LockOpen className="h-4 w-4" />
          <span>Unlock Vault</span>
        </Button>
      </form>

      <div className="pt-1 text-center">
        <button
          type="button"
          onClick={() => setConfirmResetOpen(true)}
          className="text-xs underline-offset-4 hover:underline cursor-pointer"
          style={{ color: 'var(--text-subtle)' }}
        >
          Forgot password? Reset local vault
        </button>
      </div>

      <Modal
        open={confirmResetOpen}
        title="Reset Local Vault?"
        onClose={() => setConfirmResetOpen(false)}
      >
        <p className="text-[13px] leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
          This permanently erases your local encrypted vault from browser storage. Only continue if
          you have your 24-word recovery phrase backed up offline.
        </p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button variant="secondary" size="sm" onClick={() => setConfirmResetOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            size="sm"
            loading={busy}
            onClick={() => void handleResetVault()}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Wipe Vault</span>
          </Button>
        </div>
      </Modal>
    </WelcomeShell>
  );
}
