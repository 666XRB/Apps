/**
 * InspectorBar - 底部状态栏
 *
 * 24px 高，毛玻璃背景，11px 辅助文字
 */
import { ReactNode } from "react";

interface InspectorBarProps {
  children?: ReactNode;
}

export function InspectorBar({ children }: InspectorBarProps) {
  return (
    <footer
      className="flex h-inspector shrink-0 items-center justify-between border-t border-border-subtle px-3 text-2xs backdrop-blur-macos"
      style={{
        backgroundColor: "var(--bg-titlebar)",
        color: "var(--text-tertiary)",
      }}
    >
      {children}
    </footer>
  );
}
