/** 系统集成服务 - 调用 Rust sys_commands */
import { invokeCommand } from "./api";
import type { SearchEngine } from "../types/search-engine";

export interface AutoStartStatus {
  /** 注册表实际状态（true=已启用，false=已禁用） */
  enabled: boolean;
  /** 注册表里的 exe 绝对路径（无则空字符串） */
  path: string;
  /** 该路径下文件是否还存在（防止被 cargo clean 等情况清掉） */
  pathExists: boolean;
}

export async function getAutoStart(): Promise<boolean> {
  return invokeCommand<boolean>("get_auto_start");
}

/**
 * 设置开机自启动
 * @returns 实际写入后的状态（路径、是否还在）
 * @throws 注册表写入失败 / 路径不存在时抛 InvokeError
 */
export async function setAutoStart(enabled: boolean): Promise<AutoStartStatus> {
  return invokeCommand<AutoStartStatus>("set_auto_start", { enabled });
}

export async function createDesktopShortcut(args: {
  target: string;
  linkName: string;
  iconPath?: string;
  description?: string;
}): Promise<string> {
  return invokeCommand<string>("create_desktop_shortcut", args);
}

export async function launchUwp(aumid: string): Promise<void> {
  return invokeCommand<void>("launch_uwp", { aumid });
}

/**
 * 通过 shell: 协议打开 Windows 特殊文件夹
 * - "shell:common start menu"  公共开始菜单
 * - "shell:start menu"         当前用户的开始菜单
 * - "shell:downloads"          下载
 * - "shell:desktop"            桌面
 *
 * 用 explorer 启动，**不会闪黑窗口**
 */
export async function openShellUri(uri: string): Promise<void> {
  return invokeCommand<void>("open_shell_uri", { uri });
}

// ============================================================
// 浏览器搜索 + Shell 命令
// ============================================================

/**
 * 用指定搜索引擎打开浏览器搜索 query
 * @param engineKey 引擎 key（如 "g" / "b"），不传则用默认
 */
export async function browserSearch(
  query: string,
  engineKey?: string,
): Promise<void> {
  return invokeCommand<void>("open_browser_search", {
    query,
    engineKey,
  });
}

/**
 * 用用户配置的默认 shell 执行命令
 */
export async function runShellCommand(command: string): Promise<void> {
  return invokeCommand<void>("run_shell_command", { command });
}

// ============================================================
// 搜索引擎管理
// ============================================================

export async function listSearchEngines(): Promise<SearchEngine[]> {
  return invokeCommand<SearchEngine[]>("list_search_engines");
}

export async function saveSearchEngines(engines: SearchEngine[]): Promise<void> {
  return invokeCommand<void>("save_search_engines", { engines });
}

// ============================================================
// 窗口设置
// ============================================================

/**
 * 把 settings.general 中的窗口行为实时应用到指定窗口
 * （在 GeneralSettings 改完 toggle 后立即调用，让效果立竿见影）
 */
export async function applyWindowSettings(label: string): Promise<void> {
  return invokeCommand<void>("apply_window_settings", { label });
}
