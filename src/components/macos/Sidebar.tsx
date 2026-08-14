/**
 * Sidebar - 左侧分类面板容器
 *
 * 220px 宽，毛玻璃背景，承载 SourceList 分类列表
 */
import { ReactNode } from "react";

interface SidebarProps {
  children: ReactNode;
  width?: number;
}

export function Sidebar({ children, width = 220 }: SidebarProps) {
  return (
    <aside
      className="flex h-full shrink-0 flex-col border-r border-border-subtle backdrop-blur-macos"
      style={{
        width,
        backgroundColor: "var(--bg-sidebar)",
      }}
    >
      {children}
    </aside>
  );
}
