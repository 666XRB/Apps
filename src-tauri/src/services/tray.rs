//! 系统托盘服务
//!
//! 托盘菜单：显示主窗口 / 搜索 / 设置 / 快捷键模式子菜单 / 退出
//! 双击托盘：显示并聚焦主窗口
//!
//! 所有"显示窗口"逻辑都委托给 `commands::window_commands::show_window_bring_to_front`，
//! 保证 100% 抢到前台（Windows 前台锁定绕过）。

use crate::commands::settings_commands::update_settings;
use crate::commands::window_commands::show_window_bring_to_front;
use crate::models::settings::{ShortcutMode, Settings};
use crate::AppState;

use tauri::menu::{CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::tray::{MouseButton, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

/// 强制显示并聚焦窗口（委托给统一的窗口命令，保证 100% 抢到前台）
fn show_window(app: &AppHandle<Wry>, label: &str) {
    show_window_bring_to_front(app, label);
}

pub fn setup_tray(app: &AppHandle<Wry>) -> tauri::Result<()> {
    // 读取当前快捷键模式（决定哪个子菜单项 checked）
    // 失败时 fallback 到 Single（默认值），不影响菜单显示
    let current_mode = app
        .state::<AppState>()
        .settings
        .try_lock()
        .ok()
        .map(|s| s.shortcuts.mode.clone())
        .unwrap_or(ShortcutMode::Single);

    // ===== 快捷键模式子菜单 =====
    let single_item = CheckMenuItemBuilder::with_id("mode_single", "单键模式")
        .checked(matches!(current_mode, ShortcutMode::Single))
        .build(app)?;
    let double_item = CheckMenuItemBuilder::with_id("mode_double", "双击模式")
        .checked(matches!(current_mode, ShortcutMode::Double))
        .build(app)?;
    let mode_submenu = SubmenuBuilder::new(app, "快捷键模式")
        .item(&single_item)
        .item(&double_item)
        .build()?;

    let show = MenuItemBuilder::with_id("show", "显示主窗口").build(app)?;
    let search = MenuItemBuilder::with_id("search", "搜索…").build(app)?;
    let settings_item = MenuItemBuilder::with_id("settings", "设置…").build(app)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit = MenuItemBuilder::with_id("quit", "退出").build(app)?;

    let menu = MenuBuilder::new(app)
        .item(&show)
        .item(&search)
        .item(&settings_item)
        .item(&separator)
        .item(&mode_submenu)
        .item(&PredefinedMenuItem::separator(app)?)
        .item(&quit)
        .build()?;

    let _tray = TrayIconBuilder::with_id("main-tray")
        .icon(
            app.default_window_icon()
                .cloned()
                .ok_or_else(|| tauri::Error::AssetNotFound("default window icon".into()))?,
        )
        .tooltip("Apps - macOS 风格启动器")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| {
            match event.id().as_ref() {
                "show" => show_window(app, "main"),
                "search" => show_window(app, "search"),
                "settings" => show_window(app, "settings"),
                "mode_single" => {
                    // 异步切换快捷键模式（fire-and-forget，不阻塞 UI）
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(async move {
                        switch_shortcut_mode(&app_clone, ShortcutMode::Single).await;
                    });
                }
                "mode_double" => {
                    let app_clone = app.clone();
                    tauri::async_runtime::spawn(async move {
                        switch_shortcut_mode(&app_clone, ShortcutMode::Double).await;
                    });
                }
                "quit" => {
                    // ===== 关键：必须绕过 Tauri 的窗口 close 流程 =====
                    // 不能用 app.exit(0)：它会给所有窗口发 close 请求，
                    // main 窗口的 close handler 会拦截（minimize_to_tray=true），
                    // 用户托盘点退出、应用却被"最小化到托盘"——典型 bug。
                    //
                    // std::process::exit(0) 绕过所有 close handler 和析构函数
                    // （tray 退出场景不需要清理资源，OS 会回收）
                    log::info!("[tray] 用户从托盘菜单退出，强制结束进程");
                    std::process::exit(0);
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            // 双击左键 → 显示主窗口
            if let TrayIconEvent::DoubleClick {
                button: MouseButton::Left,
                ..
            } = event
            {
                show_window(tray.app_handle(), "main");
                return;
            }
            // 单击左键 → 也显示主窗口（更符合用户预期）
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                ..
            } = event
            {
                show_window(tray.app_handle(), "main");
            }
        })
        .build(app)?;

    Ok(())
}

/// 从托盘菜单切换快捷键模式
///
/// 流程：
/// 1. 读当前 settings
/// 2. 修改 mode 并调 update_settings（自动 save + emit settings:changed）
/// 3. 调 keyboard_hook::set_shortcut_mode 立即重挂钩子（不重启应用）
/// 4. 重新 build 托盘菜单，让 checkmark 状态与新 mode 同步
async fn switch_shortcut_mode(app: &AppHandle<Wry>, mode: ShortcutMode) {
    let state = app.state::<AppState>();
    let guard = state.settings.lock().await;
    let mut new_settings: Settings = guard.clone();
    drop(guard);
    new_settings.shortcuts.mode = mode.clone();
    log::info!("[tray] 切换快捷键模式: {:?}", mode);
    match update_settings(app.clone(), state, new_settings).await {
        Ok(_) => {
            // 立即重挂钩子（不重启应用）
            let mode_str = match mode {
                ShortcutMode::Single => "single",
                ShortcutMode::Double => "double",
            };
            if let Err(e) = crate::services::keyboard_hook::set_shortcut_mode(app.clone(), mode_str.to_string()) {
                log::error!("[tray] 钩子切换失败: {:?}", e);
            }
            // 重新 build 托盘菜单（让 checkmark 状态与新 mode 同步）
            if let Err(e) = setup_tray(app) {
                log::error!("[tray] 托盘菜单重建失败: {:?}", e);
            }
            log::info!("[tray] 快捷键模式切换成功: {:?}", mode);
        }
        Err(e) => log::error!("[tray] 快捷键模式切换失败: {:?}", e),
    }
}
