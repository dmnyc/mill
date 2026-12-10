import { Eye, EyeOff } from 'lucide-react';
import { useState } from 'react';
import { Button, CopyButton } from './ui';

export interface RecoveryWordsProps {
  words: string[];
  defaultRevealed?: boolean;
  onCopied?: () => void;
}

export function RecoveryWords({
  words,
  defaultRevealed = false,
  onCopied,
}: RecoveryWordsProps) {
  const [revealed, setRevealed] = useState(defaultRevealed);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-[11px] font-medium uppercase tracking-wide"
          style={{ color: 'var(--text-secondary)' }}
        >
          24-Word Recovery Phrase
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setRevealed((v) => !v)}
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{revealed ? 'Hide' : 'Reveal'}</span>
          </Button>
          <CopyButton value={words.join(' ')} label="Copy" onCopied={onCopied} />
        </div>
      </div>

      <div
        className="grid grid-cols-3 gap-1.5 rounded-xl border p-2.5"
        style={{
          backgroundColor: 'var(--surface-soft)',
          borderColor: 'var(--border-default)',
        }}
      >
        {words.map((word, index) => (
          <div
            key={`${index}-${word}`}
            className="flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-mono"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-default)',
            }}
          >
            <span className="w-4 text-right text-[10px]" style={{ color: 'var(--text-subtle)' }}>
              {index + 1}
            </span>
            <span
              className={[
                'truncate transition-all',
                revealed ? 'select-text cursor-text' : 'blur-[5px] select-none',
              ].join(' ')}
              style={{ color: 'var(--text-strong)' }}
            >
              {word}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
