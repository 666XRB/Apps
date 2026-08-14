/** 主题 Store - 浅色 / 深色 / 跟随系统 */
import { create } from "zustand";
import type { ThemeMode } from "../types/settings";

interface ThemeState {
  theme: ThemeMode;
  resolvedTheme: "light" | "dark";
  setTheme: (mode: ThemeMode) => void;
  applyTheme: (mode: ThemeMode) => void;
}

const MEDIA_QUERY = "(prefers-color-scheme: dark)";

function applyToDocument(mode: ThemeMode) {
  if (mode === "system") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", mode);
  }
}

function resolveTheme(mode: ThemeMode): "light" | "dark" {
  if (mode === "system") {
    return window.matchMedia(MEDIA_QUERY).matches ? "dark" : "light";
  }
  return mode;
}

export function applyTheme(mode: ThemeMode) {
  applyToDocument(mode);
}

export const useThemeStore = create<ThemeState>((set) => {
  // 启动时监听系统主题变化
  if (typeof window !== "undefined" && window.matchMedia) {
    const mq = window.matchMedia(MEDIA_QUERY);
    mq.addEventListener("change", () => {
      const state = useThemeStore.getState();
      if (state.theme === "system") {
        set({ resolvedTheme: mq.matches ? "dark" : "light" });
        applyToDocument("system");
      }
    });
  }

  return {
    theme: "system",
    resolvedTheme: resolveTheme("system"),
    setTheme: (mode) => {
      applyToDocument(mode);
      set({ theme: mode, resolvedTheme: resolveTheme(mode) });
    },
    applyTheme: (mode) => {
      applyToDocument(mode);
      set({ theme: mode, resolvedTheme: resolveTheme(mode) });
    },
  };
});
