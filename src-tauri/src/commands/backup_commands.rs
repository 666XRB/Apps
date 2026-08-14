//! 备份与恢复命令
//!
//! - `backup_now`: 立即备份数据库到指定目录
//! - `list_backups`: 列出所有备份文件
//! - `restore_backup`: 从指定备份恢复（关键流程：快照→关闭→覆盖→重连）
//! - `delete_backup`: 删除指定备份
//! - `set_backup_dir`: 修改备份目录（持久化 + 立即迁移旧备份）
//! - `get_backup_dir`: 获取当前生效的备份目录
//! - `migrate_data_dir`: 把整个数据目录迁移到新位置
//!
//! ## 数据目录与备份目录的关系
//!
//! - 数据目录 = 用户存放所有应用数据的位置（含数据库、备份快照、pre_restore 快照等子内容）
//! - 默认情况下 = Tauri 默认 `app_data_dir()`
//! - 用户可以"迁移"整个数据目录到任意位置，迁移后所有子内容跟着走
//! - **备份目录**默认是数据目录的 `backups/` 子目录
//!   - 如果用户通过 `set_backup_dir` 显式指定了外部备份目录，那个目录独立于数据目录，不会被迁移
//!
//! ## 数据目录如何记忆
//!
//! 通过 `app_config.json`（独立于数据库）保存用户自定义的数据目录路径，
//! 下次启动时 `app_config::resolve_data_dir` 会优先返回自定义路径。

use crate::app_config;
use crate::db::repository;
use crate::error::{AppError, AppResult};
use crate::state::AppState;
use chrono::Local;
use serde::Deserialize;
use sqlx::sqlite::SqliteConnectOptions;
use sqlx::SqlitePool;
use std::path::{Path, PathBuf};
use tauri::{Emitter, State};

const DEFAULT_BACKUP_SUBDIR: &str = "backups";
const SETTINGS_KEY_BACKUP_DIR: &str = "backup_dir";
const MAX_BACKUPS: usize = 20;

/// 备份文件信息
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub modified: String,
}

/// 获取当前生效的备份目录（持久化到 settings_kv）
///
/// 优先级：
/// 1. `settings_kv` 里用户显式设置的 backup_dir（独立于数据目录，不会被迁移带走）
/// 2. 数据目录下的 `backups/` 子目录（默认，跟随数据目录迁移）
async fn resolve_backup_dir(
    app: &tauri::AppHandle,
    db: &SqlitePool,
) -> AppResult<PathBuf> {
    let default = ensure_data_subdir(app, DEFAULT_BACKUP_SUBDIR)?;
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT value FROM settings_kv WHERE key = ?",
    )
    .bind(SETTINGS_KEY_BACKUP_DIR)
    .fetch_optional(db)
    .await?;
    Ok(row
        .and_then(|(s,)| serde_json::from_str::<String>(&s).ok())
        .map(PathBuf::from)
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(default))
}

/// 立即备份数据库，返回备份文件路径
#[tauri::command]
pub async fn backup_now(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> AppResult<String> {
    let db = state.db().await;
    let backup_dir = resolve_backup_dir(&app, &db).await?;
    if !backup_dir.exists() {
        std::fs::create_dir_all(&backup_dir).map_err(|e| {
            AppError::Other(format!("创建备份目录失败 {}: {}", backup_dir.display(), e))
        })?;
    }

    let timestamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
    let backup_name = format!("apps_backup_{}.db", timestamp);
    let backup_path = backup_dir.join(&backup_name);

    // 用 state.db_path() 而不是写死的 Tauri 默认 —— 迁移后这里要指向新位置
    let source_db = state.db_path().await;
    if !source_db.exists() {
        return Err(AppError::Other(format!(
            "源数据库不存在: {}",
            source_db.display()
        )));
    }

    // 先 flush WAL，确保数据落盘
    repository::flush_wal(&db).await.ok();
    let source_path = source_db.clone();
    std::fs::copy(&source_db, &backup_path).map_err(|e| {
        AppError::Other(format!(
            "备份失败 ({} -> {}): {}",
            source_path.display(),
            backup_path.display(),
            e
        ))
    })?;

    log::info!("已创建备份: {}", backup_path.display());

    // 清理过期备份
    cleanup_old_backups(&backup_dir, MAX_BACKUPS).ok();

    Ok(backup_path.to_string_lossy().to_string())
}

/// 列出所有备份文件，按时间倒序
#[tauri::command]
pub async fn list_backups(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> AppResult<Vec<BackupInfo>> {
    let db = state.db().await;
    let backup_dir = resolve_backup_dir(&app, &db).await?;
    if !backup_dir.exists() {
        return Ok(Vec::new());
    }
    let mut backups: Vec<BackupInfo> = Vec::new();

    let entries = std::fs::read_dir(&backup_dir)
        .map_err(|e| AppError::Other(format!("读取备份目录失败: {}", e)))?;

    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => continue,
        };
        if !name.starts_with("apps_backup_") || !name.ends_with(".db") {
            continue;
        }
        let meta = match std::fs::metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| {
                chrono::DateTime::<Local>::from(std::time::UNIX_EPOCH + d).to_rfc3339()
            })
            .unwrap_or_default();

        backups.push(BackupInfo {
            name,
            path: path.to_string_lossy().to_string(),
            size: meta.len(),
            modified,
        });
    }

    backups.sort_by(|a, b| b.modified.cmp(&a.modified));
    Ok(backups)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupPathArgs {
    pub backup_path: String,
}

