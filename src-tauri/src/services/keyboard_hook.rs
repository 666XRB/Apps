//! 全局快捷键服务
//!
//! 支持两种模式（由用户设置切换，立即生效）：
//! - `Single`（默认）：`tauri-plugin-global-shortcut` 注册组合键触发
//!   - Ctrl+Alt+Space  → 唤出 / 隐藏搜索面板
//!   - Ctrl+Shift+Space → 唤出 / 隐藏主窗口
//! - `Double`         ：LL 钩子监听 Ctrl / Alt 双击
//!   - 双击 Ctrl       → 唤出 / 隐藏主窗口
//!   - 双击 Alt        → 唤出 / 隐藏搜索框
//!
//! ## 为什么不用 Alt+Space / Ctrl+Space？
//! - Alt+Space 是 Windows 系统菜单保留键
//! - Ctrl+Space 是中文输入法切换键
//! - 这两个走 `RegisterHotKey` 注册会被系统拒绝
//!
//! ## 为什么 double 模式用 LL 钩子？
//! - `RegisterHotKey` 文档明确禁止注册"单独修饰键"（vk 必须是普通键）
//! - LL 钩子仅作**观察**（回调里 `CallNextHookEx`），不会拦截其他应用的按键
//! - 必须传 `hMod = GetModuleHandleW(NULL)` 才能在 Win10/11 上稳定回调
//!
//! ## 立即生效
//! - 前端切换 mode → 调 `set_shortcut_mode` Tauri 命令
//! - Rust 端卸掉旧的（plugin 或钩子）→ 装上新的
//! - 无需重启应用

#![cfg(target_os = "windows")]

use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::OnceLock;
use std::time::Instant;

use tauri::{AppHandle, Emitter, Manager, Wry};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, SetWindowsHookExW, UnhookWindowsHookEx, HHOOK, WINDOWS_HOOK_ID,
};

use crate::models::settings::ShortcutMode;
use crate::state::AppState;

// ============================================================
// 常量
// ============================================================

/// 模式 0 = Single（单次按键，默认）
const MODE_SINGLE: u8 = 0;
/// 模式 1 = Double（双击修饰键）
const MODE_DOUBLE: u8 = 1;

/// 全局是否启用快捷键
static ENABLED: AtomicBool = AtomicBool::new(true);
/// 全局当前模式（0=Single, 1=Double）
static MODE: AtomicU8 = AtomicU8::new(MODE_SINGLE);

/// 双击最大间隔（毫秒）
/// - 350ms 是 Windows 内置"双击"判定时间的约 2 倍，足够稳定又不会让人等
const DOUBLE_PRESS_MS: u128 = 350;

/// 双击**最小**间隔（毫秒）
/// - 必须有一个非零间隔，否则会被误判为"长按"或者"键盘粘连"
/// - 60ms 足够短不影响正常双击手感，又能让"瞬间重放"事件被过滤掉
/// - 解决"按一下就出来"的 bug：
///   之前 release 状态机只判断"两次释放的间隔"，如果 hook 回调因为某种原因
///   收到重复的 release 事件（Windows 偶尔会重发），间隔可能为 0 → 误判为双击
const DOUBLE_PRESS_MIN_MS: u128 = 60;

// ============================================================
// Single 模式：tauri-plugin-global-shortcut 组合键
// ============================================================

fn shortcut_search() -> Shortcut {
    static CACHE: OnceLock<Shortcut> = OnceLock::new();
    CACHE
        .get_or_init(|| Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space))
        .clone()
}

fn shortcut_main() -> Shortcut {
    static CACHE: OnceLock<Shortcut> = OnceLock::new();
    CACHE
        .get_or_init(|| Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Space))
        .clone()
}

// ============================================================
// Double 模式：LL 钩子（仅观察，不拦截）
// ============================================================

#[repr(C)]
#[derive(Debug, Copy, Clone)]
struct KbdLlHookStruct {
    vk_code: u32,
    scan_code: u32,
    flags: u32,
    time: u32,
    extra_info: usize,
}

