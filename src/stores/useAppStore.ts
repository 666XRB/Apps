/** 主应用 Store - 分类 + 项目 + 选中状态 */
import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { categoryService } from "../services/categoryService";
import { projectService } from "../services/projectService";
import { toMessage } from "../utils/error";
import { toAppItem, toCategory } from "../types/convert";
import { CATEGORY_ALL_ID, type Category } from "../types/category";
import type { AppItem } from "../types/app-item";

/** Rust 端 file_watcher 推送的事件 payload */
interface ProjectPathUpdatedEvent {
  projectId: string;
  newPath: string;
  newName?: string | null;
}

interface AppStoreState {
  categories: Category[];
  projects: AppItem[];
  activeCategoryId: string | null;
  isLoading: boolean;
  error: string | null;

  // Actions
  loadInitialData: () => Promise<void>;
  refreshCategories: () => Promise<void>;
  refreshProjects: (categoryId?: string | null) => Promise<void>;
  setActiveCategory: (id: string) => void;

  // Category actions
  addCategory: (input: {
    name: string;
    icon?: string;
    color?: string;
  }) => Promise<Category>;
  updateCategory: (
    id: string,
    input: { name?: string; icon?: string; color?: string },
  ) => Promise<void>;
  removeCategory: (id: string) => Promise<void>;
  reorderCategories: (orderedIds: string[]) => Promise<void>;

  // Project actions
  addProject: (input: {
    categoryId?: string;
    name: string;
    type: AppItem["type"];
    path: string;
    arguments?: string;
    workingDir?: string;
  }) => Promise<AppItem>;
  updateProject: (
    id: string,
    input: {
      name?: string;
      categoryId?: string;
      path?: string;
      arguments?: string;
      workingDir?: string;
      isLocked?: boolean;
      isPinned?: boolean;
      iconPath?: string;
      iconData?: string | null;
      hotkey?: string | null;
    },
  ) => Promise<void>;
  removeProject: (id: string) => Promise<void>;
  /**
   * 强制删除（忽略 is_locked 标记），用于清理历史遗留的锁定项目
   */
  forceRemoveProject: (id: string) => Promise<void>;
  reorderProjects: (categoryId: string, orderedIds: string[]) => Promise<void>;

  /**
   * 订阅后端事件（file_watcher 等）
   *
   * 每个窗口的 App.tsx 启动时都要调一次：
   * - search 窗口：用户改 path 时也要实时反映
   * - main 窗口：自动响应文件移动
   * - settings 窗口：虽然不直接显示项目，但保持一致也无所谓
   *
   * listen() 内部已做幂等（同一个 channel 不会重复订阅），
   * 但 unlisten 函数还是返回了以便窗口卸载时释放。
   */
  setupEventListeners: () => Promise<() => void>;
}

/**
 * 并发锁：loadInitialData 进行中的 Promise
 *
 * 用于避免 React 19 StrictMode 双 mount / 多处同时调用导致的并发 IPC
 * （第二次直接 return 第一次的 Promise，不重复 invoke）
 */
let pendingLoad: Promise<void> | null = null;

