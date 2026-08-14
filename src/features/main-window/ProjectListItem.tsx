/**
 * ProjectListItem - 列表模式下的单个项目行
 *
 * 同样支持拖拽到左侧分类上 → 自动移动
 */
import { useState } from "react";
import type { AppItem } from "../../types/app-item";
import { getItemIcon } from "../../utils/fallbackIcons";
import { DRAG_TYPE_PROJECT_IDS } from "./CategoryPanel";

interface ProjectListItemProps {
  item: AppItem;
  onLaunch: (item: AppItem) => void;
  onContextMenu: (e: React.MouseEvent, item: AppItem) => void;
  selected?: boolean;
  onSelect?: (id: string) => void;
}

export function ProjectListItem({
  item,
  onLaunch,
  onContextMenu,
  selected = false,
  onSelect,
}: ProjectListItemProps) {
  const [dragging, setDragging] = useState(false);

  // 兜底右键检测
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 2) {
      e.preventDefault();
      e.stopPropagation();
      onContextMenu(e, item);
    }
  };

  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DRAG_TYPE_PROJECT_IDS, JSON.stringify([item.id]));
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
      className="flex w-full items-center gap-3 rounded-sm px-3 py-2 text-left transition-hover"
      style={{
        backgroundColor: selected ? "var(--selected)" : "transparent",
        opacity: dragging ? 0.5 : 1,
        cursor: dragging ? "grabbing" : "grab",
      }}
      onMouseEnter={(e) => {
        if (!selected && !dragging)
          e.currentTarget.style.backgroundColor = "var(--hover)";
      }}
      onMouseLeave={(e) => {
        if (!selected && !dragging)
          e.currentTarget.style.backgroundColor = "transparent";
      }}
    >
      <div
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md"
        style={{ backgroundColor: "var(--bg-secondary)" }}
      >
        <img
          src={getItemIcon(item)}
          alt=""
          className="h-full w-full object-contain"
          draggable={false}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div
          className="truncate text-sm"
          style={{ color: "var(--text-primary)" }}
        >
          {item.name}
        </div>
        <div
          className="truncate text-xs"
          style={{ color: "var(--text-tertiary)" }}
          title={item.path}
        >
          {item.path}
        </div>
      </div>
      {item.isPinned && (
        <span style={{ color: "var(--system-yellow)" }}>📌</span>
      )}
    </button>
  );
}