const WM_KEYDOWN: u32 = 0x0100;
const WM_KEYUP: u32 = 0x0101;
const WM_SYSKEYDOWN: u32 = 0x0104;
const WM_SYSKEYUP: u32 = 0x0105;
const WH_KEYBOARD_LL: i32 = 13;
const VK_LCONTROL: u32 = 0xA2;
const VK_RCONTROL: u32 = 0xA3;
const VK_LMENU: u32 = 0xA4;
const VK_RMENU: u32 = 0xA5;

/// 全局状态（钩子回调里需要这些数据）
///
/// 双击判定逻辑（更鲁棒）：
/// - 只在 **第二次完整释放** 时检查与"上一次完整释放"的时间间隔
/// - "完整释放" = "按下了" → "释放了"（中间键必须松开才算一个完整周期）
/// - 加上 **最小间隔** 过滤：避免按键粘连/键盘缓冲区延迟导致"上次释放 = 本次释放"误判为 0ms 双击
struct DoubleTapState {
    /// 上一次 Ctrl 完整释放时间（None 表示还没释放过）
    last_ctrl_release: Option<Instant>,
    /// 上一次 Alt 完整释放时间
    last_alt_release: Option<Instant>,
    /// Ctrl 当前是否处于"按下"状态（用于保证"按下+释放"成对出现）
    ctrl_is_down: bool,
    /// Alt 当前是否处于"按下"状态
    alt_is_down: bool,
}

static DOUBLE_TAP: OnceLock<std::sync::Mutex<DoubleTapState>> = OnceLock::new();

fn double_tap_state() -> &'static std::sync::Mutex<DoubleTapState> {
    DOUBLE_TAP.get_or_init(|| {
        std::sync::Mutex::new(DoubleTapState {
            last_ctrl_release: None,
            last_alt_release: None,
            ctrl_is_down: false,
            alt_is_down: false,
        })
    })
}

/// 保存钩子句柄（卸载时用）
static HOOK_HANDLE: OnceLock<std::sync::Mutex<isize>> = OnceLock::new();
fn hook_handle_cell() -> &'static std::sync::Mutex<isize> {
    HOOK_HANDLE.get_or_init(|| std::sync::Mutex::new(0))
}

/// 保存 AppHandle（钩子回调里要 emit 事件给前端）
/// 用 `OnceLock<AppHandle<Wry>>`，因为 emit 必须在主线程或通过 AppHandle clone
/// 这里写死 Wry 是因为整个应用就是 tauri 默认的 wry runtime
static APP_HANDLE: OnceLock<AppHandle<Wry>> = OnceLock::new();

/// 钩子回调（必须 `extern "system"` + Windows API 期望的签名）
///
/// 安全要求：
/// - 必须立即 `CallNextHookEx`，否则会阻塞系统输入
/// - 不能在回调里做阻塞 IO；只做"读时间戳 + 判双击 + 调用 emit"这种轻量操作
/// - 不能 panic，否则整个进程会崩
unsafe extern "system" fn low_level_keyboard_proc(
    n_code: i32,
    w_param: WPARAM,
    l_param: LPARAM,
) -> LRESULT {
    // 关键：即使钩子被卸载，正在 in-flight 的回调依然会被调用
    // 任何在回调里读共享状态的代码必须**永不 panic**
    process_hook(n_code, w_param, l_param);
    CallNextHookEx(HHOOK(std::ptr::null_mut()), n_code, w_param, l_param)
}