/// 从指定备份恢复（覆盖当前数据库）
///
/// 关键流程：
/// 1. flush WAL → 把当前 DB 备份到 pre_restore 目录
/// 2. 关闭当前连接池（释放文件锁）
/// 3. 用源备份覆盖当前 DB
/// 4. 重新打开连接池并替换 state 中的引用（无需重启）
#[tauri::command]
pub async fn restore_backup(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    args: BackupPathArgs,
) -> AppResult<()> {
    let backup = PathBuf::from(&args.backup_path);
    if !backup.exists() {
        return Err(AppError::Other(format!("备份文件不存在: {}", args.backup_path)));
    }
    // 用 state.db_path() —— 迁移后这里指向新数据目录
    let current_db = state.db_path().await;

    if !current_db.exists() {
        return Err(AppError::Other(format!(
            "当前数据库不存在: {}",
            current_db.display()
        )));
    }

    log::info!(
        "开始恢复: {} -> {}",
        backup.display(),
        current_db.display()
    );

    // 1) 先把当前 DB 备份一份到 pre_restore 目录（保险）
    let safety_dir = ensure_data_subdir(&app, "pre_restore")?;
    let safety_name = format!(
        "pre_restore_{}.db",
        Local::now().format("%Y%m%d_%H%M%S")
    );
    let safety_path = safety_dir.join(&safety_name);
    {
        let db = state.db().await;
        repository::flush_wal(&db).await.ok();
    }
    std::fs::copy(&current_db, &safety_path).map_err(|e| {
        AppError::Other(format!(
            "恢复前快照失败 ({} -> {}): {}",
            current_db.display(),
            safety_path.display(),
            e
        ))
    })?;
    log::info!("已创建恢复前快照: {}", safety_path.display());

    // 2) ===== 修复：先 close + drop 旧 pool，再复制文件，最后 open 新 pool =====
    // 之前的 bug：旧 pool close 后立刻 open 新 pool（但文件还是旧的），
    // 然后才 copy 备份文件覆盖 → 新 pool 持有旧 fd，文件被覆盖后 SQLite WAL/journal 错乱
    // 新流程：彻底 drop 旧 pool → copy 备份 → open 新 pool（直接拿新内容）
    {
        let pool = state.db().await;
        pool.close().await;
        // drop(state) 在这里不必要（state 来自 tauri::State，跨 await 是 OK 的）
        // 但我们要把 old_pool 真正释放掉，再操作文件
    }
    // 显式把 state 里的 db_lock 置为"无"（用一个临时空 pool 替换并立即 close）
    // 实际上更稳妥：直接 replace_db 一个新 pool，但让它指向一个"过渡"路径
    // 这里用更简单的做法：state.db() 拿到的是 clone，旧 pool 已经被 close + 即将 drop
    // 然后立刻 copy 文件
    // 注意：state.replace_db() 替换的是 state 内的 pool，旧 pool 引用在替换后会 drop
    // 之前用临时占位 pool 的做法容易让人困惑，直接两步：先关，再拷，再开

    // 3) 复制备份到当前位置
    if let Err(e) = std::fs::copy(&backup, &current_db) {
        log::error!("恢复覆盖失败，尝试回滚: {}", e);
        // 重新回滚：再覆盖一次 safety_path -> current_db
        if let Err(ee) = std::fs::copy(&safety_path, &current_db) {
            return Err(AppError::Other(format!(
                "恢复失败且回滚失败: {} (回滚错误: {})",
                e, ee
            )));
        }
        return Err(AppError::Other(format!("恢复失败已回滚: {}", e)));
    }

    // 4) 删除 -wal 和 -shm 文件（如果有）
    //    旧 DB 的 WAL 数据可能指向旧 schema，覆盖后这些文件必须删掉
    //    否则 SQLite 可能 replay 错误的 WAL 数据
    let wal_path = current_db.with_extension("db-wal");
    let shm_path = current_db.with_extension("db-shm");
    let _ = std::fs::remove_file(&wal_path);
    let _ = std::fs::remove_file(&shm_path);

    // 5) 打开新 pool（指向刚刚 copy 进来的新文件）
    let new_pool = open_db_pool(&current_db).await?;
    let old_pool = state.replace_db(new_pool).await;
    // 旧 pool 之前已经 close，这里 drop 释放
    drop(old_pool);

    // 6) 重新启用外键约束（每个新连接都要做一次）
    let _ = sqlx::query("PRAGMA foreign_keys = ON;")
        .execute(&state.db().await)
        .await;

    log::info!("恢复完成，数据库连接池已热替换");

    // 通知前端：数据库已替换，前端 store 应立即重读所有数据
    if let Err(e) = app.emit("data-restored", ()) {
        log::warn!("emit data-restored 失败: {:?}", e);
    }

    let _ = app; // 保留参数
    Ok(())
}

