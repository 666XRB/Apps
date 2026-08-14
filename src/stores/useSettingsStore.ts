/** 设置 Store - 用户设置 + 同步到 Rust */
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { settingsService } from "../services/settingsService";
import { useThemeStore } from "./useThemeStore";
import { toMessage } from "../utils/error";
import {
  DEFAULT_SETTINGS,
  type Settings,
  type ThemeMode,
} from "../types/settings";

interface SettingsState {
  settings: Settings;
  isLoading: boolean;
  error: string | null;
  load: () => Promise<void>;
  update: (partial: Partial<Settings>) => Promise<void>;
  setTheme: (mode: ThemeMode) => Promise<void>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  isLoading: false,
  error: null,

  load: async () => {
    set({ isLoading: true, error: null });
    try {
      const s = await settingsService.get();
      set({ settings: s, isLoading: false });
      useThemeStore.getState().applyTheme(s.appearance.theme);
      // 启动时把后端 mode 同步到内存（防止后端默认/数据库存的值与前端不一致）
      try {
        await invoke("set_shortcut_mode", { mode: s.shortcuts.mode });
      } catch (e) {
        console.debug("启动时同步快捷键模式失败（可忽略）:", e);
      }
    } catch (e) {
      set({ error: toMessage(e), isLoading: false });
    }
  },

  update: async (partial) => {
    const prev = get().settings;
    const prevShortcuts = prev.shortcuts;
    const next: Settings = {
      ...prev,
      ...partial,
      general: { ...prev.general, ...(partial.general ?? {}) },
      shortcuts: { ...prev.shortcuts, ...(partial.shortcuts ?? {}) },
      appearance: {
        ...prev.appearance,
        ...(partial.appearance ?? {}),
      },
      data: { ...prev.data, ...(partial.data ?? {}) },
    };
    // 乐观更新
    set({ settings: next });
    try {
      const saved = await settingsService.update(next);
      set({ settings: saved });

      // ===== 快捷键设置变更 → 立即生效 =====
      // 不需要重启应用：前端只需要通知 Rust 端切换即可
      const shortcutsChanged =
        partial.shortcuts &&
        (partial.shortcuts.mode !== prevShortcuts.mode ||
          partial.shortcuts.enabledGlobalShortcuts !==
            prevShortcuts.enabledGlobalShortcuts ||
          partial.shortcuts.searchShortcut !== prevShortcuts.searchShortcut ||
          partial.shortcuts.mainWindowShortcut !==
            prevShortcuts.mainWindowShortcut);

      if (shortcutsChanged) {
        try {
          // 1) 切换开关
          await invoke("set_shortcuts_enabled", {
            enabled: saved.shortcuts.enabledGlobalShortcuts,
          });
          // 2) 切换模式（single/double）
          await invoke("set_shortcut_mode", {
            mode: saved.shortcuts.mode,
          });
          // 注：searchShortcut / mainWindowShortcut 在 single 模式下
          // 来自 settings.shortcuts.searchShortcut / mainWindowShortcut
          // 但目前 keyboard_hook.rs 写死了 Ctrl+Alt+Space / Ctrl+Shift+Space。
          // 当用户改动这两个值时，需要 Rust 端支持动态重新注册（不在本次范围）
        } catch (e) {
          console.warn("应用快捷键设置变更失败:", e);
        }
      }
    } catch (e) {
      // ===== 关键修复：失败时回滚到原值 =====
      // 否则用户拖滑块时 store 已经更新成 1.0，save 失败后 store 还停留在 1.0
      // 但 DB 仍是 0.78 → 下次 load 又是 0.78 → "设了不记忆"
      set({ settings: prev, error: toMessage(e) });
    }
  },

  setTheme: async (mode) => {
    await get().update({
      appearance: { ...get().settings.appearance, theme: mode },
    });
    useThemeStore.getState().applyTheme(mode);
  },
}));
