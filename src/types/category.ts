/** 分类 TS 类型，与 Rust Category 对应 */

export interface Category {
  id: string;
  name: string;
  icon: string;
  color: string;
  sortOrder: number;
  isBuiltIn: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCategoryInput {
  name: string;
  icon?: string;
  color?: string;
}

export interface UpdateCategoryInput {
  name?: string;
  icon?: string;
  color?: string;
  sortOrder?: number;
}

/** 内置分类 ID（与 Rust 端常量保持一致） */
export const CATEGORY_ALL_ID = "__all__";
export const CATEGORY_UNCATEGORIZED_ID = "__uncategorized__";
