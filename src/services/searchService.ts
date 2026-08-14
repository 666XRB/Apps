/** 搜索服务 - 调用 Rust search_items / history 命令 */
import { invokeCommand } from "./api";
import type { AppItem } from "../types/app-item";
import type { SearchHistoryEntry } from "../types/db";

export interface SearchHit {
  item: AppItem;
  score: number;
  matchField: "name" | "category" | "path";
}

export interface SearchEmptyPayload {
  recent: { item: AppItem; lastUsedAt: string | null }[];
  history: SearchHistoryEntry[];
}

export type SearchPayload =
  | { kind: "results"; results: SearchHit[] }
  | ({ kind: "empty" } & SearchEmptyPayload);

/**
 * 调用 Rust search_items
 * - 空 query → 返回 { kind: "empty", recent, history }
 * - 有 query → 返回 { kind: "results", results }
 */
export async function searchItems(
  query: string,
  limit = 20,
): Promise<SearchPayload> {
  return invokeCommand<SearchPayload>("search_items", {
    args: { query, limit },
  });
}

export async function addSearchHistory(
  query: string,
  selectedItemId?: string,
): Promise<SearchHistoryEntry> {
  return invokeCommand<SearchHistoryEntry>("add_search_history", {
    args: {
      query,
      selectedItemId: selectedItemId ?? null,
    },
  });
}

export async function getSearchHistory(
  limit = 20,
): Promise<SearchHistoryEntry[]> {
  return invokeCommand<SearchHistoryEntry[]>("get_search_history", { limit });
}

export async function clearSearchHistory(): Promise<void> {
  return invokeCommand<void>("clear_search_history");
}
