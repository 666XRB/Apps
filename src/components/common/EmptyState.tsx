/**
 * EmptyState - 空状态提示
 */
import { ReactNode } from "react";

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
      {icon && (
        <div
          className="flex h-16 w-16 items-center justify-center rounded-full text-2xl"
          style={{
            backgroundColor: "var(--bg-secondary)",
            color: "var(--text-tertiary)",
          }}
        >
          {icon}
        </div>
      )}
      <div className="text-md font-medium" style={{ color: "var(--text-primary)" }}>
        {title}
      </div>
      {description && (
        <div
          className="max-w-sm text-sm"
          style={{ color: "var(--text-tertiary)" }}
        >
          {description}
        </div>
      )}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}
