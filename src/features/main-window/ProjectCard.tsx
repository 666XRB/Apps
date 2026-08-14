/**
 * ProjectCard - 网格模式下的单个项目卡片
 *
 * 图标 64/48/32（根据 iconSize），名称 2 行省略
 * - 单击：选中
 * - 双击：启动
 * - 右键：弹出菜单（含兜底检测）
 * - 拖拽：拖到左侧分类上 → 自动移动到该分类
 */
import { useState } from "react";
import type { AppItem } from "../../types/app-item";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { getItemIcon } from "../../utils/fallbackIcons";
import { DRAG_TYPE_PROJECT_IDS } from "./CategoryPanel";

interface ProjectCardProps {
  item: AppItem;
  onLaunch: (item: AppItem) => void;
  onContextMenu: (e: React.MouseEvent, item: AppItem) => void;
  onEdit?: (item: AppItem) => void;
  selected?: boolean;
  onSelect?: (id: string) => void;
}

const SIZE_PX: Record<string, number> = { large: 64, medium: 48, small: 32 };

export function ProjectCard({
  item,
  onLaunch,
  onContextMenu,
  selected = false,
  onSelect,
}: ProjectCardProps) {
  const { settings } = useSettingsStore();
  const size = SIZE_PX[settings.appearance.iconSize] ?? 48;
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);

  // 兜底右键检测：Tauri 2 / WebView2 偶尔 onContextMenu 不触发，用 onMouseDown + button=2 兜底
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 2) {
      // 右键：阻止默认 + 派发 contextmenu 事件
      e.preventDefault();
      e.stopPropagation();
      onContextMenu(e, item);
    }
  };

  /**
   * 拖拽开始：把当前项目 id（如果 selected 同 id 一起带，理论上只一个）
   * 放到 dataTransfer 里，让左侧 SourceList onDrop 时能拿到
   *
   * effectAllowed = "move" 让浏览器显示移动光标（提示用户这是"移动"操作）
   * 不用 setDragImage（默认 ghost 即可，避免和图标系统冲突）
   */
  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.effectAllowed = "move";
    // 多选支持：如果有 selectedId 且 != 当前 item，user 可能是从列表点选另一个再拖这个，
    // 仍然只拖当前 item（更直觉）。如果以后支持 Shift 多选再扩展。
    e.dataTransfer.setData(DRAG_TYPE_PROJECT_IDS, JSON.stringify([item.id]));
    // 同时也 setData text/plain 以防某些环境只读标准类型
    e.dataTransfer.setData("text/plain", item.name);
    setDragging(true);
  };

  const handleDragEnd = () => {
    setDragging(false);
  };

  return (
    <button
      type="button"
      data-project-id={item.id}
      draggable
      onClick={() => onSelect?.(item.id)}
      onDoubleClick={() => onLaunch(item)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onSelect?.(item.id);
        onContextMenu(e, item);
      }}
      onMouseDown={handleMouseDown}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="card-press flex flex-col items-center gap-1.5 rounded-md p-2 transition-hover"
      style={{
        backgroundColor: selected
          ? "var(--selected)"
          : hovered
            ? "var(--hover)"
            : "transparent",
        outline: selected ? "1px solid var(--system-blue)" : "none",
        outlineOffset: "-1px",
        opacity: dragging ? 0.5 : 1, // 拖拽时半透明，提示"被拖起来了"
        cursor: dragging ? "grabbing" : "grab",
      }}
      title={item.path}
    >
      <div
        className="flex shrink-0 items-center justify-center rounded-md overflow-hidden"
        style={{
          width: size,
          height: size,
          backgroundColor: "transparent",
        }}
      >
        <img
          src={getItemIcon(item)}
          alt=""
          className="h-full w-full object-contain"
          draggable={false}
        />
      </div>
      <div
        className="line-clamp-2 max-w-full text-center text-xs"
        style={{ color: "var(--text-secondary)" }}
      >
        {item.name}
      </div>
    </button>
  );
}
