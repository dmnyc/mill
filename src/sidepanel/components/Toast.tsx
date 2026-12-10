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
}

const TOAST_VISIBLE_MS = 2450;
const TOAST_EXIT_MS = 150;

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

  const pushToast = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [{ id, message, tone, exiting: false }, ...prev.slice(0, 2)]);

    const exitTimer = window.setTimeout(() => {
      timersRef.current.delete(exitTimer);
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, exiting: true } : item)),
      );
    }, TOAST_VISIBLE_MS);
    timersRef.current.add(exitTimer);

    const removeTimer = window.setTimeout(() => {
      timersRef.current.delete(removeTimer);
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, TOAST_VISIBLE_MS + TOAST_EXIT_MS);
    timersRef.current.add(removeTimer);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 top-2 z-50 flex flex-col items-center gap-1.5"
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
          const textVar =
            item.tone === 'success'
              ? 'var(--success-text)'
              : item.tone === 'warning'
                ? 'var(--warning-text)'
                : item.tone === 'danger'
                  ? 'var(--danger-text)'
                  : 'var(--text-strong)';
          return (
            <div
              key={item.id}
              data-state={item.exiting ? 'exiting' : 'visible'}
              className="mill-toast mill-panel pointer-events-auto max-w-full px-3 py-1.5 text-xs font-medium"
              style={{
                borderColor: borderVar,
                color: textVar,
                backgroundColor: 'var(--surface-elevated)',
              }}
            >
              {item.message}
            </div>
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
