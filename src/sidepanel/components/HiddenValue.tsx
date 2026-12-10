import { useState, type ReactNode } from 'react';
import { MillGrain } from './MillLogo';

const GRAIN_ANGLES = [-32, 24, -12, 42, -26, 18, -40] as const;

export interface HiddenValueProps {
  hidden: boolean;
  children: ReactNode;
  grains?: number;
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  className?: string;
}

/**
 * Privacy mask component that obscures sensitive balances and addresses using compact
 * Mill grain glyphs scattered at varied angles when privacy mode is enabled.
 */
export function HiddenValue({
  hidden,
  children,
  grains = 4,
  size = 'md',
  label = 'Hidden balance',
  className = '',
}: HiddenValueProps) {
  const [prevHidden, setPrevHidden] = useState(hidden);
  const [hasToggled, setHasToggled] = useState(false);

  if (prevHidden !== hidden) {
    setPrevHidden(hidden);
    setHasToggled(true);
  }

  const morphClass = hasToggled ? 'mill-pop' : '';

  if (!hidden) {
    return (
      <span
        key="revealed"
        className={['inline-flex items-center', morphClass, className].filter(Boolean).join(' ')}
      >
        {children}
      </span>
    );
  }

  const glyphHeight = size === 'lg' ? 'h-3.5' : size === 'sm' ? 'h-2.5' : 'h-3';
  const rowLayout = size === 'lg' ? 'min-h-8 gap-2' : 'gap-1.5';
  const angleOffset = size === 'lg' ? 0 : size === 'md' ? 1 : 2;

  return (
    <span
      key="masked"
      className={['inline-flex items-center select-none', rowLayout, morphClass, className]
        .filter(Boolean)
        .join(' ')}
      style={{ color: 'var(--accent)' }}
      aria-label={label}
      title={`${label} (toggle eye icon to reveal)`}
    >
      {Array.from({ length: grains }, (_, idx) => {
        const angle = GRAIN_ANGLES[(idx + angleOffset) % GRAIN_ANGLES.length];
        return (
          <MillGrain
            key={idx}
            className={`${glyphHeight} w-auto opacity-90`}
            style={{ transform: `rotate(${angle}deg)` }}
            aria-hidden="true"
          />
        );
      })}
    </span>
  );
}