fn process_hook(n_code: i32, w_param: WPARAM, l_param: LPARAM) {
    if n_code < 0 {
        return;
    }
    // 如果快捷键整体被禁用 → 直接 pass-through
    if !ENABLED.load(Ordering::Relaxed) {
        return;
    }
    // 如果当前不是 double 模式 → pass-through
    if MODE.load(Ordering::Relaxed) != MODE_DOUBLE {
        return;
    }

    let kb = unsafe { &*(l_param.0 as *const KbdLlHookStruct) };
    let now = Instant::now();

    // 只关心 Ctrl / Alt 这四个键
    let vk = kb.vk_code;
    let is_ctrl = vk == VK_LCONTROL || vk == VK_RCONTROL;
    let is_alt = vk == VK_LMENU || vk == VK_RMENU;
    if !is_ctrl && !is_alt {
        return;
    }

    let msg = w_param.0 as u32;
    // ===== 关键：Alt 键（VK_LMENU/VK_RMENU）在 Windows 上发的是 WM_SYSKEYDOWN/UP，不是 WM_KEYDOWN/UP =====
    // 之前只认 WM_KEYDOWN/UP → alt_is_down 永远不会被置 true → 所有 Alt release 都被 return None 拒绝
    // → 双击 Alt 完全没有反应。
    // 修复：同时认两种消息（Ctrl 单按时是 KEY，但和 Alt 组合时也会变 SYS；两边都认最稳）
    let is_down = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
    let is_up = msg == WM_KEYUP || msg == WM_SYSKEYUP;

    // 用 catch_unwind 兜底：钩子回调里**绝不能 panic**
    let action = std::panic::catch_unwind(|| {
        let mut state = match double_tap_state().lock() {
            Ok(g) => g,
            Err(p) => p.into_inner(),
        };

        if is_up {
            // ===== 释放事件 =====
            // 关键：必须之前有对应的"按下"才算一次完整释放
            // 避免 Windows 偶尔重发 release 事件时，被当作第二次 release 误判为双击
            if is_ctrl {
                if !state.ctrl_is_down {
                    // 没有对应的 down → 忽略这个 release（防御性）
                    return None;
                }
                state.ctrl_is_down = false;
                let prev = state.last_ctrl_release;
                state.last_ctrl_release = Some(now);
                if let Some(prev) = prev {
                    let gap = now.duration_since(prev).as_millis();
                    // 必须满足：[最小间隔, 最大间隔] 区间才认定是双击
                    // 最小间隔过滤掉"0ms 双 release"等异常情况
                    if gap >= DOUBLE_PRESS_MIN_MS && gap < DOUBLE_PRESS_MS {
                        return Some("main");
                    }
                }
            } else if is_alt {
                if !state.alt_is_down {
                    return None;
                }
                state.alt_is_down = false;
                let prev = state.last_alt_release;
                state.last_alt_release = Some(now);
                if let Some(prev) = prev {
                    let gap = now.duration_since(prev).as_millis();
                    if gap >= DOUBLE_PRESS_MIN_MS && gap < DOUBLE_PRESS_MS {
                        return Some("search");
                    }
                }
            }
        } else if is_down {
            // ===== 按下事件 =====
            // 标记键为"按下"状态；并做超时清理（避免"按一次 + 长时间 + 再按一次"被错误识别为双击）
            if is_ctrl {
                state.ctrl_is_down = true;
                if let Some(prev) = state.last_ctrl_release {
                    if now.duration_since(prev).as_millis() > DOUBLE_PRESS_MS {
                        state.last_ctrl_release = None;
                    }
                }
            } else if is_alt {
                state.alt_is_down = true;
                if let Some(prev) = state.last_alt_release {
                    if now.duration_since(prev).as_millis() > DOUBLE_PRESS_MS {
                        state.last_alt_release = None;
                    }
                }
            }
        }
        None
    })
    .unwrap_or(None);

    if let Some(target) = action {
        if let Some(app) = APP_HANDLE.get() {
            let event = match target {
                "main" => "shortcut:main",
                _ => "shortcut:search",
            };
            let _ = app.emit(event, ());
        }
        log::info!("[shortcut] double-tap detected → {}", target);
    }
}

// ============================================================
// 安装 / 卸载
// ============================================================