/// 修改备份目录并立即把已有备份迁移过去
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetBackupDirArgs {
    pub new_dir: String,
}

/// 修改备份目录并立即把已有备份迁移过去
#[tauri::command]
pub async fn set_backup_dir(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    args: SetBackupDirArgs,
) -> AppResult<String> {
    let new_dir = PathBuf::from(&args.new_dir);
    if !new_dir.exists() {
        std::fs::create_dir_all(&new_dir).map_err(|e| {
            AppError::Other(format!("创建目录失败: {}", e))
        })?;
    }

    // 取出当前生效的备份目录
    let db = state.db().await;
    let current = resolve_backup_dir(&app, &db).await?;
    drop(db);

    if current == new_dir {
        return Ok(new_dir.to_string_lossy().to_string());
    }

    // 迁移已有备份文件
    if current.exists() {
        if let Ok(entries) = std::fs::read_dir(&current) {
            for entry in entries.flatten() {
                let p = entry.path();
                if !p.is_file() {
                    continue;
                }
                let name = p
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("")
                    .to_string();
                let dest = new_dir.join(&name);
                if std::fs::rename(&p, &dest).is_err() {
                    // 跨盘时回退到 copy
                    let _ = std::fs::copy(&p, &dest);
                    let _ = std::fs::remove_file(&p);
                }
            }
        }
    }

    // 持久化新路径
    let db = state.db().await;
    let json = serde_json::to_string(&new_dir.to_string_lossy().to_string())?;
    sqlx::query(
        "INSERT INTO settings_kv (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(SETTINGS_KEY_BACKUP_DIR)
    .bind(json)
    .execute(&db)
    .await?;

    log::info!(
        "备份目录已更新: {} -> {}",
        current.display(),
        new_dir.display()
    );
    Ok(new_dir.to_string_lossy().to_string())
}

/// 获取当前生效的备份目录
#[tauri::command]
pub async fn get_backup_dir(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> AppResult<String> {
    let db = state.db().await;
    let dir = resolve_backup_dir(&app, &db).await?;
    Ok(dir.to_string_lossy().to_string())
}

/// 删除指定备份
#[tauri::command]
pub async fn delete_backup(args: BackupPathArgs) -> AppResult<()> {
    let path = PathBuf::from(&args.backup_path);
    if !path.exists() {
        return Err(AppError::Other(format!("备份不存在: {}", args.backup_path)));
    }
    std::fs::remove_file(&path)
        .map_err(|e| AppError::Other(format!("删除备份失败: {}", e)))?;
    log::info!("已删除备份: {}", path.display());
    Ok(())
}

/// 把整个数据目录迁移到新位置
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrateDataDirArgs {
    pub new_dir: String,
}

/// 迁移整个数据目录到新位置
///
/// ## 关键步骤
///
/// 1. **找源目录** —— 用 `app_config::resolve_data_dir`（这是"实际生效"的数据目录，
///    不依赖 `state.db_path` 的潜在不一致）
/// 2. **关 pool** —— 释放文件锁
/// 3. **移动所有内容** —— 顶层文件 + 整个子目录树（如 `backups/`、`pre_restore/`），
///    **跳过 `app_config.json`**（这个文件记录了"新数据目录"自身的位置，必须留在 Tauri 默认位置）
/// 4. **持久化新路径** —— `app_config::set_data_dir` 把新目录写进 `app_config.json`
///    （这一步是用户最关心的"记忆"！没它下次启动还是读 Tauri 默认 → 空数据 → 又得点恢复）
/// 5. **更新 state** —— `set_db_path` + `replace_db` 让 in-memory 状态立刻指向新位置
/// 6. **通知前端** —— `data-restored` 事件触发所有窗口重读
///
/// 整个流程**不需要重启应用**，立即生效。
#[tauri::command]
pub async fn migrate_data_dir(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    args: MigrateDataDirArgs,
) -> AppResult<String> {
    let new_dir = PathBuf::from(&args.new_dir);

    // 用 resolve_data_dir 找真正的当前数据目录
    // （不要用 state.db_path().await().parent() —— 那是历史逻辑，但 state 在边缘场景可能不一致）
    let old_dir = app_config::resolve_data_dir(&app)?;
    log::info!("迁移源目录（实际生效）: {}", old_dir.display());

    if new_dir == old_dir {
        return Err(AppError::Other("新目录与原目录相同".into()));
    }

    // 拒绝迁移到 app_config.json 所在目录（会冲突）
    let config_path = app_config::config_file_path(&app)?;
    if new_dir == config_path.parent().unwrap_or(&new_dir) {
        return Err(AppError::Other(format!(
            "不能迁移到配置目录本身（{}）",
            config_path.display()
        )));
    }

    if !new_dir.exists() {
        std::fs::create_dir_all(&new_dir).map_err(|e| {
            AppError::Other(format!("创建目录失败: {}", e))
        })?;
    }

    // 1) 关闭连接（释放文件锁）
    {
        let pool = state.db().await;
        pool.close().await;
    }

    // 2) 移动源目录里的所有内容到新目录
    //    - 顶层文件：逐个移动（跳过 app_config.json，那个文件记录的是数据目录位置本身）
    //    - 子目录：整个移动（用 fs::rename，跨盘会自动 fallback 到 copy + remove）
    let mut moved: Vec<String> = Vec::new();
    if old_dir.exists() {
        let entries = std::fs::read_dir(&old_dir).map_err(|e| {
            AppError::Other(format!("读取原目录失败: {}", e))
        })?;
        for entry in entries.flatten() {
            let p = entry.path();
            let name = p
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_string();
            // 跳过 app_config.json —— 它存的是数据目录自身位置，必须留在 Tauri 默认位置
            if name == crate::app_config::CONFIG_FILE_NAME {
                log::info!("跳过 {}（配置自身）", p.display());
                continue;
            }
            let dest = new_dir.join(&name);
            if p.is_file() {
                // 移动单个文件
                if std::fs::rename(&p, &dest).is_err() {
                    std::fs::copy(&p, &dest).map_err(|e| {
                        AppError::Other(format!("复制文件 {} 失败: {}", p.display(), e))
                    })?;
                    let _ = std::fs::remove_file(&p);
                }
                moved.push(name);
            } else if p.is_dir() {
                // 移动整个子目录（含 backups/、pre_restore/）
                if std::fs::rename(&p, &dest).is_err() {
                    // 跨盘：手动 copy + remove
                    if let Err(e) = copy_dir_recursive(&p, &dest) {
                        return Err(AppError::Other(format!(
                            "移动子目录 {} 失败: {}",
                            p.display(),
                            e
                        )));
                    }
                    let _ = std::fs::remove_dir_all(&p);
                }
                moved.push(format!("{}/", name));
            }
        }
    }

    log::info!(
        "已迁移 {} 项: {} -> {}",
        moved.len(),
        old_dir.display(),
        new_dir.display()
    );

    // 3) 持久化新路径到 app_config.json（关键！没它下次启动还是读 Tauri 默认 → 空数据）
    app_config::set_data_dir(&app, &new_dir)?;

    // 4) 在新目录重新建立连接池 + 更新 state.db_path
    let new_db_path = new_dir.join("apps.db");
    match open_db_pool(&new_db_path).await {
        Ok(new_pool) => {
            let _ = state.replace_db(new_pool).await;
            state.set_db_path(new_db_path.clone()).await;
            log::info!("数据库连接池已切换到新目录: {}", new_db_path.display());
        }
        Err(e) => {
            log::warn!("在新目录重连失败: {}", e);
            return Err(AppError::Other(format!(
                "已迁移文件到新位置，但无法重新连接数据库: {}",
                e
            )));
        }
    }

    // 5) 通知前端：数据已迁移，前端 store 应重读（settings + 项目列表）
    if let Err(e) = app.emit("data-restored", ()) {
        log::warn!("emit data-restored 失败: {:?}", e);
    }
    // 同时通知 settings 窗口重读（因为可能在不同窗口修改过 data path）
    if let Err(e) = app.emit("settings:changed", ()) {
        log::warn!("emit settings:changed 失败: {:?}", e);
    }

    Ok(new_dir.to_string_lossy().to_string())
}

/// 递归复制目录（用于跨盘移动子目录时的 fallback）
fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    if !dst.exists() {
        std::fs::create_dir_all(dst)?;
    }
    for entry in std::fs::read_dir(src)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        let from = entry.path();
        let to = dst.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            std::fs::copy(&from, &to)?;
        }
    }
    Ok(())
}

