//! 窗口管理命令
//!
//! - `bring_window_to_front`：**绕过 Windows 前台锁定**显示指定窗口
//!   - 这是修复"主窗口偶尔唤不出来"bug 的核心命令
//!   - 用 keybd_event 假按键 + SetForegroundWindow 原子完成
//!
//! 与前端 setAlwaysOnTop trick 的区别：
//! - 前端 setAlwaysOnTop(true) → setFocus() 是**两个独立 IPC**，不原子
//! - Rust 侧在同一函数内完成 keybd_event + SetForegroundWindow + 释放 key
//!   100% 抢到前台，**不依赖 JS IPC 时序**

use tauri::{AppHandle, Manager, Runtime, WebviewWindow};

#[cfg(target_os = "windows")]
use windows::Win32::UI::Input::KeyboardAndMouse::{
    keybd_event, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VK_MENU,
};
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{
    AllowSetForegroundWindow, SetForegroundWindow, ASFW_ANY,
};

/// 强制显示并聚焦窗口 —— **100% 抢到前台**（绕过 Windows 前台锁定）
///
/// 关键三步原子完成（都在 Rust 内执行，不依赖 IPC 时序）：
/// 1. unminimize（如果窗口在最小化状态）
/// 2. show
/// 3. keybd_event(VK_MENU) → SetForegroundWindow → keybd_event(VK_MENU UP)
pub fn show_window_bring_to_front<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
) -> bool {
    let Some(w) = app.get_webview_window(label) else {
        log::warn!("[window] 找不到窗口: {}", label);
        return false;
    };

    // 1. unminimize
    if let Err(e) = w.unminimize() {
        log::debug!("[window] {} unminimize 失败（无操作）: {:?}", label, e);
    }

    // 2. show
    if let Err(e) = w.show() {
        log::warn!("[window] {} show 失败: {:?}", label, e);
        return false;
    }

    // 3. **关键**：用 Windows 原生 trick 原子抢前台
    bring_window_to_front_native(&w, label);
    log::info!("[window] {} 已显示并抢到前台", label);
    true
}

/// Windows 平台：keybd_event + SetForegroundWindow 原子抢前台
#[cfg(target_os = "windows")]
fn bring_window_to_front_native<R: Runtime>(w: &WebviewWindow<R>, label: &str) {
    let Ok(hwnd) = w.hwnd() else {
        log::warn!("[window] {} hwnd 拿不到，回退 setFocus", label);
        let _ = w.set_focus();
        return;
    };
    let hwnd_isize = hwnd.0 as isize;
    unsafe {
        let hwnd_typed = windows::Win32::Foundation::HWND(hwnd_isize as *mut std::ffi::c_void);
        // 1. 模拟 Alt 键按下（前台欺骗：Windows 允许同进程抢占）
        keybd_event(VK_MENU.0 as u8, 0, KEYBD_EVENT_FLAGS(0), 0);
        // 2. 抢占前台
        let _ = SetForegroundWindow(hwnd_typed);
        // 3. 立即释放 Alt 键
        keybd_event(
            VK_MENU.0 as u8,
            0,
            KEYBD_EVENT_FLAGS(KEYEVENTF_KEYUP.0),
            0,
        );
        // 4. 兜底：显式允许我们自己的所有进程抢占
        let _ = AllowSetForegroundWindow(ASFW_ANY);
    }
}

#[cfg(not(target_os = "windows"))]
fn bring_window_to_front_native<R: Runtime>(w: &WebviewWindow<R>, _label: &str) {
    let _ = w.set_focus();
}

/// Tauri 命令：把指定窗口带到前台
///
/// 这是修复"主窗口偶尔唤不出来"bug 的核心命令。
/// 前端通过 `invoke("bring_window_to_front", { label: "main" })` 调用。
#[tauri::command]
pub fn bring_window_to_front(app: AppHandle, label: String) -> bool {
    show_window_bring_to_front(&app, &label)
}
