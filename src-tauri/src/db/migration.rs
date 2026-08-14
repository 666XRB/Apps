//! 数据库迁移 + 初始化
use crate::app_config;
use crate::error::AppResult;
use crate::models::category::{CATEGORY_ALL_ID, CATEGORY_UNCATEGORIZED_ID};
use sqlx::{Row, SqlitePool};

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '📁',
    color TEXT NOT NULL DEFAULT '#007AFF',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_built_in INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_items (
    id TEXT PRIMARY KEY,
    category_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('application', 'file', 'folder', 'url', 'uwp')),
    path TEXT NOT NULL,
    icon_path TEXT NOT NULL DEFAULT '',
    icon_data TEXT,
    arguments TEXT NOT NULL DEFAULT '',
    working_dir TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_locked INTEGER NOT NULL DEFAULT 0,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    use_count INTEGER NOT NULL DEFAULT 0,
    hotkey TEXT,
    batch_paths TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET DEFAULT
);

CREATE TABLE IF NOT EXISTS settings_kv (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS search_history (
    id TEXT PRIMARY KEY,
    query TEXT NOT NULL,
    selected_item_id TEXT,
    timestamp TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_app_items_category ON app_items(category_id);
CREATE INDEX IF NOT EXISTS idx_app_items_sort ON app_items(sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_sort ON categories(sort_order);
CREATE INDEX IF NOT EXISTS idx_search_history_time ON search_history(timestamp DESC);
"#;

/// 初始化数据库
///
/// **数据目录解析顺序**（参见 [app_config::resolve_data_dir]）：
/// 1. 启动时 `app_config::init_cache` 已把磁盘上的 `app_config.json` 读入内存
/// 2. 如果 `app_config.json.data_dir` 有值，用它
/// 3. 否则用 Tauri 默认 `app_data_dir()`
///
/// 关键：必须在 `init` 之前调 `app_config::init_cache`，否则取不到自定义目录。
pub async fn init(app: &tauri::AppHandle) -> AppResult<SqlitePool> {
    // 先确保缓存就绪（从磁盘读 app_config.json）
    app_config::init_cache(app);

    // 解析实际数据目录
    let data_dir = app_config::resolve_data_dir(app)?;
    std::fs::create_dir_all(&data_dir)?;
    let db_path = data_dir.join("apps.db");
    let db_url = format!("sqlite://{}?mode=rwc", db_path.display());

    log::info!("数据库路径: {}", db_url);

    let pool = sqlx::sqlite::SqlitePoolOptions::new()
        .max_connections(5)
        .connect(&db_url)
        .await?;

    // ===== 关键：启用 WAL 模式 + 强制同步策略 =====
    // WAL (Write-Ahead Log) 是 SQLite 的并发持久化模式
    // 相比默认的 rollback journal，WAL 有三个关键优势：
    //   1) 读写并发：读操作不会被写操作阻塞（多窗口/多命令场景必需）
    //   2) 崩溃安全：未 commit 的数据写入 -wal 文件，下次启动时 SQLite 自动 replay
    //      即使应用在 commit 后但 checkpoint 之前被强杀，数据不丢
    //
    // 关键：synchronous=FULL
    // WAL 模式下 FULL 仍允许 checkpoint 时合并写，不是每次都 fsync
    // 但确保 commit 时数据已经 fsync 到磁盘 → 应用任何时候退出都不丢
    // 配合 explicit `PRAGMA wal_checkpoint(TRUNCATE)` 在关键写入点确保 -wal 合并到主 db
    sqlx::query("PRAGMA journal_mode = WAL;")
        .execute(&pool)
        .await?;
    // 关键：synchronous=FULL 而非 NORMAL
    // 用户痛点："添加项目退出后没了"——synchronous=NORMAL 时如果意外断电/强杀，
    // 最后几个 commit 还在 page cache 里没刷到磁盘 → 数据"丢"
    // FULL 每次 commit 都 fsync，慢一点但用户数据 100% 不丢
    sqlx::query("PRAGMA synchronous = FULL;")
        .execute(&pool)
        .await?;
    // ===== 自动 checkpoint =====
    // SQLite 默认 wal_autocheckpoint=1000（页），1000 页 ≈ 4MB
    // 我们多窗口多命令并发，1000 偏大，调到 200 页（≈ 800KB）让 -wal 更频繁合并
    // 这样即使应用崩溃，-wal 也不会太大，重启 replay 极快
    sqlx::query("PRAGMA wal_autocheckpoint = 200;")
        .execute(&pool)
        .await?;
    sqlx::query("PRAGMA foreign_keys = ON;")
        .execute(&pool)
        .await?;
    log::info!("SQLite 模式: WAL + synchronous=FULL（每次 commit 立即落盘）");

    // 逐条执行 schema（sqlite batch 不支持多条语句时使用 query）
    for stmt in SCHEMA.split(';') {
        let trimmed = stmt.trim();
        if trimmed.is_empty() {
            continue;
        }
        sqlx::query(trimmed).execute(&pool).await?;
    }

    // 增量迁移 v2: 添加 last_used_at 字段
    run_migrations(&pool).await?;

    // 写入内置分类
    seed_builtin_categories(&pool).await?;

    Ok(pool)
}

/// 增量迁移（按版本号顺序执行）
async fn run_migrations(pool: &SqlitePool) -> AppResult<()> {
    // 确保 schema_version 表存在
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS schema_version (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL
        )",
    )
    .execute(pool)
    .await?;

    let current: i32 = sqlx::query("SELECT COALESCE(MAX(version), 0) AS v FROM schema_version")
        .fetch_one(pool)
        .await?
        .try_get("v")
        .unwrap_or(0);

    let now = chrono::Utc::now().to_rfc3339();

    // v1 → v2: app_items 加 last_used_at
    if current < 2 {
        // 添加列（IF NOT EXISTS 在 SQLite 3.35+ 支持）
        let has_col: i32 = sqlx::query(
            "SELECT COUNT(*) AS c FROM pragma_table_info('app_items') WHERE name = 'last_used_at'",
        )
        .fetch_one(pool)
        .await?
        .try_get("c")
        .unwrap_or(0);

        if has_col == 0 {
            sqlx::query("ALTER TABLE app_items ADD COLUMN last_used_at TEXT")
                .execute(pool)
                .await?;
        }

        sqlx::query("CREATE INDEX IF NOT EXISTS idx_app_items_last_used ON app_items(last_used_at DESC)")
            .execute(pool)
            .await?;

        sqlx::query("INSERT INTO schema_version (version, applied_at) VALUES (?, ?)")
            .bind(2)
            .bind(&now)
            .execute(pool)
            .await?;
        log::info!("数据库迁移到 v2 完成（添加 last_used_at）");
    }

    // v2 → v3: app_items 加 use_count（启动次数统计，用于搜索排序权重）
    if current < 3 {
        let has_col: i32 = sqlx::query(
            "SELECT COUNT(*) AS c FROM pragma_table_info('app_items') WHERE name = 'use_count'",
        )
        .fetch_one(pool)
        .await?
        .try_get("c")
        .unwrap_or(0);

        if has_col == 0 {
            sqlx::query("ALTER TABLE app_items ADD COLUMN use_count INTEGER NOT NULL DEFAULT 0")
                .execute(pool)
                .await?;
        }

        sqlx::query("CREATE INDEX IF NOT EXISTS idx_app_items_use_count ON app_items(use_count DESC)")
            .execute(pool)
            .await?;

        sqlx::query("INSERT INTO schema_version (version, applied_at) VALUES (?, ?)")
            .bind(3)
            .bind(&now)
            .execute(pool)
            .await?;
        log::info!("数据库迁移到 v3 完成（添加 use_count 启动次数统计）");
    }

    Ok(())
}

async fn seed_builtin_categories(pool: &SqlitePool) -> AppResult<()> {
    use crate::models::category::Category;
    use chrono::Utc;

    let now = Utc::now().to_rfc3339();
    let builtins = [
        (
            CATEGORY_ALL_ID,
            "全部",
            "📋",
            "#007AFF",
            0,
        ),
        (
            CATEGORY_UNCATEGORIZED_ID,
            "未分类",
            "📁",
            "#8E8E93",
            1,
        ),
    ];

    for (id, name, icon, color, sort) in builtins {
        sqlx::query(
            "INSERT OR IGNORE INTO categories (id, name, icon, color, sort_order, is_built_in, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)"
        )
        .bind(id)
        .bind(name)
        .bind(icon)
        .bind(color)
        .bind(sort)
        .bind(&now)
        .bind(&now)
        .execute(pool)
        .await?;
    }

    // 防止外键指向不存在的"未分类"（app_items.category_id ON DELETE SET DEFAULT）
    // SQLite 不支持真正的 SET DEFAULT 到常量行；我们通过应用层在删除时移动项目来保证
    let _ = Category {
        id: CATEGORY_ALL_ID.to_string(),
        name: "全部".into(),
        icon: "📋".into(),
        color: "#007AFF".into(),
        sort_order: 0,
        is_built_in: true,
        created_at: now.clone(),
        updated_at: now.clone(),
    };

    Ok(())
}
