/** 项目 TS 类型，与 Rust AppItem 对应 */

export type ItemType = "application" | "file" | "folder" | "url" | "uwp";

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
  isLocked: boolean;
  isPinned: boolean;
  /** 启动次数（用于搜索排序权重） */
  useCount: number;
  hotkey: string | null;
  batchPaths: string[];
  createdAt: string;
  updatedAt: string;
  /** 最近一次启动时间（RFC3339） */
  lastUsedAt: string | null;
}

export interface CreateProjectInput {
  categoryId?: string;
  name: string;
  type: ItemType;
  path: string;
  arguments?: string;
  workingDir?: string;
  batchPaths?: string[];
}

export interface UpdateProjectInput {
  name?: string;
  categoryId?: string;
  path?: string;
  arguments?: string;
  workingDir?: string;
  isLocked?: boolean;
  isPinned?: boolean;
  iconPath?: string;
  iconData?: string | null;
  /** 注意：嵌套 Optional - undefined 表示不变，null 表示清空 */
  hotkey?: string | null;
  batchPaths?: string[];
}
