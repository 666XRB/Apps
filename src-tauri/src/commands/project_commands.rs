//! 项目相关 Tauri 命令
use crate::db::repository;
use crate::error::AppResult;
use crate::models::app_item::{AppItem, CreateProjectPayload, UpdateProjectPayload};
use crate::services::file_watcher::FileWatcher;
use crate::state::AppState;
use serde::Deserialize;
use tauri::{AppHandle, Manager, State};

/// 列出项目（可按分类过滤）
///
/// **为什么用 AppHandle + get_or_wait 而不是 State<'_, AppState>**：
/// 和 get_categories 一样，这是启动期就调用的命令。
/// `get_or_wait` 内部用 try_state 轮询（最多 5s）解决 "state not managed" race。
#[tauri::command]
pub async fn get_projects(
    app: AppHandle,
    category_id: Option<String>,
) -> AppResult<Vec<AppItem>> {
    let state = crate::state::get_or_wait(&app).await?;
    repository::list_projects(&state.db().await, category_id.as_deref()).await
}

#[tauri::command]
pub async fn create_project(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    item: CreateProjectPayload,
) -> AppResult<AppItem> {
    let created = repository::create_project(&state.db().await, item).await?;

    // ===== 新增 file-type 项目 → 加入监控 =====
    if created.item_type == "file" {
        if let Some(fw) = app.try_state::<FileWatcher>() {
            let path = std::path::PathBuf::from(&created.path);
            if let Err(e) = fw.watch_project(&created.id, path).await {
                log::warn!("[project] 新增项目后注册监控失败: {:?}", e);
            }
        }
    }

    Ok(created)
}

#[tauri::command]
pub async fn update_project(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    id: String,
    updates: UpdateProjectPayload,
) -> AppResult<AppItem> {
    let updated = repository::update_project(&state.db().await, &id, updates).await?;

    // ===== path 变化且是 file-type → 重新注册监控 =====
    if updated.item_type == "file" {
        if let Some(fw) = app.try_state::<FileWatcher>() {
            let path = std::path::PathBuf::from(&updated.path);
            if let Err(e) = fw.update_path(&id, path).await {
                log::warn!("[project] 更新 path 后重新注册监控失败: {:?}", e);
            }
        }
    }

    Ok(updated)
}

#[tauri::command]
pub async fn delete_project(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    id: String,
) -> AppResult<()> {
    repository::delete_project(&state.db().await, &id).await?;
    if let Some(fw) = app.try_state::<FileWatcher>() {
        fw.unwatch(&id).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn force_delete_project(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    id: String,
) -> AppResult<()> {
    repository::delete_project_with_force(&state.db().await, &id, true).await?;
    if let Some(fw) = app.try_state::<FileWatcher>() {
        fw.unwatch(&id).await;
    }
    Ok(())
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderProjectsArgs {
    pub category_id: String,
    pub ordered_ids: Vec<String>,
}

#[tauri::command]
pub async fn reorder_projects(
    state: State<'_, AppState>,
    args: ReorderProjectsArgs,
) -> AppResult<()> {
    repository::reorder_projects(&state.db().await, &args.category_id, &args.ordered_ids).await
}
