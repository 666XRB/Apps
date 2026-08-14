/** 分类服务 - 封装 Rust category_commands */
import { invokeCommand } from "./api";
import type { Category } from "../types/db";
import type {
  CreateCategoryInput,
  UpdateCategoryInput,
} from "../types/category";

export const categoryService = {
  list: () => invokeCommand<Category[]>("get_categories"),

  create: (input: CreateCategoryInput) =>
    invokeCommand<Category>("create_category", {
      item: {
        name: input.name,
        icon: input.icon ?? null,
        color: input.color ?? null,
      },
    }),

  update: (id: string, input: UpdateCategoryInput) => {
    const updates: Record<string, unknown> = {};
    if (input.name !== undefined) updates.name = input.name;
    if (input.icon !== undefined) updates.icon = input.icon;
    if (input.color !== undefined) updates.color = input.color;
    if (input.sortOrder !== undefined) updates.sortOrder = input.sortOrder;
    return invokeCommand<Category>("update_category", { id, updates });
  },

  remove: (id: string) => invokeCommand<void>("delete_category", { id }),

  reorder: (orderedIds: string[]) =>
    invokeCommand<void>("reorder_categories", {
      args: { orderedIds },
    }),
};
