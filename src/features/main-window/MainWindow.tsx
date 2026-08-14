/**
 * MainWindow - 主窗口（双栏布局）
 */
import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { Titlebar } from "../../components/macos/Titlebar";
import { Sidebar } from "../../components/macos/Sidebar";
import { Toolbar } from "../../components/macos/Toolbar";
import { InspectorBar } from "../../components/macos/InspectorBar";
import { EmptyState } from "../../components/common/EmptyState";
import { ConfirmDialog } from "../../components/common/ConfirmDialog";
import { useAppStore } from "../../stores/useAppStore";
import { toMessage } from "../../utils/error";
import { openShellUri } from "../../services/sysService";
import { getItemIcon } from "../../utils/fallbackIcons";
import { CategoryPanel } from "./CategoryPanel";
import { ProjectGrid } from "./ProjectGrid";
import { ProjectContextMenu } from "./ProjectContextMenu";
import { ProjectDialog } from "./ProjectDialog";
import { MoveToCategoryDialog } from "./MoveToCategoryDialog";
import { ViewSwitcher } from "./ViewSwitcher";
import { toggleWebviewWindow } from "../../services/windowManager";
import {
  CATEGORY_ALL_ID,
  CATEGORY_UNCATEGORIZED_ID,
} from "../../types/category";
import type { AppItem, ItemType } from "../../types/app-item";

/** 根据文件路径推断 ItemType */
function inferTypeFromPath(filePath: string): ItemType {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".url")) return "url";
  if (lower.endsWith(".lnk")) return "application";
  if (lower.endsWith(".exe") || lower.endsWith(".bat") || lower.endsWith(".cmd") || lower.endsWith(".msi")) {
    return "application";
  }
  // 其它都按 file 处理（文件夹在 drop 事件里通过 path 是否是目录来区分）
  return "file";
}

/** 从文件路径推导显示名（去扩展名） */
function inferNameFromPath(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean);
  const last = parts[parts.length - 1] ?? filePath;
  return last.replace(/\.(exe|lnk|msi|bat|cmd|url)$/i, "");
}

/** 工具栏操作按钮（选中项时显示） */
function ActionButton({
  title,
  label,
  onClick,
  danger,
}: {
  title: string;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition-hover"
      style={{
        backgroundColor: danger
          ? "rgba(255, 59, 48, 0.1)"
          : "var(--bg-tertiary)",
        color: danger ? "var(--system-red)" : "var(--text-primary)",
        border: `1px solid ${danger ? "rgba(255, 59, 48, 0.3)" : "transparent"}`,
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = danger
          ? "rgba(255, 59, 48, 0.18)"
          : "var(--hover)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = danger
          ? "rgba(255, 59, 48, 0.1)"
          : "var(--bg-tertiary)";
      }}
    >
      {label}
    </button>
  );
}

