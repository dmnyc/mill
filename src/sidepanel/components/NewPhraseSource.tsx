import { useEffect, useRef } from 'react';
import { CheckCircle2, Dices, X } from 'lucide-react';
import { onSessionStorageChange, openDiceTab } from '../../lib/ext';
import {
  STORAGE_KEY_SCANNED_SECRET,
  claimScannedSecret,
  hasScannedSecret,
} from '../../lib/scanned-secret';
import { Button } from './ui';

export type PhraseSource = 'device' | 'dice';

/**
 * Calls `onWaiting` when the dice tab has sent a phrase that hasn't been picked up:
 * on mount (the panel was reopened after sending), when the panel regains focus, and
 * when the handoff changes. Screens use it to jump straight to Create with dice
 * selected, where NewPhraseSource claims the words. It only peeks; it never claims.
 */
export function useDicePhraseWaiting(onWaiting: () => void, enabled = true) {
  const notify = useRef(onWaiting);
  notify.current = onWaiting;

  useEffect(() => {
    if (!enabled) return;
    let canceled = false;
    const check = async () => {
      try {
        if ((await hasScannedSecret('dice-phrase')) && !canceled) notify.current();
      } catch {
        // Ignore transient storage errors; the next focus or change retries.
      }
    };
    void check();
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    const unsubscribe = onSessionStorageChange(STORAGE_KEY_SCANNED_SECRET, () => void check());
    return () => {
      canceled = true;
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [enabled]);
}

/**
 * Where a new wallet's randomness comes from: the browser's generator (the default), or
 * the user's own dice or coins. Rolling happens in its own tab (it takes a few minutes and
 * needs room); the finished words come back through the one-time session handoff and are
 * picked up when the side panel regains focus. Shown on the create paths only.
 */
export function NewPhraseSource({
  value,
  onChange,
  diceWords,
  onDiceWords,
  disabled = false,
}: {
  value: PhraseSource;
  onChange: (value: PhraseSource) => void;
  diceWords: string[] | null;
  onDiceWords: (words: string[] | null) => void;
  disabled?: boolean;
}) {
  const receive = useRef(onDiceWords);
  receive.current = onDiceWords;

  useEffect(() => {
    if (value !== 'dice') return;
    const claim = async () => {
      try {
        const phrase = await claimScannedSecret('dice-phrase');
        if (phrase) receive.current(phrase.split(' '));
      } catch {
        // Ignore transient storage errors; the next focus retries.
      }
    };
    void claim();
    const onFocus = () => void claim();
    window.addEventListener('focus', onFocus);
    const unsubscribe = onSessionStorageChange(STORAGE_KEY_SCANNED_SECRET, () => void claim());
    return () => {
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [value]);

  return (
    <div className="space-y-2.5">
      <p
        className="text-[11px] font-medium uppercase tracking-wide"
        style={{ color: 'var(--text-secondary)' }}
      >
        Randomness
      </p>
      <div
        role="group"
        aria-label="Where the recovery phrase's randomness comes from"
        className="grid grid-cols-2 gap-1 rounded-[var(--radius-inset)] border p-1"
        style={{ backgroundColor: 'var(--surface-soft)', borderColor: 'var(--border-default)' }}
      >
        {(
          [
            { id: 'device', label: 'Generate for me' },
            { id: 'dice', label: 'Dice or coins' },
          ] as const
        ).map(({ id, label }) => {
          const active = value === id;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              disabled={disabled}
              onClick={() => {
                if (id === 'device') onDiceWords(null);
                onChange(id);
              }}
              className="h-8 rounded-[var(--radius-control)] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors"
              style={{
                backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                color: active ? 'var(--text-strong)' : 'var(--text-secondary)',
              }}
            >
              {label}
            </button>
          );
        })}
      </div>

      {value === 'device' ? (
        <p className="text-[11px] leading-snug text-pretty" style={{ color: 'var(--text-subtle)' }}>
          256 bits from your browser&apos;s cryptographic random number generator.
        </p>
      ) : diceWords ? (
        <div
          className="flex items-start gap-2.5 rounded-[var(--radius-inset)] border p-3"
          style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--success-text)' }} />
          <div className="min-w-0 flex-1 space-y-0.5 text-[11px] leading-snug">
            <p className="font-semibold" style={{ color: 'var(--text-strong)' }}>
              24 words ready from your rolls
            </p>
            <p style={{ color: 'var(--text-secondary)' }}>
              You&apos;ll write them down and verify them right after the wallet is created.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onDiceWords(null)}
            disabled={disabled}
            aria-label="Discard rolled phrase"
            title="Discard"
            className="shrink-0 cursor-pointer"
            style={{ color: 'var(--text-subtle)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-[11px] leading-snug text-pretty" style={{ color: 'var(--text-subtle)' }}>
            Roll a real die 99 times (or flip a coin 256 times) in a new tab. Mill turns the
            results into your 24 words, and they come back here when you&apos;re done.
          </p>
          <Button variant="secondary" size="sm" fullWidth disabled={disabled} onClick={() => void openDiceTab()}>
            <Dices className="h-3.5 w-3.5" />
            <span>Open Dice Roller</span>
          </Button>
        </div>
      )}
    </div>
  );
}
