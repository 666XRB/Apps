/**
 * App - 根组件
 *
 * 根据当前 Tauri 窗口的 label 决定渲染哪个视图：
 * - main     → MainWindow
 * - search   → SearchPanel (HUD)
 * - settings → SettingsWindow
 *
 * 全局快捷键：
 * - Ctrl+Alt+Space  → 切换搜索面板
 * - Ctrl+Shift+Space → 切换主窗口
 * - Ctrl+W          → 关闭当前窗口（main / settings / search）
 */
import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { toggleWebviewWindow } from "./services/windowManager";
import { useSettingsStore } from "./stores/useSettingsStore";
import { useAppStore } from "./stores/useAppStore";
import { useAppearanceCssVars } from "./hooks/useAppearanceCssVars";
import { MainWindow } from "./features/main-window/MainWindow";
import { SearchPanel } from "./features/search/SearchPanel";
import { SettingsWindow } from "./features/settings/SettingsWindow";

type WindowKind = "main" | "search" | "settings" | "unknown";

function App() {
  const [kind, setKind] = useState<WindowKind>("unknown");
  const loadInitialData = useAppStore((s) => s.loadInitialData);

  // 实时把外观设置写入 CSS 变量
  useAppearanceCssVars();

  // 把当前窗口 kind 写到 body 上，让 CSS 给不同窗口应用不同圆角变量
  useEffect(() => {
    if (kind !== "unknown") {
      document.body.setAttribute("data-window-kind", kind);
    }
  }, [kind]);

  // ===== 1. 关闭事件拦截 + Ctrl+W 监听 =====
  useEffect(() => {
    const w = getCurrentWindow();
    const label = w.label as WindowKind;
    setKind(label);

    // 主窗口 / 设置窗口：拦截 close → 改 hide（保命）
    if (label === "main" || label === "settings") {
      w.onCloseRequested(async (event) => {
        event.preventDefault();
        try {
          await w.hide();
          console.info(`[App] ${label} close 拦截 → hide OK`);
        } catch (e) {
          console.warn(`[App] ${label} close 拦截 → hide 失败:`, e);
        }
      });
    }

    // Ctrl+W 关闭当前窗口（macOS 标准习惯）
    if (label === "main" || label === "settings" || label === "search") {
      const handler = (e: KeyboardEvent) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "w") {
          e.preventDefault();
          w.hide().catch((err) => {
            console.warn(`[App] ${label} Ctrl+W hide 失败:`, err);
          });
        }
      };
      window.addEventListener("keydown", handler);
      return () => window.removeEventListener("keydown", handler);
    }
  }, []);

  // ===== 2. 加载 settings + 监听 data-restored =====
  useEffect(() => {
    // 用一个 ref 标记"启动期"：在 listener 注册完成前的 N 毫秒内忽略事件
    // 解决"刚启动就改设置，事件在 listener 注册前发出去了"的竞态
    // （虽然概率低，但生产环境用户操作很快会触发）
    let ready = false;
    const readyAt = Date.now() + 1500; // 启动后 1.5s 内的事件也忽略（保守）

    // 加载 settings（每个窗口独立 JS 上下文，必须各自 load）
    useSettingsStore.getState().load().catch((e) => {
      console.warn("加载 settings 失败，使用默认值:", e);
    });

    // 监听全局 data-restored + settings:changed 事件
    // 关键：用 IIFE + await 让 listener 同步注册完再标记 ready
    (async () => {
      // 监听 data-restored（来自 Rust 端备份恢复 / 数据目录迁移）
      // 任何窗口都能收到 → 立即重读 useAppStore + useSettingsStore
      // 注意：restore_backup 恢复的是整个 db 文件，包括 settings_kv 表
      // 所以必须同时 reload settings，否则会出现"刚改的 settings 被恢复的旧数据覆盖"
      const unlistenData = await listen("data-restored", async () => {
        if (!ready || Date.now() < readyAt) return;
        console.info("[App] 收到 data-restored 事件，重读数据…");
        try {
          await loadInitialData();
          await useSettingsStore.getState().load();
        } catch (e) {
          console.error("data-restored 重读失败：", e);
        }
      });

      // 监听 settings:changed 事件（来自其他窗口的设置变更）
      // Tauri 各窗口是独立 JS 上下文，必须通过事件桥接
      // 没有这个事件，settings 窗口改了设置，search/main 窗口不会即时反应
      const unlistenSettings = await listen("settings:changed", async () => {
        if (!ready || Date.now() < readyAt) return;
        console.info("[App] 收到 settings:changed 事件，重读 settings…");
        try {
          await useSettingsStore.getState().load();
        } catch (e) {
          console.error("settings:changed 重读失败：", e);
        }
      });

      // listener 已就绪，标记 ready（之后事件才会真正处理）
      ready = true;

      // 保存 cleanup 引用到 window 上，effect cleanup 时用
      (window as unknown as { __tauri_unlistens?: Array<() => void> }).__tauri_unlistens = [
        unlistenData,
        unlistenSettings,
      ];
    })();

    return () => {
      const list = (window as unknown as { __tauri_unlistens?: Array<() => void> })
        .__tauri_unlistens;
      if (list) {
        for (const u of list) {
          try {
            u();
          } catch {
            /* noop */
          }
        }
        delete (window as unknown as { __tauri_unlistens?: Array<() => void> })
          .__tauri_unlistens;
      }
    };
  }, [loadInitialData]);

  // ===== 3. 监听 Rust 端键盘钩子发来的事件 + 文件监控事件 =====
  useEffect(() => {
    const unlistens: Array<() => void> = [];

    (async () => {
      try {
        const u = await listen("shortcut:search", async () => {
          console.info("[shortcut:search] 收到事件，切换搜索面板");
          await toggleWebviewWindow("search");
        });
        unlistens.push(u);
      } catch (e) {
        console.warn("监听 shortcut:search 失败：", e);
      }

      try {
        const u = await listen("shortcut:main", async () => {
          console.info("[shortcut:main] 收到事件，切换主窗口");
          await toggleWebviewWindow("main");
        });
        unlistens.push(u);
      } catch (e) {
        console.warn("监听 shortcut:main 失败：", e);
      }

      // ===== 订阅 useAppStore 的事件（file_watcher 推送） =====
      // 注意：每个窗口都订阅，但项目状态有 stores 隔离（其实 Zustand 是单例，
      // 但 useAppStore 在每个窗口是独立 module instance——这意味着 main 和 search
      // 窗口的 store 不共享）。
      // 因此 project:path-updated 必须每个窗口各自处理：
      // - main 窗口：调 refreshProjects 重读 DB
      // - search 窗口：调 refreshProjects 重读 DB
      // - settings 窗口：暂不直接展示项目，但保持订阅也没坏处
      try {
        const unlistenStore = await useAppStore
          .getState()
          .setupEventListeners();
        unlistens.push(unlistenStore);
      } catch (e) {
        console.warn("订阅 useAppStore 事件失败：", e);
      }
    })();

    return () => {
      for (const u of unlistens) {
        try {
          u();
        } catch {
          /* noop */
        }
      }
    };
  }, []);

  if (kind === "main") return <MainWindow />;
  if (kind === "search") return <SearchPanel />;
  if (kind === "settings") return <SettingsWindow />;

  return (
    <div
      className="flex h-full w-full items-center justify-center"
      style={{
        background: "var(--bg-primary)",
        color: "var(--text-tertiary)",
        fontSize: "13px",
      }}
    >
      <div className="flex flex-col items-center gap-2">
        <div className="text-lg">Apps</div>
        <div>正在加载…</div>
        <button
          type="button"
          onClick={async () => {
            try {
              await invoke("debug_emit_shortcut", {
                eventName: "shortcut:search",
              });
            } catch (e) {
              console.warn(e);
            }
          }}
          className="mt-4 rounded px-3 py-1 text-xs"
          style={{
            background: "var(--system-blue)",
            color: "#fff",
          }}
        >
          手动测试：触发搜索
        </button>
      </div>
    </div>
  );
}

export default App;
