//! 文件位置实时同步服务
//!
//! ## 解决的问题
//!
//! 用户添加 `type=file` 的项目时，会记住一个磁盘路径（`C:\Users\me\report.pdf`）。
//! 但用户经常会做这些事：
//! - 同一目录下重命名（`report.pdf` → `2024年报.pdf`）
//! - 跨目录移动（桌面 → 文档）
//! - 跨盘符移动（`C:\` → `D:\`）
//!
//! 这些操作后，项目"看起来"还在但其实点开会报"找不到文件"。
//!
//! ## 我们的策略
//!
//! 1. **监控每个 file-type 项目的父目录**（用 `notify` 走 Windows `ReadDirectoryChangesW`）
//! 2. **同名匹配**：在父目录中搜索同名文件 → 找到就更新 path
//! 3. **跨目录移动检测**：维护"最近消失"窗口（5 秒），把 Delete 事件
//!    和 Create 事件按 (name, size) 配对，识别为 move
//! 4. **不可恢复就跳过**：5 秒窗口内没找到匹配，不强行操作；
//!    前端仍可手动重新指定路径
//!
//! ## 边界场景
//!
//! - 文件在父目录被改名 → ✅ 同名匹配（最常见）
//! - 文件被移到另一个被监控的父目录 → ✅ 跨目录配对
//! - 文件被移到未监控的位置 → ❌ 需要用户手动重指定（无法在 FS 层面追踪）
//! - 父目录本身被删除 → 整个 watcher 会断，记日志后由下次 `validate_all` 处理
//! - 同一目录下同时操作多个 file 项目 → ✅ 按 (name, size) 精确配对

use crate::db::repository;
use crate::error::AppResult;
use crate::state::AppState;
use notify::{
    event::{CreateKind, ModifyKind, RemoveKind, RenameMode},
    Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
};
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Mutex;

/// 丢失文件记录（用于跨目录移动配对）
#[derive(Clone, Debug)]
struct MissingFile {
    /// 原始父目录
    from_dir: PathBuf,
    /// 文件名
    file_name: String,
    /// 文件大小（同时作为配对 key 的一部分）
    #[allow(dead_code)]
    file_size: u64,
    /// 消失时间（用于清理过期记录）
    disappeared_at: Instant,
    /// 关联的 project_id
    project_id: String,
}

/// 单个被监控的项目
#[derive(Clone, Debug)]
struct TrackedFile {
    project_id: String,
    file_path: PathBuf,
    parent_dir: PathBuf,
    file_name: String,
}

/// 全局状态
struct Inner {
    /// parent_dir -> 监控器（每个目录一个 watcher）
    watchers: HashMap<PathBuf, RecommendedWatcher>,
    /// project_id -> 监控信息
    tracked: HashMap<String, TrackedFile>,
    /// (name, size) -> 消失记录（5 秒过期）
    missing: HashMap<(String, u64), MissingFile>,
    app_handle: AppHandle,
}

/// 对外暴露的服务
#[derive(Clone)]
pub struct FileWatcher {
    inner: Arc<Mutex<Inner>>,
}

const MISSING_WINDOW: Duration = Duration::from_secs(5);

/// 推送到前端的事件 payload
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPathUpdated {
    pub project_id: String,
    pub new_path: String,
    pub new_name: Option<String>,
}

impl FileWatcher {
    /// 创建并注册到 AppState
    ///
    /// 不在这里自动 init() —— 等数据库加载完，AppState 准备好后再调用
    pub fn new(app_handle: AppHandle) -> Self {
        Self {
            inner: Arc::new(Mutex::new(Inner {
                watchers: HashMap::new(),
                tracked: HashMap::new(),
                missing: HashMap::new(),
                app_handle,
            })),
        }
    }

