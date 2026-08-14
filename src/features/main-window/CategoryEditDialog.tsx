/**
 * CategoryEditDialog - 新建/编辑分类的 Sheet 弹窗
 * macOS 风格：从顶部滑入，spring 动画 300ms
 */
import { useEffect, useState } from "react";
import type { Category } from "../../types/category";
import { useAppStore } from "../../stores/useAppStore";
import { toMessage } from "../../utils/error";

interface CategoryEditDialogProps {
  open: boolean;
  /** 传入即编辑模式 */
  category?: Category | null;
  onClose: () => void;
  onSaved?: (c: Category) => void;
}

const PRESET_COLORS = [
  "#007AFF",
  "#34C759",
  "#FF9500",
  "#FF3B30",
  "#AF52DE",
  "#5856D6",
  "#FF2D55",
  "#8E8E93",
];

const PRESET_ICONS = ["📁", "💼", "💻", "🎮", "💬", "🎨", "📚", "🛠️", "🌐", "🎵"];

export function CategoryEditDialog({
  open,
  category,
  onClose,
  onSaved,
}: CategoryEditDialogProps) {
  const { addCategory, updateCategory } = useAppStore();
  const isEdit = !!category;

  const [name, setName] = useState("");
  const [icon, setIcon] = useState("📁");
  const [color, setColor] = useState(PRESET_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName(category?.name ?? "");
      setIcon(category?.icon ?? "📁");
      setColor(category?.color ?? PRESET_COLORS[0]);
      setError(null);
      setSubmitting(false);
    }
  }, [open, category]);

  if (!open) return null;

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!name.trim()) {
      setError("名称不能为空");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (isEdit && category) {
        await updateCategory(category.id, { name, icon, color });
        onSaved?.({ ...category, name, icon, color });
      } else {
        const c = await addCategory({ name, icon, color });
        onSaved?.(c);
      }
      onClose();
    } catch (e) {
      setError(toMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-20"
      style={{ backgroundColor: "rgba(0, 0, 0, 0.4)" }}
      onClick={onClose}
    >
      <div
        className="animate-sheet-in w-[420px] max-w-[90vw] overflow-hidden rounded-lg shadow-lg"
        style={{
          backgroundColor: "var(--bg-primary)",
          color: "var(--text-primary)",
          boxShadow: "var(--shadow-lg)",
        }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
      >
        <form onSubmit={handleSubmit}>
          <div
            className="border-b border-border-subtle px-4 py-3 text-md font-semibold"
            style={{ color: "var(--text-primary)" }}
          >
            {isEdit ? "编辑分类" : "新建分类"}
          </div>

          <div className="space-y-4 p-4">
            {/* 名称 */}
            <div>
              <label className="mb-1 block text-xs" style={{ color: "var(--text-secondary)" }}>
                名称
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：开发工具"
                autoFocus
                className="w-full rounded-sm px-3 py-2 text-sm transition-base"
                style={{
                  backgroundColor: "var(--bg-secondary)",
                  color: "var(--text-primary)",
                }}
                onFocus={(e) => {
                  e.currentTarget.style.boxShadow = "0 0 0 2px var(--system-blue)";
                }}
                onBlur={(e) => {
                  e.currentTarget.style.boxShadow = "none";
                }}
              />
            </div>

            {/* 图标选择 */}
            <div>
              <label className="mb-1 block text-xs" style={{ color: "var(--text-secondary)" }}>
                图标
              </label>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_ICONS.map((emo) => (
                  <button
                    key={emo}
                    type="button"
                    onClick={() => setIcon(emo)}
                    className="flex h-8 w-8 items-center justify-center rounded-sm text-base transition-hover"
                    style={{
                      backgroundColor:
                        icon === emo ? "var(--selected)" : "var(--bg-secondary)",
                    }}
                  >
                    {emo}
                  </button>
                ))}
              </div>
            </div>

            {/* 颜色选择 */}
            <div>
              <label className="mb-1 block text-xs" style={{ color: "var(--text-secondary)" }}>
                颜色
              </label>
              <div className="flex flex-wrap gap-2">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className="h-6 w-6 rounded-full transition-base"
                    style={{
                      backgroundColor: c,
                      boxShadow:
                        color === c
                          ? `0 0 0 2px var(--bg-primary), 0 0 0 4px ${c}`
                          : "none",
                    }}
                    aria-label={c}
                  />
                ))}
              </div>
            </div>

            {error && (
              <div className="text-xs" style={{ color: "var(--system-red)" }}>
                {error}
              </div>
            )}
          </div>

          <div
            className="flex items-center justify-end gap-2 border-t border-border-subtle px-4 py-3"
            style={{ backgroundColor: "var(--bg-secondary)" }}
          >
            <button
              type="button"
              onClick={onClose}
              className="rounded-sm px-3 py-1.5 text-sm transition-hover"
              style={{ color: "var(--text-primary)" }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = "var(--hover)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = "transparent";
              }}
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-sm px-3 py-1.5 text-sm font-medium transition-hover disabled:opacity-60"
              style={{
                backgroundColor: "var(--system-blue)",
                color: "#ffffff",
              }}
            >
              {submitting ? "保存中…" : isEdit ? "保存" : "创建"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
