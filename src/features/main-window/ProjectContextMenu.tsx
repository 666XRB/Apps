/**
 * ProjectContextMenu - 项目右键菜单（强化版）
 *
 * 关键改进（针对右键菜单"不响应"问题）：
 * 1. 用 **pointerdown 捕获阶段**（capture=true）注册关闭监听 → 不依赖 setTimeout
 *    避免「setTimeout(0) 时机」在 Tauri WebView2 中偶发的竞态
 * 2. 菜单按钮 onClick 改用 stopPropagation + 同步触发父级 onClick，避免被冒泡关闭
 * 3. onMouseDown 也注册了右键盘检测（与 ProjectCard 保持一致的多重兜底）
 *
 * 功能菜单：
 * - 启动
 * - 以管理员身份运行  ← 新增（仅 application / file / folder / uwp）
 * - 编辑…
 * - 移动到分类…  ← 新增（弹 MoveToCategoryDialog）
 * - ───
 * - 置顶/取消置顶
 * - 复制路径
 * - 在资源管理器中显示
 * - 创建桌面快捷方式
 * - ───
 * - 重命名  ← 新增（直接打开编辑对话框）
 * - 删除 / 强制解锁并删除
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AppItem } from "../../types/app-item";
import { createDesktopShortcut, openShellUri } from "../../services/sysService";
import { toMessage } from "../../utils/error";

export interface ProjectContextMenuProps {
  x: number;
  y: number;
  item: AppItem;
  onLaunch: (item: AppItem) => void;
  onLaunchAsAdmin: (item: AppItem) => void;
  onEdit: (item: AppItem) => void;
  onRename: (item: AppItem) => void;
  onTogglePin: (item: AppItem) => void;
  /**
   * 移动到分类（弹 MoveToCategoryDialog）
   */
  onMove: (item: AppItem) => void;
  /**
   * 删除回调
   * - force = true：跳过确认对话框（用于锁定项"强制解锁并删除"）
   * - force = false：弹 ConfirmDialog 让用户二次确认
   */
  onDelete: (item: AppItem, force: boolean) => void;
  onClose: () => void;
}