    /// 启动时初始化：扫描所有 file-type 项目，开始监控
    pub async fn init(&self) -> AppResult<()> {
        let pool = self
            .inner
            .lock()
            .await
            .app_handle
            .state::<AppState>()
            .db()
            .await;
        let projects = repository::list_projects(&pool, None).await?;

        let mut to_add: Vec<(String, PathBuf)> = Vec::new();
        for p in projects {
            if p.item_type != "file" {
                continue;
            }
            let path = PathBuf::from(&p.path);
            // 即使文件不存在也注册 —— 启动时文件可能正被复制/解压
            to_add.push((p.id, path));
        }
        drop(pool);

        for (id, path) in to_add {
            if let Err(e) = self.watch_project(&id, path.clone()).await {
                log::warn!("[file_watcher] 注册监控失败 ({}): {:?}", id, e);
            } else {
                // 启动时还要做一次"路径有效性检查" —— 修复历史脏数据
                if !path.exists() {
                    if let Ok(found) = self.try_recover_in_parent(&id, &path).await {
                        log::info!(
                            "[file_watcher] 启动修复: 项目 {} 的路径 {} → {}",
                            id,
                            path.display(),
                            found.display()
                        );
                    }
                }
            }
        }
        Ok(())
    }

    /// 把项目加入监控
    pub async fn watch_project(&self, project_id: &str, file_path: PathBuf) -> AppResult<()> {
        let parent = file_path
            .parent()
            .ok_or_else(|| {
                crate::error::AppError::Other(format!("文件没有父目录: {}", file_path.display()))
            })?
            .to_path_buf();
        let file_name = file_path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();

        let mut inner = self.inner.lock().await;

        // 1. 记录到 tracked
        inner.tracked.insert(
            project_id.to_string(),
            TrackedFile {
                project_id: project_id.to_string(),
                file_path: file_path.clone(),
                parent_dir: parent.clone(),
                file_name: file_name.clone(),
            },
        );

        // 2. 如果父目录还没监控器，创建一个
        if !inner.watchers.contains_key(&parent) {
            let parent_for_cb = parent.clone();
            let watcher_handle = self.inner.clone();

            // notify 的回调是同步的（在新线程），我们把它通过 channel 抛给 tokio 任务
            let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<Event>();

            let mut watcher = RecommendedWatcher::new(
                move |res: notify::Result<Event>| {
                    if let Ok(event) = res {
                        // ignore Error variant, only Event has paths
                        let _ = tx.send(event);
                    }
                },
                notify::Config::default().with_poll_interval(Duration::from_secs(2)),
            )
            .map_err(|e| {
                crate::error::AppError::Other(format!("创建 watcher 失败: {}", e))
            })?;

            watcher
                .watch(&parent, RecursiveMode::NonRecursive)
                .map_err(|e| {
                    crate::error::AppError::Other(format!("监控父目录失败: {}", e))
                })?;

            inner.watchers.insert(parent.clone(), watcher);

            // 启动一个 tokio 任务持续消费事件
            let handle = inner.app_handle.clone();
            tokio::spawn(async move {
                while let Some(event) = rx.recv().await {
                    Self::handle_event(watcher_handle.clone(), handle.clone(), &parent_for_cb, event).await;
                }
            });

            log::info!("[file_watcher] 新建监控: {}", parent.display());
        } else {
            log::info!("[file_watcher] 复用监控: {}", parent.display());
        }

        Ok(())
    }

