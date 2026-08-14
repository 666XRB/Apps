//! 数据目录命令
//!
//! - `get_data_dir`: 获取**实际生效**的数据目录路径
//!   - 优先返回用户自定义的目录（来自 `app_config.json`）
//!   - 没有自定义则返回 Tauri 默认
//! - `open_data_dir`: 在资源管理器中打开实际数据目录
//! - `open_path`: 在系统文件管理器中打开任意路径
//! - `get_dir_size`: 递归计算目录占用空间（字节数）

use crate::app_config;
use crate::error::{AppError, AppResult};
use serde::Deserialize;
use std::path::{Path, PathBuf};

/// 获取**实际生效**的应用数据目录（用户迁移后这个会返回新位置）
#[tauri::command]
pub async fn get_data_dir(app: tauri::AppHandle) -> AppResult<String> {
    let path = app_config::resolve_data_dir(&app)?;
    Ok(path.to_string_lossy().to_string())
}

/// 在资源管理器中打开**实际生效**的数据目录
#[tauri::command]
pub async fn open_data_dir(app: tauri::AppHandle) -> AppResult<()> {
    let path = app_config::resolve_data_dir(&app)?;
    open_in_explorer(&path)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPathArgs {
    pub path: String,
}

/// 在系统文件管理器中打开任意路径
#[tauri::command]
pub async fn open_path(args: OpenPathArgs) -> AppResult<()> {
    let p = std::path::PathBuf::from(&args.path);
    if !p.exists() {
        return Err(AppError::NotFound(format!("路径不存在: {}", args.path)));
    }
    open_in_explorer(&p)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetDirSizeArgs {
    pub path: String,
}

/// 递归计算目录/文件占用的磁盘空间（字节数）
///
/// - 不存在 → 0
/// - 是文件 → 该文件大小
/// - 是目录 → 递归累加所有子文件大小（不进 symlink，避免死循环）
/// - 单个文件/子目录无权限访问 → 跳过并 log warn（不让整个统计失败）
#[tauri::command]
pub async fn get_dir_size(args: GetDirSizeArgs) -> AppResult<u64> {
    let path = PathBuf::from(&args.path);
    if !path.exists() {
        return Ok(0);
    }
    // 用 blocking 任务跑（递归 IO 是阻塞操作）
    tauri::async_runtime::spawn_blocking(move || dir_size_sync(&path))
        .await
        .map_err(|e| AppError::Other(format!("spawn_blocking 失败: {}", e)))?
        .map_err(|e| AppError::Other(format!("计算目录大小失败: {}", e)))
}

fn dir_size_sync(path: &Path) -> std::io::Result<u64> {
    let mut total: u64 = 0;
    if path.is_file() {
        return Ok(path.metadata()?.len());
    }
    for entry in std::fs::read_dir(path)? {
        let entry = match entry {
            Ok(e) => e,
            Err(e) => {
                log::warn!("dir_size: 读取条目失败 {}: {}", path.display(), e);
                continue;
            }
        };
        let file_type = match entry.file_type() {
            Ok(t) => t,
            Err(e) => {
                log::warn!("dir_size: file_type 失败: {}", e);
                continue;
            }
        };
        if file_type.is_file() {
            match entry.metadata() {
                Ok(m) => total += m.len(),
                Err(e) => log::warn!("dir_size: 读文件大小失败: {}", e),
            }
        } else if file_type.is_dir() {
            // 不递归进 symlink 目录（避免死循环）
            match dir_size_sync(&entry.path()) {
                Ok(n) => total += n,
                Err(e) => log::warn!("dir_size: 子目录统计失败 {}: {}", entry.path().display(), e),
            }
        }
        // symlink 跳过
    }
    Ok(total)
}

fn open_in_explorer(path: &std::path::Path) -> AppResult<()> {
    use std::process::Command;
    if !path.exists() {
        std::fs::create_dir_all(path).map_err(|e| {
            AppError::Other(format!("创建目录失败: {}", e))
        })?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(path)
            .spawn()
            .map_err(|e| AppError::Other(format!("打开目录失败: {}", e)))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| AppError::Other(format!("打开目录失败: {}", e)))?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| AppError::Other(format!("打开目录失败: {}", e)))?;
    }
    log::info!("已打开路径: {}", path.display());
    Ok(())
}