export function ProjectContextMenu({
  x,
  y,
  item,
  onLaunch,
  onLaunchAsAdmin,
  onEdit,
  onRename,
  onTogglePin,
  onMove,
  onDelete,
  onClose,
}: ProjectContextMenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });

  // 边界检测：菜单不能超出视口（4 个方向都要处理）
  // 之前只处理右下越界（x+width>vw / y+height>vh），
  // 没处理左上越界 → 用户在屏幕左上角/Titlebar 附近右键时，
  // 菜单顶部可能被切到 Titlebar 后面 → 看起来"被窗口盒子挡住"
  useLayoutEffect(() => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // 8px 边距，避免菜单紧贴视口边缘
    const margin = 8;
    let nx = x;
    let ny = y;
    // 右越界 → 贴右边缘
    if (nx + rect.width > vw - margin) nx = vw - rect.width - margin;
    // 下越界 → 贴下边缘
    if (ny + rect.height > vh - margin) ny = vh - rect.height - margin;
    // 左越界 → 贴左边缘
    if (nx < margin) nx = margin;
    // 上越界 → 贴上边缘（防止被 Titlebar 等遮挡）
    if (ny < margin) ny = margin;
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

    // ⚠️ 用 capture + addEventListener（不用 setTimeout(0)）
    // capture 阶段：在 React onMouseDown 之前就判断，所以不会因为 React 处理时序导致菜单闪烁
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
    // 延迟一帧执行，避免 close 状态更新与 action 冲突
    requestAnimationFrame(() => fn());
  };

  const copyPath = async () => {
    try {
      await navigator.clipboard.writeText(item.path);
    } catch {
      // ignore
    }
  };

  const createShortcut = async () => {
    try {
      await createDesktopShortcut({
        target: item.path,
        linkName: item.name,
        iconPath: undefined,
        description: item.name,
      });
    } catch (e) {
      window.alert(`创建快捷方式失败：${toMessage(e)}`);
    }
  };

  const revealInExplorer = async () => {
    try {
      // 优先用 explorer /select, 显示文件所在位置
      const dir = item.path.replace(/[\\/][^\\/]+$/, "");
      await openShellUri(`file:///${item.path.replace(/\\/g, "/")}`).catch(
        () => openShellUri(dir),
      );
    } catch (e) {
      // ignore
    }
  };

  // 只对可执行文件/快捷方式/文件夹/文件显示「创建快捷方式」
  const canShortcut =
    item.type === "application" ||
    item.type === "file" ||
    item.type === "folder" ||
    item.type === "uwp";

  // 「以管理员身份运行」仅对 application / file / folder 有意义
  // （UWP 用 AUMID 启动，runas 没意义；URL 也是）
  const canRunAsAdmin =
    item.type === "application" || item.type === "file" || item.type === "folder";

  const menuNode = (
    <div
      ref={ref}
      role="menu"
      // **关键**：z-index 设 99999，且 pointer-events: auto
      className="fixed z-[99999] min-w-[220px] overflow-hidden rounded-lg py-1 text-sm"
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
      <Item
        onClick={wrap(() => onLaunch(item))}
        icon={
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 3v6l-2.5-2.5M5 9l2.5-2.5" />
            <path d="M3 13h10" />
          </svg>
        }
      >
        启动
        <Kbd>Enter</Kbd>
      </Item>

      {canRunAsAdmin && (
        <Item
          onClick={wrap(() => onLaunchAsAdmin(item))}
          icon={
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M8 1l5 2v4c0 4-2 7-5 8-3-1-5-4-5-8V3l5-2z" />
              <path d="M6 8l1.5 1.5L10 6.5" />
            </svg>
          }
        >
          以管理员身份运行
          <Kbd>Ctrl+Shift+Enter</Kbd>
        </Item>
      )}

      <Item
        onClick={wrap(() => onEdit(item))}
        highlight
        icon={
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M11.5 2.5l2 2L5 13l-3 0.5L2.5 10.5z" />
          </svg>
        }
      >
        编辑…
        <Kbd>Ctrl+E</Kbd>
      </Item>

      <Item
        onClick={wrap(() => onMove(item))}
        icon={
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 4h7l2 2v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z" />
            <path d="M8 6v6M5 9l3-3 3 3" />
          </svg>
        }
      >
        移动到分类…
      </Item>

      <Divider />

      <Item
        onClick={wrap(() => onTogglePin(item))}
        icon={
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M8 2v6l3 3-2 2-3-3H4l2-2V2" />
          </svg>
        }
      >
        {item.isPinned ? "取消置顶" : "置顶"}
      </Item>
      <Item
        onClick={wrap(copyPath)}
        icon={
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="4" width="9" height="10" rx="1.5" />
            <path d="M3 11V3a1 1 0 0 1 1-1h7" />
          </svg>
        }
      >
        复制路径
      </Item>
      <Item
        onClick={wrap(revealInExplorer)}
        icon={
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 4.5a1 1 0 0 1 1-1h3.2a1 1 0 0 1 .8.4l.8 1.2H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4.5z" />
          </svg>
        }
      >
        在资源管理器中显示
      </Item>
      {canShortcut && (
        <Item
          onClick={wrap(createShortcut)}
          icon={
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="8" height="8" rx="1" />
              <path d="M6 7h4M7 14h5a1 1 0 0 0 1-1V8" />
            </svg>
          }
        >
          创建桌面快捷方式
        </Item>
      )}

      <Divider />

      <Item
        onClick={wrap(() => onRename(item))}
        icon={
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 11h10M3 14h10M6 3h4l3 5H3l3-5z" />
          </svg>
        }
      >
        重命名
        <Kbd>F2</Kbd>
      </Item>

      {item.isLocked ? (
        <Item
          danger
          title="项目已锁定。点此会强制解锁并删除（无法撤销）"
          onClick={wrap(() => onDelete(item, true))}
          icon={
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="7" width="10" height="7" rx="1" />
              <path d="M5 7V5a3 3 0 0 1 6 0v2" />
            </svg>
          }
        >
          强制解锁并删除
          <Kbd>Del</Kbd>
        </Item>
      ) : (
        <Item
          danger
          onClick={wrap(() => onDelete(item, false))}
          icon={
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 4h10M5 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1M6 7v5M10 7v5M4 4l1 9a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1l1-9" />
            </svg>
          }
        >
          删除
          <Kbd>Del</Kbd>
        </Item>
      )}
    </div>
  );

  // 用 Portal 渲染到 body，避免被父级 transform/overflow 截断
  return createPortal(menuNode, document.body);
}

// 左侧小图标
function Icon({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="flex h-4 w-4 shrink-0 items-center justify-center"
      style={{ color: "var(--text-tertiary)" }}
    >
      {children}
    </span>
  );
}

// 右侧快捷键提示
function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="ml-auto rounded px-1.5 py-0.5 text-2xs"
      style={{
        backgroundColor: "var(--bg-tertiary)",
        color: "var(--text-tertiary)",
        fontFamily: "var(--font-sans)",
      }}
    >
      {children}
    </span>
  );
}

function Item({
  children,
  onClick,
  disabled,
  danger,
  title,
  highlight,
  icon,
}: {
  children: React.ReactNode;
  onClick: (e: React.MouseEvent) => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
  highlight?: boolean;
  icon?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      // 关键：菜单按钮的 mousedown 不能被 document 的 pointerdown 误判为"点击外部"
      onPointerDown={(e) => e.stopPropagation()}
      className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-sm disabled:cursor-not-allowed disabled:opacity-50"
      style={{
        color: danger
          ? "var(--system-red)"
          : highlight
            ? "var(--system-blue)"
            : "var(--text-primary)",
        fontWeight: highlight ? 500 : 400,
        transition: "background-color 80ms",
      }}
      onMouseEnter={(e) => {
        if (disabled) return;
        e.currentTarget.style.backgroundColor = danger
          ? "rgba(255, 59, 48, 0.14)"
          : highlight
            ? "rgba(0, 122, 255, 0.14)"
            : "var(--hover)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = "transparent";
      }}
    >
      {icon && <Icon>{icon}</Icon>}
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
