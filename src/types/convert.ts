/**
 * Rust 端已经使用 #[serde(rename_all = "camelCase")] 序列化，
 * 所以 db.ts 已经和 Rust 输出一致。
 * 此处保留 convert 模块，主要做以下适配：
 * 1. batchPaths 可能是 JSON 字符串或数组，统一成数组
 * 2. isLocked / isPinned / isBuiltIn 可能是 0/1 或 boolean，统一成 boolean
 */
import type { Category as DbCategory } from "./db";
import type { AppItem as DbAppItem } from "./db";
import type { Category } from "./category";
import type { AppItem } from "./app-item";

export function toCategory(c: DbCategory): Category {
  return {
    id: c.id,
    name: c.name,
    icon: c.icon,
    color: c.color,
    sortOrder: c.sortOrder,
    isBuiltIn: Boolean(c.isBuiltIn),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  };
}

export function toAppItem(a: DbAppItem): AppItem {
  let batchPaths: string[] = [];
  try {
    if (typeof a.batchPaths === "string") {
      const parsed = JSON.parse(a.batchPaths);
      if (Array.isArray(parsed)) {
        batchPaths = parsed;
      }
    } else if (Array.isArray(a.batchPaths)) {
      batchPaths = a.batchPaths as unknown as string[];
    }
  } catch {
    batchPaths = [];
  }
  return {
    id: a.id,
    categoryId: a.categoryId,
    name: a.name,
    type: a.type as AppItem["type"],
    path: a.path,
    iconPath: a.iconPath ?? "",
    iconData: a.iconData ?? null,
    arguments: a.arguments,
    workingDir: a.workingDir,
    sortOrder: a.sortOrder,
    isLocked: Boolean(a.isLocked),
    isPinned: Boolean(a.isPinned),
    useCount: a.useCount ?? 0,
    hotkey: a.hotkey,
    batchPaths,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
    lastUsedAt: a.lastUsedAt,
  };
}
