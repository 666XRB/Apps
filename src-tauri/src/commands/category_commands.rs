//! 分类相关 Tauri 命令
use crate::db::repository;
use crate::error::AppResult;
use crate::models::category::{Category, CreateCategoryPayload, UpdateCategoryPayload};
use crate::state::AppState;
use serde::Deserialize;
use tauri::{AppHandle, State};

/// 列出所有分类
///
/// **为什么用 AppHandle + get_or_wait 而不是 State<'_, AppState>**：
/// 这是启动期（webview 加载完立即调用）的高频命令。
/// `State<'_, AppState>` 是同步注入，找不到 state 直接报 "state not managed"
/// → 命令体根本不跑，前端拿到错误只能重试。
/// 改用 AppHandle + try_state 轮询（最多 5s），彻底消除竞态。
///
/// **其他写命令（create / update / delete / reorder）保留 State<'_, AppState>**：
/// 它们是用户点击触发，setup 早就完成了，user 路径上根本不会遇到 race。
/// 保持原签名减少改动面。
#[tauri::command]
pub async fn get_categories(app: AppHandle) -> AppResult<Vec<Category>> {
    let state = crate::state::get_or_wait(&app).await?;
    repository::list_categories(&state.db().await).await
}

#[tauri::command]
pub async fn create_category(
    state: State<'_, AppState>,
    item: CreateCategoryPayload,
) -> AppResult<Category> {
    repository::create_category(&state.db().await, item).await
}

#[tauri::command]
pub async fn update_category(
    state: State<'_, AppState>,
    id: String,
    updates: UpdateCategoryPayload,
) -> AppResult<Category> {
    repository::update_category(&state.db().await, &id, updates).await
}

#[tauri::command]
pub async fn delete_category(state: State<'_, AppState>, id: String) -> AppResult<()> {
    repository::delete_category(&state.db().await, &id).await
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReorderCategoriesArgs {
    pub ordered_ids: Vec<String>,
}

#[tauri::command]
pub async fn reorder_categories(
    state: State<'_, AppState>,
    args: ReorderCategoriesArgs,
) -> AppResult<()> {
    repository::reorder_categories(&state.db().await, &args.ordered_ids).await
}