export const useAppStore = create<AppStoreState>((set, get) => ({
  categories: [],
  projects: [],
  activeCategoryId: null,
  isLoading: false,
  error: null,

  /**
   * 启动时一次性加载所有数据
   *
   * 关键设计点（解决"启动永远空状态" bug）：
   * 1. **并发锁**：用 pendingLoad 缓存当前正在跑的 Promise。
   *    React 19 StrictMode 会双 mount，可能并发调两次 loadInitialData。
   *    没有锁时两次都 await → 两次 set → 最终一次赢，浪费一次 IPC。
   *    有锁后第二次直接 return 第一次的 Promise，不重复 IPC。
   *
   * 2. **失败重试**：Tauri 2 WebView 刚启动时，invoke channel 可能瞬间不可用
   *    （IPC 还没完成握手）。第一次 invoke 可能 silently fail 或 throw
   *    "channel not ready"。自动重试 2 次（间隔 150ms）覆盖绝大多数启动竞态。
   *    之前没有重试时：user 必须点"添加"按钮 → 关闭 → 触发 refreshProjects
   *    才能拿到数据（因为此时 IPC 已就绪）。这就是 user 报的"冗余刷新"bug。
   *
   * 3. **activeCategoryId 兜底**：第一次启动时 activeCategoryId 是 null，
   *    配合 `visibleProjects = projects.filter(p => p.categoryId === null)`
   *    会过滤掉所有项目（永远空）。所以 mount 后立即把 activeCategoryId
   *    设为 CATEGORY_ALL_ID，保证 visibleProjects === projects。
   *    （之前是 loadInitialData 完成后才设，mount 第一次渲染已经显示空状态。）
   *
   * 4. **保留当前 activeCategoryId**：loadInitialData 不再"总是"重置
   *    activeCategoryId 为 CATEGORY_ALL_ID —— 只在当前为 null 时才兜底。
   *    否则 user 在某个分类下添加项目 → ProjectDialog 关闭触发
   *    loadInitialData → 之前的实现会把 activeCategoryId 重置为"全部"
   *    → user 看不到刚加的项目，误以为"分类出问题"。
   */
  loadInitialData: async () => {
    // ===== 1. 并发锁：相同 promise 直接复用 =====
    const existing = pendingLoad as Promise<void> | null;
    if (existing) {
      console.info("[useAppStore] loadInitialData 已有进行中的请求，复用");
      return existing;
    }

    // 关键：记录调用时是否有 activeCategoryId。
    // 如果是 null（首次启动），最后 set 时兜底为 CATEGORY_ALL_ID。
    // 如果已有值（用户主动切换过），则**保留**，不被 load 重置。
    const wasActiveIdNull = get().activeCategoryId == null;

    const startTime = performance.now();
    console.info(
      `[useAppStore] loadInitialData 开始 (wasActiveIdNull=${wasActiveIdNull})`,
    );

    set({ isLoading: true, error: null });

    const run = async (): Promise<void> => {
      // 最多重试 5 次（共 6 次尝试） + 200ms 间隔 = 最多 1.2s 等待
      // 修复 "state not managed" race condition：
      // Vite dev 缓存命中时，webview 加载 JS 可能比 setup 闭包快
      // 此时 invoke get_categories 会失败，需要重试等到 app.manage() 完成
      // 之前是 3 次/150ms=450ms，setup 在某些环境下可能更慢
      // 增加到 6 次/200ms=1.2s，覆盖绝大多数情况
      // 配套：lib.rs 还会 emit "backend:ready" 事件，App.tsx 监听后才会触发 loadInitialData
      // **再次升级**：后端命令改用 AppHandle + get_or_wait（最多 5s 轮询）
      // → 理论上这条 retry 路径根本不会触发，但保留作为 defense in depth
      const MAX_ATTEMPTS = 6;
      const RETRY_DELAY_MS = 200;

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        let categories: Category[] = [];
        let projects: AppItem[] = [];
        let errorMsg: string | null = null;

        try {
          const rawCategories = await categoryService.list();
          categories = rawCategories.map(toCategory);
          console.info(
            `[useAppStore] loadInitialData [尝试 ${attempt}/${MAX_ATTEMPTS}] 加载了 ${categories.length} 个分类`,
          );
        } catch (e) {
          errorMsg = `分类加载失败：${toMessage(e)}`;
          // ===== 特别诊断 "state not managed" =====
          const rawMsg = typeof e === "string" ? e : (e as { message?: string })?.message ?? String(e);
          const isStateNotManaged = rawMsg.includes("state not managed");
          if (isStateNotManaged) {
            console.warn(
              `[useAppStore] [尝试 ${attempt}] ⚠️ 命中 "state not managed" race（说明后端 setup 闭包还没跑完）`,
              e,
            );
          } else {
            console.warn(
              `[useAppStore] loadInitialData [尝试 ${attempt}] category 失败：`,
              e,
            );
          }
        }

        try {
          const rawProjects = await projectService.list(null);
          projects = rawProjects.map(toAppItem);
          console.info(
            `[useAppStore] loadInitialData [尝试 ${attempt}/${MAX_ATTEMPTS}] 加载了 ${projects.length} 个项目`,
          );
        } catch (e) {
          const msg = `项目加载失败：${toMessage(e)}`;
          errorMsg = errorMsg ? `${errorMsg}\n${msg}` : msg;
          console.warn(
            `[useAppStore] loadInitialData [尝试 ${attempt}] project 失败：`,
            e,
          );
        }

        // 成功条件：至少有一个拿到了（即使有部分失败）
        // 如果 categories 和 projects 都是空（无错误）→ 数据库真的空，接受结果
        // 如果两次都失败 → 继续重试
        if (errorMsg === null || categories.length > 0 || projects.length > 0) {
          const elapsed = Math.round(performance.now() - startTime);
          console.info(
            `[useAppStore] loadInitialData 完成（attempt=${attempt}, 耗时=${elapsed}ms, categories=${categories.length}, projects=${projects.length}）`,
          );
          // 用函数式 set 读当前 activeCategoryId，避免被自己的重置覆盖
          // - wasActiveIdNull=true（首次启动）→ 兜底 CATEGORY_ALL_ID
          // - wasActiveIdNull=false（用户已选过分类）→ 保留原值，不打断用户上下文
          set((s) => ({
            categories,
            projects,
            activeCategoryId: wasActiveIdNull
              ? CATEGORY_ALL_ID
              : s.activeCategoryId,
            isLoading: false,
            error: errorMsg,
          }));
          return;
        }

        // 两次都失败，且没拿到任何数据 → 重试
        if (attempt < MAX_ATTEMPTS) {
          console.warn(
            `[useAppStore] loadInitialData 全部失败，${RETRY_DELAY_MS}ms 后重试…`,
          );
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        } else {
          // 最后一次也失败，把 error 透传（同样保留 activeCategoryId）
          const elapsed = Math.round(performance.now() - startTime);
          console.error(
            `[useAppStore] loadInitialData 全部 ${MAX_ATTEMPTS} 次尝试失败（耗时 ${elapsed}ms）`,
            errorMsg,
          );
          set((s) => ({
            categories,
            projects,
            activeCategoryId: wasActiveIdNull
              ? CATEGORY_ALL_ID
              : s.activeCategoryId,
            isLoading: false,
            error: errorMsg,
          }));
        }
      }
    };

    pendingLoad = run().finally(() => {
      pendingLoad = null;
    });
    return pendingLoad;
  },

  refreshCategories: async () => {
    const raw = await categoryService.list();
    set({ categories: raw.map(toCategory) });
  },

  refreshProjects: async (categoryId) => {
    const raw = await projectService.list(categoryId);
    set({ projects: raw.map(toAppItem) });
  },

  setActiveCategory: (id) => set({ activeCategoryId: id }),

  addCategory: async (input) => {
    const raw = await categoryService.create(input);
    const cat = toCategory(raw);
    set((s) => ({ categories: [...s.categories, cat] }));
    return cat;
  },

  updateCategory: async (id, input) => {
    const raw = await categoryService.update(id, input);
    set((s) => ({
      categories: s.categories.map((c) => (c.id === id ? toCategory(raw) : c)),
    }));
  },

  removeCategory: async (id) => {
    await categoryService.remove(id);
    set((s) => ({
      categories: s.categories.filter((c) => c.id !== id),
      activeCategoryId: s.activeCategoryId === id ? CATEGORY_ALL_ID : s.activeCategoryId,
    }));
  },

  reorderCategories: async (orderedIds) => {
    await categoryService.reorder(orderedIds);
    await get().refreshCategories();
  },

  addProject: async (input) => {
    const raw = await projectService.create(input);
    const item = toAppItem(raw);
    set((s) => ({ projects: [...s.projects, item] }));
    return item;
  },

  updateProject: async (id, input) => {
    const raw = await projectService.update(id, input);
    set((s) => ({
      projects: s.projects.map((p) => (p.id === id ? toAppItem(raw) : p)),
    }));
  },

  removeProject: async (id) => {
    await projectService.remove(id);
    set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }));
  },

  forceRemoveProject: async (id) => {
    await projectService.forceRemove(id);
    set((s) => ({ projects: s.projects.filter((p) => p.id !== id) }));
  },

  reorderProjects: async (categoryId, orderedIds) => {
    await projectService.reorder(categoryId, orderedIds);
    await get().refreshProjects();
  },

  /**
   * 订阅后端事件
   * 返回 unlisten 函数（调用可释放）
   */
  setupEventListeners: async () => {
    const unlistens: Array<() => void> = [];

    // ===== file_watcher：项目 path 自动更新 =====
    // 当用户在资源管理器里把文件改名/移动了，后端 notify watcher 抓到事件，
    // 配对成功后推送 { projectId, newPath } 给我们。
    // 我们直接 patch store 里的 projects 数组，让 UI 立刻反映。
    try {
      const u = await listen<ProjectPathUpdatedEvent>(
        "project:path-updated",
        (e) => {
          const { projectId, newPath, newName } = e.payload;
          console.info(
            `[useAppStore] 收到 path-updated 事件: ${projectId} → ${newPath}`,
          );
          set((s) => ({
            projects: s.projects.map((p) =>
              p.id === projectId
                ? {
                    ...p,
                    path: newPath,
                    name: newName ?? p.name,
                    updatedAt: new Date().toISOString(),
                  }
                : p,
            ),
          }));
        },
      );
      unlistens.push(u);
    } catch (e) {
      console.warn("订阅 project:path-updated 失败：", e);
    }

    // 返回 unlisten 集合（任一调用即可全部释放）
    return () => {
      for (const u of unlistens) {
        try {
          u();
        } catch (e) {
          console.warn("释放事件订阅失败：", e);
        }
      }
    };
  },
}));
