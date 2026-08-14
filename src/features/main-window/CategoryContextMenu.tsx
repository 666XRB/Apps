/**
 * CategoryContextMenu - 分类右键菜单
 *
 * 关键实现（与 ProjectContextMenu 对齐）：
 * 1. **createPortal 到 document.body** —— 必须在 body 渲染，不能在父组件 DOM 树里
 *    原因：body { overflow: hidden; border-radius: 12px } 在 Tauri WebView2 transparent
 *    模式下会创建特殊的 stacking context，子级 fixed 定位的菜单可能被父级 overflow
 *    圆角裁剪/遮挡。Portal 渲染到 body 可以彻底脱离父级 DOM 影响。
 * 2. **z-index: 99999** —— 跟 ProjectContextMenu 保持一致
 * 3. **边界检测** —— 菜单不能超出视口
 * 4. **capture phase pointerdown** —— 不依赖 setTimeout(0)，避免 Tauri WebView2
 *    时序问题
 * 5. **onPointerDown stopPropagation** —— 防止菜单自身点击触发 document 的"外部点击"关闭
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Category } from "../../types/category";

export interface CategoryContextMenuProps {
  /** 菜单位置（视口坐标） */
  x: number;
  y: number;
  category: Category;
  onEdit: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export function CategoryContextMenu({
  x,
  y,
  category,
  onEdit,
  onDelete,
  onClose,
}: CategoryContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  // 边界检测：菜单不能超出屏幕
  useLayoutEffect(() => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let nx = x;
    let ny = y;
    if (x + rect.width > vw - 8) nx = Math.max(8, vw - rect.width - 8);
    if (y + rect.height > vh - 8) ny = Math.max(8, vh - rect.height - 8);
    setPos({ x: nx, y: ny });
  }, [x, y]);

  useEffect(() => {
    // 用 capture 阶段在父级 React 事件之前触发 → 避免被吞
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current) return;
      if (!ref.current.contains(e.target as Node)) {
        e.stopPropagation();
        e.preventDefault();
        onClose();
      }
    };
    const onContextMenu = (e: MouseEvent) => {
      // 在菜单上右键也关闭自己
      if (!ref.current?.contains(e.target as Node)) return;
      e.preventDefault();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    const onScroll = () => onClose();
    const onResize = () => onClose();

    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("contextmenu", onContextMenu, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("contextmenu", onContextMenu, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize, true);
    };
  }, [onClose]);

  // 包装：所有点击都先关菜单再执行 action（防止异步 action 期间菜单残留）
  const wrap = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    onClose();
    requestAnimationFrame(() => fn());
  };

  const menuNode = (
    <div
      ref={ref}
      role="menu"
      // **关键**：z-index 99999 + createPortal 到 body，完全脱离父级 stacking context
      className="fixed z-[99999] min-w-[180px] overflow-hidden rounded-lg py-1 text-sm"
      style={{
        left: pos.x,
        top: pos.y,
        backgroundColor: "var(--bg-primary)",
        color: "var(--text-primary)",
        boxShadow:
          "0 0 0 1px var(--border-subtle), 0 16px 48px rgba(0, 0, 0, 0.45), 0 4px 12px rgba(0, 0, 0, 0.3)",
        animation: "ctxmenu-in 120ms ease-out",
        transformOrigin: "top left",
        pointerEvents: "auto",
        userSelect: "none",
      }}
      onContextMenu={(e) => e.preventDefault()}
      // 阻止菜单自身的 mousedown 被外层 document 误判为"点击外部"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <MenuItem onClick={wrap(onEdit)}>编辑分类…</MenuItem>
      <Divider />
      <MenuItem
        onClick={wrap(onDelete)}
        disabled={category.isBuiltIn}
        danger
        title={category.isBuiltIn ? "内置分类不可删除" : undefined}
      >
        删除分类
      </MenuItem>
    </div>
  );

  // 用 Portal 渲染到 body，避免被父级 transform/overflow 截断
  return createPortal(menuNode, document.body);
}

function MenuItem({
  children,
  onClick,
  disabled,
  danger,
  title,
}: {
  children: React.ReactNode;
  /** 接受 React.MouseEvent，组件内部可拿到 event（即使现在只用简单调用） */
  onClick: (e: React.MouseEvent) => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className="flex w-full items-center px-3 py-1.5 text-left text-sm transition-hover disabled:cursor-not-allowed disabled:opacity-50"
      style={{ color: danger ? "var(--system-red)" : "var(--text-primary)" }}
      onMouseEnter={(e) => {
        if (!disabled) {
          e.currentTarget.style.backgroundColor = danger
            ? "rgba(255, 59, 48, 0.1)"
            : "var(--selected)";
        }
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = "transparent";
      }}
    >
      {children}
    </button>
  );
}

function Divider() {
  return (
    <div
      className="my-1 h-px"
      style={{ backgroundColor: "var(--border-subtle)" }}
    />
  );
}