/// 安装 double 模式的 LL 钩子
unsafe fn install_double_hook(app: &AppHandle<Wry>) -> Result<(), String> {
    use windows::Win32::Foundation::HMODULE;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;

    // 必须保存 AppHandle，让钩子回调能 emit 事件
    if APP_HANDLE.set(app.clone()).is_err() {
        log::debug!("[shortcut] APP_HANDLE 已设置（重复 install），复用");
    }

    // hMod 必须传 GetModuleHandleW(NULL) 才能在 Win10/11 稳定回调
    let h_module = match GetModuleHandleW(None) {
        Ok(h) => h,
        Err(e) => return Err(format!("GetModuleHandleW 失败: {:?}", e)),
    };
    // HOOKPROC = Option<unsafe extern "system" fn(i32, WPARAM, LPARAM) -> LRESULT>
    // 把 fn item 强制转成 fn pointer，再装进 Some
    type LowLevelProc = unsafe extern "system" fn(i32, WPARAM, LPARAM) -> LRESULT;
    let hook = SetWindowsHookExW(
        WINDOWS_HOOK_ID(WH_KEYBOARD_LL as i32),
        Some(low_level_keyboard_proc as LowLevelProc),
        HMODULE(h_module.0),
        0,
    );
    match hook {
        Ok(h) => {
            let mut cell = hook_handle_cell().lock().unwrap();
            *cell = h.0 as isize;
            log::info!("[shortcut] ✅ 已安装 LL 钩子（double 模式）");
            Ok(())
        }
        Err(e) => Err(format!("SetWindowsHookExW 失败: {:?}", e)),
    }
}

/// 卸载 double 模式的 LL 钩子
fn uninstall_double_hook() {
    let cell = hook_handle_cell();
    let h = {
        let mut g = cell.lock().unwrap();
        let v = *g;
        *g = 0;
        v
    };
    if h != 0 {
        let _ = unsafe { UnhookWindowsHookEx(HHOOK(h as *mut _)) };
        log::info!("[shortcut] 已卸载 LL 钩子");
    }
    // 清空双击状态机，避免下次切换模式时被旧时间戳/旧 down 状态污染
    if let Ok(mut s) = double_tap_state().lock() {
        s.last_ctrl_release = None;
        s.last_alt_release = None;
        s.ctrl_is_down = false;
        s.alt_is_down = false;
    }
}

/// 注册 Single 模式下的两个组合键
fn register_single_shortcuts(app: &AppHandle<Wry>) {
    let gs = app.global_shortcut();
    let app_handle = app.clone();
    match gs.on_shortcut(shortcut_search(), move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            log::info!("[shortcut] Ctrl+Alt+Space 按下");
            let _ = app_handle.emit("shortcut:search", ());
        }
    }) {
        Ok(_) => log::info!("[shortcut] ✅ 已注册 Ctrl+Alt+Space → 搜索面板"),
        Err(e) => log::warn!("[shortcut] ❌ 注册 Ctrl+Alt+Space 失败: {:?}", e),
    }
    let app_handle2 = app.clone();
    match gs.on_shortcut(shortcut_main(), move |_app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            log::info!("[shortcut] Ctrl+Shift+Space 按下");
            let _ = app_handle2.emit("shortcut:main", ());
        }
    }) {
        Ok(_) => log::info!("[shortcut] ✅ 已注册 Ctrl+Shift+Space → 主窗口"),
        Err(e) => log::warn!("[shortcut] ❌ 注册 Ctrl+Shift+Space 失败: {:?}", e),
    }
}

// ============================================================
// 对外 API
// ============================================================

/// 启动时调用：根据 settings 注册快捷键
pub fn install(app: &AppHandle<Wry>) -> Result<(), String> {
    let app_handle = app.clone();

    // 从 settings 同步读取 enabled / mode
    // state 是 Arc<Mutex<Settings>>，要在同步上下文里读需要 try_lock
    let (enabled, mode) = if let Some(state) = app.try_state::<AppState>() {
        match state.settings.try_lock() {
            Ok(s) => (s.shortcuts.enabled_global_shortcuts, s.shortcuts.mode.clone()),
            Err(_) => {
                log::warn!("[shortcut] 获取 settings 锁失败，使用默认值");
                (true, ShortcutMode::Single)
            }
        }
    } else {
        (true, ShortcutMode::Single)
    };

    ENABLED.store(enabled, Ordering::Relaxed);
    if !enabled {
        log::info!("[shortcut] 用户设置中已禁用全局快捷键，跳过注册");
        return Ok(());
    }

    MODE.store(mode_to_u8(&mode), Ordering::Relaxed);
    apply_mode(&app_handle)
}

