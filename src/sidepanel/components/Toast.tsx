import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

export type ToastTone = 'info' | 'success' | 'warning' | 'danger';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  pushToast: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const pushToast = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev.slice(-2), { id, message, tone }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 2600);
  }, []);

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 bottom-12 z-50 flex flex-col items-center gap-1.5"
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
              className="mill-panel pointer-events-auto max-w-full px-3 py-2 text-xs font-medium"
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
