"use client";

import {
  Component,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useClipboard } from "./hooks.ts";

/* ---------- Tabs ---------- */
export type TabItem = { id: string; label: string; content: ReactNode };

export function Tabs({
  items,
  value,
  defaultValue,
  onChange,
  label = "Sections",
}: {
  items: TabItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
  label?: string;
}) {
  const baseId = useId();
  const [internal, setInternal] = useState(defaultValue ?? items[0]?.id ?? "");
  const active = value ?? internal;
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (id: string) => {
    if (value === undefined) setInternal(id);
    onChange?.(id);
  };

  const onKeyDown = (index: number, key: string) => {
    let next = index;
    if (key === "ArrowRight") next = (index + 1) % items.length;
    else if (key === "ArrowLeft") next = (index - 1 + items.length) % items.length;
    else if (key === "Home") next = 0;
    else if (key === "End") next = items.length - 1;
    else return;
    const item = items[next];
    if (item) {
      select(item.id);
      tabRefs.current[next]?.focus();
    }
  };

  return (
    <div className="tk-tabs">
      <div role="tablist" aria-label={label} className="tk-tablist">
        {items.map((item, i) => {
          const isSelected = item.id === active;
          return (
            <button
              key={item.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              id={`${baseId}-tab-${item.id}`}
              role="tab"
              type="button"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${item.id}`}
              tabIndex={isSelected ? 0 : -1}
              className={isSelected ? "tk-tab is-active" : "tk-tab"}
              onClick={() => select(item.id)}
              onKeyDown={(e) => onKeyDown(i, e.key)}
            >
              {item.label}
            </button>
          );
        })}
      </div>
      {items.map((item) => (
        <div
          key={item.id}
          id={`${baseId}-panel-${item.id}`}
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${item.id}`}
          hidden={item.id !== active}
          className="tk-tabpanel"
        >
          {item.id === active ? item.content : null}
        </div>
      ))}
    </div>
  );
}

/* ---------- CopyButton ---------- */
export function CopyButton({
  text,
  label = "Copy",
  copiedLabel = "Copied!",
  small = true,
}: {
  text: string;
  label?: string;
  copiedLabel?: string;
  small?: boolean;
}) {
  const { copy, copied } = useClipboard();
  return (
    <button
      type="button"
      className={`tk-btn tk-btn-ghost${small ? " tk-btn-sm" : ""}`}
      onClick={() => void copy(text)}
      aria-live="polite"
    >
      {copied ? copiedLabel : label}
    </button>
  );
}

/* ---------- ShareLinkButton & PrintButton ---------- */
export function ShareLinkButton({ label = "Copy share link" }: { label?: string }) {
  const { copy, copied } = useClipboard();
  return (
    <button
      type="button"
      className="tk-btn tk-btn-ghost tk-btn-sm"
      onClick={() => {
        if (typeof window !== "undefined") void copy(window.location.href);
      }}
    >
      {copied ? "Link copied!" : label}
    </button>
  );
}

export function PrintButton({ label = "Print / Save PDF" }: { label?: string }) {
  return (
    <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={() => window.print()}>
      {label}
    </button>
  );
}

/* ---------- Toast ---------- */
export type ToastItem = { id: number; message: string; tone?: "info" | "success" | "error" };

const ToastContext = createContext<{ notify: (message: string, tone?: ToastItem["tone"]) => void } | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const notify = useCallback((message: string, tone: ToastItem["tone"] = "info") => {
    const id = nextId.current++;
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div className="tk-toast-stack" role="status" aria-live="polite">
        {toasts.map((t) => (
          <Toast key={t.id} message={t.message} tone={t.tone} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return { notify: () => {} };
  }
  return ctx;
}

export function Toast({ message, tone = "info" }: { message: string; tone?: "info" | "success" | "error" }) {
  return <div className={`tk-toast is-${tone}`}>{message}</div>;
}

/* ---------- Slider, Select, Toggle ---------- */
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  onChange,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="tk-field">
      <div className="tk-slider-head">
        <label htmlFor={id} className="tk-field-label">
          {label}
        </label>
        <span className="tk-slider-val">
          {value}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        className="tk-range"
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {hint && <span className="tk-field-hint">{hint}</span>}
    </div>
  );
}

export type SelectOption = { value: string; label: string; disabled?: boolean };

export function Select({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="tk-field">
      <span className="tk-field-label">{label}</span>
      <span className="tk-field-control">
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          ))}
        </select>
      </span>
      {hint && <span className="tk-field-hint">{hint}</span>}
    </label>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="tk-toggle-row">
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        className={checked ? "tk-toggle is-on" : "tk-toggle"}
        onClick={() => onChange(!checked)}
      >
        <span className="tk-toggle-thumb" aria-hidden="true" />
      </button>
      <label htmlFor={id} className="tk-toggle-text">
        <span>{label}</span>
        {hint && <small>{hint}</small>}
      </label>
    </div>
  );
}

