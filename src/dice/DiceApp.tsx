import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Coins,
  Dice1,
  Dice2,
  Dice3,
  Dice4,
  Dice5,
  Dice6,
  PanelRightOpen,
  Send,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import {
  assessResults,
  requiredCount,
  resultsToRecoveryWords,
  type EntropySource,
  type EntropyWarning,
} from '../lib/dice-entropy';
import {
  DICE_TAB_CHANNEL,
  getTabs,
  getWindows,
  openMillPanel,
  storageLocalGet,
  type DiceTabMessage,
} from '../lib/ext';
import { parkScannedSecret } from '../lib/scanned-secret';
import { MillMark } from '../sidepanel/components/MillLogo';
import { Button } from '../sidepanel/components/ui';
import { EntropyDiagram } from './EntropyDiagram';
import { RollStage } from './RollStage';

/**
 * The dice tab: record physical dice rolls or coin flips, then send the resulting 24
 * words to the side panel, which creates the wallet and runs the normal backup check.
 *
 * The results are the key. They live only in this page's memory: never stored, never
 * sent anywhere but the one-time session handoff, and gone when the tab closes. The
 * words themselves are never shown here; the side panel shows them during backup.
 */

const DIE_FACES: Array<{ value: number; Icon: LucideIcon }> = [
  { value: 1, Icon: Dice1 },
  { value: 2, Icon: Dice2 },
  { value: 3, Icon: Dice3 },
  { value: 4, Icon: Dice4 },
  { value: 5, Icon: Dice5 },
  { value: 6, Icon: Dice6 },
];

const WARNING_TEXT: Record<EntropyWarning, string> = {
  'missing-face': 'One face never came up. A fair die almost always shows every face in 99 rolls.',
  'long-run': 'There is a very long run of the same result. Check that a key was not held down.',
  lopsided: 'Some results came up far more often than others. The die or coin may not be fair.',
};

/** How many of the latest results stay on screen, to catch a mistyped roll. */
const RECENT_SHOWN = 6;

