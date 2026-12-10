import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
  exiting: boolean;
}

interface ToastContextValue {
  pushToast: (message: string, tone?: ToastTone) => void;
  hasActiveToast: boolean;
}

const TOAST_VISIBLE_MS = 2500;
const TOAST_EXIT_MS = 240;

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const timersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: number) => {
    setItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (!target || target.exiting) return prev;
      return prev.map((item) => (item.id === id ? { ...item, exiting: true } : item));
    });
    const removeTimer = window.setTimeout(() => {
      timersRef.current.delete(removeTimer);
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, TOAST_EXIT_MS);
    timersRef.current.add(removeTimer);
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setItems((prev) => [{ id, message, tone, exiting: false }, ...prev.slice(0, 2)]);

      const exitTimer = window.setTimeout(() => {
        timersRef.current.delete(exitTimer);
        dismissToast(id);
      }, TOAST_VISIBLE_MS);
      timersRef.current.add(exitTimer);
    },
    [dismissToast],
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
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: dotVar }}
              />
              <span className="min-w-0 text-pretty">{item.message}</span>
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
