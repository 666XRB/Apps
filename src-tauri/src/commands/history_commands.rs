//! 搜索历史命令
use crate::db::repository;
use crate::error::AppResult;
use crate::state::AppState;
use serde::Deserialize;
use tauri::State;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddSearchHistoryArgs {
    pub query: String,
    pub selected_item_id: Option<String>,
}

#[tauri::command]
pub async fn add_search_history(
    state: State<'_, AppState>,
    args: AddSearchHistoryArgs,
) -> AppResult<repository::SearchHistoryEntry> {
    repository::add_search_history(
        &state.db().await,
        &args.query,
        args.selected_item_id.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn get_search_history(
    state: State<'_, AppState>,
    limit: Option<i64>,
) -> AppResult<Vec<repository::SearchHistoryEntry>> {
    repository::list_search_history(&state.db().await, limit.unwrap_or(20)).await
}

#[tauri::command]
pub async fn clear_search_history(state: State<'_, AppState>) -> AppResult<()> {
    repository::clear_search_history(&state.db().await).await
}
