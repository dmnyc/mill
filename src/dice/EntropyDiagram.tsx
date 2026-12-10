import { ArrowRight, Coins, Dices, Hash, KeyRound, type LucideIcon } from 'lucide-react';

/**
 * How the rolls become a recovery phrase, filling in as the user goes:
 * your results → SHA-256 → 24 words. Never shows the results or the words themselves.
 */
export function EntropyDiagram({
  count,
  needed,
  unit,
}: {
  count: number;
  needed: number;
  unit: string;
}) {
  const complete = count >= needed;
  const bits = Math.min(256, Math.floor((count / needed) * 256));
  return (
    <ol className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-stretch gap-2" aria-label="How your rolls become a recovery phrase">
      <Step
        Icon={unit === 'flips' ? Coins : Dices}
        title={`${Math.min(count, needed)} / ${needed} ${unit}`}
        detail={`≈ ${bits} of 256 bits`}
        state={complete ? 'done' : count > 0 ? 'active' : 'idle'}
        progress={Math.min(1, count / needed)}
      />
      <Arrow lit={complete} />
      <Step
        Icon={Hash}
        title="SHA-256"
        detail="All 32 bytes kept"
        state={complete ? 'done' : 'idle'}
      />
      <Arrow lit={complete} />
      <Step
        Icon={KeyRound}
        title="24 words"
        detail={complete ? 'Ready' : 'BIP-39'}
        state={complete ? 'done' : 'idle'}
      />
    </ol>
  );
}

function Arrow({ lit }: { lit: boolean }) {
  return (
    <li aria-hidden="true" className="flex items-center">
      <ArrowRight
        className="h-4 w-4 transition-colors duration-300"
        style={{ color: lit ? 'var(--accent)' : 'var(--text-subtle)' }}
      />
    </li>
  );
}

function Step({
  Icon,
  title,
  detail,
  state,
  progress,
}: {
  Icon: LucideIcon;
  title: string;
  detail: string;
  state: 'idle' | 'active' | 'done';
  progress?: number;
}) {
  const lit = state !== 'idle';
  return (
    <li
      className="relative flex min-w-0 flex-col items-center gap-1 overflow-hidden rounded-[var(--radius-inset)] border px-2 py-3 text-center transition-colors duration-300"
      style={{
        backgroundColor: state === 'done' ? 'var(--accent-soft)' : 'var(--surface-soft)',
        borderColor: lit ? 'var(--accent-border)' : 'var(--border-default)',
      }}
    >
      <Icon
        className="h-5 w-5 transition-colors duration-300"
        style={{ color: lit ? 'var(--accent-strong)' : 'var(--text-subtle)' }}
      />
      <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--text-strong)' }}>
        {title}
      </span>
      <span className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
        {detail}
      </span>
      {progress !== undefined ? (
        <span
          className="absolute bottom-0 left-0 h-0.5 transition-[width] duration-200"
          style={{ width: `${progress * 100}%`, backgroundColor: 'var(--accent)' }}
        />
      ) : null}
    </li>
  );
}
