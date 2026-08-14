//! Apps 桌面启动器 — Tauri 后端入口

mod app_config;
mod commands;
mod db;
mod error;
mod models;
mod services;
mod state;

use crate::state::AppState;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // 初始化日志
    let _ = env_logger::Builder::from_env(
        env_logger::Env::default().default_filter_or("info"),
    )
    .try_init();

    tauri::Builder::default()
        // ===== 单实例插件 =====
        // 必须放在最前面：第二个进程启动时直接调 callback 唤醒第一个实例的窗口并退出
        // 没有这个，用户双击 exe 会同时启动多个实例
        // 多个实例会同时写同一个 db 文件，造成 SQLITE_BUSY / 数据竞争 / 数据看似"丢"
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            log::warn!("[single-instance] 检测到第二次启动，聚焦到现有实例");
            // 找到 main 窗口并 unminimize + show + focus
            // **绕过 Windows 前台锁定**：临时 always_on_top 让 Windows 允许 set_focus
            // （否则会卡在 Z-order 中部，任务栏有图标但桌面看不见）
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_always_on_top(true);
                let _ = w.set_focus();
                // 推一帧后取消置顶，不影响用户配置
                let w2 = w.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_millis(50));
                    let _ = w2.set_always_on_top(false);
                });
            }
            // 同时显示搜索框（用户体验：双击 exe 弹出搜索）
            if let Some(w) = app.get_webview_window("search") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            // 同步初始化数据库
            let handle = app.handle().clone();
            log::info!("[startup] >>> setup 闭包开始");
            let (pool, db_path) = tauri::async_runtime::block_on(async move {
                // 先把 app_config 缓存准备好（migration::init 内部也会调，这里提前调更稳）
                crate::app_config::init_cache(&handle);

                // ===== 启动诊断日志 =====
                // 打印关键路径，方便现场排查"数据为啥没了/写哪去了"这种问题
                if let Ok(config_path) = crate::app_config::config_file_path(&handle) {
                    log::info!("[startup] app_config.json 路径: {}", config_path.display());
                    log::info!("[startup] app_config.json 存在: {}", config_path.exists());
                }
                if let Ok(data_dir) = crate::app_config::resolve_data_dir(&handle) {
                    log::info!("[startup] 实际数据目录: {}", data_dir.display());
                }
                let tauri_default = handle
                    .path()
                    .app_data_dir()
                    .ok()
                    .map(|p| p.to_string_lossy().to_string());
                log::info!("[startup] Tauri 默认 app_data_dir: {:?}", tauri_default);

                let pool = db::migration::init(&handle).await?;
                // 关键：db_path 必须用"实际生效的数据目录"（用户迁移后这里是新位置）
                // 而不是 Tauri 默认的 app_data_dir() —— 否则 state.db_path 永远指 C 盘
                let path = crate::app_config::resolve_data_dir(&handle)?
                    .join("apps.db");
                log::info!("[startup] db_path: {}", path.display());
                log::info!("[startup] db 存在: {}", path.exists());
                Ok::<_, anyhow::Error>((pool, path))
            })?;
            let settings = tauri::async_runtime::block_on(async {
                db::repository::load_settings(&pool).await
            })?;
            log::info!("[startup] >>> 准备 app.manage(AppState)");
            app.manage(AppState::new(pool, db_path, settings));
            log::info!("[startup] >>> ✓ app.manage(AppState) 成功");

            // 初始化系统托盘
            if let Err(e) = services::tray::setup_tray(&app.handle()) {
                log::warn!("托盘初始化失败: {}", e);
            }

            // ===== 启动时自愈自启动状态 =====
            // 背景：
            // - 早期版本只更新 settings 里的 launch_at_startup，没写注册表
            // - 用户开了"开机自启动"但注册表里没东西 → 重启电脑 app 不自启
            // - 这里在启动时对比 settings 和注册表，不一致就以 settings 为准同步
            //
            // 处理场景：
            // 1. settings=true, 注册表无 → 写
            // 2. settings=true, 注册表有但路径失效（重装/卸载后旧路径残留）→ 写
            // 3. settings=false, 注册表有 → 删
            // 4. settings=false, 注册表无 → 无操作
            //
            // 必须在 AppState 已注册、settings 已加载之后执行（读 settings.general.launch_at_startup）
            {
                let desired = {
                    if let Some(state) = app.try_state::<AppState>() {
                        if let Ok(s) = state.settings.try_lock() {
                            s.general.launch_at_startup
                        } else {
                            log::warn!("[startup] 启动自愈：读 settings 锁失败，跳过自启动同步");
                            false
                        }
                    } else {
                        false
                    }
                };
                let actual_status = services::sys_integration::get_auto_start_status();
                log::info!(
                    "[startup] 启动自愈：settings.launchAtStartup={} 注册表实际 enabled={} path={} pathExists={}",
                    desired,
                    actual_status.enabled,
                    actual_status.path,
                    actual_status.path_exists
                );

                // 需要重写的条件：
                //   1. desired=true && actual=false （包括"路径失效"这种情况）
                //   2. desired=false && actual=true
                let needs_write = desired && !actual_status.enabled;
                let needs_delete = !desired && actual_status.enabled;

                if needs_write || needs_delete {
                    log::warn!(
                        "[startup] 启动自愈：自启动状态不一致，{}→同步中...",
                        if needs_write { "注册表缺失或失效" } else { "注册表残留" }
                    );
                    match services::sys_integration::set_auto_start(desired) {
                        Ok(status) => {
                            log::info!(
                                "[startup] 启动自愈：注册表已同步为 launchAtStartup={} (path={}, pathExists={})",
                                status.enabled,
                                status.path,
                                status.path_exists
                            );
                        }
                        Err(e) => {
                            log::error!("[startup] 启动自愈：写注册表失败: {}", e);
                        }
                    }
                }
            }

            // ===== 启动文件监控服务 =====
            // 必须在 AppState 注册完之后、main window 显示之前
            // 因为它要：
            // 1. 读 DB 拿所有 file-type 项目
            // 2. 启动 notify watcher（用 AppHandle emit 事件给前端）
            // 3. 顺便修复启动时 path 已失效的项目
            //
            // setup 闭包不是 async 的，init() 是 async，所以 spawn 到 tokio
            let fw = services::file_watcher::FileWatcher::new(app.handle().clone());
            app.manage(fw.clone());
            {
                let fw = fw.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = fw.init().await {
                        log::warn!("[file_watcher] 启动失败: {:?}", e);
                    }
                });
            }

            // 注册全局快捷键（Ctrl+Alt+Space / Ctrl+Shift+Space）
            //
            // 用 tauri-plugin-global-shortcut 的标准 API（走 Windows RegisterHotKey）
            // 不再用 WH_KEYBOARD_LL 钩子 —— 那种方案在 Windows 10/11 上 system-wide
            // 注册不可靠，而且会触发系统菜单
            //
            // 选 Ctrl+Alt+Space / Ctrl+Shift+Space 这两个组合是为了：
            // 1. 避开 Alt+Space（系统菜单保留键）
            // 2. 避开 Ctrl+Space（中文输入法切换保留键）
            // 3. 不与大多数应用冲突
            if let Err(e) = services::keyboard_hook::install(&app.handle()) {
                log::warn!("全局快捷键注册失败: {}", e);
            }

            // 检查启动参数：--minimized / --hidden / --tray
            // 自启动或显式要求时仅显示托盘，不显示主窗口
            let args: Vec<String> = std::env::args().collect();
            let start_minimized = args.iter().any(|a| {
                matches!(
                    a.as_str(),
                    "--minimized" | "--hidden" | "--tray" | "--start-minimized"
                )
            });

            if let Some(w) = app.get_webview_window("main") {
                // 注册 close 拦截：根据 settings.general.minimize_to_tray 动态决定
                //   - true  → prevent_close + hide（最小化到托盘）
                //   - false → 不拦截，进程正常退出
                //
                // 必须在 AppState 注册后设置（依赖 settings）
                let w_for_handler = w.clone();
                let app_handle_for_close = app.handle().clone();
                w.on_window_event(move |event| {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        // 读取当前 settings（每次读，避免设置被改了还在用旧值）
                        let minimize_to_tray = {
                            if let Some(state) =
                                app_handle_for_close.try_state::<AppState>()
                            {
                                // 这里只读设置，不修改，所以用 try_lock 避免 await
                                if let Ok(s) = state.settings.try_lock() {
                                    s.general.minimize_to_tray
                                } else {
                                    // 锁被占用：默认保命策略 —— 最小化到托盘
                                    // 避免设置读不到就把进程关了，用户可能误操作
                                    true
                                }
                            } else {
                                // AppState 还没就绪：默认保命策略
                                true
                            }
                        };

                        if minimize_to_tray {
                            api.prevent_close();
                            if let Err(e) = w_for_handler.hide() {
                                log::warn!("[lib] main close 拦截 → hide 失败: {:?}", e);
                            } else {
                                log::info!("[lib] main close 拦截 → hide OK（minimize_to_tray=true）");
                            }
                        } else {
                            log::info!("[lib] main close 放行 → 进程退出（minimize_to_tray=false）");
                            // ===== 关键：std::process::exit(0) 绕过所有 close handler =====
                            // 不能用 app.exit(0)：虽然现在 Tauri 2 的实现是 std::process::exit，
                            // 但未来 Tauri 版本可能改成"发 close 请求到所有窗口"，
                            // 那会再次触发本 handler（即使 minimize_to_tray 还是 false，
                            // 也会再调 exit → 潜在死循环风险）。
                            //
                            // std::process::exit(0) 是 OS 级 syscall，立即终止进程，
                            // 不走任何 Tauri 事件循环，行为绝对可控。
                            // （关窗口退出的场景不需要清理资源——OS 会回收）
                            std::process::exit(0);
                        }
                    }
                });

                // ===== 失焦隐藏（主窗口） =====
                // 由 Rust 统一处理，不再让前端各自监听
                // 读取 AppState.settings.general.hideMainOnBlur 决定是否 hide
                register_blur_hide(&w, "main", "hideMainOnBlur");

                if start_minimized {
                    log::info!("以仅托盘模式启动（--minimized）");
                    // 主窗口保持隐藏，托盘已就绪
                } else {
                    let _ = w.show();
                    let _ = w.set_focus();
                }
            }

            // ===== 搜索框 / 设置窗口的失焦隐藏 =====
            // 这两个窗口也是 pre-created 的（tconf.json 里配置了 label: search/settings）
            // 注册同样的逻辑
            if let Some(w) = app.get_webview_window("search") {
                register_blur_hide(&w, "search", "hideSearchOnBlur");
            }
            if let Some(w) = app.get_webview_window("settings") {
                register_blur_hide(&w, "settings", "hideSettingsOnBlur");
            }

            log::info!("Apps 启动完成");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::category_commands::get_categories,
            commands::category_commands::create_category,
            commands::category_commands::update_category,
            commands::category_commands::delete_category,
            commands::category_commands::reorder_categories,
            commands::project_commands::get_projects,
            commands::project_commands::create_project,
            commands::project_commands::update_project,
            commands::project_commands::delete_project,
            commands::project_commands::force_delete_project,
            commands::project_commands::reorder_projects,
            commands::settings_commands::get_settings,
            commands::settings_commands::update_settings,
            commands::app_commands::launch_app,
            commands::app_commands::launch_app_as_admin,
            commands::icon_commands::extract_icon,
            commands::search_commands::search_items,
            commands::history_commands::add_search_history,
            commands::history_commands::get_search_history,
            commands::history_commands::clear_search_history,
            commands::browser_search::open_browser_search,
            commands::browser_search::run_shell_command,
            commands::browser_search::list_search_engines,
            commands::browser_search::save_search_engines,
            commands::sys_commands::get_auto_start,
            commands::sys_commands::set_auto_start,
            commands::sys_commands::create_desktop_shortcut,
            commands::sys_commands::launch_uwp,
            commands::sys_commands::open_shell_uri,
            commands::sys_commands::get_resource_path,
            commands::sys_commands::get_resource_data_url,
            commands::website_commands::fetch_website_info,
            commands::file_watcher_commands::recover_project_path,
            commands::data_dir_commands::get_data_dir,
            commands::data_dir_commands::open_data_dir,
            commands::data_dir_commands::open_path,
            commands::data_dir_commands::get_dir_size,
            commands::window_commands::bring_window_to_front,
            commands::backup_commands::backup_now,
            commands::backup_commands::list_backups,
            commands::backup_commands::restore_backup,
            commands::backup_commands::delete_backup,
            commands::backup_commands::set_backup_dir,
            commands::backup_commands::get_backup_dir,
            commands::backup_commands::migrate_data_dir,
            commands::window_settings::apply_window_settings,
            #[cfg(target_os = "windows")]
            services::keyboard_hook::set_shortcuts_enabled,
            #[cfg(target_os = "windows")]
            services::keyboard_hook::get_shortcuts_enabled,
            #[cfg(target_os = "windows")]
            services::keyboard_hook::set_shortcut_mode,
            #[cfg(target_os = "windows")]
            services::keyboard_hook::get_shortcut_mode,
            #[cfg(target_os = "windows")]
            services::keyboard_hook::get_hook_call_count,
            #[cfg(target_os = "windows")]
            services::keyboard_hook::debug_emit_shortcut,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

