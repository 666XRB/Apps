//! 文件监控相关命令
//!
//! 主要是手动触发"找回文件"和"重新扫描"
use crate::error::AppResult;
use crate::state::AppState;
use std::path::PathBuf;
use tauri::State;

/// 手动触发"找回文件"
/// 当前实现：在已知 parent_dir 中按文件名搜索
///
/// 调用方式：前端发现某项目 path 失效时调用
/// 注意：参数名遵循 Tauri 2 默认 camelCase 转换，
///       Rust 字段 `project_id` → JS 字段 `projectId`
#[tauri::command]
pub async fn recover_project_path(
    state: State<'_, AppState>,
    #[allow(non_snake_case)] project_id: String,
) -> AppResult<Option<String>> {
    use crate::db::repository;

    // 读项目
    let project = repository::get_project(&state.db().await, &project_id).await?;
    if project.item_type != "file" {
        return Ok(None);
    }

    let old_path = PathBuf::from(&project.path);
    let parent = match old_path.parent() {
        Some(p) => p.to_path_buf(),
        None => return Ok(None),
    };
    let file_name = old_path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();

    if !parent.exists() {
        return Ok(None);
    }

    let entries = match std::fs::read_dir(&parent) {
        Ok(e) => e,
        Err(_) => return Ok(None),
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_file() {
            if let Some(n) = p.file_name() {
                if n.to_string_lossy() == file_name {
                    let new_path_str = p.to_string_lossy().to_string();
                    repository::update_project(
                        &state.db().await,
                        &project_id,
                        crate::models::app_item::UpdateProjectPayload {
                            path: Some(new_path_str.clone()),
                            ..Default::default()
                        },
                    )
                    .await?;
                    return Ok(Some(new_path_str));
                }
            }
        }
    }
    Ok(None)
}
