/**
 * SourceList - macOS 风格分组列表
 *
 * 列表项 28px 高，选中蓝色 + 左侧指示条
 * 分组标题 11px 大写
 *
 * 可选 color：分类自定义颜色，会渲染为左侧 3px 彩色条
 *           （选中时变为 4px，色值用同一个，视觉上和默认蓝色 indicator 区分开）
 */
import { ReactNode } from "react";

interface SourceListProps {
  groups: {
    title?: string;
    items: {
      id: string;
      label: string;
      icon?: ReactNode;
      badge?: string;
      /** 分类自定义颜色（#RRGGBB），用于左侧彩色条 */
      color?: string;
    }[];
  }[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
  /**
   * HTML5 拖放支持
   * - onItemDragOver: 拖到某项上（用于显示高亮）
   * - onItemDrop: 在某项上松开（用于接收拖过来的项目）
   * - getItemId: 透传 item.id（拖放回调时方便定位）
   */
  onItemDragOver?: (id: string, e: React.DragEvent) => void;
  onItemDragLeave?: (id: string, e: React.DragEvent) => void;
  onItemDrop?: (id: string, e: React.DragEvent) => void;
  /** 正在被拖放的高亮项 id（外部受控） */
  dropTargetId?: string | null;
}

export function SourceList({
  groups,
  activeId,
  onSelect,
  onContextMenu,
  onItemDragOver,
  onItemDragLeave,
  onItemDrop,
  dropTargetId = null,
}: SourceListProps) {
  return (
    <div className="flex-1 overflow-y-auto py-1">
      {groups.map((group, gi) => (
        <div key={gi} className="mb-1">
          {group.title && (
            <div className="px-3 pb-1 pt-2 text-2xs font-semibold uppercase tracking-wider text-text-tertiary">
              {group.title}
            </div>
          )}
          <ul>
            {group.items.map((item) => {
              const active = item.id === activeId;
              const isDropTarget = dropTargetId === item.id;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    onContextMenu={(e) => onContextMenu?.(e, item.id)}
                    onDragOver={(e) => {
                      // 必须 preventDefault 才能触发 drop
                      if (onItemDragOver) {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        onItemDragOver(item.id, e);
                      }
                    }}
                    onDragLeave={(e) => {
                      onItemDragLeave?.(item.id, e);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      onItemDrop?.(item.id, e);
                    }}
                    className="group relative flex w-full items-center gap-2 px-3 py-1.5 text-sm transition-hover"
                    style={{
                      backgroundColor: isDropTarget
                        ? "rgba(0, 122, 255, 0.12)"
                        : active
                          ? "var(--selected)"
                          : "transparent",
                      color: active
                        ? "var(--text-primary)"
                        : "var(--text-secondary)",
                      fontWeight: active ? 500 : 400,
                    }}
                    onMouseEnter={(e) => {
                      if (active || isDropTarget) return;
                      e.currentTarget.style.backgroundColor = "var(--hover)";
                    }}
                    onMouseLeave={(e) => {
                      if (active || isDropTarget) return;
                      e.currentTarget.style.backgroundColor = "transparent";
                    }}
                  >
                    {/* 自定义分类色条（左侧，3px / 选中时 4px） */}
                    {item.color && (
                      <span
                        className="absolute left-0 top-1/2 -translate-y-1/2 rounded-r"
                        style={{
                          width: active ? 4 : 3,
                          height: active ? 18 : 14,
                          backgroundColor: item.color,
                          opacity: isDropTarget ? 1 : 0.85,
                        }}
                      />
                    )}
                    {/* 默认选中指示条（没有 color 时用这个） */}
                    {active && !item.color && (
                      <span
                        className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-r"
                        style={{ backgroundColor: "var(--selected-strong)" }}
                      />
                    )}
                    {item.icon && (
                      <span
                        className="flex h-4 w-4 items-center justify-center text-base"
                        style={
                          item.color
                            ? { color: item.color }
                            : undefined
                        }
                      >
                        {item.icon}
                      </span>
                    )}
                    <span className="flex-1 truncate text-left">
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span
                        className="text-2xs"
                        style={{ color: "var(--text-tertiary)" }}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
