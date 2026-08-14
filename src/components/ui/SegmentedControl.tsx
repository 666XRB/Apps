/**
 * SegmentedControl - macOS 风格分段控制器
 * 28px 高，选中白色+阴影
 */
import { ReactNode } from "react";

interface Segment<T extends string> {
  value: T;
  label: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  segments: Segment<T>[];
  onChange: (v: T) => void;
  size?: "sm" | "md";
}

export function SegmentedControl<T extends string>({
  value,
  segments,
  onChange,
  size = "sm",
}: SegmentedControlProps<T>) {
  const height = size === "sm" ? "h-7" : "h-8";
  return (
    <div
      className={`inline-flex items-center rounded-md p-0.5 ${height}`}
      style={{ backgroundColor: "var(--bg-secondary)" }}
    >
      {segments.map((seg) => {
        const active = seg.value === value;
        return (
          <button
            key={seg.value}
            type="button"
            onClick={() => onChange(seg.value)}
            className="flex items-center gap-1 rounded px-2 text-xs transition-base"
            style={{
              height: size === "sm" ? "22px" : "26px",
              backgroundColor: active ? "var(--bg-primary)" : "transparent",
              color: active ? "var(--text-primary)" : "var(--text-secondary)",
              fontWeight: active ? 500 : 400,
              boxShadow: active ? "0 1px 2px rgba(0, 0, 0, 0.1)" : "none",
            }}
          >
            {seg.label}
          </button>
        );
      })}
    </div>
  );
}
