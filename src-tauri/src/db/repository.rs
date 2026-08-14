//! 数据访问层（仓储模式）
use crate::error::{AppError, AppResult};
use crate::models::app_item::{AppItem, CreateProjectPayload, ItemType, UpdateProjectPayload};
use crate::models::category::{
    Category, CreateCategoryPayload, UpdateCategoryPayload, CATEGORY_UNCATEGORIZED_ID,
};
use crate::models::settings::Settings;
use serde::{Deserialize, Serialize};
use sqlx::{FromRow, Row, SqlitePool};
use uuid::Uuid;

// ============================================================
// 分类 (Category)
// ============================================================

pub async fn list_categories(pool: &SqlitePool) -> AppResult<Vec<Category>> {
    let rows = sqlx::query_as::<_, Category>(
        "SELECT id, name, icon, color, sort_order, is_built_in, created_at, updated_at
         FROM categories ORDER BY sort_order ASC, created_at ASC",
    )
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn get_category(pool: &SqlitePool, id: &str) -> AppResult<Category> {
    let row = sqlx::query_as::<_, Category>(
        "SELECT id, name, icon, color, sort_order, is_built_in, created_at, updated_at
         FROM categories WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound(format!("分类 {} 不存在", id)))?;
    Ok(row)
}

pub async fn create_category(
    pool: &SqlitePool,
    payload: CreateCategoryPayload,
) -> AppResult<Category> {
    if payload.name.trim().is_empty() {
        return Err(AppError::InvalidArgument("分类名不能为空".into()));
    }
    let id = Uuid::new_v4().to_string();
    let now = Category::now();
    let icon = payload.icon.unwrap_or_else(|| "📂".to_string());
    let color = payload.color.unwrap_or_else(|| "#007AFF".to_string());

    // sort_order = 当前最大值 + 1
    let max_sort: i32 = sqlx::query("SELECT COALESCE(MAX(sort_order), -1) AS m FROM categories")
        .fetch_one(pool)
        .await?
        .try_get("m")?;
    let sort_order = max_sort + 1;

    sqlx::query(
        "INSERT INTO categories (id, name, icon, color, sort_order, is_built_in, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
    )
    .bind(&id)
    .bind(&payload.name)
    .bind(&icon)
    .bind(&color)
    .bind(sort_order)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await?;
    flush_wal(pool).await.ok();

    Ok(Category {
        id,
        name: payload.name,
        icon,
        color,
        sort_order,
        is_built_in: false,
        created_at: now.clone(),
        updated_at: now,
    })
}

pub async fn update_category(
    pool: &SqlitePool,
    id: &str,
    payload: UpdateCategoryPayload,
) -> AppResult<Category> {
    let existing = get_category(pool, id).await?;
    let new_name = payload.name.unwrap_or(existing.name);
    let new_icon = payload.icon.unwrap_or(existing.icon);
    let new_color = payload.color.unwrap_or(existing.color);
    let new_sort = payload.sort_order.unwrap_or(existing.sort_order);
    let now = Category::now();

    sqlx::query(
        "UPDATE categories SET name = ?, icon = ?, color = ?, sort_order = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&new_name)
    .bind(&new_icon)
    .bind(&new_color)
    .bind(new_sort)
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?;
    flush_wal(pool).await.ok();

    Ok(Category {
        id: id.to_string(),
        name: new_name,
        icon: new_icon,
        color: new_color,
        sort_order: new_sort,
        is_built_in: existing.is_built_in,
        created_at: existing.created_at,
        updated_at: now,
    })
}

pub async fn delete_category(pool: &SqlitePool, id: &str) -> AppResult<()> {
    let existing = get_category(pool, id).await?;
    if existing.is_built_in {
        return Err(AppError::Conflict("内置分类不可删除".into()));
    }
    // 把该分类下项目移到 "未分类"
    sqlx::query("UPDATE app_items SET category_id = ?, updated_at = ? WHERE category_id = ?")
        .bind(CATEGORY_UNCATEGORIZED_ID)
        .bind(&AppItem::now())
        .bind(id)
        .execute(pool)
        .await?;
    sqlx::query("DELETE FROM categories WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    flush_wal(pool).await.ok();
    Ok(())
}

pub async fn reorder_categories(
    pool: &SqlitePool,
    ordered_ids: &[String],
) -> AppResult<()> {
    let now = Category::now();
    for (idx, id) in ordered_ids.iter().enumerate() {
        sqlx::query("UPDATE categories SET sort_order = ?, updated_at = ? WHERE id = ?")
            .bind(idx as i32)
            .bind(&now)
            .bind(id)
            .execute(pool)
            .await?;
    }
    flush_wal(pool).await.ok();
    Ok(())
}

// ============================================================
// 项目 (AppItem)
// ============================================================

pub async fn list_projects(
    pool: &SqlitePool,
    category_id: Option<&str>,
) -> AppResult<Vec<AppItem>> {
    let rows = match category_id {
        Some(cid) => {
            sqlx::query_as::<_, AppItem>(
                "SELECT id, category_id, name, type, path, icon_path, icon_data, arguments, working_dir,
                        sort_order, is_locked, is_pinned, use_count, hotkey, batch_paths,
                        created_at, updated_at, last_used_at
                 FROM app_items WHERE category_id = ?
                 ORDER BY is_pinned DESC, sort_order ASC, created_at ASC",
            )
            .bind(cid)
            .fetch_all(pool)
            .await?
        }
        None => {
            sqlx::query_as::<_, AppItem>(
                "SELECT id, category_id, name, type, path, icon_path, icon_data, arguments, working_dir,
                        sort_order, is_locked, is_pinned, use_count, hotkey, batch_paths,
                        created_at, updated_at, last_used_at
                 FROM app_items
                 ORDER BY is_pinned DESC, sort_order ASC, created_at ASC",
            )
            .fetch_all(pool)
            .await?
        }
    };
    Ok(rows)
}

pub async fn get_project(pool: &SqlitePool, id: &str) -> AppResult<AppItem> {
    sqlx::query_as::<_, AppItem>(
        "SELECT id, category_id, name, type, path, icon_path, icon_data, arguments, working_dir,
                sort_order, is_locked, is_pinned, use_count, hotkey, batch_paths,
                created_at, updated_at, last_used_at
         FROM app_items WHERE id = ?",
    )
    .bind(id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound(format!("项目 {} 不存在", id)))
}

pub async fn create_project(
    pool: &SqlitePool,
    payload: CreateProjectPayload,
) -> AppResult<AppItem> {
    if payload.name.trim().is_empty() {
        return Err(AppError::InvalidArgument("项目名不能为空".into()));
    }
    let id = Uuid::new_v4().to_string();
    let now = AppItem::now();
    let category_id = payload
        .category_id
        .unwrap_or_else(|| CATEGORY_UNCATEGORIZED_ID.to_string());

    // 确认分类存在
    let _ = get_category(pool, &category_id).await?;

    // sort_order = max + 1
    let max_sort: i32 = sqlx::query("SELECT COALESCE(MAX(sort_order), -1) AS m FROM app_items")
        .fetch_one(pool)
        .await?
        .try_get("m")?;
    let sort_order = max_sort + 1;

    // 兜底类型推断：如果声明为 file，但路径实际指向目录/可执行/URL 快捷方式，则修正
    let item_type = refine_item_type(payload.item_type, &payload.path);
    let item_type_str = item_type.as_str().to_string();

    let batch_paths_json = serde_json::to_string(&payload.batch_paths)?;

    sqlx::query(
        "INSERT INTO app_items
         (id, category_id, name, type, path, icon_path, icon_data, arguments, working_dir,
          sort_order, is_locked, is_pinned, hotkey, batch_paths, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '', NULL, ?, ?, ?, 0, 0, NULL, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&category_id)
    .bind(&payload.name)
    .bind(&item_type_str)
    .bind(&payload.path)
    .bind(&payload.arguments)
    .bind(&payload.working_dir)
    .bind(sort_order)
    .bind(&batch_paths_json)
    .bind(&now)
    .bind(&now)
    .execute(pool)
    .await?;
    // ===== 关键：写完立刻 flush_wal =====
    // 解决用户痛点："拖入项目退出后没了"——synchronous=FULL 已经保证 commit 落盘，
    // 但 WAL 文件还要 checkpoint 才能合到主 db，方便"打开 db 就能看到数据"
    flush_wal(pool).await.ok();

    Ok(AppItem {
        id,
        category_id,
        name: payload.name,
        item_type: item_type_str,
        path: payload.path,
        icon_path: String::new(),
        icon_data: None,
        arguments: payload.arguments,
        working_dir: payload.working_dir,
        sort_order,
        is_locked: false,
        is_pinned: false,
        use_count: 0,
        hotkey: None,
        batch_paths: batch_paths_json,
        created_at: now.clone(),
        updated_at: now,
        last_used_at: None,
    })
}

/// 兜底类型推断：当前端声明为 File 时，根据路径后缀 + 文件元信息修正
fn refine_item_type(declared: ItemType, path: &str) -> ItemType {
    use std::path::Path;
    if declared != ItemType::File {
        return declared;
    }
    // 先检查是不是目录
    if let Ok(meta) = std::fs::metadata(Path::new(path)) {
        if meta.is_dir() {
            return ItemType::Folder;
        }
    }
    // 再按扩展名推断
    let lower = path.to_lowercase();
    let ext = lower.rsplit('.').next().unwrap_or("");
    match ext {
        "exe" | "msi" | "bat" | "cmd" | "lnk" => ItemType::Application,
        "url" => ItemType::Url,
        _ => ItemType::File,
    }
}

pub async fn update_project(
    pool: &SqlitePool,
    id: &str,
    payload: UpdateProjectPayload,
) -> AppResult<AppItem> {
    let existing = get_project(pool, id).await?;
    let now = AppItem::now();
    let new_name = payload.name.unwrap_or(existing.name);
    let new_cat = payload.category_id.unwrap_or(existing.category_id.clone());
    let new_path = payload.path.unwrap_or(existing.path.clone());
    let new_args = payload.arguments.unwrap_or(existing.arguments.clone());
    let new_wd = payload.working_dir.unwrap_or(existing.working_dir.clone());
    let new_locked = payload.is_locked.unwrap_or(existing.is_locked);
    let new_pinned = payload.is_pinned.unwrap_or(existing.is_pinned);
    let new_icon_path = payload.icon_path.unwrap_or(existing.icon_path.clone());
    let new_icon_data = match payload.icon_data {
        Some(inner) => inner, // Some(Some("data:...")) 设值, Some(None) 清空, None 不变
        None => existing.icon_data.clone(),
    };
    let new_hotkey = match payload.hotkey {
        Some(inner) => inner,
        None => existing.hotkey.clone(),
    };
    let new_batch = match payload.batch_paths {
        Some(b) => serde_json::to_string(&b)?,
        None => existing.batch_paths.clone(),
    };

    sqlx::query(
        "UPDATE app_items
         SET name = ?, category_id = ?, path = ?, arguments = ?, working_dir = ?,
             is_locked = ?, is_pinned = ?, icon_path = ?, icon_data = ?, hotkey = ?, batch_paths = ?, updated_at = ?
         WHERE id = ?",
    )
    .bind(&new_name)
    .bind(&new_cat)
    .bind(&new_path)
    .bind(&new_args)
    .bind(&new_wd)
    .bind(new_locked)
    .bind(new_pinned)
    .bind(&new_icon_path)
    .bind(&new_icon_data)
    .bind(&new_hotkey)
    .bind(&new_batch)
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?;
    flush_wal(pool).await.ok();

    Ok(AppItem {
        id: id.to_string(),
        name: new_name,
        category_id: new_cat,
        path: new_path,
        icon_path: new_icon_path,
        icon_data: new_icon_data,
        arguments: new_args,
        working_dir: new_wd,
        item_type: existing.item_type,
        sort_order: existing.sort_order,
        is_locked: new_locked,
        is_pinned: new_pinned,
        use_count: existing.use_count,
        hotkey: new_hotkey,
        batch_paths: new_batch,
        created_at: existing.created_at,
        updated_at: now,
        last_used_at: existing.last_used_at,
    })
}

pub async fn delete_project(pool: &SqlitePool, id: &str) -> AppResult<()> {
    delete_project_with_force(pool, id, false).await
}

/// `force = true` 时跳过锁定检查（用于"强制解锁并删除"）
/// 这样用户能清理历史遗留下来的、被锁住的项目
pub async fn delete_project_with_force(
    pool: &SqlitePool,
    id: &str,
    force: bool,
) -> AppResult<()> {
    let existing = get_project(pool, id).await?;
    if existing.is_locked && !force {
        return Err(AppError::Conflict("项目已锁定，无法删除".into()));
    }
    sqlx::query("DELETE FROM app_items WHERE id = ?")
        .bind(id)
        .execute(pool)
        .await?;
    flush_wal(pool).await.ok();
    Ok(())
}

pub async fn reorder_projects(
    pool: &SqlitePool,
    category_id: &str,
    ordered_ids: &[String],
) -> AppResult<()> {
    let now = AppItem::now();
    for (idx, id) in ordered_ids.iter().enumerate() {
        sqlx::query(
            "UPDATE app_items SET sort_order = ?, category_id = ?, updated_at = ? WHERE id = ?",
        )
        .bind(idx as i32)
        .bind(category_id)
        .bind(&now)
        .bind(id)
        .execute(pool)
        .await?;
    }
    flush_wal(pool).await.ok();
    Ok(())
}

#[allow(dead_code)]
pub async fn count_projects_in_category(
    pool: &SqlitePool,
    category_id: &str,
) -> AppResult<i64> {
    let row = sqlx::query("SELECT COUNT(*) AS c FROM app_items WHERE category_id = ?")
        .bind(category_id)
        .fetch_one(pool)
        .await?;
    let c: i64 = row.try_get("c")?;
    Ok(c)
}

/// 标记项目最近使用（启动时调用）
/// 同时递增 use_count 启动次数 + 更新 last_used_at
pub async fn mark_project_used(pool: &SqlitePool, id: &str) -> AppResult<()> {
    let now = AppItem::now();
    sqlx::query(
        "UPDATE app_items SET last_used_at = ?, use_count = use_count + 1 WHERE id = ?",
    )
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await?;
    flush_wal(pool).await.ok();
    Ok(())
}

/// 获取最近使用的 N 个项目
pub async fn list_recent_projects(
    pool: &SqlitePool,
    limit: i64,
) -> AppResult<Vec<AppItem>> {
    let rows = sqlx::query_as::<_, AppItem>(
        "SELECT id, category_id, name, type, path, icon_path, icon_data, arguments, working_dir,
                sort_order, is_locked, is_pinned, use_count, hotkey, batch_paths,
                created_at, updated_at, last_used_at
         FROM app_items
         WHERE last_used_at IS NOT NULL
         ORDER BY last_used_at DESC
         LIMIT ?",
    )
    .bind(limit)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

// ============================================================
// 搜索历史 (Search History)
// ============================================================

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SearchHistoryEntry {
    pub id: String,
    pub query: String,
    pub selected_item_id: Option<String>,
    pub timestamp: String,
}

/// 添加搜索历史（去重：同 query 在 1 分钟内只更新 timestamp）
pub async fn add_search_history(
    pool: &SqlitePool,
    query: &str,
    selected_item_id: Option<&str>,
) -> AppResult<SearchHistoryEntry> {
    let q = query.trim();
    if q.is_empty() {
        return Err(AppError::InvalidArgument("查询字符串不能为空".into()));
    }
    let now = chrono::Utc::now().to_rfc3339();

    // 查找最近 1 分钟内是否已有相同 query
    let existing: Option<(String,)> = sqlx::query_as(
        "SELECT id FROM search_history
         WHERE query = ?
           AND timestamp > datetime('now', '-1 minute')
         ORDER BY timestamp DESC LIMIT 1",
    )
    .bind(q)
    .fetch_optional(pool)
    .await?;

    if let Some((id,)) = existing {
        // 更新 timestamp
        sqlx::query("UPDATE search_history SET timestamp = ?, selected_item_id = ? WHERE id = ?")
            .bind(&now)
            .bind(selected_item_id)
            .bind(&id)
            .execute(pool)
            .await?;
        flush_wal(pool).await.ok();
        return Ok(SearchHistoryEntry {
            id,
            query: q.to_string(),
            selected_item_id: selected_item_id.map(|s| s.to_string()),
            timestamp: now,
        });
    }

    // 插入新记录
    let id = Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO search_history (id, query, selected_item_id, timestamp)
         VALUES (?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(q)
    .bind(selected_item_id)
    .bind(&now)
    .execute(pool)
    .await?;
    flush_wal(pool).await.ok();

    Ok(SearchHistoryEntry {
        id,
        query: q.to_string(),
        selected_item_id: selected_item_id.map(|s| s.to_string()),
        timestamp: now,
    })
}

/// 获取最近 N 条搜索历史
pub async fn list_search_history(
    pool: &SqlitePool,
    limit: i64,
) -> AppResult<Vec<SearchHistoryEntry>> {
    let rows = sqlx::query_as::<_, SearchHistoryEntry>(
        "SELECT id, query, selected_item_id, timestamp
         FROM search_history
         ORDER BY timestamp DESC
         LIMIT ?",
    )
    .bind(limit)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

/// 清空搜索历史
pub async fn clear_search_history(pool: &SqlitePool) -> AppResult<()> {
    sqlx::query("DELETE FROM search_history")
        .execute(pool)
        .await?;
    flush_wal(pool).await.ok();
    Ok(())
}

// ============================================================
// 设置 (Settings) - K/V 存储
// ============================================================

const SETTINGS_KEY: &str = "settings";

pub async fn load_settings(pool: &SqlitePool) -> AppResult<Settings> {
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT value FROM settings_kv WHERE key = ?",
    )
    .bind(SETTINGS_KEY)
    .fetch_optional(pool)
    .await?;

    match row {
        Some((json,)) => {
            let mut settings: Settings = serde_json::from_str(&json).unwrap_or_default();
            // 兼容老用户：老 settings 没有 search_engines 字段
            // → 自动填充内置搜索引擎
            if settings.search_engines.is_empty() {
                settings.search_engines = crate::models::search_engine::builtin_engines();
            }
            Ok(settings)
        }
        None => Ok(Settings::default()),
    }
}

pub async fn save_settings(pool: &SqlitePool, settings: &Settings) -> AppResult<()> {
    let json = serde_json::to_string(settings)?;
    sqlx::query(
        "INSERT INTO settings_kv (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(SETTINGS_KEY)
    .bind(json)
    .execute(pool)
    .await?;
    // ===== 关键：写完 settings 立刻 checkpoint =====
    // WAL 模式下，写入会先到 -wal 文件。
    // 如果不 checkpoint，应用在关掉时如果 -wal 没合并，数据看起来"还在但下次启动可能没"
    // （理论上 SQLite 启动时会自动 replay，但更稳的做法是显式 checkpoint）
    // 用户痛点："设了透明度重启后没了"——主因之一就是这里没 flush
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE);")
        .execute(pool)
        .await
        .ok(); // checkpoint 失败不致命（replay 仍能恢复）
    Ok(())
}

/// 触发 SQLite 的 WAL checkpoint，使磁盘文件保持最新
///
/// 任何"用户期望落盘"的写操作之后都应该调用此函数。
/// checkpoint 失败不致命 —— SQLite 启动时会自动 replay -wal。
pub async fn flush_wal(pool: &SqlitePool) -> AppResult<()> {
    sqlx::query("PRAGMA wal_checkpoint(TRUNCATE);")
        .execute(pool)
        .await?;
    Ok(())
}
