//! 浏览器搜索 + Shell 命令执行
//!
//! 浏览器搜索：使用 settings 中配置的搜索引擎打开 URL
//! Shell 命令：用用户指定的 shell（cmd / PowerShell）执行命令

use crate::error::{AppError, AppResult};
use crate::models::search_engine::SearchEngine;
use crate::models::settings::ShellKind;
use crate::state::AppState;
use tauri_plugin_opener::OpenerExt;
use tauri::State;

// ============================================================
// 浏览器搜索
// ============================================================

/// 用指定搜索引擎（key）打开浏览器搜索 query
///
/// 引擎 URL 模板中的 `{q}` 会被替换为 URL 编码后的 query
/// 默认使用 settings.default_search_engine_key
#[tauri::command]
pub async fn open_browser_search<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    state: State<'_, AppState>,
    query: String,
    engine_key: Option<String>,
) -> AppResult<()> {
    let q = query.trim();
    if q.is_empty() {
        return Err(AppError::Other("搜索内容不能为空".into()));
    }

    // 1. 选引擎
    let settings = state.settings().await;
    let key = engine_key
        .as_deref()
        .unwrap_or(&settings.general.default_search_engine_key);

    let engine = find_engine(&settings.search_engines, key)
        .ok_or_else(|| AppError::NotFound(format!("搜索引擎 {} 不存在", key)))?;

    // 2. 拼接 URL
    let url = build_search_url(engine, q)?;
    log::info!(
        "[browser-search] 引擎={} (key={}) query={} url={}",
        engine.name,
        engine.key,
        q,
        url
    );

    // 3. 打开浏览器
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|e| AppError::Other(format!("打开浏览器失败: {}", e)))?;

    Ok(())
}

fn find_engine<'a>(engines: &'a [SearchEngine], key: &str) -> Option<&'a SearchEngine> {
    let key_lower = key.to_lowercase();
    // 先按 key 匹配（大小写不敏感）
    engines
        .iter()
        .find(|e| e.key.to_lowercase() == key_lower)
        // 再按 name 匹配
        .or_else(|| {
            engines
                .iter()
                .find(|e| e.name.to_lowercase() == key_lower)
        })
}

fn build_search_url(engine: &SearchEngine, query: &str) -> AppResult<String> {
    if !engine.url_template.contains("{q}") {
        return Err(AppError::InvalidArgument(format!(
            "搜索引擎 {} 的 URL 模板缺少 {{q}} 占位符",
            engine.name
        )));
    }
    let encoded = urlencoding::encode(query);
    Ok(engine.url_template.replace("{q}", &encoded))
}

// ============================================================
// Shell 命令执行
// ============================================================

/// 用用户默认 shell 执行命令
///
/// - "cmd" → `cmd /k <command>`     （执行后保持窗口）
/// - "powershell" → `powershell -NoExit -Command <command>`
///
/// 重要：spawn 时**不指定 stdin/stdout**，这样新 shell 窗口独立显示，
/// 不会"黑窗闪烁"——父进程（Tauri GUI）不接管子进程的控制台。
#[tauri::command]
pub async fn run_shell_command(
    state: State<'_, AppState>,
    command: String,
) -> AppResult<()> {
    let cmd = command.trim();
    if cmd.is_empty() {
        return Err(AppError::Other("命令不能为空".into()));
    }

    let settings = state.settings().await;
    let shell = ShellKind::from_str(&settings.general.default_shell);

    log::info!("[shell] 调起 {:?} 执行: {}", shell, cmd);

    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        // 智能识别：如果是 Windows URI 协议（shell: / ms-settings: / control: 等）
        // 用 explorer 直接打开，避免 cmd 不知道这个协议而卡在 prompt
        if is_windows_uri(cmd) {
            log::info!("[shell] 识别为 Windows URI，调起 explorer");
            Command::new("explorer")
                .arg(cmd)
                .spawn()
                .map_err(|e| AppError::Other(format!("explorer 启动失败: {}", e)))?;
            return Ok(());
        }
        // 如果是 .exe / .bat / .cmd / .lnk / .ps1 等文件路径，直接 spawn（不闪黑窗口）
        if is_executable_path(cmd) {
            log::info!("[shell] 识别为可执行文件，直接启动");
            Command::new(cmd)
                .spawn()
                .map_err(|e| AppError::Other(format!("启动 {} 失败: {}", cmd, e)))?;
            return Ok(());
        }

        // 其他情况用 shell 执行
        match shell {
            ShellKind::Cmd => {
                Command::new("cmd")
                    .args(["/k", cmd])
                    .spawn()
                    .map_err(|e| AppError::Other(format!("启动 cmd 失败: {}", e)))?;
            }
            ShellKind::PowerShell => {
                Command::new("powershell")
                    .args(["-NoExit", "-Command", cmd])
                    .spawn()
                    .map_err(|e| AppError::Other(format!("启动 PowerShell 失败: {}", e)))?;
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = settings;
        std::process::Command::new("sh")
            .args(["-c", cmd])
            .spawn()
            .map_err(|e| AppError::Other(format!("启动 sh 失败: {}", e)))?;
    }

    Ok(())
}

/// 获取当前可用的搜索引擎列表（前端用）
#[tauri::command]
pub async fn list_search_engines(
    state: State<'_, AppState>,
) -> AppResult<Vec<SearchEngine>> {
    let s = state.settings().await;
    Ok(s.search_engines)
}

/// 替换整个搜索引擎列表（用于批量更新）
#[tauri::command]
pub async fn save_search_engines(
    state: State<'_, AppState>,
    engines: Vec<SearchEngine>,
) -> AppResult<()> {
    let mut s = state.settings().await;
    s.search_engines = engines;
    state.save_settings(s).await
}

// ============================================================
// 智能识别：Windows URI / 可执行文件
// ============================================================

/// 是否 Windows URI 协议（scheme:xxx 形式）
/// 例如: shell:common start menu / ms-settings:network / control:  / microsoft-edge:http://...
#[cfg(target_os = "windows")]
fn is_windows_uri(s: &str) -> bool {
    if let Some(colon_idx) = s.find(':') {
        // 协议名必须全部是字母/数字/-+.
        let scheme = &s[..colon_idx];
        if scheme.is_empty() {
            return false;
        }
        scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '+' || c == '-' || c == '.')
            && colon_idx + 1 < s.len()
    } else {
        false
    }
}

/// 是否可执行文件路径（直接 spawn 不走 shell）
#[cfg(target_os = "windows")]
fn is_executable_path(s: &str) -> bool {
    let lower = s.to_lowercase();
    let exe_exts = [".exe", ".bat", ".cmd", ".lnk", ".ps1", ".vbs", ".js", ".wsf"];
    exe_exts.iter().any(|ext| lower.ends_with(ext))
}
