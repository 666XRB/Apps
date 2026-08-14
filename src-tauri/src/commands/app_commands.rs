//! 应用启动命令
use crate::db::repository;
use crate::error::AppResult;
use crate::services::app_launcher::AppLauncher;
use crate::services::sys_integration;
use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub async fn launch_app(state: State<'_, AppState>, id: String) -> AppResult<()> {
    let item = repository::get_project(&state.db().await, &id).await?;
    launch_item(item, false, &state, &id).await
}

#[tauri::command]
pub async fn launch_app_as_admin(
    state: State<'_, AppState>,
    id: String,
) -> AppResult<()> {
    let item = repository::get_project(&state.db().await, &id).await?;
    launch_item(item, true, &state, &id).await
}

async fn launch_item(
    item: crate::models::app_item::AppItem,
    as_admin: bool,
    state: &State<'_, AppState>,
    id: &str,
) -> AppResult<()> {
    if as_admin {
        // 管理员模式：直接走 AppLauncher 的 launch_as_admin
        // UWP 的管理员模式没有太大意义，但保持一致走 AppLauncher
        AppLauncher::launch_as_admin(&item).await?;
    } else {
        // 普通模式：UWP 走专属通道
        if item.item_type == "uwp" {
            sys_integration::launch_uwp(&item.path)?;
        } else {
            AppLauncher::launch(&item).await?;
        }
    }

    // 启动成功后异步标记最近使用（不阻塞启动）
    let pool = state.db().await;
    let id_clone = id.to_string();
    tauri::async_runtime::spawn(async move {
        if let Err(e) = repository::mark_project_used(&pool, &id_clone).await {
            log::warn!("标记最近使用失败: {}", e);
        }
    });

    Ok(())
}
