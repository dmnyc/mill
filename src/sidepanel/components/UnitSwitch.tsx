import { XSL_GLYPH, type DisplayUnit } from '../../lib/amount';

const UNITS: ReadonlyArray<{ id: DisplayUnit; label: string }> = [
  { id: 'xsl', label: `${XSL_GLYPH} XSL` },
  { id: 'grains', label: 'grains' },
];

/** Chooses the unit an amount is typed in. Sits beside the amount's label. */
export function UnitSwitch({
  unit,
  onChange,
  disabled = false,
}: {
  unit: DisplayUnit;
  onChange: (unit: DisplayUnit) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="inline-flex shrink-0 rounded-[var(--radius-chip)] border p-0.5"
      style={{ backgroundColor: 'var(--surface-soft)', borderColor: 'var(--border-default)' }}
      role="group"
      aria-label="Amount unit"
    >
      {UNITS.map(({ id, label }) => {
        const active = unit === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => {
              if (!active) onChange(id);
            }}
            className="mill-tactile rounded-[4px] px-2.5 py-1 font-mono text-[11px] font-semibold leading-tight cursor-pointer transition-colors"
            style={{
              backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
              color: active ? 'var(--accent-strong)' : 'var(--text-subtle)',
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
