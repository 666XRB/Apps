/**
 * Settings UI 通用组件
 */
import { ReactNode } from "react";

export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-1">
      <h2
        className="mb-1 text-xs font-semibold uppercase tracking-wider"
        style={{ color: "var(--text-tertiary)" }}
      >
        {title}
      </h2>
      <div
        className="overflow-hidden rounded-lg"
        style={{
          backgroundColor: "var(--bg-secondary)",
          border: "1px solid var(--border-subtle)",
        }}
      >
        {children}
      </div>
    </section>
  );
}

export function Row({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className="flex items-center justify-between gap-4 border-b px-4 py-3 last:border-b-0"
      style={{ borderColor: "var(--border-subtle)" }}
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm" style={{ color: "var(--text-primary)" }}>
          {label}
        </div>
        {description && (
          <div
            className="mt-0.5 text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            {description}
          </div>
        )}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function Toggle({
  checked,
  disabled,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        backgroundColor: checked ? "var(--system-blue)" : "var(--bg-quaternary, #c8c8c8)",
      }}
    >
      <span
        className="inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform"
        style={{
          transform: checked ? "translateX(18px)" : "translateX(2px)",
        }}
      />
    </button>
  );
}

export function NumberInput({
  value,
  min,
  max,
  step,
  onChange,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (next: number) => void;
}) {
  return (
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const v = parseInt(e.target.value, 10);
        if (!Number.isNaN(v)) onChange(v);
      }}
      className="w-20 rounded px-2 py-1 text-right text-sm outline-none"
      style={{
        backgroundColor: "var(--bg-tertiary)",
        color: "var(--text-primary)",
        border: "1px solid var(--border-subtle)",
      }}
    />
  );
}

export function Note({
  type = "info",
  children,
}: {
  type?: "info" | "warn" | "error";
  children: ReactNode;
}) {
  const colors = {
    info: "var(--system-blue)",
    warn: "var(--system-orange, #ff9500)",
    error: "var(--system-red)",
  };
  return (
    <div
      className="border-t px-4 py-2 text-xs"
      style={{
        color: colors[type],
        borderColor: "var(--border-subtle)",
        backgroundColor: "var(--bg-tertiary)",
      }}
    >
      {children}
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = "default",
  disabled,
}: {
  children: ReactNode;
  onClick: () => void;
  variant?: "default" | "primary" | "danger";
  disabled?: boolean;
}) {
  const bg =
    variant === "primary"
      ? "var(--system-blue)"
      : variant === "danger"
        ? "var(--system-red)"
        : "var(--bg-tertiary)";
  const fg =
    variant === "default" ? "var(--text-primary)" : "#fff";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="rounded-md px-3 py-1 text-xs transition-opacity disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        backgroundColor: bg,
        color: fg,
        border: variant === "default" ? "1px solid var(--border-subtle)" : "none",
      }}
    >
      {children}
    </button>
  );
}