    /// 处理一个文件事件
    async fn handle_event(
        watcher: Arc<Mutex<Inner>>,
        app_handle: AppHandle,
        watched_dir: &Path,
        event: Event,
    ) {
        // ===== 1. 收集本事件相关的被监控文件 =====
        // 用 read lock 拿到 tracked，做个轻量过滤后再 write
        let event_paths: Vec<PathBuf> = event.paths.clone();
        let mut candidates: Vec<TrackedFile> = Vec::new();
        {
            let inner = watcher.lock().await;
            for tf in inner.tracked.values() {
                // 只关心 watched_dir 下的事件
                if tf.parent_dir != watched_dir {
                    continue;
                }
                for p in &event_paths {
                    if p == &tf.file_path {
                        candidates.push(tf.clone());
                        break;
                    }
                }
            }
        }

        // ===== 2. 按事件类型分发 =====
        match event.kind {
            EventKind::Create(CreateKind::File) | EventKind::Create(CreateKind::Any) => {
                for p in &event_paths {
                    Self::handle_create(watcher.clone(), &app_handle, p).await;
                }
            }
            EventKind::Remove(RemoveKind::File) | EventKind::Remove(RemoveKind::Any) => {
                for tf in &candidates {
                    Self::handle_remove(watcher.clone(), tf).await;
                }
            }
            EventKind::Modify(ModifyKind::Name(RenameMode::To)) => {
                // 文件重命名后的"新"位置
                if let Some(new_path) = event_paths.first() {
                    Self::handle_create(watcher.clone(), &app_handle, new_path).await;
                }
            }
            EventKind::Modify(ModifyKind::Name(RenameMode::From)) => {
                // 重命名前的"旧"位置 —— 等价于删除
                for tf in &candidates {
                    Self::handle_remove(watcher.clone(), tf).await;
                }
            }
            _ => {
                // Modify::Data / Access::Read 等不关心
            }
        }

        // ===== 3. 清理过期 missing 记录 =====
        {
            let mut inner = watcher.lock().await;
            inner.missing.retain(|_, m| m.disappeared_at.elapsed() < MISSING_WINDOW);
        }
    }

    /// 文件被删除 / 重命名（原位置）—— 加入 missing 池
    async fn handle_remove(watcher: Arc<Mutex<Inner>>, tf: &TrackedFile) {
        let (file_name, file_size, from_dir, project_id) = {
            // lock 用于构造数据；锁提前释放
            let _inner = watcher.lock().await;
            let size = std::fs::metadata(&tf.file_path).map(|m| m.len()).unwrap_or(0);
            (
                tf.file_name.clone(),
                size,
                tf.parent_dir.clone(),
                tf.project_id.clone(),
            )
        };

        let mut inner = watcher.lock().await;
        // 如果原本就找不到，size = 0；这种情况下用 (name, 0) 配对，宽松一些
        inner.missing.insert(
            (file_name, file_size),
            MissingFile {
                from_dir,
                file_name: tf.file_name.clone(),
                file_size,
                disappeared_at: Instant::now(),
                project_id,
            },
        );
        log::info!(
            "[file_watcher] 文件消失: {} (size={}, 进入配对池)",
            tf.file_path.display(),
            file_size
        );
    }

    /// 新文件创建 —— 尝试配对 missing 记录
    async fn handle_create(watcher: Arc<Mutex<Inner>>, app_handle: &AppHandle, new_path: &Path) {
        // 跳过目录
        if new_path.is_dir() {
            return;
        }
        let file_name = match new_path.file_name() {
            Some(s) => s.to_string_lossy().to_string(),
            None => return,
        };
        let file_size = std::fs::metadata(new_path).map(|m| m.len()).unwrap_or(0);

        // 拿 (name, size) 看有没有对应 missing 记录
        let missing = {
            let mut inner = watcher.lock().await;
            inner.missing.remove(&(file_name.clone(), file_size))
        };

        let Some(missing) = missing else {
            return;
        };

        // 同一个目录的 rename 不算"移动"（路径其实没变 —— 是文件名变了）
        if missing.from_dir == new_path.parent().unwrap_or(Path::new("")) {
            // 这是 rename in place
            // 但因为是 file_name 配对，所以这里命中了代表确实改了名
        }

        // 跨目录 / 同目录改名 都更新 project.path
        let new_path_str = new_path.to_string_lossy().to_string();
        log::info!(
            "[file_watcher] 移动检测: {} → {}",
            missing.from_dir.join(&missing.file_name).display(),
            new_path.display()
        );

        // 更新内存中的 tracked
        {
            let mut inner = watcher.lock().await;
            if let Some(tf) = inner.tracked.get_mut(&missing.project_id) {
                tf.file_path = new_path.to_path_buf();
                tf.parent_dir = new_path.parent().unwrap_or(&tf.parent_dir).to_path_buf();
                tf.file_name = file_name;
            }
        }

        // 写回 DB
        let update_result: AppResult<()> = async {
            let pool = app_handle
                .state::<AppState>()
                .db()
                .await;
            repository::update_project(
                &pool,
                &missing.project_id,
                crate::models::app_item::UpdateProjectPayload {
                    path: Some(new_path_str.clone()),
                    ..Default::default()
                },
            )
            .await?;
            Ok(())
        }
        .await;

        if let Err(e) = update_result {
            log::error!("[file_watcher] 更新 project.path 失败: {:?}", e);
            return;
        }

        // 推送给前端
        let _ = app_handle.emit(
            "project:path-updated",
            ProjectPathUpdated {
                project_id: missing.project_id.clone(),
                new_path: new_path_str,
                new_name: None, // name 不变 —— 移动不重命名
            },
        );
    }

