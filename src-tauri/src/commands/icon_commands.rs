//! 图标提取命令
use crate::error::{AppError, AppResult};
use crate::services::icon_extractor::IconExtractor;
use serde::Deserialize;
use std::path::PathBuf;
use tauri::Manager;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractIconArgs {
    pub file_path: String,
    /// 缓存策略："cache"（默认，命中缓存直接返回）|"noCache"（强制重提取）
    #[serde(default)]
    pub force: bool,
}

#[tauri::command]
pub async fn extract_icon(
    app: tauri::AppHandle,
    args: ExtractIconArgs,
) -> AppResult<String> {
    let cache_dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| AppError::Other(format!("无法获取缓存目录: {}", e)))?
        .join("icons");

    let extractor = IconExtractor::new(PathBuf::from(cache_dir));
    extractor.extract(&args.file_path, args.force).await
}
