/**
 * windowManager - 窗口管理
 *
 * 提供 toggleWebviewWindow(label)：切换窗口显示/隐藏
 *
 * 关键点：必须用 tauri.conf.json 里定义好的窗口配置，不能用空 config
 * - 空 config 创建的窗口会丢失所有配置（尺寸、装饰、透明等）
 * - 历史上出现过"设置窗口打开是全白"的问题，就是因为窗口被销毁后用空 config 重建
 *
 * 防止窗口被销毁的策略：
 * 1. onCloseRequested 拦截 → 改成 hide 而不是真的关闭
 * 2. 即使被销毁，createWithConfig 会用 tauri.conf.json 同款配置重建
 */
import { invoke } from "@tauri-apps/api/core";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { CloseRequestedEvent } from "@tauri-apps/api/window";
import type { WindowOptions } from "@tauri-apps/api/window";

/** 窗口配置（与 tauri.conf.json 一致） */
const WINDOW_CONFIGS: Record<string, WindowOptions> = {
  main: {
    title: "Apps",
    width: 820,
    height: 560,
    minWidth: 640,
    minHeight: 400,
    decorations: false,
    transparent: false,
    center: true,
    resizable: true,
    skipTaskbar: false,
    visible: true,
  },
  search: {
    title: "Apps Search",
    width: 560,
    height: 400,
    decorations: false,
    transparent: true,
    alwaysOnTop: true,
    center: true,
    resizable: false,
    skipTaskbar: true,
    visible: true,
  },
  settings: {
    title: "Apps - 设置",
    width: 720,
    height: 520,
    minWidth: 640,
    minHeight: 460,
    decorations: false,
    resizable: true,
    skipTaskbar: true,
    visible: true,
  },
};

/** 等待窗口就绪的最大毫秒数 */
const WAIT_TIMEOUT_MS = 1500;

/**
 * 记录已注册 close-拦截的窗口（WeakSet 不会阻止 GC）
 *
 * 关键：tauri.conf.json 里预创建的窗口**不会**经过 `created=true` 分支，
 * 但它们同样需要拦截 close 事件，否则用户按 × 后窗口会被真正销毁，
 * 之后 `getByLabel(label)` 永远返回 undefined，所有入口（快捷键/托盘/菜单）都失效。
 */
const closeHandlerRegistered = new WeakSet<WebviewWindow>();

/**
 * 给窗口注册"关闭 → 隐藏"的拦截器
 *
 * 必须 idempotent：重复注册安全（WeakSet 去重）
 * 必须对 tauri.conf.json 预创建的窗口也生效
 */
async function ensureCloseToHide(win: WebviewWindow, label: string) {
  if (closeHandlerRegistered.has(win)) return;
  closeHandlerRegistered.add(win);
  try {
    await win.onCloseRequested(async (event: CloseRequestedEvent) => {
      event.preventDefault();
      try {
        await win.hide();
        console.info(`[windowManager] ${label} close 拦截 → hide OK`);
      } catch (e) {
        console.warn(`[windowManager] ${label} close 拦截 → hide 失败:`, e);
      }
    });
    console.info(`[windowManager] ${label} close 拦截已注册`);
  } catch (e) {
    console.warn(`[windowManager] ${label} close 拦截注册失败:`, e);
  }
}

/**
 * 等待窗口完成创建
 * 解决"窗口刚创建就 show/focus 时 race condition"的问题
 */
async function waitForWindow(
  win: WebviewWindow,
  label: string,
): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < WAIT_TIMEOUT_MS) {
    // 通过监听 destroyed 判断是否创建失败
    try {
      const exists = await win.isVisible();
      // isVisible 抛错说明窗口还没准备好
      if (exists !== undefined) {
        // 多等 50ms 确保 webview 加载完
        await new Promise((r) => setTimeout(r, 50));
        return true;
      }
    } catch {
      // 窗口还没准备好，等一下
    }
    await new Promise((r) => setTimeout(r, 30));
  }
  console.warn(`[windowManager] 等待窗口 ${label} 就绪超时`);
  return false;
}

/**
 * 把窗口强制显示 + 聚焦
 *
 * 用 try/catch 包住每一步操作，避免"半成功"导致后续步骤被吞
 * 包含 4 步：
 *  1. unminimize  — 窗口可能处于最小化状态
 *  2. show         — 把窗口显示出来
 *  3. setFocus     — 抢焦点
 *  4. 不再调用 unminimize（前面已调过）
 *
 * 为什么单独抽出来？
 *  - 之前在 toggleWebviewWindow 中"show + setFocus + unminimize"三个调用都用了 try/catch 吞错
 *  - 如果其中一步失败（最常见的是 setFocus 在最小化时失败），
 *    调用方根本不知道发生了什么，窗口也没出来
 *  - 现在把所有步骤都打日志，失败有依据可查
 */
