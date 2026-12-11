import { Check, ChevronDown, Pencil, Plus } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { MillGrain } from './MillLogo';
import { IconButton } from './ui';

export interface WalletSwitcherItem {
  id: string;
  name: string;
  balanceGrains: string;
}

/**
 * Wallet picker for the balance card. With one wallet it shows the name with
 * rename and add buttons. With two or more it's a single button with the active
 * wallet's name that opens a menu of every wallet (with balances), plus rename and
 * add, so any number of wallets fits and no control scrolls out of reach.
 */
export function WalletSwitcher({
  wallets,
  activeId,
  hideBalances,
  formatBalance,
  onSelect,
  onRename,
  onAdd,
  tabIndex,
}: {
  wallets: WalletSwitcherItem[];
  activeId: string | null;
  hideBalances: boolean;
  formatBalance: (grains: string) => string;
  onSelect: (walletId: string) => void;
  onRename: () => void;
  onAdd: () => void;
  tabIndex?: number;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();
  const active = wallets.find((w) => w.id === activeId) ?? wallets[0] ?? null;

  // Close on outside click or Escape (returning focus to the trigger).
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  // Leaving the card (it collapses into the compact bar on scroll) closes the menu.
  useEffect(() => {
    if (tabIndex === -1) setOpen(false);
  }, [tabIndex]);

  if (wallets.length <= 1) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="truncate text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
          {active?.name ?? 'Wallet'}
        </span>
        <IconButton
          quiet
          label={`Rename ${active?.name ?? 'wallet'}`}
          tabIndex={tabIndex}
          onClick={onRename}
          className="h-6 w-6 shrink-0"
        >
          <Pencil className="h-3 w-3" />
        </IconButton>
        <IconButton
          quiet
          label="Add or import wallet"
          tabIndex={tabIndex}
          onClick={onAdd}
          className="h-6 w-6 shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
        </IconButton>
      </div>
    );
  }

  function choose(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button
        ref={triggerRef}
        type="button"
        tabIndex={tabIndex}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        className="mill-tactile inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-chip)] border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors"
        style={{
          backgroundColor: 'var(--accent-soft)',
          borderColor: 'var(--accent-border)',
          color: 'var(--accent-strong)',
        }}
      >
        <span className="truncate">{active?.name ?? 'Wallet'}</span>
        <span className="shrink-0 font-mono text-[10px] opacity-70">
          {wallets.length}
        </span>
        <ChevronDown
          className={`h-3 w-3 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Wallets"
          className="mill-wallet-menu absolute left-0 top-full z-30 mt-1.5 w-[min(260px,calc(100vw-48px))] p-1"
        >
          <div className="max-h-[232px] overflow-y-auto">
            {wallets.map((w) => {
              const selected = w.id === active?.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => choose(() => onSelect(w.id))}
                  className="mill-row-interactive flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left cursor-pointer"
                >
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                    {selected ? (
                      <Check className="h-3.5 w-3.5" style={{ color: 'var(--accent-strong)' }} />
                    ) : null}
                  </span>
                  <span
                    className="min-w-0 flex-1 truncate text-xs font-medium"
                    style={{ color: selected ? 'var(--text-strong)' : 'var(--text-secondary)' }}
                  >
                    {w.name}
                  </span>
                  <span
                    className="shrink-0 font-mono text-[10.5px] tabular-nums"
                    style={{ color: 'var(--text-subtle)' }}
                  >
                    {hideBalances ? (
                      <span className="inline-flex items-center gap-0.5" aria-label="Balance hidden">
                        <MillGrain className="h-2.5 w-auto" />
                        <MillGrain className="h-2.5 w-auto" />
                        <MillGrain className="h-2.5 w-auto" />
                      </span>
                    ) : (
                      formatBalance(w.balanceGrains)
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="my-1 border-t" style={{ borderColor: 'var(--border-default)' }} />
          <MenuAction onClick={() => choose(onRename)} icon={<Pencil className="h-3 w-3" />}>
            Rename {active?.name ?? 'wallet'}
          </MenuAction>
          <MenuAction onClick={() => choose(onAdd)} icon={<Plus className="h-3.5 w-3.5" />}>
            Add or import wallet
          </MenuAction>
        </div>
      ) : null}
    </div>
  );
}

function MenuAction({
  onClick,
  icon,
  children,
}: {
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="mill-row-interactive flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-xs cursor-pointer"
      style={{ color: 'var(--text-secondary)' }}
    >
      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0 truncate">{children}</span>
    </button>
  );
}
