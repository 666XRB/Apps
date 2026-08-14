/**
 * CategoryPanel - 完整的分类面板
 *
 * - 列出全部 / 未分类 / 自定义分类
 * - 内置分类不可编辑/删除
 * - 右键自定义分类 → 编辑/删除
 * - 底部"+"按钮新建分类
 * - 支持把右侧项目拖到分类项上 → 自动移动到该分类
 */
import { useEffect, useState } from "react";
import {
  CATEGORY_ALL_ID,
  CATEGORY_UNCATEGORIZED_ID,
  type Category,
} from "../../types/category";
import { useAppStore } from "../../stores/useAppStore";
import { toMessage } from "../../utils/error";
import { SourceList } from "../../components/macos/SourceList";
import { CategoryContextMenu } from "./CategoryContextMenu";
import { CategoryEditDialog } from "./CategoryEditDialog";

interface ContextMenuState {
  x: number;
  y: number;
  category: Category;
}

/** 拖放时传递项目 id 的 dataTransfer key（自定义类型，避免和 text/uri-list 冲突） */
const DRAG_TYPE_PROJECT_IDS = "application/x-apps-project-ids";

export function CategoryPanel() {
  const {
    categories,
    projects,
    activeCategoryId,
    setActiveCategory,
    removeCategory,
    updateProject,
    refreshProjects,
    refreshCategories,
  } = useAppStore();

  const [editTarget, setEditTarget] = useState<Category | null | undefined>(undefined);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  /** 当前正在被拖放悬停的分类 id（用于高亮） */
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  // 全局 dragend 兜底：用户拖到 SourceList 外面松开时，
  // 不会触发任何 onDrop / onDragLeave → dropTargetId 会残留
  // 监听 document dragend 强制清空
  useEffect(() => {
    const onAnyDragEnd = () => setDropTargetId(null);
    document.addEventListener("dragend", onAnyDragEnd);
    return () => document.removeEventListener("dragend", onAnyDragEnd);
  }, []);

  const allCount = projects.length;
  const uncategorizedCount = projects.filter(
    (p) => !p.categoryId || p.categoryId === CATEGORY_UNCATEGORIZED_ID,
  ).length;

  const customCategories = categories.filter((c) => !c.isBuiltIn);

  const groups = [
    {
      items: [
        {
          id: CATEGORY_ALL_ID,
          label: "全部",
          icon: <span>📋</span>,
          badge: String(allCount),
        },
        {
          id: CATEGORY_UNCATEGORIZED_ID,
          label: "未分类",
          icon: <span>📁</span>,
          badge: String(uncategorizedCount),
        },
      ],
    },
    {
      title: "我的分类",
      items: customCategories.map((c) => ({
        id: c.id,
        label: c.name,
        icon: <span>{c.icon || "📂"}</span>,
        badge: String(projects.filter((p) => p.categoryId === c.id).length),
        // ★ 把分类的自定义颜色透传给 SourceList → 渲染成左侧彩色条
        color: c.color,
      })),
    },
  ];

  const handleContextMenu = (e: React.MouseEvent, categoryId: string) => {
    const cat = categories.find((c) => c.id === categoryId);
    if (!cat) return;
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({
      x: e.clientX,
      y: e.clientY,
      category: cat,
    });
  };

  const handleDelete = async (cat: Category) => {
    if (cat.isBuiltIn) return;
    if (
      !window.confirm(
        `确定删除分类「${cat.name}」吗？该分类下的项目会移入「未分类」。`,
      )
    )
      return;
    try {
      await removeCategory(cat.id);
    } catch (e) {
      window.alert(`删除失败：${toMessage(e)}`);
    }
  };

  /**
   * 处理项目拖放到分类：
   * 1. 读取 dataTransfer 中的项目 id 列表
   * 2. 过滤掉已经在目标分类的项目（避免无意义写库）
   * 3. 批量 updateProject 改 categoryId
   * 4. 完成后 reload 让侧栏计数和列表同步
   *
   * 注：同一分类下所有项"合并"到自身不会改变（跳过）。
   *     跨分类移动时源/目标是不同的，update 后会触发侧栏计数变化。
   */
  const handleItemDrop = async (targetCategoryId: string, e: React.DragEvent) => {
    setDropTargetId(null);
    const raw = e.dataTransfer.getData(DRAG_TYPE_PROJECT_IDS);
    if (!raw) return;
    let ids: string[];
    try {
      ids = JSON.parse(raw);
    } catch {
      ids = [];
    }
    if (ids.length === 0) return;

    // "全部"是虚拟分类，拖到"全部"等于"移到第一个用户分类或未分类"
    let realTarget = targetCategoryId;
    if (realTarget === CATEGORY_ALL_ID) {
      const first = customCategories[0];
      realTarget = first ? first.id : CATEGORY_UNCATEGORIZED_ID;
    }

    // 计算真正需要移动的项目（去掉已经在目标分类的）
    const toMove = projects.filter(
      (p) => ids.includes(p.id) && p.categoryId !== realTarget,
    );
    if (toMove.length === 0) {
      // 全部已经在目标分类了：仅切到该分类，让用户看到结果
      setActiveCategory(targetCategoryId);
      return;
    }

    let okCount = 0;
    for (const p of toMove) {
      try {
        await updateProject(p.id, { categoryId: realTarget });
        okCount++;
      } catch (e) {
        console.warn(`移动项目 [${p.id}] 失败：`, e);
      }
    }
    // 切到目标分类，让用户立即看到移动结果
    setActiveCategory(targetCategoryId);
    // 刷新 categories + projects 让侧栏计数同步
    // 改用精确 reload 而不是 loadInitialData —— 后者会重置 activeCategoryId
    // 把用户刚切到的目标分类又打回"全部"，体验非常差
    if (okCount > 0) {
      try {
        await Promise.all([refreshProjects(), refreshCategories()]);
      } catch (e) {
        console.warn("移动后 reload 失败：", e);
      }
    }
  };

  const handleItemDragOver = (id: string, e: React.DragEvent) => {
    // 检查 dataTransfer.types 是否包含我们的项目 id 类型
    // （Tauri 2 WebView 中 ondragover 时 types 可能已可读）
    if (e.dataTransfer.types.includes(DRAG_TYPE_PROJECT_IDS)) {
      setDropTargetId(id);
    }
  };

  const handleItemDragLeave = () => {
    // 拖到子元素上时 dragleave 会冒泡触发 → 不在这里清空
    // 真正的清空在 onDrop / onDragEnd（外层 useEffect 处理）
  };

  return (
    <>
      <div className="flex flex-1 flex-col">
        <div className="flex-1 overflow-hidden">
          <SourceList
            groups={groups}
            activeId={activeCategoryId}
            onSelect={setActiveCategory}
            onContextMenu={handleContextMenu}
            dropTargetId={dropTargetId}
            onItemDragOver={handleItemDragOver}
            onItemDragLeave={handleItemDragLeave}
            onItemDrop={handleItemDrop}
          />
        </div>

        {/* 底部新建分类按钮 */}
        <div
          className="shrink-0 border-t border-border-subtle px-2 py-1.5"
          style={{ backgroundColor: "var(--bg-sidebar)" }}
        >
          <button
            type="button"
            onClick={() => setEditTarget(null)}
            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-hover"
            style={{ color: "var(--text-secondary)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--hover)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <span>+</span>
            <span>新建分类</span>
          </button>
        </div>
      </div>

      {contextMenu && (
        <CategoryContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          category={contextMenu.category}
          onEdit={() => {
            setEditTarget(contextMenu.category);
            setContextMenu(null);
          }}
          onDelete={() => {
            handleDelete(contextMenu.category);
            setContextMenu(null);
          }}
          onClose={() => setContextMenu(null)}
        />
      )}

      <CategoryEditDialog
        open={editTarget !== undefined}
        category={editTarget ?? null}
        onClose={() => setEditTarget(undefined)}
      />
    </>
  );
}

/**
 * 暴露给 ProjectCard/ProjectListItem 使用的工具：
 * - DRAG_TYPE_PROJECT_IDS: dataTransfer key（导入到组件里用）
 * - startProjectDrag: 触发拖拽的统一入口（设置 dataTransfer + 视觉反馈）
 *
 * 单独 export 在这里，让 main-window 内的组件直接 import，避免循环依赖。
 */
export { DRAG_TYPE_PROJECT_IDS };