async function showAndFocus(
  win: WebviewWindow,
  label: string,
): Promise<boolean> {
  // **关键**：委托给 Rust 端的 `bring_window_to_front` 命令
  // Rust 在同一函数内**原子**完成 keybd_event + SetForegroundWindow + 释放 key
  // 100% 抢到前台，**不依赖 JS IPC 时序**（之前 setAlwaysOnTop+setFocus 是两个独立 IPC，不原子）
  //
  // 之前 JS 端的 setAlwaysOnTop trick 不可靠 —— Windows 前台锁定偶发卡死，
  // 用户报告"主窗口在任务栏闪一下就消失，桌面没显示"
  try {
    const success = await invoke<boolean>("bring_window_to_front", { label });
    if (success) {
      console.info(`[windowManager] ${label} 已在 Rust 侧抢到前台`);
    } else {
      console.warn(`[windowManager] ${label} Rust 抢前台返回 false，尝试 JS fallback`);
      await jsFallback(win, label);
    }
    return success;
  } catch (e) {
    console.error(`[windowManager] ${label} 调 bring_window_to_front 失败:`, e);
    return jsFallback(win, label);
  }
}

/**
 * JS fallback：仅在 Rust 命令失败时使用
 * 注意：setAlwaysOnTop(true) + setFocus() 是两个独立 IPC，不原子，可能失败
 */
async function jsFallback(
  win: WebviewWindow,
  label: string,
): Promise<boolean> {
  try {
    await win.unminimize();
  } catch {
    /* ignore */
  }
  try {
    await win.show();
  } catch (e) {
    console.error(`[windowManager] ${label} fallback show 失败:`, e);
    return false;
  }
  try {
    await win.setFocus();
  } catch (e) {
    console.warn(`[windowManager] ${label} fallback setFocus 失败:`, e);
  }
  return true;
}

/**
 * 切换窗口显示/隐藏
 *
 * - 如果窗口存在且可见 → 隐藏
 * - 如果窗口存在但不可见 → 显示并聚焦
 * - 如果窗口不存在 → 用 tauri.conf.json 同款配置创建
 */
export async function toggleWebviewWindow(
  label: keyof typeof WINDOW_CONFIGS,
): Promise<"created" | "shown" | "hidden" | "failed"> {
  let win = await WebviewWindow.getByLabel(label);
  let created = false;

  if (!win) {
    // 窗口不存在（被销毁了或第一次访问），用正确配置创建
    const config = WINDOW_CONFIGS[label];
    if (!config) {
      console.error(`[windowManager] 未知窗口: ${label}`);
      return "failed";
    }
    try {
      win = new WebviewWindow(label, config);
      created = true;
      console.info(`[windowManager] 已创建窗口 ${label}`);
    } catch (e) {
      console.error(`[windowManager] 创建窗口 ${label} 失败:`, e);
      return "failed";
    }

    const ok = await waitForWindow(win, label);
    if (!ok) {
      return "failed";
    }
  }

  // **关键**：对所有拿到的窗口都注册 close 拦截（包括 tauri.conf.json 预创建的）
  // 否则用户按 × 后窗口被真销毁 → 之后 getByLabel 永远 undefined
  await ensureCloseToHide(win, label);

  try {
    // 关键修复：isVisible 在刚创建的窗口上可能返回 undefined（不是 boolean）
    // 用 !== true 兜底，避免 isVisible 状态未知时走错分支
    const rawVisible = await win.isVisible().catch((e) => {
      console.warn(`[windowManager] ${label} isVisible 抛错:`, e);
      return false;
    });
    const visible = rawVisible === true;

    if (visible) {
      await win.hide();
      console.info(`[windowManager] ${label} 已隐藏`);
      return "hidden";
    } else {
      // 不可见（包括 undefined / false）→ 强制显示
      const ok = await showAndFocus(win, label);
      if (!ok) return "failed";
      return created ? "created" : "shown";
    }
  } catch (e) {
    console.error(`[windowManager] toggle ${label} 失败:`, e);
    return "failed";
  }
}

/**
 * 显示窗口（不切换）
 */
export async function showWebviewWindow(label: keyof typeof WINDOW_CONFIGS) {
  const r = await toggleWebviewWindow(label);
  return r === "hidden" ? await toggleWebviewWindow(label) : r;
}

/**
 * 隐藏窗口
 */
export async function hideWebviewWindow(label: keyof typeof WINDOW_CONFIGS) {
  const win = await WebviewWindow.getByLabel(label);
  if (win) {
    try {
      await win.hide();
    } catch (e) {
      console.warn(`[windowManager] hide ${label} 失败:`, e);
    }
  }
}
