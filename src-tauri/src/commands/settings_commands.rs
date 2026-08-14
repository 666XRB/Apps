//! 设置相关 Tauri 命令
use crate::db::repository;
use crate::error::AppResult;
use crate::models::settings::Settings;
use crate::state::AppState;
use tauri::{AppHandle, Emitter, State};

/// 加载设置
///
/// **为什么用 AppHandle + get_or_wait 而不是 State<'_, AppState>**：
/// 启动期由 useSettingsStore.load() 调用，webview 加载完立即触发。
/// 改用 try_state 轮询（最多 5s）解决 "state not managed" race。
#[tauri::command]
pub async fn get_settings(app: AppHandle) -> AppResult<Settings> {
    let state = crate::state::get_or_wait(&app).await?;
    repository::load_settings(&state.db().await).await
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: Settings,
) -> AppResult<Settings> {
    let db = state.db().await;
    repository::save_settings(&db, &settings).await?;
    // ===== 双保险：save_settings 内部已经 flush_wal，这里再显式调一次 =====
    // 解决"透明度设了重启后没了"——多窗口并发写 settings 时，确保最新值落盘
    repository::flush_wal(&db).await.ok();
    let mut guard = state.settings.lock().await;
    *guard = settings.clone();
    // 通知所有窗口：设置已变更，让它们重读
    // 这是因为每个 Tauri 窗口是独立 JS 上下文，useSettingsStore 不共享
    // 没有这个事件，settings 窗口改了设置，search 窗口的 SearchPanel 不会重新渲染
    let _ = app.emit("settings:changed", &settings);
    Ok(settings)
}