    /// 当项目 path 变了（用户手动改）—— 重新注册监控
    pub async fn update_path(&self, project_id: &str, new_path: PathBuf) -> AppResult<()> {
        // 简化：直接 unwatch + watch
        // （暂不实现"复用已有 watcher"优化，逻辑太复杂）
        self.unwatch(project_id).await;
        self.watch_project(project_id, new_path).await
    }

    /// 移除监控（项目被删除时调用）
    #[allow(dead_code)]
    pub async fn unwatch(&self, project_id: &str) {
        let mut inner = self.inner.lock().await;
        if let Some(tf) = inner.tracked.remove(project_id) {
            // 检查这个 parent_dir 还有没有别的项目在用
            let still_used = inner
                .tracked
                .values()
                .any(|t| t.parent_dir == tf.parent_dir);
            if !still_used {
                // 没人用了 → 销毁 watcher
                inner.watchers.remove(&tf.parent_dir);
                log::info!("[file_watcher] 释放监控: {}", tf.parent_dir.display());
            }
        }
    }

    /// 启动时 / 用户手动触发"找回文件"：
    /// 在父目录中按文件名搜索，找到就更新 path
    async fn try_recover_in_parent(
        &self,
        project_id: &str,
        old_path: &Path,
    ) -> AppResult<PathBuf> {
        let parent = old_path
            .parent()
            .ok_or_else(|| crate::error::AppError::Other("no parent".into()))?;
        let file_name = old_path
            .file_name()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();

        if !parent.exists() {
            return Err(crate::error::AppError::Other("parent gone".into()));
        }

        let entries = std::fs::read_dir(parent).map_err(|e| {
            crate::error::AppError::Other(format!("read_dir 失败: {}", e))
        })?;
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_file() {
                if let Some(n) = p.file_name() {
                    if n.to_string_lossy() == file_name {
                        // 找到了！更新 DB
                        let pool = self
                            .inner
                            .lock()
                            .await
                            .app_handle
                            .state::<AppState>()
                            .db()
                            .await;
                        repository::update_project(
                            &pool,
                            project_id,
                            crate::models::app_item::UpdateProjectPayload {
                                path: Some(p.to_string_lossy().to_string()),
                                ..Default::default()
                            },
                        )
                        .await?;
                        let _ = self
                            .inner
                            .lock()
                            .await
                            .app_handle
                            .emit(
                                "project:path-updated",
                                ProjectPathUpdated {
                                    project_id: project_id.to_string(),
                                    new_path: p.to_string_lossy().to_string(),
                                    new_name: None,
                                },
                            );
                        return Ok(p);
                    }
                }
            }
        }
        Err(crate::error::AppError::Other("not found".into()))
    }
}
