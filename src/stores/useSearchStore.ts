/** 搜索面板 Store - HUD 状态 */
import { create } from "zustand";

interface SearchState {
  query: string;
  selectedIndex: number;
  setQuery: (q: string) => void;
  setSelected: (i: number) => void;
  moveSelection: (delta: number, max: number) => void;
  reset: () => void;
}

export const useSearchStore = create<SearchState>((set, get) => ({
  query: "",
  selectedIndex: 0,
  setQuery: (q) => set({ query: q, selectedIndex: 0 }),
  setSelected: (i) => set({ selectedIndex: i }),
  moveSelection: (delta, max) => {
    const cur = get().selectedIndex;
    const next = Math.max(0, Math.min(max - 1, cur + delta));
    set({ selectedIndex: next });
  },
  reset: () => set({ query: "", selectedIndex: 0 }),
}));
