//! 应用全局配置（独立于数据库）
//!
//! **为什么需要独立配置文件？**
//!
//! 我们允许用户迁移整个数据目录到任意位置。但数据目录**本身**的路径不能存到
//! 数据库里 —— 因为数据库就在数据目录里！典型的鸡生蛋问题。
//!
//! 所以用一个**独立**的配置文件，存放在 Tauri 默认 `app_data_dir()` 下
//! （这个目录**永远**不会被迁移走，迁移走的是 settings、backups、apps.db 等内容）。
//!
//! ## 存储位置
//!
//! ```
//! <Tauri 默认 app_data_dir>/app_config.json
//!   例如：C:\Users\xxx\AppData\Roaming\com.apps.launcher\app_config.json
//! ```
//!
//! ## 当前字段
//!
//! - `data_dir`         : 用户自定义的数据目录（迁移后）
//! - `data_dir_set_at`  : 设置时间（rfc3339）
//!
//! ## 失败回退
//!
//! 读不到 / 解析失败 → 视为"未设置" → 走 Tauri 默认数据目录

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use tauri::Manager;

/// 配置文件名（独立于数据库，迁移不能带走它）
pub const CONFIG_FILE_NAME: &str = "app_config.json";

/// 内存中的 config 缓存（避免每次都读文件）
static CACHED_CONFIG: OnceLock<std::sync::RwLock<AppConfig>> = OnceLock::new();

/// 应用全局配置
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    /// 用户自定义数据目录（迁移后）
    /// - `None` 或空字符串 = 使用 Tauri 默认
    #[serde(default)]
    pub data_dir: Option<String>,
    /// 设置时间
    #[serde(default)]
    pub data_dir_set_at: Option<String>,
}

impl AppConfig {
    /// 从 Tauri 默认 app_data_dir 加载
    /// 失败（文件不存在、解析错误）→ 返回 Default
    pub fn load(app: &tauri::AppHandle) -> Self {
        let path = match config_file_path(app) {
            Ok(p) => p,
            Err(_) => return Self::default(),
        };
        if !path.exists() {
            return Self::default();
        }
        match std::fs::read_to_string(&path) {
            Ok(s) => serde_json::from_str::<AppConfig>(&s).unwrap_or_default(),
            Err(_) => Self::default(),
        }
    }

    /// 持久化到磁盘（写整个 config，不存在则创建）
    pub fn save(&self, app: &tauri::AppHandle) -> AppResult<()> {
        let path = config_file_path(app)?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| {
                AppError::Other(format!("创建配置目录失败: {}", e))
            })?;
        }
        let json = serde_json::to_string_pretty(self)
            .map_err(|e| AppError::Other(format!("序列化 config 失败: {}", e)))?;
        // 原子写入：先写临时文件，再 rename（防止写一半被中断导致损坏）
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, json)
            .map_err(|e| AppError::Other(format!("写 config 失败: {}", e)))?;
        std::fs::rename(&tmp, &path)
            .map_err(|e| AppError::Other(format!("替换 config 失败: {}", e)))?;
        log::info!("配置已保存: {}", path.display());
        Ok(())
    }
}

/// 配置文件路径（独立于数据目录，固定在 Tauri 默认位置）
pub fn config_file_path(app: &tauri::AppHandle) -> AppResult<PathBuf> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Other(format!("无法获取 Tauri 默认数据目录: {}", e)))?;
    Ok(base.join(CONFIG_FILE_NAME))
}

/// ============== 全局缓存辅助 ==============

/// 初始化全局缓存（启动时调用一次）
pub fn init_cache(app: &tauri::AppHandle) {
    let config = AppConfig::load(app);
    let _ = CACHED_CONFIG.set(std::sync::RwLock::new(config));
    log::info!("app_config 缓存已初始化");
}

/// 获取当前生效的数据目录路径
///
/// 优先级：用户自定义 > Tauri 默认
pub fn resolve_data_dir(app: &tauri::AppHandle) -> AppResult<PathBuf> {
    // 优先从内存缓存读
    if let Some(cache) = CACHED_CONFIG.get() {
        if let Ok(g) = cache.read() {
            if let Some(custom) = &g.data_dir {
                let p = PathBuf::from(custom);
                if !p.as_os_str().is_empty() {
                    return Ok(p);
                }
            }
        }
    }
    // 缓存里没有 → 从文件读一次（兜底）
    let config = AppConfig::load(app);
    if let Some(custom) = &config.data_dir {
        if !custom.is_empty() {
            return Ok(PathBuf::from(custom));
        }
    }
    // 最后兜底：Tauri 默认
    let p = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Other(format!("无法获取 Tauri 默认数据目录: {}", e)))?;
    Ok(p)
}

/// 设置自定义数据目录（持久化到 config + 更新缓存）
pub fn set_data_dir(app: &tauri::AppHandle, new_dir: &Path) -> AppResult<()> {
    let mut config = AppConfig::load(app);
    config.data_dir = Some(new_dir.to_string_lossy().to_string());
    config.data_dir_set_at = Some(chrono::Utc::now().to_rfc3339());
    config.save(app)?;
    // 同步更新缓存
    if let Some(cache) = CACHED_CONFIG.get() {
        if let Ok(mut g) = cache.write() {
            *g = config;
        }
    }
    log::info!("已设置自定义数据目录: {}", new_dir.display());
    Ok(())
}

/// 清除自定义数据目录（回退到 Tauri 默认）
#[allow(dead_code)]
pub fn clear_data_dir(app: &tauri::AppHandle) -> AppResult<()> {
    let mut config = AppConfig::load(app);
    config.data_dir = None;
    config.data_dir_set_at = None;
    config.save(app)?;
    if let Some(cache) = CACHED_CONFIG.get() {
        if let Ok(mut g) = cache.write() {
            *g = config;
        }
    }
    log::info!("已清除自定义数据目录，恢复 Tauri 默认");
    Ok(())
}
