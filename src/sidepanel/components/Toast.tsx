import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  replaceKey?: string;
  bump: number;
  exiting: boolean;
}

interface ToastContextValue {
  pushToast: (message: string, tone?: ToastTone, replaceKey?: string) => void;
  hasActiveToast: boolean;
}

const TOAST_VISIBLE_MS = 2500;
const TOAST_EXIT_MS = 240;
const CLIPBOARD_TOAST_RE = /\bcopied\b/i;

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const itemsRef = useRef<ToastItem[]>([]);
  const nextIdRef = useRef(1);
  const exitTimersRef = useRef<Map<number, number>>(new Map());
  const removeTimersRef = useRef<Map<number, number>>(new Map());

  const commitItems = useCallback((next: ToastItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const clearTimersFor = useCallback((id: number) => {
    const exitTimer = exitTimersRef.current.get(id);
    if (exitTimer !== undefined) {
      window.clearTimeout(exitTimer);
      exitTimersRef.current.delete(id);
    }
    const removeTimer = removeTimersRef.current.get(id);
    if (removeTimer !== undefined) {
      window.clearTimeout(removeTimer);
      removeTimersRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    const exitTimers = exitTimersRef.current;
    const removeTimers = removeTimersRef.current;
    return () => {
      for (const timer of exitTimers.values()) {
        window.clearTimeout(timer);
      }
      for (const timer of removeTimers.values()) {
        window.clearTimeout(timer);
      }
      exitTimers.clear();
      removeTimers.clear();
    };
  }, []);

  const dismissToast = useCallback(
    (id: number) => {
      const target = itemsRef.current.find((item) => item.id === id);
      if (!target || target.exiting) return;

      clearTimersFor(id);
      commitItems(
        itemsRef.current.map((item) => (item.id === id ? { ...item, exiting: true } : item)),
      );

      const removeTimer = window.setTimeout(() => {
        removeTimersRef.current.delete(id);
        commitItems(itemsRef.current.filter((item) => item.id !== id));
      }, TOAST_EXIT_MS);
      removeTimersRef.current.set(id, removeTimer);
    },
    [clearTimersFor, commitItems],
  );

  const scheduleAutoDismiss = useCallback(
    (id: number) => {
      clearTimersFor(id);
      const exitTimer = window.setTimeout(() => {
        exitTimersRef.current.delete(id);
        dismissToast(id);
      }, TOAST_VISIBLE_MS);
      exitTimersRef.current.set(id, exitTimer);
    },
    [clearTimersFor, dismissToast],
  );

  const pushToast = useCallback(
    (message: string, tone: ToastTone = 'info', replaceKey?: string) => {
      const resolvedKey = replaceKey ?? (CLIPBOARD_TOAST_RE.test(message) ? 'clipboard' : undefined);
      const current = itemsRef.current;

      const existing = current.find((item) => {
        if (resolvedKey && item.replaceKey === resolvedKey) return true;
        return !item.exiting && item.message === message && item.tone === tone;
      });

      if (existing) {
        const updated: ToastItem = {
          ...existing,
          message,
          tone,
          replaceKey: resolvedKey,
          bump: existing.bump + 1,
          exiting: false,
        };
        commitItems([updated, ...current.filter((item) => item.id !== existing.id)]);
        scheduleAutoDismiss(existing.id);
        return;
      }

      const id = nextIdRef.current++;
      const trimmed = current.slice(0, 2);
      for (const dropped of current.slice(2)) {
        clearTimersFor(dropped.id);
      }
      commitItems([
        { id, message, tone, replaceKey: resolvedKey, bump: 0, exiting: false },
        ...trimmed,
      ]);
      scheduleAutoDismiss(id);
    },
    [clearTimersFor, commitItems, scheduleAutoDismiss],
  );

  const hasActiveToast = items.some((item) => !item.exiting);

  return (
    <ToastContext.Provider value={{ pushToast, hasActiveToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col"
      >
        {items.map((item) => {
          const borderVar =
            item.tone === 'success'
              ? 'var(--success-text)'
              : item.tone === 'warning'
                ? 'var(--warning-text)'
                : item.tone === 'danger'
                  ? 'var(--danger-text)'
                  : 'var(--accent-border)';
          const dotVar =
            item.tone === 'success'
              ? 'var(--success-text)'
              : item.tone === 'warning'
                ? 'var(--warning-text)'
                : item.tone === 'danger'
                  ? 'var(--danger-text)'
                  : 'var(--accent)';
          const textVar =
            item.tone === 'success'
              ? 'var(--success-text)'
              : item.tone === 'warning'
                ? 'var(--warning-text)'
                : item.tone === 'danger'
                  ? 'var(--danger-text)'
                  : 'var(--text-strong)';
          return (
            <button
              key={item.id}
              type="button"
              data-state={item.exiting ? 'exiting' : 'visible'}
              onClick={() => dismissToast(item.id)}
              className="mill-toast pointer-events-auto flex min-h-[var(--header-height)] w-full cursor-pointer items-center justify-center gap-2 border-b px-4 py-2 text-center text-xs font-medium leading-snug"
              style={{
                borderColor: borderVar,
                color: textVar,
                backgroundColor: 'var(--surface-elevated)',
              }}
            >
              <span
                key={item.bump}
                className={
                  item.bump > 0
                    ? 'mill-pop inline-flex min-w-0 items-center justify-center gap-2'
                    : 'inline-flex min-w-0 items-center justify-center gap-2'
                }
              >
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: dotVar }}
                />
                <span className="min-w-0 text-pretty">{item.message}</span>
              </span>
            </button>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside ToastProvider');
  }
  return ctx;
}
