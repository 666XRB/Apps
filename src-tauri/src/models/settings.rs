//! 设置数据模型
use serde::{Deserialize, Serialize};

use super::search_engine::{builtin_engines, SearchEngine};

/// 搜索模式
/// - `ColonKeyword` : "冒号 + 关键字 + 空格"  → 例: `g hello` 直接 Google
/// - `KeywordOnly`  : "关键字 + 空格"          → 例: `google hello` 走 Google
///
/// 两种模式区别：
/// - ColonKeyword：只能输入引擎的 **key**（短码），如 `g`、`b`
/// - KeywordOnly ：可以输入 **key** 或 **name**（全名），如 `google`、`g`、`Baidu`
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SearchMode {
    /// 冒号 + 关键字 + 空格（推荐，输入最少）
    ColonKeyword,
    /// 关键字 + 空格（可输入 key 或 name）
    KeywordOnly,
}

impl Default for SearchMode {
    fn default() -> Self {
        Self::ColonKeyword
    }
}

/// 默认 shell
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ShellKind {
    Cmd,
    PowerShell,
}

impl Default for ShellKind {
    fn default() -> Self {
        Self::Cmd
    }
}

impl ShellKind {
    #[allow(dead_code)]
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Cmd => "cmd",
            Self::PowerShell => "powershell",
        }
    }

    pub fn from_str(s: &str) -> Self {
        match s.to_lowercase().as_str() {
            "powershell" | "pwsh" => Self::PowerShell,
            _ => Self::Cmd,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub general: GeneralSettings,
    pub shortcuts: ShortcutSettings,
    pub appearance: AppearanceSettings,
    pub data: DataSettings,
    /// 搜索引擎列表（用户可编辑）
    #[serde(default)]
    pub search_engines: Vec<SearchEngine>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneralSettings {
    pub launch_at_startup: bool,
    pub minimize_to_tray: bool,
    pub show_in_taskbar: bool,
    // ===== 多窗口失焦隐藏（按窗口粒度） =====
    /// 主窗口失焦时自动隐藏
    #[serde(default)]
    pub hide_main_on_blur: bool,
    /// 搜索面板失焦时自动隐藏
    #[serde(default = "default_true")]
    pub hide_search_on_blur: bool,
    /// 设置窗口失焦时自动隐藏
    #[serde(default)]
    pub hide_settings_on_blur: bool,
    /// 旧字段（保留兼容），与 hide_search_on_blur 同步
    #[serde(default = "default_true")]
    pub blur_on_lost_focus: bool,
    pub hover_to_switch_category: bool,
    pub hover_delay: u32,
    pub lock_window_size: bool,
    pub always_on_top: bool,
    /// 默认 shell（命令行模式使用）
    #[serde(default)]
    pub default_shell: String,
    /// 搜索模式（冒号式 / 关键字式）
    #[serde(default)]
    pub search_mode: SearchMode,
    /// 默认搜索引擎 key
    #[serde(default = "default_search_engine_key")]
    pub default_search_engine_key: String,
    // ===== 窗口行为 =====
    /// 固定窗口位置（开启后不记忆窗口位置）
    #[serde(default)]
    pub window_fixed_position: bool,
    /// 永远居中
    #[serde(default)]
    pub window_always_center: bool,
    /// 边缘吸附（贴边后窗口自动收起为贴边模式）
    #[serde(default)]
    pub window_edge_snap: bool,
    /// 停靠在桌面边缘时自动隐藏（鼠标移走隐藏，移到边缘显示）
    #[serde(default)]
    pub window_hide_at_edge: bool,
}

fn default_true() -> bool {
    true
}

fn default_search_engine_key() -> String {
    "b".to_string() // 默认 Baidu
}

/// 快捷键模式
/// - `Single`  : 单次按键（默认）——按一次组合键即触发
/// - `Double`  : 双击按键 ——双击 Ctrl 唤出主窗口，双击 Alt 唤出搜索框
///
/// 为什么需要 Double 模式？
/// - Windows 注册 Ctrl+Space / Alt+Space 这种"单修饰键+普通键"会被系统保留
/// - 想避开系统保留键的冲突、又不想用"小拇指按组合键"时，双击修饰键很顺手
/// - 比如：双击 Ctrl 唤主窗口（类似 Spotlight），双击 Alt 唤搜索
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ShortcutMode {
    Single,
    Double,
}

impl Default for ShortcutMode {
    fn default() -> Self {
        // 默认 Single —— 与旧版行为完全一致，老用户无感升级
        Self::Single
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutSettings {
    pub search_shortcut: String,
    pub main_window_shortcut: String,
    pub enabled_global_shortcuts: bool,
    /// 快捷键模式（单次 / 双击）
    #[serde(default)]
    pub mode: ShortcutMode,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    Light,
    Dark,
    System,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum IconSize {
    Large,
    Medium,
    Small,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ViewMode {
    Grid,
    List,
}

/// 搜索框外观风格（6 种主题，每个主题自带独立选中色）
/// - Minimal : 极简（纯透明 + 细线，浅灰选中）
/// - Glass   : 玻璃（blur + 半透明白，系统蓝选中）
/// - Ios     : iOS 毛玻璃（iOS 系统材质，纯白半透选中）
/// - Aurora  : 极光（深蓝紫渐变 + 蓝绿光晕，青蓝绿选中）
/// - Sunset  : 日落（暖紫粉渐变 + 金边，金橙选中）
/// - Sakura  : 樱花（浅粉白 + 粉边，粉红玫红选中）
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum SearchBoxStyle {
    Minimal,
    /// 玻璃：包含对老版本 `spotlight` / `terminal` / `neon` 的兼容映射，
    /// 避免老用户升级后反序列化失败导致启动崩溃
    #[serde(alias = "spotlight", alias = "terminal", alias = "neon")]
    Glass,
    /// iOS 毛玻璃：参考 iOS 16+ 系统材质设计，纯净模糊 + 极淡投影，无任何光晕
    Ios,
    /// 极光：深蓝紫渐变 + 蓝绿光晕边框 + 青蓝绿选中
    Aurora,
    /// 日落：暖紫粉渐变 + 金边 + 金橙选中
    Sunset,
    /// 樱花：浅粉白 + 粉边 + 粉红玫红选中（适合浅色桌面）
    Sakura,
}

impl Default for SearchBoxStyle {
    fn default() -> Self {
        // 默认 Glass（最接近 macOS Spotlight）
        Self::Glass
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceSettings {
    pub theme: ThemeMode,
    pub icon_size: IconSize,
    pub view_mode: ViewMode,
    pub sidebar_width: u32,
    pub show_inspector_bar: bool,
    pub animation_enabled: bool,
    // ===== 窗口外观（CSS 变量驱动，立即生效） =====
    /// 主窗口圆角（0~24px）
    #[serde(default = "default_window_border_radius")]
    pub window_border_radius: u32,
    /// 主窗口背景透明度（0.4~1.0）
    #[serde(default = "default_window_opacity")]
    pub window_opacity: f32,
    /// 搜索框圆角（0~24px）
    #[serde(default = "default_search_box_border_radius")]
    pub search_box_border_radius: u32,
    /// 搜索框背景透明度（0.4~1.0）
    #[serde(default = "default_search_box_opacity")]
    pub search_box_opacity: f32,
    /// 搜索框模糊强度（0~40px，0 表示不模糊）
    #[serde(default = "default_search_box_blur")]
    pub search_box_blur: u32,
    /// 搜索框外观风格（5 种可选）
    #[serde(default)]
    pub search_box_style: SearchBoxStyle,
}

fn default_window_border_radius() -> u32 {
    12
}
fn default_window_opacity() -> f32 {
    0.78
}
fn default_search_box_border_radius() -> u32 {
    12
}
fn default_search_box_opacity() -> f32 {
    0.45
}
fn default_search_box_blur() -> u32 {
    40
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DataSettings {
    pub auto_backup: bool,
    pub backup_interval: u32,
    pub last_backup_time: Option<String>,
    pub data_path: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            general: GeneralSettings {
                launch_at_startup: false,
                minimize_to_tray: true,
                show_in_taskbar: true,
                // ===== 多窗口失焦隐藏 =====
                hide_main_on_blur: false,
                hide_search_on_blur: true,
                hide_settings_on_blur: false,
                blur_on_lost_focus: true, // 旧字段，与 hide_search_on_blur 同步
                hover_to_switch_category: false,
                hover_delay: 500,
                lock_window_size: false,
                always_on_top: false,
                default_shell: "cmd".to_string(),
                search_mode: SearchMode::ColonKeyword,
                default_search_engine_key: "b".to_string(),
                window_fixed_position: false,
                window_always_center: false,
                window_edge_snap: false,
                window_hide_at_edge: false,
            },
            shortcuts: ShortcutSettings {
                search_shortcut: "Ctrl+Alt+Space".to_string(),
                main_window_shortcut: "Ctrl+Shift+Space".to_string(),
                enabled_global_shortcuts: true,
                mode: ShortcutMode::default(),
            },
            appearance: AppearanceSettings {
                theme: ThemeMode::System,
                icon_size: IconSize::Medium,
                view_mode: ViewMode::Grid,
                sidebar_width: 220,
                show_inspector_bar: true,
                animation_enabled: true,
                window_border_radius: default_window_border_radius(),
                window_opacity: default_window_opacity(),
                search_box_border_radius: default_search_box_border_radius(),
                search_box_opacity: default_search_box_opacity(),
                search_box_blur: default_search_box_blur(),
                search_box_style: SearchBoxStyle::default(),
            },
            data: DataSettings {
                auto_backup: true,
                backup_interval: 7,
                last_backup_time: None,
                data_path: String::new(),
            },
            // 首次启动时初始化内置搜索引擎
            search_engines: builtin_engines(),
        }
    }
}
