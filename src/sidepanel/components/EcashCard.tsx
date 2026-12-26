import { Banknote, ChevronRight } from 'lucide-react';
import { formatScruple, XSL_GLYPH, XSL_TICKER, type DisplayUnit } from '../../lib/amount';
import { useEcashStatus } from '../use-ecash-status';
import { HiddenValue } from './HiddenValue';
import { TelemetryNumber } from './ui';

/**
 * The selected wallet's eCash on the Wallet screen. It stays apart from the main balance:
 * guardians hold the coins behind it, and the main Send button can't spend it.
 */
export function EcashCard({
  walletId,
  unit,
  hideBalances,
  onOpen,
}: {
  walletId: string;
  unit: DisplayUnit;
  hideBalances: boolean;
  onOpen: () => void;
}) {
  const { cash, error, refreshing } = useEcashStatus(walletId);

  // Holds the space while loading, so the list below doesn't jump.
  if (!cash && !error) return <div aria-hidden="true" className="h-[54px]" />;

  const joined = Boolean(cash && cash.federations.length > 0);
  if (cash && !joined) {
    return (
      <button
        type="button"
        onClick={onOpen}
        className="mill-notice flex w-full items-center justify-between gap-2 px-3 py-2 text-left cursor-pointer"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Banknote className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
          <span className="truncate text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            Set up eCash
          </span>
        </span>
        <ChevronRight className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--text-subtle)' }} />
      </button>
    );
  }

  const federations = cash?.federations ?? [];
  const failed = Boolean(error) || federations.some((f) => f.refreshError);
  const unchecked = federations.some((f) => f.refreshedAt === null);
  const note = refreshing
    ? 'Checking…'
    : !cash
      ? 'Couldn’t load'
      : failed
        ? 'May be out of date'
        : unchecked
          ? 'Not fully checked yet'
          : 'Held by guardians';
  const grains = cash?.totalUnspentGrains ?? '0';
  const amount = formatScruple(grains, {
    unit,
    showSymbol: false,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });

  return (
    <button
      type="button"
      onClick={onOpen}
      className="mill-notice flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left cursor-pointer"
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <Banknote className="h-4 w-4 shrink-0" style={{ color: 'var(--accent-strong)' }} />
        <span className="min-w-0">
          <span className="block text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
            eCash
          </span>
          <span
            className="block truncate text-[11px]"
            style={{
              color: failed && !refreshing ? 'var(--warning-text)' : 'var(--text-subtle)',
            }}
          >
            {note}
          </span>
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {cash ? (
          <HiddenValue hidden={hideBalances} size="sm" grains={3}>
            <TelemetryNumber
              size="md"
              value={unit === 'xsl' ? `${XSL_GLYPH} ${amount}` : amount}
              unit={unit === 'xsl' ? XSL_TICKER : BigInt(grains) === 1n ? 'grain' : 'grains'}
            />
          </HiddenValue>
        ) : null}
        <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-subtle)' }} />
      </span>
    </button>
  );
}
