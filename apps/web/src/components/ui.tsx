import { clsx } from "clsx";
import { Loader2, X } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: "sm" | "md";
    icon?: ReactNode;
  }
>(function Button({ variant = "secondary", size = "md", icon, className, children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-[color,background-color,border-color,box-shadow,transform] enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-8 px-2.5 text-xs" : "h-9 px-3.5 text-sm",
        variant === "primary" &&
          "bg-brand-600 text-white shadow-sm hover:bg-brand-700 hover:shadow",
        variant === "secondary" &&
          "border border-slate-200 bg-white text-slate-800 hover:bg-slate-50",
        variant === "ghost" && "text-slate-700 hover:bg-slate-100",
        variant === "danger" && "bg-red-600 text-white hover:bg-red-700",
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

export function IconButton({
  label,
  active,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={clsx(
        "inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition-[color,background-color,transform] hover:bg-slate-100 hover:text-slate-900 enabled:active:scale-90 disabled:opacity-40",
        active && "bg-brand-50 text-brand-700",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Section({
  title,
  children,
  actions,
}: {
  title?: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="border-b border-slate-100 px-4 py-3 last:border-b-0">
      {(title || actions) && (
        <div className="mb-2 flex items-center justify-between">
          {title && (
            <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              {title}
            </h3>
          )}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="block">
      <span className="mb-1 block text-xs font-medium text-slate-600">{label}</span>
      <div id={id}>{children}</div>
      {hint && <span className="mt-1 block text-[11px] text-slate-400">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-900 outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50";

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={clsx(inputClass, props.className)} />;
}

/**
 * Number input that only commits valid values (on blur / Enter), so typing "1" on the way to
 * "120" never rebuilds a 1 mm box.
 */
export function NumberInput({
  value,
  onCommit,
  min,
  max,
  step = 1,
  suffix,
  disabled,
  ariaLabel,
}: {
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const [text, setText] = useState(String(round(value)));
  const [error, setError] = useState(false);
  useEffect(() => setText(String(round(value))), [value]);
  const commit = () => {
    const n = Number(text.replace(",", "."));
    if (!Number.isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
      setError(true);
      setText(String(round(value)));
      setTimeout(() => setError(false), 1200);
      return;
    }
    setError(false);
    if (n !== value) onCommit(n);
  };
  return (
    <div className="relative">
      <input
        aria-label={ariaLabel}
        inputMode="decimal"
        disabled={disabled}
        className={clsx(
          inputClass,
          suffix && "pr-9",
          error && "border-red-400 ring-2 ring-red-100",
        )}
        value={text}
        step={step}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const n = Number(text) + (e.key === "ArrowUp" ? step : -step) * (e.shiftKey ? 10 : 1);
            const c = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
            setText(String(round(c)));
            onCommit(c);
          }
        }}
      />
      {suffix && (
        <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-slate-400">
          {suffix}
        </span>
      )}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1000) / 1000;

export function Select<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  ariaLabel?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      className={inputClass}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "md",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode; title?: string }[];
  size?: "sm" | "md";
}) {
  return (
    <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="radiogroup">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={clsx(
            "rounded-md font-medium transition-colors",
            size === "sm" ? "px-2 py-1 text-[11px]" : "px-3 py-1.5 text-xs",
            value === o.value
              ? "bg-white text-slate-900 shadow-sm"
              : "text-slate-500 hover:text-slate-800",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1 text-sm text-slate-700">
      <span>{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={clsx(
          "relative h-5 w-9 rounded-full transition-colors",
          checked ? "bg-brand-600" : "bg-slate-300",
        )}
      >
        <span
          className={clsx(
            "absolute top-0.5 left-0 h-4 w-4 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-4" : "translate-x-0.5",
          )}
        />
      </button>
    </label>
  );
}

export function ColorInput({
  value,
  onChange,
  label,
  allowNone,
}: {
  value: string | null;
  onChange: (v: string | null) => void;
  label?: string;
  allowNone?: boolean;
}) {
  const [text, setText] = useState(value ?? "");
  useEffect(() => setText(value ?? ""), [value]);
  return (
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-label={label ?? "Colour"}
        value={/^#[0-9a-f]{6}$/i.test(value ?? "") ? value! : "#ffffff"}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 w-10 cursor-pointer rounded-md border border-slate-200 bg-white p-0.5"
      />
      <input
        className={clsx(inputClass, "font-mono text-xs")}
        value={text}
        placeholder={allowNone ? "none" : "#000000"}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (allowNone && text.trim() === "") return onChange(null);
          if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(text.trim())) onChange(text.trim());
          else setText(value ?? "");
        }}
      />
      {allowNone && value && (
        <IconButton label="Remove colour" onClick={() => onChange(null)}>
          <X size={14} />
        </IconButton>
      )}
    </div>
  );
}

/** Keeps content mounted for its exit animation after `open` turns false. */
function usePresence(open: boolean, exitMs = 150) {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), exitMs);
    return () => clearTimeout(t);
  }, [open, exitMs]);
  return { mounted: open || mounted, closing: !open && mounted };
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, closing } = usePresence(open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!mounted) return null;
  return (
    <div
      className={clsx(
        "fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]",
        closing ? "pointer-events-none animate-fade-out" : "animate-fade-in",
      )}
      onMouseDown={onClose}
    >
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={clsx(
          "max-h-[90vh] w-full overflow-auto rounded-2xl bg-white shadow-2xl outline-none",
          closing ? "animate-dialog-out" : "animate-dialog-in",
          width,
        )}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h2 className="text-base font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function Progress({ value }: { value: number }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div
        className="h-full bg-brand-600 transition-[width] duration-300"
        style={{ width: `${Math.round(value * 100)}%` }}
      />
    </div>
  );
}

export function Empty({
  icon,
  title,
  children,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-slate-500">
      {icon}
      <p className="text-sm font-medium text-slate-700">{title}</p>
      {children && <div className="text-xs">{children}</div>}
    </div>
  );
}

/** Shown only if loading takes a moment, so fast navigations never flash a spinner. */
export function Loading({ label = "Loading…", delay = 250 }: { label?: string; delay?: number }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShow(true), delay);
    return () => clearTimeout(t);
  }, [delay]);
  if (!show) return <div className="h-full" />;
  return (
    <div className="flex h-full animate-fade-in items-center justify-center text-slate-500">
      <Loader2 className="mr-2 animate-spin" size={18} /> {label}
    </div>
  );
}