/// 给指定窗口注册"失焦自动隐藏"行为
///
/// 逻辑：
/// - 监听 `WindowEvent::Focused(false)`
/// - 读取 `AppState.settings.general.<field>` 决定是否 hide
/// - 异步执行（不在 on_window_event 闭包里 await，避免阻塞 UI 线程）
///
/// 为什么在 Rust 端统一处理（而不是前端各自监听 onFocusChanged）？
/// 1. **一致性**：所有窗口走同一份代码，避免每个前端组件重复实现
/// 2. **可靠性**：Rust 端直接读 AppState（无 IPC 往返），不依赖前端是否存活
/// 3. **延迟隐藏**：用 `tokio::time::sleep(150ms)` 缓冲，
///    避免点击"主窗口"按钮后瞬间 focus 切换触发误关
///    （按下快捷键 → 唤起窗口 → 窗口获得 focus → 同时旧窗口失焦 → 旧窗口被 hide），
///    缓冲窗口期内通常会 refocus 唤起的新窗口，hide 不会执行
///
/// 取消隐藏的特殊情况：
/// - 设置窗口 hide → 用户从主窗口点开设置 → 主窗口失焦 → 主窗口被 hide（如果开启了）
///   这种"链式失焦"会被缓冲窗口覆盖：用户在主窗口点击的瞬间，新窗口 show 之前主窗口就被 hide 了
///   缓冲窗口后设置窗口已经获得 focus，主窗口已经在 hide 状态
///   如果 user 不希望主窗口失焦隐藏，关闭 `hideMainOnBlur` 即可
///
/// **主窗口特殊保护**：当主窗口失焦时，如果焦点跳到了 **搜索框 / 设置窗口**（都是我们自己的窗口），
///   说明用户是在我们 app 内部切换焦点，**不**应该自动隐藏主窗口。
///   否则用户按 Ctrl+Alt+Space 唤出搜索框时，主窗口会被一起收起来 → 找不到主窗口。
///   这个保护不影响"主窗口 → 外部应用"的失焦隐藏。
fn register_blur_hide(window: &tauri::WebviewWindow, label: &'static str, settings_field: &'static str) {
    // 关键：on_window_event 是 &self 方法
    // 闭包需要 w 的所有权（要 move 进 async block）
    // 解决：闭包外先 clone 一次给闭包内部用，w_for_handler 本身不被闭包 move
    let w_for_handler = window.clone();
    let w_inside = w_for_handler.clone();

    w_for_handler.on_window_event(move |event| {
        // 只关心"失去焦点"事件
        if !matches!(event, tauri::WindowEvent::Focused(false)) {
            return;
        }

        // 拿到 AppHandle（用于从 state 读 settings）
        let app = w_inside.app_handle().clone();
        let w_clone = w_inside.clone();

        // 异步执行 hide 决策 + 延迟 + 隐藏
        tauri::async_runtime::spawn(async move {
            // 150ms 缓冲：避免"切窗口"瞬间的中间态触发误关
            // （焦点刚从一个窗口切到另一个，旧窗口短暂失焦）
            tokio::time::sleep(std::time::Duration::from_millis(150)).await;

            // 此时如果窗口又获得焦点了，就不再 hide
            if w_clone.is_focused().unwrap_or(false) {
                return;
            }

            // ===== 主窗口特殊保护：焦点跳到了我们 app 自己的搜索框/设置窗口 =====
            // 用户在我们 app 内部切换窗口时，不应触发"主窗口失焦隐藏"。
            // 原因：用户按 Ctrl+Alt+Space 唤出搜索框时，如果同时 hideMainOnBlur=true，
            // 主窗口会被一起收起来 → 用户找不到主窗口 → 体验极差。
            //
            // 检查方式：遍历 app 自己的窗口，看是否有其他窗口已获得焦点。
            // 这是只读操作（is_focused），不会引发任何事件。
            if label == "main" {
                let mut self_focused = false;
                for other_label in ["search", "settings"] {
                    if let Some(other) = app.get_webview_window(other_label) {
                        if other.is_focused().unwrap_or(false) {
                            self_focused = true;
                            break;
                        }
                    }
                }
                if self_focused {
                    log::info!(
                        "[blur-hide] main 失焦但焦点在 app 自己的其他窗口，跳过 hide（避免用户找不到主窗口）"
                    );
                    return;
                }
            }

            // 读 settings 决定是否 hide
            let state = app.state::<AppState>();
            let should_hide = {
                let s = state.settings.lock().await;
                let g = &s.general;
                match settings_field {
                    "hideMainOnBlur" => g.hide_main_on_blur,
                    "hideSearchOnBlur" => g.hide_search_on_blur,
                    "hideSettingsOnBlur" => g.hide_settings_on_blur,
                    _ => false,
                }
            };

            if !should_hide {
                return;
            }

            // 隐藏窗口（如果可见）
            match w_clone.hide() {
                Ok(_) => log::info!(
                    "[blur-hide] {} 失焦隐藏（field={}）",
                    label,
                    settings_field
                ),
                Err(e) => log::warn!(
                    "[blur-hide] {} hide 失败: {:?}",
                    label,
                    e
                ),
            }
        });
    });
}
