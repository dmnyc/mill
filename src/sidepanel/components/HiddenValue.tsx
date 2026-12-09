import type { ReactNode } from 'react';
import { MillGrain } from './MillLogo';

export interface HiddenValueProps {
  hidden: boolean;
  children: ReactNode;
  grains?: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Privacy mask component that obscures sensitive balances using compact single
 * Mill grain glyphs when privacy mode is enabled.
 */
export function HiddenValue({
  hidden,
  children,
  grains = 4,
  size = 'md',
  className = '',
}: HiddenValueProps) {
  if (!hidden) {
    return <span className={className}>{children}</span>;
  }

  const glyphHeight = size === 'lg' ? 'h-3.5' : size === 'sm' ? 'h-2.5' : 'h-3';
  const rowLayout = size === 'lg' ? 'min-h-8 gap-1.5' : 'gap-1';

  return (
    <span
      className={['inline-flex items-center select-none', rowLayout, className]
        .filter(Boolean)
        .join(' ')}
      style={{ color: 'var(--accent)' }}
      aria-label="Hidden balance"
      title="Hidden balance (toggle eye icon to reveal)"
    >
      {Array.from({ length: grains }, (_, idx) => (
        <MillGrain key={idx} className={`${glyphHeight} w-auto opacity-85`} aria-hidden="true" />
      ))}
    </span>
  );
}
