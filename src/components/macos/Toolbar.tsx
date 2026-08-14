/**
 * Toolbar - 工具栏
 *
 * 44px 高，承载视图切换、排序、添加按钮等
 */
import { ReactNode } from "react";

interface ToolbarProps {
  children?: ReactNode;
}

export function Toolbar({ children }: ToolbarProps) {
  return (
    <div
      className="flex h-toolbar shrink-0 items-center justify-between border-b border-border-subtle px-3"
      style={{
        backgroundColor: "var(--bg-content)",
      }}
    >
      {children}
    </div>
  );
}
