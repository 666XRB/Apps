/**
 * MoveToCategoryDialog - 移动项目到分类
 *
 * 用法：右键菜单 → "移动到分类..." → 弹此对话框
 *
 * 特性：
 * - 顶部显示项目预览（icon + name + 当前分类）
 * - 主体是可滚动的分类列表（用户自定义分类 + 未分类）
 * - 支持搜索过滤（按分类名/拼音/首字母匹配）
 * - 键盘导航：↑↓ 移动选中，Enter 确认，Esc 关闭
 * - 当前所在分类会被标记（不可再次选）
 * - 点击直接移动（不弹二次确认，因为不是破坏性操作）
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { AppItem } from "../../types/app-item";
import {
  CATEGORY_UNCATEGORIZED_ID,
  type Category,
} from "../../types/category";
import { useAppStore } from "../../stores/useAppStore";
import { toMessage } from "../../utils/error";
import { getItemIcon } from "../../utils/fallbackIcons";

export interface MoveToCategoryDialogProps {
  open: boolean;
  item: AppItem | null;
  categories: Category[];
  onClose: () => void;
  onMoved?: (item: AppItem, newCategoryId: string) => void;
}

interface CategoryOption {
  id: string;
  name: string;
  icon: string;
  isBuiltIn: boolean;
  isCurrent: boolean;
}

export function MoveToCategoryDialog({
  open,
  item,
  categories,
  onClose,
  onMoved,
}: MoveToCategoryDialogProps) {
  const { updateProject, refreshProjects, refreshCategories } = useAppStore();
  const [search, setSearch] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // ===== 构造分类选项 =====
  // 顺序：用户自定义分类（按 sortOrder）→ 未分类
  // 永远显示"未分类"作为兜底（即使当前项目就在未分类里，user 也能在搜索时看到它）
  const allOptions: CategoryOption[] = useMemo(() => {
    const customCategories = categories
      .filter((c) => !c.isBuiltIn)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map<CategoryOption>((c) => ({
        id: c.id,
        name: c.name,
        icon: c.icon || "📂",
        isBuiltIn: false,
        isCurrent: item?.categoryId === c.id,
      }));

    return [
      ...customCategories,
      {
        id: CATEGORY_UNCATEGORIZED_ID,
        name: "未分类",
        icon: "📁",
        isBuiltIn: true,
        isCurrent:
          !item?.categoryId || item.categoryId === CATEGORY_UNCATEGORIZED_ID,
      },
    ];
  }, [categories, item?.categoryId]);

  // 搜索过滤（简单包含匹配 + 拼音首字母匹配已由后端做，但前端先做一次快速过滤）
  const filteredOptions = useMemo(() => {
    if (!search.trim()) return allOptions;
    const q = search.trim().toLowerCase();
    return allOptions.filter((o) => o.name.toLowerCase().includes(q));
  }, [allOptions, search]);

  // 重置状态 + 打开时聚焦搜索框
  useEffect(() => {
    if (open) {
      setSearch("");
      setSelectedIdx(0);
      setError(null);
      setSubmitting(false);
      // 等待 DOM 渲染完成再聚焦
      const t = setTimeout(() => inputRef.current?.focus(), 30);
      return () => clearTimeout(t);
    }
  }, [open, item?.id]);

  // 搜索时重置 selectedIdx 到第一个匹配项
  useEffect(() => {
    if (selectedIdx >= filteredOptions.length) {
      setSelectedIdx(Math.max(0, filteredOptions.length - 1));
    }
  }, [filteredOptions, selectedIdx]);

  // 滚动到选中项
  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-idx="${selectedIdx}"]`,
    );
    if (el) {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIdx]);

  if (!open || !item) return null;

  const currentCategory = categories.find((c) => c.id === item.categoryId);

  const handleMove = async (targetId: string) => {
    if (submitting) return;
    if (targetId === item.categoryId) {
      // 已经在目标分类，无需操作
      onClose();
      return;
    }
    setSubmitting(true);
    setError(null);
      try {
        await updateProject(item.id, { categoryId: targetId });
        // 立即做一次 reload 让分类计数 + 列表同步
        // 改用精确 refreshProjects + refreshCategories，而不是 loadInitialData
        // 后者会重置 activeCategoryId 把用户刚选的目标分类又打回"全部"
        await Promise.all([refreshProjects(), refreshCategories()]);
        onMoved?.(item, targetId);
        onClose();
      } catch (e) {
        setError(toMessage(e));
      } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIdx((i) =>
        Math.min(filteredOptions.length - 1, i + 1),
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const target = filteredOptions[selectedIdx];
      if (target) handleMove(target.id);
    } else if (e.key === "Home") {
      e.preventDefault();
      setSelectedIdx(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setSelectedIdx(filteredOptions.length - 1);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.4)" }}
      onClick={onClose}
      onKeyDown={handleKeyDown}
    >
      <div
        className="animate-sheet-in flex w-[520px] max-w-[92vw] flex-col overflow-hidden rounded-lg shadow-lg"
        style={{
          backgroundColor: "var(--bg-primary)",
          color: "var(--text-primary)",
          boxShadow: "var(--shadow-lg)",
          maxHeight: "calc(100vh - 160px)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ===== 头部：项目预览 ===== */}
        <div
          className="border-b border-border-subtle px-4 py-3"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="mb-2 text-md font-semibold">移动到分类</div>
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md"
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
                className="truncate text-sm font-medium"
                style={{ color: "var(--text-primary)" }}
                title={item.name}
              >
                {item.name}
              </div>
              <div
                className="truncate text-2xs"
                style={{ color: "var(--text-tertiary)" }}
                title={item.path}
              >
                当前：{currentCategory ? `${currentCategory.icon} ${currentCategory.name}` : "📁 未分类"}
              </div>
            </div>
          </div>
        </div>

        {/* ===== 搜索框 ===== */}
        <div
          className="border-b px-3 py-2"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div
            className="flex items-center gap-2 rounded-sm px-2.5 py-1.5"
            style={{ backgroundColor: "var(--bg-secondary)" }}
          >
            <svg
              viewBox="0 0 16 16"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ color: "var(--text-tertiary)" }}
            >
              <circle cx="7" cy="7" r="4.5" />
              <path d="M10.5 10.5L14 14" />
            </svg>
            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索分类…"
              className="flex-1 bg-transparent text-sm outline-none"
              style={{ color: "var(--text-primary)" }}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="rounded px-1 text-xs"
                style={{ color: "var(--text-tertiary)" }}
                title="清空"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* ===== 分类列表 ===== */}
        <div
          ref={listRef}
          className="flex-1 overflow-y-auto p-1"
          style={{ minHeight: "120px", maxHeight: "360px" }}
        >
          {filteredOptions.length === 0 ? (
            <div
              className="flex h-24 items-center justify-center text-sm"
              style={{ color: "var(--text-tertiary)" }}
            >
              没有匹配的分类
            </div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = idx === selectedIdx;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-idx={idx}
                  onClick={() => handleMove(opt.id)}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  disabled={submitting}
                  className="flex w-full items-center gap-2.5 rounded-sm px-3 py-2 text-left text-sm transition-hover disabled:opacity-50"
                  style={{
                    backgroundColor: isSelected
                      ? "var(--selected)"
                      : "transparent",
                    color: "var(--text-primary)",
                  }}
                >
                  <span className="text-lg">{opt.icon}</span>
                  <span className="flex-1 truncate">{opt.name}</span>
                  {opt.isCurrent && (
                    <span
                      className="rounded px-1.5 py-0.5 text-2xs"
                      style={{
                        backgroundColor: "var(--bg-tertiary)",
                        color: "var(--text-tertiary)",
                      }}
                    >
                      当前
                    </span>
                  )}
                  {opt.isBuiltIn && !opt.isCurrent && (
                    <span
                      className="rounded px-1.5 py-0.5 text-2xs"
                      style={{
                        backgroundColor: "var(--bg-tertiary)",
                        color: "var(--text-tertiary)",
                      }}
                    >
                      内置
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* ===== 错误提示 ===== */}
        {error && (
          <div
            className="border-t px-4 py-2 text-xs"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--system-red)",
            }}
          >
            {error}
          </div>
        )}

        {/* ===== 底部 ===== */}
        <div
          className="flex items-center justify-between border-t px-3 py-2 text-2xs"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-secondary)",
            color: "var(--text-tertiary)",
          }}
        >
          <div className="flex items-center gap-3">
            <span>
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              选择
            </span>
            <span>
              <Kbd>Enter</Kbd>
              移动
            </span>
            <span>
              <Kbd>Esc</Kbd>
              关闭
            </span>
          </div>
          {filteredOptions.length > 0 && (
            <span>
              {selectedIdx + 1} / {filteredOptions.length}
            </span>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="mx-0.5 rounded px-1 py-0.5"
      style={{
        backgroundColor: "var(--bg-tertiary)",
        color: "var(--text-secondary)",
        fontFamily: "var(--font-sans)",
      }}
    >
      {children}
    </span>
  );
}
