/**
 * Titlebar - 自定义标题栏
 *
 * 28px 高，毛玻璃背景，可拖拽区域（中间），
 * 左侧为红绿灯（不可拖拽），右侧可放置额外操作按钮
 *
 * 关键：data-tauri-drag-region="false" 必须放在按钮/可交互元素外层，
 * 否则这些元素会被识别为可拖拽区域，点不到。
 *
 * 拖拽策略（**只走 JS 路径**，更可靠）：
 * - **核心**：mousedown 时调 window.startDragging() —— 这是 Tauri 2 提供的官方 API
 * - 不用 data-tauri-drag-region（native 机制）的原因：
 *   1. transparent: true 的窗口下，data-tauri-drag-region 在 Windows 上不稳定
 *      （多个用户反馈"鼠标变 grab 但拖不动"——就是 native 机制静默失败）
 *   2. native 与 JS 机制同时存在会冲突（一个 startDrag 中另一个会打断）
 *   3. JS 路径有显式的 console.error 反馈，失败能立即看到
 * - 权限：core:window:allow-start-dragging 必须在 capabilities/default.json 里
 *
 * 关键：mousedown handler 里**绝对不要**调用 e.preventDefault()，否则会破坏
 * Tauri 的输入事件流。stopPropagation 也**不调**——保留冒泡给其他 listener。
 */
import { ReactNode } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { TrafficLights } from "./TrafficLights";

interface TitlebarProps {
  /** 标题文字（不传则不显示） */
  title?: string;
  /** 右侧附加操作按钮（同样不可拖拽） */
  actions?: ReactNode;
}

export function Titlebar({ title, actions }: TitlebarProps) {
  const appWindow = getCurrentWindow();

  // JS 拖拽：mousedown 时主动调 startDragging
  // 这是 Tauri 2 提供的官方 API，对 transparent 窗口也稳定
  const handleMouseDown = async (e: React.MouseEvent) => {
    // 只处理左键
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    // 在"非拖拽区域"内点击 → 不主动 startDragging
    // （这些区域有自己的 mousedown 逻辑，比如 TrafficLight 按钮的 stopPropagation）
    // 注意：和 data-no-drag="true" 保持一致
    if (target.closest('[data-no-drag="true"]')) return;
    if (target.tagName === "BUTTON" || target.tagName === "INPUT") return;
    if (target.tagName === "A") return;
    // 关键：不调 e.preventDefault()，不调 stopPropagation
    try {
      await appWindow.startDragging();
    } catch (err) {
      // 用 console.error 让失败可见（之前是 console.debug 被吞掉，看不到）
      console.error("[Titlebar] startDragging 失败:", err);
    }
  };

  return (
    <header
      onMouseDown={handleMouseDown}
      className="titlebar relative flex h-titlebar shrink-0 cursor-grab items-center justify-between border-b border-border-subtle px-3 backdrop-blur-macos active:cursor-grabbing select-none"
      style={{
        backgroundColor: "var(--bg-titlebar)",
      }}
    >
      {/* 左侧：红绿灯 - 标记为非拖拽区（用自定义属性，逻辑更可靠） */}
      <div
        data-no-drag="true"
        className="flex shrink-0 items-center"
      >
        <TrafficLights />
      </div>

      {/* 中间：标题，pointer-events-none 让事件穿透到 header */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 select-none text-sm font-medium text-text-secondary"
      >
        {title ?? ""}
      </div>

      {/* 右侧：自定义操作 - 标记为非拖拽区 */}
      <div
        data-no-drag="true"
        className="flex shrink-0 items-center gap-1"
      >
        {actions}
      </div>
    </header>
  );
}
