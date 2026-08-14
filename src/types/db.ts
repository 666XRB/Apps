/**
 * Rust 命令的原始响应类型（camelCase 字段名）
 * Rust 端已通过 #[serde(rename_all = "camelCase")] 序列化
 */
import type { ItemType } from "./app-item";

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  sortOrder: number;
  isBuiltIn: number | boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppItem {
  id: string;
  categoryId: string;
  name: string;
  type: ItemType;
  path: string;
  iconPath: string;
  iconData: string | null;
  arguments: string;
  workingDir: string;
  sortOrder: number;
  isLocked: number | boolean;
  isPinned: number | boolean;
  /** 启动次数（用于搜索排序权重） */
  useCount: number;
  hotkey: string | null;
  batchPaths: string | string[];
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

export interface SearchHistoryEntry {
  id: string;
  query: string;
  selectedItemId: string | null;
  timestamp: string;
}
