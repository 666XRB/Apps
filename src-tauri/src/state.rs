//! 全局应用状态
use crate::models::settings::Settings;
use sqlx::SqlitePool;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::Manager;
use tokio::sync::{Mutex, RwLock};

/// 等待 AppState 注册完成的最长时间（毫秒）
///
/// 为什么需要这么久：
/// 1. `tauri::async_runtime::block_on` 调 db init（含 PRAGMA WAL、migrations、seed）
///    在慢盘 / 大 db / 冷启动时可能 1-2s
/// 2. settings 加载、再 block_on 一次
/// 3. 一些机器上 antivirus 扫描新创建的 .db 文件会卡一会
///
/// 5 秒足够覆盖绝大多数情况。如果 5s 还没好，setup 本身有更严重的问题，
/// 不应该让前端在这里无限制等待。
const APP_STATE_WAIT_TIMEOUT_MS: u64 = 5000;

/// 应用全局状态
///
/// - `db_lock`: 包裹当前数据库连接池，支持运行时热替换
///   （备份恢复/数据迁移时需要关闭旧 pool 并建立新 pool）
/// - `db_path_lock`: 当前数据库文件路径（迁移时同步更新）
///   - 锁内保存，方便 `migrate_data_dir` 动态改写
/// - `settings`: 应用设置（内存缓存，写回 DB）
///
/// `Clone` 是廉价 clone：所有内部字段都是 `Arc<T>`，clone 只增加引用计数。
/// 这让我们能 `state.inner().clone()` 从 `try_state()` 里"取出"所有权，
/// 否则 `State<'_, AppState>` 的 lifetime 限制让命令体很难跨 await 使用。
#[derive(Clone)]
pub struct AppState {
    /// 当前的数据库连接池（可热替换）
    pub db_lock: Arc<RwLock<SqlitePool>>,
    /// 当前数据库文件路径（可热替换，迁移后指向新位置）
    pub db_path_lock: Arc<RwLock<PathBuf>>,
    /// 应用设置
    pub settings: Arc<Mutex<Settings>>,
}

impl AppState {
    pub fn new(db: SqlitePool, db_path: PathBuf, settings: Settings) -> Self {
        Self {
            db_lock: Arc::new(RwLock::new(db)),
            db_path_lock: Arc::new(RwLock::new(db_path)),
            settings: Arc::new(Mutex::new(settings)),
        }
    }

    /// 获取当前数据库连接池的快照（用于只读/写操作）
    ///
    /// 拿到的是 clone（SqlitePool 内部是 Arc，clone 是廉价的引用计数增加）
    pub async fn db(&self) -> SqlitePool {
        self.db_lock.read().await.clone()
    }

    /// 替换当前数据库连接池（用于备份恢复/数据迁移后重连）
    ///
    /// 返回旧的连接池，调用方应负责关闭它
    pub async fn replace_db(&self, new_pool: SqlitePool) -> SqlitePool {
        let mut guard = self.db_lock.write().await;
        let old = std::mem::replace(&mut *guard, new_pool);
        old
    }

    /// 获取当前数据库文件路径（clone）
    pub async fn db_path(&self) -> PathBuf {
        self.db_path_lock.read().await.clone()
    }

    /// 更新当前数据库文件路径（迁移后调用）
    pub async fn set_db_path(&self, new_path: PathBuf) {
        let mut guard = self.db_path_lock.write().await;
        *guard = new_path;
    }

    /// 获取数据库连接 URL（用于诊断/备份逻辑）
    #[allow(dead_code)]
    pub async fn db_url(&self) -> String {
        let p = self.db_path().await;
        format!("sqlite://{}", p.display())
    }

    /// 获取当前 settings 的 clone
    pub async fn settings(&self) -> Settings {
        self.settings.lock().await.clone()
    }

    /// 修改并持久化 settings
    ///
    /// 1. 锁定内存中的 settings
    /// 2. 调用方替换为新值
    /// 3. 写回 DB（失败时回滚内存值）
    pub async fn save_settings(&self, new_settings: Settings) -> crate::error::AppResult<()> {
        use crate::db::repository;
        use crate::error::AppResult;

        let mut guard = self.settings.lock().await;
        let old = std::mem::replace(&mut *guard, new_settings.clone());

        // 写回 DB，失败时回滚
        let pool = self.db().await;
        let result: AppResult<()> = repository::save_settings(&pool, &new_settings).await;
        if result.is_err() {
            *guard = old;
            return result;
        }
        Ok(())
    }
}

/// 等待并获取 AppState
///
/// **为什么需要这个函数**：
/// 解决 "state not managed for field 'state' on command 'get_categories'" 的
/// race condition。
///
/// **竞态成因**：
/// 1. `tauri.conf.json` 里 main / search / settings 三个窗口都 pre-created（`visible: false`）
/// 2. Tauri 在调用 setup 闭包**之前**就已经创建好这些窗口 + 启动 webview
/// 3. webview 加载 HTML/JS 后立即通过 IPC 调 `invoke("get_categories")`
/// 4. Tauri 命令调度器在命令体执行**之前**就检查 `State<'_, AppState>` 参数
///    → 如果 `app.manage(AppState)` 还没调用 → 直接返回 "state not managed"
///    → 我们的命令体根本不会执行
///
/// **之前尝试过的方案（不够）**：
/// - `backend:ready` 事件 + 2.5s 前端 timeout + 6 次重试 200ms：
///   在慢盘 / 冷启动 / antivirus 卡 db init 的情况下，加起来 ~3.7s 仍可能不够
///   → 用户依然能看到 "分类加载失败"，必须点重试
///
/// **本函数方案**：
/// 改用 `AppHandle` + `try_state` 轮询，从**后端命令体内部**等待 AppState 注册完成
/// 最多等 5s（[APP_STATE_WAIT_TIMEOUT_MS]），覆盖最慢的冷启动场景
///
/// 调用方式：
/// ```ignore
/// #[tauri::command]
/// pub async fn get_categories(app: tauri::AppHandle) -> AppResult<Vec<Category>> {
///     let state = crate::state::get_or_wait(&app).await?;
///     repository::list_categories(&state.db().await).await
/// }
/// ```
///
/// 注意：调用方不要用 `State<'_, AppState>`，因为那个参数是同步注入的
/// 找不到状态会直接报错。我们用 `AppHandle` 绕开这个机制，自己控制等待。
pub async fn get_or_wait(app: &tauri::AppHandle) -> crate::error::AppResult<AppState> {
    use crate::error::AppError;

    let max_attempts = (APP_STATE_WAIT_TIMEOUT_MS / 50).max(1) as u32;
    for attempt in 0..max_attempts {
        if let Some(state) = app.try_state::<AppState>() {
            // 拿到的是 State<'_, AppState>，里面是 &AppState
            // 我们 derive 了 Clone，可以廉价 clone 出 owned AppState
            log::debug!(
                "[state::get_or_wait] AppState 已就绪（第 {} 次尝试 / {} ms）",
                attempt + 1,
                attempt * 50
            );
            return Ok(state.inner().clone());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    // 5s 还没好，说明 setup 闭包本身卡住了（不应该发生）
    // 返回错误让前端展示，而不是无限期挂起
    log::error!(
        "[state::get_or_wait] AppState 在 {}ms 内未注册，请检查 setup 闭包是否成功执行",
        APP_STATE_WAIT_TIMEOUT_MS
    );
    Err(AppError::Other(format!(
        "AppState 未在 {}ms 内注册（setup 闭包可能卡住）",
        APP_STATE_WAIT_TIMEOUT_MS
    )))
}