export function MainWindow() {
  const {
    categories,
    projects,
    activeCategoryId,
    loadInitialData,
    removeProject,
    forceRemoveProject,
    addProject,
    updateProject,
    isLoading,
    error: storeError,
  } = useAppStore();

  const [editTarget, setEditTarget] = useState<AppItem | null | undefined>(
    undefined,
  );
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    item: AppItem;
  } | null>(null);
  // 选中态（用于键盘 Delete / 工具栏删除按钮）
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // 待删除确认（避免误删）
  const [pendingDelete, setPendingDelete] = useState<AppItem | null>(null);

  // 待移动到分类（点右键"移动到分类..."时打开）
  const [pendingMove, setPendingMove] = useState<AppItem | null>(null);

  // OS 拖拽状态
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [dropHint, setDropHint] = useState<string | null>(null);

  useEffect(() => {
    // 启动时拉取项目 + 分类
    //
    // 解决"打开软件先看到空状态 2 秒才出数据"的体验问题。
    //
    // **之前为什么慢（已废弃的方案）**：
    // - 等后端 emit 的 `backend:ready` 事件
    //   实际场景下 webview 加载 JS 时事件往往已经发出去了，订阅永远等不到
    //   → 必须靠 2.5s 兜底 timeout → 用户看到 2 秒空状态
    // - loadInitialData 内部 6 次/200ms 重试
    //   在慢盘/冷启动时仍可能不够
    //
    // **现在的方案**（直接调，靠后端兜底）：
    // 后端 get_categories / get_projects / get_settings 已经改成
    // `AppHandle + get_or_wait`（最多 5s 轮询等 AppState 注册）
    // → 无论 webview 加载多快，命令体一定会在 AppState 就绪后跑
    // → 前端**根本不需要**等任何信号，mount 完直接调就行
    //
    // loadInitialData 内部仍保留 retry（处理 IPC 偶发抖动 / 临时网络问题）
    // 但属于 defense in depth，正常路径上不会触发
    console.info("[MainWindow] mount → 立即 loadInitialData（不等任何信号）");
    loadInitialData();
  }, [loadInitialData]);

  // 监听 OS 拖放事件（从资源管理器拖入文件）
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let isMounted = true;

    (async () => {
      try {
        const webview = getCurrentWebview();
        unlisten = await webview.onDragDropEvent(async (event) => {
          if (!isMounted) return;
          const payload = event.payload as
            | { type: "enter"; paths: string[]; position: { x: number; y: number } }
            | { type: "over"; position: { x: number; y: number } }
            | { type: "drop"; paths: string[]; position: { x: number; y: number } }
            | { type: "leave" };

          if (payload.type === "enter") {
            setIsDraggingOver(true);
            const count = payload.paths.length;
            setDropHint(count > 0 ? `松手导入 ${count} 个项目` : "松手导入");
          } else if (payload.type === "over") {
            // 保持显示
          } else if (payload.type === "leave") {
            setIsDraggingOver(false);
            setDropHint(null);
          } else if (payload.type === "drop") {
            setIsDraggingOver(false);
            setDropHint(null);
            const paths = payload.paths ?? [];
            if (paths.length === 0) return;

            // 决定目标分类：当前 active 分类（不是 ALL / UNCATEGORIZED 时使用）
            const targetCategoryId =
              activeCategoryId &&
              activeCategoryId !== CATEGORY_ALL_ID &&
              activeCategoryId !== CATEGORY_UNCATEGORIZED_ID
                ? activeCategoryId
                : CATEGORY_UNCATEGORIZED_ID;

            let createdCount = 0;
            for (const filePath of paths) {
              try {
                // 简单按扩展名初步判断；Rust 端 create_project 会做兜底：
                // - 路径实际是目录 → folder
                // - .exe/.msi/.bat/.cmd/.lnk → application
                // - .url → url
                const itemType: ItemType = inferTypeFromPath(filePath);

                const created = await addProject({
                  categoryId: targetCategoryId,
                  name: inferNameFromPath(filePath),
                  type: itemType,
                  path: filePath,
                  arguments: "",
                  workingDir: "",
                });
                createdCount++;

                // 异步提取图标
                if (itemType !== "url") {
                  invoke<string | null>("extract_icon", {
                    args: { filePath, force: false },
                  })
                    .then(async (iconData) => {
                      if (iconData) {
                        try {
                          await updateProject(created.id, { iconData });
                        } catch (e) {
                          console.warn("写入图标失败:", e);
                        }
                      }
                    })
                    .catch((e) => console.warn("图标提取失败:", e));
                }
              } catch (e) {
                console.warn(`拖入文件处理失败 [${filePath}]:`, e);
              }
            }

            if (createdCount > 0) {
              console.log(`已导入 ${createdCount} 个项目`);
            }
          }
        });
      } catch (e) {
        console.warn("监听 OS 拖放事件失败：", e);
      }
    })();

    return () => {
      isMounted = false;
      try {
        unlisten?.();
      } catch (e) {
        console.warn(e);
      }
    };
  }, [activeCategoryId, addProject, updateProject]);

  const visibleProjects =
    activeCategoryId === CATEGORY_ALL_ID
      ? projects
      : activeCategoryId === CATEGORY_UNCATEGORIZED_ID
        ? projects.filter(
            (p) => !p.categoryId || p.categoryId === CATEGORY_UNCATEGORIZED_ID,
          )
        : projects.filter((p) => p.categoryId === activeCategoryId);

  const titleById = (() => {
    if (activeCategoryId === CATEGORY_ALL_ID) return "全部应用";
    if (activeCategoryId === CATEGORY_UNCATEGORIZED_ID) return "未分类";
    return categories.find((c) => c.id === activeCategoryId)?.name ?? "";
  })();

  const handleLaunch = useCallback(async (item: AppItem) => {
    try {
      await invoke("launch_app", { id: item.id });
    } catch (e) {
      window.alert(`启动失败：${toMessage(e)}`);
    }
  }, []);

  const handleLaunchAsAdmin = useCallback(async (item: AppItem) => {
    try {
      await invoke("launch_app_as_admin", { id: item.id });
    } catch (e) {
      // UAC 取消不算 error，提示一下
      window.alert(`以管理员身份启动失败：${toMessage(e)}`);
    }
  }, []);

  // 键盘快捷键：Delete 删除选中项 / F2 重命名 / Enter 启动 / Ctrl+E 编辑
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // 只在主区域响应（输入框内不响应）
      const target = e.target as HTMLElement;
      if (target.tagName === "INPUT" || target.tagName === "TEXTAREA") return;

      if (!selectedId) {
        if (e.key === "Escape") {
          setContextMenu(null);
        }
        return;
      }
      const item = projects.find((p) => p.id === selectedId);
      if (!item) return;

      if (e.key === "Delete") {
        e.preventDefault();
        handleDelete(item);
      } else if (e.key === "F2") {
        e.preventDefault();
        setEditTarget(item);
      } else if (e.key === "Enter" && !(e.ctrlKey || e.metaKey || e.altKey)) {
        e.preventDefault();
        if (e.shiftKey) {
          handleLaunchAsAdmin(item);
        } else {
          handleLaunch(item);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === "e" && !e.shiftKey) {
        e.preventDefault();
        setEditTarget(item);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "Enter") {
        e.preventDefault();
        handleLaunchAsAdmin(item);
      } else if (e.key === "Escape") {
        setSelectedId(null);
        setContextMenu(null);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, projects]);
  const handleContextMenu = useCallback(
    (e: React.MouseEvent, item: AppItem) => {
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, item });
    },
    [],
  );

  // 全局 contextmenu 兜底：Tauri 2 transparent 窗口下 React 的 onContextMenu 偶尔不触发
  // 监听 document 上的原生 contextmenu 事件，找到带 [data-project-id] 的祖先节点
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const card = target.closest("[data-project-id]") as HTMLElement | null;
      if (!card) return;
      const id = card.dataset.projectId;
      if (!id) return;
      const item = projects.find((p) => p.id === id);
      if (!item) return;
      e.preventDefault();
      e.stopPropagation();
      setContextMenu({ x: e.clientX, y: e.clientY, item });
    };
    document.addEventListener("contextmenu", handler);
    return () => document.removeEventListener("contextmenu", handler);
  }, [projects]);

  const handleTogglePin = useCallback(
    async (item: AppItem) => {
      try {
        await updateProject(item.id, { isPinned: !item.isPinned });
      } catch (e) {
        window.alert(`操作失败：${toMessage(e)}`);
      }
    },
    [updateProject],
  );

  // 删除：先弹自定义确认对话框（避免误删）
  // - 锁定项直接走 forceRemove（右键菜单"强制解锁并删除"已经二次确认过）
  // - 普通项弹 ConfirmDialog，必须输入项目名才能确认
  const handleDelete = useCallback(
    async (item: AppItem, force = false) => {
      // 锁定项且 force=true：直接走（右键菜单已二次确认）
      if (item.isLocked && force) {
        try {
          await forceRemoveProject(item.id);
        } catch (e) {
          window.alert(`强制删除失败：${toMessage(e)}`);
        }
        return;
      }
      // 其它情况：弹确认对话框
      setPendingDelete(item);
    },
    [forceRemoveProject],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!pendingDelete) return;
    const item = pendingDelete;
    setPendingDelete(null);
    try {
      await removeProject(item.id);
    } catch (e) {
      window.alert(`删除失败：${toMessage(e)}`);
    }
  }, [pendingDelete, removeProject]);

  // 移动到分类：弹 MoveToCategoryDialog 让用户选目标分类
  // （真正的 update + reload 在 MoveToCategoryDialog 内部完成）
  const handleMove = useCallback((item: AppItem) => {
    setPendingMove(item);
  }, []);

  const handleCloseMoveDialog = useCallback(() => {
    setPendingMove(null);
  }, []);

  const handleOpenSettings = useCallback(async () => {
    await toggleWebviewWindow("settings");
  }, []);

  /**
   * 打开 Windows「公共开始菜单」文件夹
   * - 隐藏执行（explorer 是常驻 GUI 进程，不会闪黑窗）
   * - 用户可在这里看到/双击所有用户安装的 .lnk 快捷方式
   * - 物理路径：C:\ProgramData\Microsoft\Windows\Start Menu\Programs
   */
  const handleOpenStartMenu = useCallback(async () => {
    try {
      await openShellUri("shell:common start menu");
    } catch (e) {
      window.alert(`打开开始菜单失败：${toMessage(e)}`);
    }
  }, []);

  return (
    <div
      className="flex h-full w-full flex-col overflow-hidden"
      style={{
        // 主窗口外观由 CSS 变量驱动（在外观设置里调）
        // 圆角由 body[data-window-kind] 在 globals.css 中处理（WebView2 transparent 模式下能切出真圆角窗口）
        backgroundColor: `color-mix(in srgb, var(--bg-primary) calc(var(--window-opacity, 0.78) * 100%), transparent)`,
        color: "var(--text-primary)",
      }}
    >
      <Titlebar title="Apps" />

      <div className="flex min-h-0 flex-1">
        <Sidebar>
          <CategoryPanel />
        </Sidebar>

        <main className="flex min-w-0 flex-1 flex-col">
          <Toolbar>
            <div className="text-sm" style={{ color: "var(--text-secondary)" }}>
              {titleById || "—"}
            </div>
            <div className="flex items-center gap-2">
              {/* 选中项的操作按钮组（右键菜单失效时的兜底入口） */}
              {selectedId && (() => {
                const item = projects.find((p) => p.id === selectedId);
                if (!item) return null;
                return (
                  <>
                    <ActionButton
                      title="编辑选中项 (Ctrl+E)"
                      label="编辑"
                      onClick={() => setEditTarget(item)}
                    />
                    <ActionButton
                      title="以管理员身份运行 (Ctrl+Shift+Enter)"
                      label="管理员"
                      onClick={() => handleLaunchAsAdmin(item)}
                    />
                    <ActionButton
                      title="删除选中项 (Del)"
                      label="删除"
                      danger
                      onClick={() => handleDelete(item)}
                    />
                    <span
                      className="mx-1 h-4 w-px"
                      style={{ backgroundColor: "var(--border-subtle)" }}
                    />
                  </>
                );
              })()}

              <span
                className="text-xs"
                style={{ color: "var(--text-tertiary)" }}
              >
                {visibleProjects.length} 个项目
              </span>
              <ViewSwitcher />
              <button
                type="button"
                onClick={handleOpenStartMenu}
                title="打开开始菜单文件夹（隐藏执行）"
                aria-label="开始菜单"
                className="flex h-7 w-7 items-center justify-center rounded transition-hover"
                style={{ color: "var(--text-secondary)" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--hover)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "transparent";
                }}
              >
                {/* 文件夹图标 */}
                <svg
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M2 4.5a1 1 0 0 1 1-1h3.2a1 1 0 0 1 .8.4l.8 1.2H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V4.5z" />
                </svg>
              </button>
              <button
                type="button"
                onClick={handleOpenSettings}
                title="设置"
                aria-label="设置"
                className="flex h-7 w-7 items-center justify-center rounded transition-hover"
                style={{ color: "var(--text-secondary)" }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = "var(--hover)";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = "transparent";
                }}
              >
                <svg
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="8" cy="8" r="2.2" />
                  <path d="M8 1.5v2 M8 12.5v2 M1.5 8h2 M12.5 8h2 M3.3 3.3l1.4 1.4 M11.3 11.3l1.4 1.4 M3.3 12.7l1.4-1.4 M11.3 4.7l1.4-1.4" />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="flex items-center gap-1 rounded-sm px-2.5 py-1 text-sm font-medium transition-hover"
                style={{
                  backgroundColor: "var(--system-blue)",
                  color: "#ffffff",
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.opacity = "0.85";
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.opacity = "1";
                }}
              >
                <span>+</span>
                <span>添加</span>
              </button>
            </div>
          </Toolbar>

          <div
            className="relative flex-1 overflow-y-auto p-4"
            style={{
              // OS 拖拽高亮
              outline: isDraggingOver
                ? "2px dashed var(--system-blue)"
                : "none",
              outlineOffset: "-8px",
              backgroundColor: isDraggingOver
                ? "rgba(0, 122, 255, 0.05)"
                : "transparent",
              transition: "background-color 120ms ease",
            }}
          >
            {isDraggingOver && (
              <div
                className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
                style={{ color: "var(--system-blue)" }}
              >
                <div
                  className="rounded-lg px-6 py-4 text-base font-medium shadow-lg"
                  style={{
                    backgroundColor: "var(--bg-primary)",
                    border: "1px solid var(--system-blue)",
                  }}
                >
                  {dropHint ?? "松手导入"}
                </div>
              </div>
            )}

            {isLoading ? (
              <EmptyState title="加载中…" description="正在读取本地数据库" />
            ) : visibleProjects.length === 0 && storeError ? (
              // ===== 关键：有错误且无项目 → 明确显示"加载失败"，避免误以为"没有项目" =====
              // 之前这种 case 直接显示"还没有项目"（误导用户去添加一个）
              <EmptyState
                icon={<span>⚠️</span>}
                title="加载失败"
                description={storeError}
                action={
                  <button
                    type="button"
                    onClick={() => loadInitialData()}
                    className="rounded-sm px-4 py-1.5 text-sm font-medium"
                    style={{
                      backgroundColor: "var(--system-blue)",
                      color: "#ffffff",
                    }}
                  >
                    重试
                  </button>
                }
              />
            ) : visibleProjects.length === 0 ? (
              <EmptyState
                icon={<span>📦</span>}
                title="还没有项目"
                description='点击右上角"添加"按钮添加，或直接从资源管理器拖入快捷方式 / 程序 / 文件夹到此处'
                action={
                  <button
                    type="button"
                    onClick={() => setEditTarget(null)}
                    className="rounded-sm px-4 py-1.5 text-sm font-medium"
                    style={{
                      backgroundColor: "var(--system-blue)",
                      color: "#ffffff",
                    }}
                  >
                    添加应用
                  </button>
                }
              />
            ) : (
              <ProjectGrid
                items={visibleProjects}
                onLaunch={handleLaunch}
                onContextMenu={handleContextMenu}
                selectedId={selectedId}
                onSelect={setSelectedId}
              />
            )}
          </div>
        </main>
      </div>

      <InspectorBar>
        <span>共 {projects.length} 个项目</span>
        <span>{titleById}</span>
      </InspectorBar>

      {contextMenu && (
        <ProjectContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          item={contextMenu.item}
          onLaunch={handleLaunch}
          onLaunchAsAdmin={handleLaunchAsAdmin}
          onEdit={(it) => setEditTarget(it)}
          onRename={(it) => setEditTarget(it)}
          onTogglePin={handleTogglePin}
          onMove={handleMove}
          onDelete={handleDelete}
          onClose={() => setContextMenu(null)}
        />
      )}

      <MoveToCategoryDialog
        open={pendingMove !== null}
        item={pendingMove}
        categories={categories}
        onClose={handleCloseMoveDialog}
      />

      <ProjectDialog
        open={editTarget !== undefined}
        item={editTarget}
        defaultCategoryId={
          activeCategoryId &&
            activeCategoryId !== CATEGORY_ALL_ID &&
            activeCategoryId !== CATEGORY_UNCATEGORIZED_ID
            ? activeCategoryId
            : undefined
        }
        onClose={() => {
          setEditTarget(undefined);
          // 关闭 ProjectDialog 后**不再**调用 loadInitialData：
          // 1. addProject / updateProject 内部已经 setState 同步更新了 projects
          // 2. extract_icon 后跟的 updateProject 也会 setState（icon 异步更新）
          // 3. 旧实现调 loadInitialData 会重置 activeCategoryId → 切回"全部"
          //    → user 看不到刚才添加的项目，误以为"分类出问题"
          // 如果以后真的有"必须 reload"的场景，改用 refreshProjects + refreshCategories
          // 而不是 loadInitialData（后者会破坏用户当前的分类上下文）
        }}
      />

      {/* 删除确认对话框（避免误删） */}
      <ConfirmDialog
        open={pendingDelete !== null}
        title={pendingDelete?.isLocked ? "强制解锁并删除" : "删除项目"}
        danger
        cancelByDefault
        requireTyping={pendingDelete?.name ?? false}
        confirmLabel={pendingDelete?.isLocked ? "强制删除" : "删除"}
        message={
          <>
            你即将删除
            <strong style={{ color: "var(--text-primary)" }}>
              {" "}
              「{pendingDelete?.name}」{" "}
            </strong>
            ，此操作无法撤销。
          </>
        }
        details={
          pendingDelete && (
            <div className="flex items-center gap-3">
              <div
                className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md"
                style={{ backgroundColor: "var(--bg-secondary)" }}
              >
                <img
                  src={getItemIcon(pendingDelete)}
                  alt=""
                  className="h-full w-full object-contain"
                  draggable={false}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className="truncate text-sm font-medium"
                  style={{ color: "var(--text-primary)" }}
                >
                  {pendingDelete.name}
                </div>
                <div
                  className="truncate text-2xs"
                  style={{ color: "var(--text-tertiary)" }}
                  title={pendingDelete.path}
                >
                  {pendingDelete.path}
                </div>
                <div className="mt-1 flex items-center gap-1.5">
                  <TypeBadge type={pendingDelete.type} />
                  {pendingDelete.isPinned && (
                    <span
                      className="rounded px-1.5 py-0.5 text-2xs"
                      style={{
                        backgroundColor: "rgba(255, 204, 0, 0.15)",
                        color: "var(--system-yellow)",
                      }}
                    >
                      📌 已置顶
                    </span>
                  )}
                  {pendingDelete.isLocked && (
                    <span
                      className="rounded px-1.5 py-0.5 text-2xs"
                      style={{
                        backgroundColor: "rgba(255, 59, 48, 0.15)",
                        color: "var(--system-red)",
                      }}
                    >
                      🔒 锁定
                    </span>
                  )}
                </div>
              </div>
            </div>
          )
        }
        onCancel={() => setPendingDelete(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}

/** 类型徽章 */
function TypeBadge({ type }: { type: ItemType }) {
  const map: Record<ItemType, { label: string; color: string }> = {
    application: { label: "应用程序", color: "var(--system-blue)" },
    folder: { label: "文件夹", color: "var(--system-blue)" },
    url: { label: "网址", color: "var(--system-purple)" },
    file: { label: "文件", color: "var(--system-green)" },
    uwp: { label: "UWP", color: "var(--system-teal)" },
  };
  const info = map[type] ?? { label: type, color: "var(--text-secondary)" };
  return (
    <span
      className="rounded px-1.5 py-0.5 text-2xs"
      style={{
        backgroundColor: "var(--bg-tertiary)",
        color: info.color,
      }}
    >
      {info.label}
    </span>
  );
}
