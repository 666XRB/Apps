/**
 * 设置类型（与 Rust 端 Settings 对应）
 */
import type { SearchEngine } from "./search-engine";

/** 搜索模式 */
export type SearchMode = "colonkeyword" | "keywordonly";

/** 默认 shell */
export type ShellKind = "cmd" | "powershell";

export interface Settings {
  general: GeneralSettings;
  shortcuts: ShortcutSettings;
  appearance: AppearanceSettings;
  data: DataSettings;
  searchEngines: SearchEngine[];
}

export interface GeneralSettings {
  launchAtStartup: boolean;
  minimizeToTray: boolean;
  showInTaskbar: boolean;
  /**
   * 失焦时自动隐藏（按窗口粒度控制）
   *
   * 设计变更：从单一的 `blurOnLostFocus` 改为三个独立开关。
   * 原因：原字段只针对搜索框，主窗口/设置窗口没有这个能力。
   * 现在 user 可以为每个窗口单独配置（默认只搜索框开启，避免主窗口误关）。
   *
   * 真正的 hide 逻辑由 Rust 端 `on_window_event(Focused(false))` 统一处理。
   */
  hideMainOnBlur: boolean;
  hideSearchOnBlur: boolean;
  hideSettingsOnBlur: boolean;
  /**
   * 旧字段保留 + 反向映射到 `hideSearchOnBlur`，避免老用户设置被重置
   * 实际不再使用，写在 store update 时双向同步
   */
  blurOnLostFocus: boolean;
  hoverToSwitchCategory: boolean;
  hoverDelay: number;
  lockWindowSize: boolean;
  alwaysOnTop: boolean;
  /** 默认 shell（命令行模式使用） */
  defaultShell: ShellKind;
  /** 搜索模式 */
  searchMode: SearchMode;
  /** 默认搜索引擎 key */
  defaultSearchEngineKey: string;
  // ===== 窗口行为 =====
  /** 固定窗口位置（开启后不记忆窗口位置） */
  windowFixedPosition: boolean;
  /** 永远居中 */
  windowAlwaysCenter: boolean;
  /** 边缘吸附 */
  windowEdgeSnap: boolean;
  /** 停靠在桌面边缘时自动隐藏 */
  windowHideAtEdge: boolean;
}

export interface ShortcutSettings {
  searchShortcut: string;
  mainWindowShortcut: string;
  enabledGlobalShortcuts: boolean;
  /**
   * 快捷键模式
   * - `single`  单次按键：按一次组合键（默认）→ 切换窗口
   * - `double`  双击按键：双击 Ctrl 切换主窗口，双击 Alt 切换搜索框
   *   适合想避免组合键冲突、又不想占用大拇指按组合键的用户
   */
  mode: "single" | "double";
}

export type ThemeMode = "light" | "dark" | "system";
export type IconSize = "large" | "medium" | "small";
export type ViewMode = "grid" | "list";

export interface AppearanceSettings {
  theme: ThemeMode;
  iconSize: IconSize;
  viewMode: ViewMode;
  sidebarWidth: number;
  showInspectorBar: boolean;
  animationEnabled: boolean;
  /** 主窗口圆角（0~24px） */
  windowBorderRadius: number;
  /** 主窗口背景透明度（0.4~1.0） */
  windowOpacity: number;
  /** 搜索框圆角（0~24px） */
  searchBoxBorderRadius: number;
  /** 搜索框背景透明度（0.4~1.0） */
  searchBoxOpacity: number;
  /** 搜索框模糊强度（0~40px） */
  searchBoxBlur: number;
  /** 搜索框样式（5 种风格） */
  searchBoxStyle: SearchBoxStyle;
}

/** 搜索框风格（外观设置可切换） */
export type SearchBoxStyle =
  | "minimal" // 极简：纯透明 + 细线
  | "glass" // 玻璃：blur + 半透明白
  | "ios" // iOS 毛玻璃：纯净系统材质，无任何光晕
  | "aurora" // 极光：蓝绿紫渐变光晕 + 青蓝绿选中
  | "sunset" // 日落：暖紫粉渐变 + 金橙选中
  | "sakura"; // 樱花：浅粉白 + 粉红玫红选中

export interface DataSettings {
  autoBackup: boolean;
  backupInterval: number;
  lastBackupTime: string | null;
  dataPath: string;
}

export const DEFAULT_SETTINGS: Settings = {
  general: {
    launchAtStartup: false,
    minimizeToTray: true,
    showInTaskbar: true,
    // ===== 多窗口失焦隐藏 =====
    // 主窗口/设置窗口默认关闭（避免误关干扰用户工作流）
    // 搜索框默认开启（沿用旧 blurOnLostFocus 默认行为）
    hideMainOnBlur: false,
    hideSearchOnBlur: true,
    hideSettingsOnBlur: false,
    blurOnLostFocus: true, // 旧字段，与 hideSearchOnBlur 同步
    hoverToSwitchCategory: false,
    hoverDelay: 500,
    lockWindowSize: false,
    alwaysOnTop: false,
    defaultShell: "cmd",
    searchMode: "colonkeyword",
    defaultSearchEngineKey: "b",
    windowFixedPosition: false,
    windowAlwaysCenter: false,
    windowEdgeSnap: false,
    windowHideAtEdge: false,
  },
  shortcuts: {
    searchShortcut: "Ctrl+Alt+Space",
    mainWindowShortcut: "Ctrl+Shift+Space",
    enabledGlobalShortcuts: true,
    mode: "single",
  },
  appearance: {
    theme: "system",
    iconSize: "medium",
    viewMode: "grid",
    sidebarWidth: 220,
    showInspectorBar: true,
    animationEnabled: true,
    windowBorderRadius: 12,
    // ===== 关键：默认 100% 不透明 =====
    // 之前 0.78（78%）让用户看到的就是"半透明"，必须手动拖到 100% 才满
    // 用户痛点："默认 100% 但显示不是 100%"
    // 实际上 0.78 ≠ 1.0，但 UI 上一直显示 100% 因为之前没真正持久化
    windowOpacity: 1.0,
    searchBoxBorderRadius: 12,
    searchBoxOpacity: 0.45,
    searchBoxBlur: 40,
    searchBoxStyle: "glass" as SearchBoxStyle,
  },
  data: {
    autoBackup: true,
    backupInterval: 7,
    lastBackupTime: null,
    dataPath: "",
  },
  searchEngines: [
    { key: "g", name: "Google", description: "Google 搜索", urlTemplate: "https://www.google.com/search?q={q}", isBuiltIn: true },
    { key: "b", name: "Baidu", description: "百度搜索", urlTemplate: "https://www.baidu.com/s?wd={q}", isBuiltIn: true },
    { key: "bing", name: "Bing", description: "微软 Bing 搜索", urlTemplate: "https://www.bing.com/search?q={q}", isBuiltIn: true },
    { key: "so", name: "360", description: "360 搜索", urlTemplate: "https://www.so.com/s?q={q}", isBuiltIn: true },
    { key: "sogou", name: "Sogou", description: "搜狗搜索", urlTemplate: "https://www.sogou.com/web?query={q}", isBuiltIn: true },
  ],
};