/* ---------- CodeBlock & ResultCard ---------- */
export function CodeBlock({
  code,
  language,
  wrap = false,
  actions,
}: {
  code: string;
  language?: string;
  wrap?: boolean;
  actions?: ReactNode;
}) {
  return (
    <div className="tk-codeblock">
      <div className="tk-codeblock-head">
        <span className="tk-muted">{language ?? "Output"}</span>
        <div className="tk-actions">
          {actions}
          <CopyButton text={code} />
        </div>
      </div>
      <pre className={wrap ? "is-wrap" : undefined}>
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function ResultCard({
  label,
  value,
  hint,
  main = false,
  copyText,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  main?: boolean;
  copyText?: string;
  children?: ReactNode;
}) {
  return (
    <div className={main ? "tk-result is-main" : "tk-result"}>
      <div className="tk-result-head">
        <span className="tk-result-label">{label}</span>
        {copyText !== undefined && <CopyButton text={copyText} />}
      </div>
      <div className="tk-result-val">{value}</div>
      {hint && <small>{hint}</small>}
      {children}
    </div>
  );
}

/* ---------- ProgressBar, Spinner, LazyLoaderBanner ---------- */
export function ProgressBar({
  value,
  max = 100,
  label,
  onCancel,
}: {
  value: number;
  max?: number;
  label?: string;
  onCancel?: () => void;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, Math.round((value / max) * 100))) : 0;
  return (
    <div className="tk-progress-wrap">
      <div className="tk-progress-meta">
        <span>{label ?? "Processing…"}</span>
        <span>{pct}%</span>
      </div>
      <div className="tk-progress-row">
        <div
          className="tk-progress"
          role="progressbar"
          aria-label={label ?? "Progress"}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
        >
          <div className="tk-progress-bar" style={{ width: `${pct}%` }} />
        </div>
        {onCancel && (
          <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

export function Spinner({ size = 20, label = "Loading" }: { size?: number; label?: string }) {
  return <span className="tk-spinner" role="status" aria-label={label} style={{ width: size, height: size }} />;
}

export function LazyLoaderBanner({
  status,
  name,
  sizeLabel,
  error,
  onRetry,
}: {
  status: "idle" | "loading" | "ready" | "error";
  name: string;
  sizeLabel?: string;
  error?: string | null;
  onRetry?: () => void;
}) {
  if (status === "idle" || status === "ready") return null;
  return (
    <div className={`tk-banner ${status === "error" ? "is-error" : ""}`} role="status" aria-live="polite">
      {status === "loading" && (
        <>
          <Spinner size={18} label={`Loading ${name}`} />
          <span>
            Downloading {name}
            {sizeLabel ? ` (${sizeLabel})` : ""} — cached in your browser for future use…
          </span>
        </>
      )}
      {status === "error" && (
        <>
          <span className="tk-error">{error ?? `Failed to load ${name}.`}</span>
          {onRetry && (
            <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={onRetry}>
              Retry
            </button>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- EmptyState ---------- */
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="tk-empty">
      <p className="tk-empty-title">{title}</p>
      {description && <p className="tk-muted">{description}</p>}
      {action}
    </div>
  );
}

/* ---------- Dialog ---------- */
export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="tk-dialog"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="tk-dialog-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="tk-btn tk-btn-ghost tk-btn-sm" onClick={onClose} aria-label="Close dialog">
          Close
        </button>
      </div>
      <div className="tk-dialog-body">{children}</div>
    </dialog>
  );
}

/* ---------- ErrorBoundary ---------- */
type ErrorBoundaryProps = { children: ReactNode; fallbackTitle?: string };
type ErrorBoundaryState = { error: Error | null };

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="tk-empty" role="alert">
          <p className="tk-empty-title">{this.props.fallbackTitle ?? "Something went wrong"}</p>
          <p className="tk-error">{this.state.error.message}</p>
          <button type="button" className="tk-btn tk-btn-dark tk-btn-sm" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
