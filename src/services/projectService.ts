/** 项目服务 - 封装 Rust project_commands */
import { invokeCommand } from "./api";
import type { AppItem } from "../types/db";
import type {
  CreateProjectInput,
  UpdateProjectInput,
} from "../types/app-item";

/** Rust 端 CreateProjectPayload 字段名：categoryId, type, path, arguments, workingDir, batchPaths (camelCase via #[serde(rename_all)]) */
function toCreatePayload(input: CreateProjectInput) {
  return {
    categoryId: input.categoryId ?? null,
    name: input.name,
    type: input.type,
    path: input.path,
    arguments: input.arguments ?? "",
    workingDir: input.workingDir ?? "",
    batchPaths: input.batchPaths ?? [],
  };
}

export const projectService = {
  list: (categoryId?: string | null) =>
    invokeCommand<AppItem[]>("get_projects", {
      categoryId: categoryId ?? null,
    }),

  create: (input: CreateProjectInput) =>
    invokeCommand<AppItem>("create_project", {
      item: toCreatePayload(input),
    }),

  update: (id: string, input: UpdateProjectInput) => {
    const updates: Record<string, unknown> = {};
    if (input.name !== undefined) updates.name = input.name;
    if (input.categoryId !== undefined) updates.categoryId = input.categoryId;
    if (input.path !== undefined) updates.path = input.path;
    if (input.arguments !== undefined) updates.arguments = input.arguments;
    if (input.workingDir !== undefined) updates.workingDir = input.workingDir;
    if (input.isLocked !== undefined) updates.isLocked = input.isLocked;
    if (input.isPinned !== undefined) updates.isPinned = input.isPinned;
    if (input.iconPath !== undefined) updates.iconPath = input.iconPath;
    if (input.iconData !== undefined) updates.iconData = input.iconData;
    // hotkey 是嵌套 Option：undefined=不变, null=清空, string=设值
    if (input.hotkey !== undefined) updates.hotkey = input.hotkey;
    if (input.batchPaths !== undefined) updates.batchPaths = input.batchPaths;
    return invokeCommand<AppItem>("update_project", { id, updates });
  },

  remove: (id: string) => invokeCommand<void>("delete_project", { id }),

  /**
   * 强制删除（忽略 is_locked 标记），用于清理历史遗留的锁定项目
   */
  forceRemove: (id: string) =>
    invokeCommand<void>("force_delete_project", { id }),

  /**
   * 以管理员身份启动（Windows 走 ShellExecuteExW + runas，会弹 UAC）
   */
  launchAsAdmin: (id: string) =>
    invokeCommand<void>("launch_app_as_admin", { id }),

  reorder: (categoryId: string, orderedIds: string[]) =>
    invokeCommand<void>("reorder_projects", {
      args: { categoryId, orderedIds },
    }),
};