/// 根据当前 MODE 状态，装上对应的处理器
/// - 如果装的是 single，先 unregister plugin 残留
/// - 如果装的是 double，uninstall 钩子残留 + 装新钩子
fn apply_mode(app: &AppHandle<Wry>) -> Result<(), String> {
    let gs = app.global_shortcut();
    let mode = MODE.load(Ordering::Relaxed);
    if mode == MODE_DOUBLE {
        // 切到 double：先清掉 plugin 残留，再装钩子
        let _ = gs.unregister_all();
        unsafe {
            install_double_hook(app)?;
        }
    } else {
        // 切到 single：先卸钩子，再注册 plugin
        uninstall_double_hook();
        register_single_shortcuts(app);
    }
    Ok(())
}

fn mode_to_u8(m: &ShortcutMode) -> u8 {
    match m {
        ShortcutMode::Single => MODE_SINGLE,
        ShortcutMode::Double => MODE_DOUBLE,
    }
}

/// 启用 / 关闭全局快捷键
#[tauri::command]
pub fn set_shortcuts_enabled(
    app: AppHandle<Wry>,
    enabled: bool,
) -> Result<(), String> {
    ENABLED.store(enabled, Ordering::Relaxed);

    if enabled {
        // 按当前模式重新装上
        apply_mode(&app)?;
    } else {
        // 整体关闭：卸钩子 + unregister plugin
        uninstall_double_hook();
        app.global_shortcut()
            .unregister_all()
            .map_err(|e| format!("unregister_all 失败: {:?}", e))?;
        log::info!("[shortcut] 已禁用全部全局快捷键");
    }
    Ok(())
}

/// 切换快捷键模式（立即生效）
///
/// - `mode = "single"` → 注册组合键（Ctrl+Alt+Space / Ctrl+Shift+Space）
/// - `mode = "double"` → 装 LL 钩子监听 Ctrl / Alt 双击
///
/// **设计要点**：
/// 1. 切换时先卸掉旧的（避免重复注册或钩子叠加）
/// 2. LL 钩子带 `hMod` 句柄，Win10/11 稳定回调
/// 3. 钩子回调只观察不拦截，不影响其他应用
/// 4. 全程 panic-safe，钩子回调里任何错误都只会让该次按键被忽略
#[tauri::command]
pub fn set_shortcut_mode(app: AppHandle<Wry>, mode: String) -> Result<(), String> {
    let normalized = mode.to_lowercase();
    let new_mode = match normalized.as_str() {
        "double" => MODE_DOUBLE,
        _ => MODE_SINGLE,
    };
    let current = MODE.load(Ordering::Relaxed);
    if new_mode == current {
        log::debug!("[shortcut] 模式未变化（{}），跳过切换", normalized);
        return Ok(());
    }
    MODE.store(new_mode, Ordering::Relaxed);
    log::info!("[shortcut] 切换模式: {} → {}", current, new_mode);
    apply_mode(&app)
}

/// 获取当前是否启用
#[tauri::command]
pub fn get_shortcuts_enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

/// 获取当前模式
#[tauri::command]
pub fn get_shortcut_mode() -> String {
    match MODE.load(Ordering::Relaxed) {
        MODE_DOUBLE => "double".to_string(),
        _ => "single".to_string(),
    }
}

/// 占位：保持原有接口不变
#[tauri::command]
pub fn get_hook_call_count() -> u32 {
    0
}

/// 手动触发快捷键事件（用于测试，绕开 Windows 钩子）
#[tauri::command]
pub fn debug_emit_shortcut(event_name: String, app: AppHandle) {
    log::info!("[shortcut] 手动触发: {}", event_name);
    let _ = app.emit(&event_name, ());
}
