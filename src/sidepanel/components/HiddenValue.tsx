import type { ReactNode } from 'react';
import { MillSymbol } from './MillLogo';

export interface HiddenValueProps {
  hidden: boolean;
  children: ReactNode;
  stalks?: number;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Privacy mask component that obscures sensitive balances using the finalized
 * Mill grain stalk symbol (`mill-symbol.svg`) when privacy mode is enabled.
 */
export function HiddenValue({
  hidden,
  children,
  stalks = 4,
  size = 'md',
  className = '',
}: HiddenValueProps) {
  if (!hidden) {
    return <span className={className}>{children}</span>;
  }

  const glyphHeight = size === 'lg' ? 'h-5' : size === 'sm' ? 'h-3' : 'h-4';

  return (
    <span
      className={['inline-flex items-center gap-1 select-none', className].filter(Boolean).join(' ')}
      style={{ color: 'var(--accent)' }}
      aria-label="Hidden balance"
      title="Hidden balance (toggle eye icon to reveal)"
    >
      {Array.from({ length: stalks }, (_, idx) => (
        <MillSymbol key={idx} className={`${glyphHeight} w-auto opacity-85`} aria-hidden="true" />
      ))}
    </span>
  );
}