// ============================================================
// 内部辅助
// ============================================================

/// 打开一个 SQLite 连接池
async fn open_db_pool(path: &Path) -> AppResult<SqlitePool> {
    let url = format!("sqlite://{}?mode=rwc", path.display());
    let opts: SqliteConnectOptions = url.parse().map_err(|e: sqlx::Error| {
        AppError::Other(format!("无法解析 DB URL: {}", e))
    })?;
    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(opts)
        .await?;
    sqlx::query("PRAGMA foreign_keys = ON;")
        .execute(&pool)
        .await?;
    Ok(pool)
}

/// 清理过期备份，保留最新的 N 个
fn cleanup_old_backups(dir: &Path, keep: usize) -> AppResult<()> {
    let entries = std::fs::read_dir(dir)
        .map_err(|e| AppError::Other(format!("读取备份目录失败: {}", e)))?;
    let mut files: Vec<(PathBuf, std::time::SystemTime)> = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if !name.starts_with("apps_backup_") || !name.ends_with(".db") {
            continue;
        }
        if let Ok(meta) = path.metadata() {
            if let Ok(modified) = meta.modified() {
                files.push((path, modified));
            }
        }
    }
    files.sort_by(|a, b| b.1.cmp(&a.1));
    for (path, _) in files.into_iter().skip(keep) {
        if let Err(e) = std::fs::remove_file(&path) {
            log::warn!("删除过期备份失败 {}: {}", path.display(), e);
        } else {
            log::info!("已清理过期备份: {}", path.display());
        }
    }
    Ok(())
}

/// 确保数据子目录存在
///
/// **跟随数据目录迁移** —— 通过 `app_config::resolve_data_dir` 获取实际生效的数据目录，
/// 而不是 Tauri 默认 `app_data_dir()`。这样当用户迁移数据目录后：
/// - `backups/`、`pre_restore/` 等子目录会跟着去新位置
/// - 不需要任何额外操作
pub fn ensure_data_subdir(app: &tauri::AppHandle, sub: &str) -> AppResult<PathBuf> {
    let base = app_config::resolve_data_dir(app)?;
    let dir = base.join(sub);
    if !dir.exists() {
        std::fs::create_dir_all(&dir)
            .map_err(|e| AppError::Other(format!("创建 {} 失败: {}", sub, e)))?;
    }
    Ok(dir)
}
