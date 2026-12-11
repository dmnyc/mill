import { Check, ChevronDown, Copy, X } from 'lucide-react';
import {
  createContext,
  forwardRef,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { MillLogo } from './MillLogo';
import { VersionTag } from './VersionTag';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  fullWidth?: boolean;
}

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-[var(--radius-control)] gap-1.5',
  md: 'h-9 px-3.5 text-[13px] rounded-[var(--radius-control)] gap-2',
  lg: 'h-10 px-4 text-[13px] rounded-[var(--radius-inset)] gap-2',
};

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'mill-btn-primary',
  secondary: 'mill-btn-secondary',
  ghost: 'mill-btn-ghost',
  danger: 'mill-btn-danger',
};

const MODAL_CLOSE_MS = 150;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    fullWidth = false,
    disabled,
    className = '',
    style,
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  const isDisabled = disabled || loading;
  return (
    <button
      ref={ref}
      type={type}
      disabled={isDisabled}
      className={[
        'inline-flex items-center justify-center font-semibold border select-none whitespace-nowrap',
        BUTTON_VARIANTS[variant],
        isDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
        BUTTON_SIZES[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
      {...rest}
    >
      {loading ? <Spinner size="sm" /> : null}
      {children}
    </button>
  );
});

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { hasError = false, className = '', style, ...rest },
  ref,
) {
  return (
    <input
      ref={ref}
      data-error={hasError ? 'true' : undefined}
      className={[
        'mill-input w-full h-9 px-3 rounded-[var(--radius-control)] border text-[13px] placeholder:opacity-55',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
      {...rest}
    />
  );
});

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
  size?: 'sm' | 'md';
  hasError?: boolean;
  wrapperClassName?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { size = 'md', hasError = false, className = '', wrapperClassName = '', style, children, ...rest },
  ref,
) {
  const sizeClass =
    size === 'sm'
      ? 'h-8 pl-2.5 pr-7 text-[11px] font-medium'
      : 'h-9 pl-3 pr-8 text-xs font-medium';
  return (
    <div className={['relative w-full', wrapperClassName].filter(Boolean).join(' ')}>
      <select
        ref={ref}
        data-error={hasError ? 'true' : undefined}
        className={[
          'mill-select w-full rounded-[var(--radius-control)] border cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed',
          sizeClass,
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        style={style}
        {...rest}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5"
        style={{ color: 'var(--text-subtle)' }}
      />
    </div>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { hasError = false, className = '', style, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      data-error={hasError ? 'true' : undefined}
      className={[
        'mill-input w-full px-3 py-2.5 rounded-[var(--radius-control)] border text-[13px] leading-relaxed resize-none placeholder:opacity-55',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
      {...rest}
    />
  );
});

export interface FieldProps {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  error?: string | null;
  trailing?: ReactNode;
  children: ReactNode;
}

export function Field({ label, htmlFor, hint, error, trailing, children }: FieldProps) {
  return (
    <div>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <label
          htmlFor={htmlFor}
          className="min-w-0 text-[10.5px] font-semibold uppercase leading-none tracking-[0.08em]"
          style={{ color: 'var(--text-subtle)' }}
        >
          {label}
        </label>
        {trailing ? <div className="shrink-0">{trailing}</div> : null}
      </div>
      {children}
      {error ? (
        <div className="mt-2">
          <ErrorText>{error}</ErrorText>
        </div>
      ) : hint ? (
        <p className="mt-2 text-[11px] leading-relaxed text-pretty" style={{ color: 'var(--text-subtle)' }}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  padded?: boolean;
}

export function Card({
  interactive = false,
  padded = true,
  className = '',
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={[
        'mill-panel',
        interactive ? 'mill-panel-interactive' : '',
        padded ? 'p-4' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {children}
    </div>
  );
}

export function Spinner({
  size = 'md',
  className = '',
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const dims = size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-6 w-6' : 'h-4 w-4';
  return (
    <svg
      className={['animate-spin', dims, className].filter(Boolean).join(' ')}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="9"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="2.5"
      />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export type StatusTone = 'success' | 'warning' | 'danger' | 'accent' | 'neutral';

export function StatusDot({
  tone = 'neutral',
  pulse = false,
  size = 'md',
  label,
}: {
  tone?: StatusTone;
  pulse?: boolean;
  size?: 'sm' | 'md';
  label?: string;
}) {
  const colorVar =
    tone === 'success'
      ? 'var(--success-text)'
      : tone === 'warning'
        ? 'var(--warning-text)'
        : tone === 'danger'
          ? 'var(--danger-text)'
          : tone === 'accent'
            ? 'var(--accent)'
            : 'var(--text-subtle)';

  const dims = size === 'sm' ? 'h-1.5 w-1.5' : 'h-2 w-2';

  return (
    <span className="relative inline-flex items-center" title={label}>
      {pulse ? (
        <span
          className={`absolute inline-flex ${dims} rounded-full opacity-60 animate-ping`}
          style={{ backgroundColor: colorVar }}
        />
      ) : null}
      <span
        className={`relative inline-flex ${dims} rounded-full`}
        style={{ backgroundColor: colorVar }}
      />
    </span>
  );
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}

export function Switch({ checked, onChange, disabled = false, ariaLabel }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={[
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors duration-150',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
      ].join(' ')}
      style={{
        backgroundColor: checked ? 'var(--accent)' : 'var(--surface-soft)',
        borderColor: checked ? 'var(--accent)' : 'var(--border-default)',
      }}
    >
      <span
        className="mill-switch-thumb inline-block h-3.5 w-3.5 rounded-full"
        style={{
          backgroundColor: checked ? 'var(--accent-fg)' : 'var(--text-secondary)',
          transform: checked ? 'translateX(17px)' : 'translateX(2px)',
        }}
      />
    </button>
  );
}

export function LoadingPill({ label = 'Working…' }: { label?: string }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium"
      style={{
        backgroundColor: 'var(--accent-soft)',
        borderColor: 'var(--accent-border)',
        color: 'var(--accent-strong)',
      }}
    >
      <Spinner size="sm" />
      <span>{label}</span>
    </span>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  return (
    <p
      role="alert"
      className="text-xs leading-relaxed text-pretty"
      style={{ color: 'var(--danger-text)' }}
    >
      {children}
    </p>
  );
}

export function TelemetryNumber({
  value,
  unit,
  size = 'md',
  className = '',
}: {
  value: string;
  unit?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}) {
  const sizeClass =
    size === 'xl'
      ? 'text-2xl font-semibold tracking-tight'
      : size === 'lg'
        ? 'text-lg font-semibold tracking-tight'
        : size === 'sm'
          ? 'text-xs font-medium'
          : 'text-sm font-semibold';

  return (
    <span
      className={[
        'mill-telemetry inline-flex items-baseline gap-1.5 whitespace-nowrap select-text cursor-text',
        sizeClass,
        className,
      ].join(' ')}
    >
      <span className="whitespace-nowrap">{value}</span>
      {unit ? (
        <span
          className="text-[0.62em] font-medium whitespace-nowrap"
          style={{ color: 'var(--text-secondary)' }}
        >
          {unit}
        </span>
      ) : null}
    </span>
  );
}

export function WelcomeShell({
  subtitle,
  children,
  footer,
  footerItems,
}: {
  subtitle: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  footerItems?: string[];
}) {
  return (
    <div className="relative z-10 flex min-h-full flex-col justify-between px-5 py-6">
      <VersionTag />
      <div className="my-auto space-y-5">
        <div className="flex flex-col items-center text-center space-y-3">
          <MillLogo className="h-16 w-auto" accentStalk />
          <div
            className="text-sm leading-relaxed text-balance max-w-[340px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {subtitle}
          </div>
        </div>
        <Card className="p-5 space-y-4">{children}</Card>
      </div>
      {footerItems && footerItems.length > 0 ? (
        <div
          className="pt-5 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-xs"
          style={{ color: 'var(--text-subtle)' }}
        >
          {footerItems.map((item, idx) => (
            <span key={item} className="inline-flex items-center gap-2.5 whitespace-nowrap">
              {idx > 0 ? (
                <span aria-hidden="true" className="opacity-50">
                  ·
                </span>
              ) : null}
              <span>{item}</span>
            </span>
          ))}
        </div>
      ) : footer ? (
        <div
          className="pt-5 text-center text-xs leading-relaxed text-balance"
          style={{ color: 'var(--text-subtle)' }}
        >
          {footer}
        </div>
      ) : null}
    </div>
  );
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  quiet?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  {
    label,
    active = false,
    quiet = false,
    disabled,
    className = '',
    style,
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      aria-label={label}
      title={label}
      data-active={active ? 'true' : undefined}
      className={[
        'mill-icon-btn inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-control)] border',
        quiet ? 'mill-icon-btn-quiet' : '',
        disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
      {...rest}
    >
      {children}
    </button>
  );
});

export function CopyButton({
  value,
  label = 'Copy',
  onCopied,
  compact = false,
  size = 'sm',
  fullWidth = false,
}: {
  value: string;
  label?: string;
  onCopied?: () => void;
  compact?: boolean;
  size?: ButtonSize;
  fullWidth?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setHasInteracted(true);
      setCopied(true);
      onCopied?.();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1600);
    } catch {
      // Clipboard API may be blocked in insecure contexts.
    }
  }

  const icon = (
    <span
      key={copied ? 'check' : 'copy'}
      className={hasInteracted ? 'inline-flex shrink-0 mill-pop' : 'inline-flex shrink-0'}
    >
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
    </span>
  );

  if (compact) {
    return (
      <IconButton label={copied ? 'Copied' : label} onClick={() => void handleCopy()} active={copied}>
        {icon}
      </IconButton>
    );
  }

  return (
    <Button variant="secondary" size={size} fullWidth={fullWidth} onClick={() => void handleCopy()}>
      {icon}
      <span>{copied ? 'Copied' : label}</span>
    </Button>
  );
}

export function InlineCopyText({
  value,
  display,
  label = 'Copy',
  onCopied,
}: {
  value: string;
  display: string;
  label?: string;
  onCopied?: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setHasInteracted(true);
      setCopied(true);
      onCopied?.();
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 1600);
    } catch {
      // Clipboard API may be blocked in insecure contexts.
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : `${label}: ${value}`}
      className="inline-flex min-w-0 max-w-full items-center gap-1 rounded px-0.5 font-mono text-[10px] transition-colors cursor-pointer hover:underline"
      style={{ color: copied ? 'var(--accent-strong)' : 'var(--text-subtle)' }}
    >
      <span className="truncate">{display}</span>
      <span
        key={copied ? 'check' : 'copy'}
        className={hasInteracted ? 'inline-flex shrink-0 mill-pop' : 'inline-flex shrink-0'}
      >
        {copied ? (
          <Check className="h-2.5 w-2.5 shrink-0" />
        ) : (
          <Copy className="h-2.5 w-2.5 shrink-0 opacity-70" />
        )}
      </span>
    </button>
  );
}

export const ModalPortalContext = createContext<HTMLElement | null>(null);

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const portalHost = useContext(ModalPortalContext);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [rendered, setRendered] = useState(open);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (open) {
      setRendered(true);
      setClosing(false);
      return;
    }
    if (!rendered) return;
    if (prefersReducedMotion()) {
      setRendered(false);
      setClosing(false);
      return;
    }
    setClosing(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setClosing(false);
    }, MODAL_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [open, rendered]);

  useEffect(() => {
    if (!open) return;
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!rendered) return null;

  const state = closing ? 'closing' : 'open';
  const isScoped = Boolean(portalHost);

  const dialog = (
    <div
      data-state={state}
      className={[
        'mill-modal-backdrop',
        isScoped ? 'absolute' : 'fixed',
        'inset-0 z-50 flex items-center justify-center p-3 backdrop-blur-[2px]',
        closing ? 'pointer-events-none' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={{ backgroundColor: 'var(--surface-overlay)' }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        data-state={state}
        className={`mill-modal-dialog mill-panel flex w-full max-w-[360px] ${
          isScoped ? 'max-h-[calc(100%-1.5rem)]' : 'max-h-[calc(100dvh-1.5rem)]'
        } flex-col overflow-hidden`}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="shrink-0 flex items-start justify-between gap-3 px-4 py-3.5 border-b"
          style={{ borderColor: 'var(--border-default)' }}
        >
          <div className="min-w-0 space-y-0.5">
            <h2
              className="text-sm font-semibold leading-snug tracking-tight"
              style={{ color: 'var(--text-strong)' }}
            >
              {title}
            </h2>
            {subtitle ? (
              <p
                className="text-[11px] leading-relaxed text-pretty"
                style={{ color: 'var(--text-subtle)' }}
              >
                {subtitle}
              </p>
            ) : null}
          </div>
          <IconButton label="Close dialog" onClick={onClose} className="shrink-0">
            <X className="h-3.5 w-3.5" />
          </IconButton>
        </div>
        <div
          ref={bodyRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3.5"
        >
          {children}
        </div>
      </div>
    </div>
  );

  const target = portalHost ?? (typeof document !== 'undefined' ? document.body : null);
  return target ? createPortal(dialog, target) : dialog;
}

/** Compact two-or-more-way switch, styled like the mode switchers in dialogs. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="grid gap-1 rounded-[var(--radius-control)] border p-0.5"
      style={{
        gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`,
        backgroundColor: 'var(--surface-soft)',
        borderColor: 'var(--border-default)',
      }}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className="rounded-[calc(var(--radius-control)-2px)] px-2.5 py-1 text-[11px] font-semibold cursor-pointer transition-colors"
            style={{
              backgroundColor: active ? 'var(--surface-card)' : 'transparent',
              color: active ? 'var(--accent-strong)' : 'var(--text-secondary)',
            }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