export function DiceApp() {
  const [source, setSource] = useState<EntropySource>('dice');
  const [results, setResults] = useState<number[]>([]);
  const [sent, setSent] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const needed = requiredCount(source);
  const complete = results.length >= needed;
  const unit = source === 'dice' ? 'rolls' : 'flips';
  const last = results.length > 0 ? results[results.length - 1]! : null;
  const warnings = useMemo(() => assessResults(source, results), [source, results]);

  useEffect(() => {
    void storageLocalGet<{ theme?: string }>('mill:meta').then((meta) => {
      const theme = meta?.theme;
      document.documentElement.dataset.theme =
        theme === 'light' || theme === 'pitch' ? theme : 'dark';
    });
  }, []);

  // The window this tab is in, looked up ahead of time: opening the side panel is
  // only allowed during a click, so the click handler can't wait for it.
  const [windowId, setWindowId] = useState<number | null>(null);
  const [panelHint, setPanelHint] = useState(false);
  useEffect(() => {
    const refresh = () => {
      void getTabs()
        ?.getCurrent()
        .then((tab) => setWindowId(tab?.windowId ?? null))
        .catch(() => {});
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, []);

  // When the side panel's "Open Dice Roller" finds this tab already open, come to
  // the front instead of letting it open a second, empty roller.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(DICE_TAB_CHANNEL);
    channel.onmessage = (event: MessageEvent<DiceTabMessage>) => {
      if (event.data?.type !== 'focus-request') return;
      channel.postMessage({ type: 'focused' } satisfies DiceTabMessage);
      void (async () => {
        const tab = await getTabs()?.getCurrent();
        if (tab?.id !== undefined) await getTabs()?.update(tab.id, { active: true });
        if (tab?.windowId !== undefined) await getWindows()?.update(tab.windowId, { focused: true });
      })().catch(() => {});
    };
    return () => channel.close();
  }, []);

  function openMill() {
    if (!openMillPanel(windowId)) setPanelHint(true);
  }

  // Closing with results entered loses them: ask first.
  useEffect(() => {
    if (results.length === 0) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [results.length]);

  const add = useCallback(
    (value: number) => {
      setSent(false);
      setResults((prev) => (prev.length >= requiredCount(source) ? prev : [...prev, value]));
    },
    [source],
  );

  const undo = useCallback(() => {
    setSent(false);
    setResults((prev) => prev.slice(0, -1));
  }, []);

  function switchSource(next: EntropySource) {
    if (next === source) return;
    if (
      results.length > 0 &&
      !window.confirm(
        `Switch to ${next === 'dice' ? 'dice' : 'coins'}? Your ${results.length} ${unit} will be cleared.`,
      )
    ) {
      return;
    }
    setResults([]);
    setSent(false);
    setSource(next);
  }

  function clearAll() {
    if (!window.confirm(`Clear all ${results.length} ${unit}?`)) return;
    setResults([]);
    setSent(false);
  }

  async function send() {
    setSendError(null);
    // Open Mill's panel first, while this click still counts as one (browsers only
    // let a page open the panel during a click). If it was closed, it opens and picks
    // the words up; if it was open, it just comes forward.
    setPanelHint(!openMillPanel(windowId));
    try {
      const words = resultsToRecoveryWords(source, results);
      await parkScannedSecret('dice-phrase', words.join(' '));
      setSent(true);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Could not send the phrase to Mill.');
    }
  }

  // Keyboard entry: 1-6 for dice; H/T (or 1/0) for coins; Backspace undoes.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'backspace') {
        event.preventDefault();
        undo();
      } else if (source === 'dice' && /^[1-6]$/.test(key)) add(Number(key));
      else if (source === 'coin' && (key === 'h' || key === '1')) add(1);
      else if (source === 'coin' && (key === 't' || key === '0')) add(0);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [source, add, undo]);

  const recent = results.slice(-RECENT_SHOWN);

  return (
    <main className="mx-auto w-full max-w-[560px] space-y-5 px-5 py-8">
      <header className="flex items-center gap-3">
        <MillMark className="h-9 w-auto shrink-0" style={{ color: 'var(--accent)' }} />
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight" style={{ color: 'var(--text-strong)' }}>
            Roll a recovery phrase
          </h1>
          <p className="text-xs leading-snug" style={{ color: 'var(--text-subtle)' }}>
            Use a real die or coin. The randomness comes from your hands, not this computer.
          </p>
        </div>
      </header>

      <section className="mill-panel space-y-4 p-5">
        <div
          role="group"
          aria-label="What are you rolling?"
          className="grid grid-cols-2 gap-1 rounded-[var(--radius-inset)] border p-1"
          style={{ backgroundColor: 'var(--surface-soft)', borderColor: 'var(--border-default)' }}
        >
          {(
            [
              { id: 'dice', label: 'Six-sided die', Icon: Dice5 },
              { id: 'coin', label: 'Coin', Icon: Coins },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = source === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => switchSource(id)}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-control)] text-sm font-semibold cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                  color: active ? 'var(--text-strong)' : 'var(--text-secondary)',
                }}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <RollStage source={source} value={last} count={results.length} />

        <p className="text-center text-sm" style={{ color: 'var(--text-secondary)' }}>
          {complete
            ? `All ${needed} ${unit} recorded.`
            : source === 'dice'
              ? 'Roll your die, then tap the face that landed up.'
              : 'Flip your coin, then tap the side that landed up.'}
        </p>

        {source === 'dice' ? (
          <div className="grid grid-cols-6 gap-2">
            {DIE_FACES.map(({ value, Icon }) => (
              <button
                key={value}
                type="button"
                disabled={complete}
                onClick={() => add(value)}
                aria-label={`Rolled ${value}`}
                className="mill-dice-key flex aspect-square items-center justify-center rounded-[var(--radius-control)] border cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-card)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-strong)',
                }}
              >
                <Icon className="h-8 w-8" strokeWidth={1.6} />
              </button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: 1, label: 'Heads' },
                { value: 0, label: 'Tails' },
              ] as const
            ).map(({ value, label }) => (
              <button
                key={value}
                type="button"
                disabled={complete}
                onClick={() => add(value)}
                className="mill-dice-key h-14 rounded-[var(--radius-control)] border text-base font-semibold cursor-pointer transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--surface-card)',
                  borderColor: 'var(--border-default)',
                  color: 'var(--text-strong)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs tracking-wider" style={{ color: 'var(--text-subtle)' }}>
            {recent.length > 0
              ? `${results.length > RECENT_SHOWN ? '… ' : ''}${recent
                  .map((r) => (source === 'dice' ? String(r) : r === 1 ? 'H' : 'T'))
                  .join(' ')}`
              : source === 'dice'
                ? 'Keys 1–6 and Backspace work too'
                : 'Keys H, T and Backspace work too'}
          </span>
          <div className="flex shrink-0 gap-1.5">
            <Button variant="ghost" size="sm" disabled={results.length === 0} onClick={undo}>
              <Undo2 className="h-3.5 w-3.5" />
              <span>Undo</span>
            </Button>
            <Button variant="ghost" size="sm" disabled={results.length === 0} onClick={clearAll}>
              Clear
            </Button>
          </div>
        </div>
      </section>

      <EntropyDiagram count={results.length} needed={needed} unit={unit} />

      {complete ? (
        <section className="mill-panel space-y-3 p-5" aria-live="polite">
          {warnings.length > 0 ? (
            <div className="space-y-1.5">
              {warnings.map((w) => (
                <p key={w} className="text-xs leading-snug" style={{ color: 'var(--warning-text)' }}>
                  {WARNING_TEXT[w]}
                </p>
              ))}
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                You can clear and start over, or continue if you are sure the results are right.
              </p>
            </div>
          ) : (
            <p className="text-xs leading-snug" style={{ color: 'var(--text-secondary)' }}>
              {source === 'dice'
                ? 'The same rolls always give the same 24 words. A SeedSigner turns dice into words the same way, so you can check them on one.'
                : 'The same flips always give the same 24 words.'}
            </p>
          )}

          {sent ? (
            <div className="flex items-start gap-2.5 rounded-[var(--radius-inset)] border p-3" style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-soft)' }}>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--success-text)' }} />
              <div className="space-y-1 text-xs leading-snug">
                <p className="font-semibold" style={{ color: 'var(--text-strong)' }}>
                  Sent to Mill.
                </p>
                <p style={{ color: 'var(--text-secondary)' }}>
                  Finish in Mill&apos;s panel: create the wallet and write down your 24 words.
                  If the vault is locked, unlock it first. The words wait for 10 minutes. Once
                  the wallet is created you can close this tab; closing it clears your {unit}.
                </p>
                <Button size="sm" variant="secondary" onClick={openMill} className="mt-1">
                  <PanelRightOpen className="h-3.5 w-3.5" />
                  <span>Open Mill</span>
                </Button>
                {panelHint ? (
                  <p style={{ color: 'var(--text-subtle)' }}>
                    Click the Mill icon in your browser&apos;s toolbar to open it.
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          {sendError ? (
            <p className="text-xs" style={{ color: 'var(--danger-text)' }}>
              {sendError}
            </p>
          ) : null}

          <Button fullWidth size="lg" variant={sent ? 'secondary' : 'primary'} onClick={() => void send()}>
            <Send className="h-4 w-4" />
            <span>{sent ? 'Send again' : 'Send to Mill'}</span>
          </Button>
        </section>
      ) : null}
    </main>
  );
}
