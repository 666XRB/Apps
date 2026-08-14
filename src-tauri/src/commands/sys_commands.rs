//! 系统集成命令（自启动 / 桌面快捷方式 / UWP / shell URI）
use crate::error::{AppError, AppResult};
use crate::services::sys_integration::{self, AutoStartStatus};
use serde::Deserialize;
use tauri::Manager;

#[tauri::command]
pub async fn get_auto_start() -> AppResult<bool> {
    Ok(sys_integration::is_auto_start_enabled())
}

/// 设置开机自启动
///
/// 返回 `AutoStartStatus`：包含实际写入的 exe 路径、路径是否还存在、是否 dev 模式
/// 前端拿到这个可以弹窗告诉用户"你开的是 dev 模式，重启电脑不会自启，请用 release 安装包"
#[tauri::command]
pub async fn set_auto_start(enabled: bool) -> AppResult<AutoStartStatus> {
    sys_integration::set_auto_start(enabled)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDesktopShortcutArgs {
    pub target: String,
    pub link_name: String,
    pub icon_path: Option<String>,
    pub description: Option<String>,
}

#[tauri::command]
pub async fn create_desktop_shortcut(
    args: CreateDesktopShortcutArgs,
) -> AppResult<String> {
    let path = sys_integration::create_desktop_shortcut(
        &args.target,
        &args.link_name,
        args.icon_path.as_deref(),
        args.description.as_deref(),
    )?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn launch_uwp(aumid: String) -> AppResult<()> {
    sys_integration::launch_uwp(&aumid)
}

/// 通过 shell: 协议打开 Windows 特殊文件夹
/// （如 `shell:common start menu`、`shell:start menu`、`shell:downloads`）
///
/// 用 explorer 启动，不会闪黑窗口
#[tauri::command]
pub async fn open_shell_uri(uri: String) -> AppResult<()> {
    let trimmed = uri.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidArgument("URI 不能为空".into()));
    }
    sys_integration::open_shell_uri(trimmed)
}

/// 获取 bundle 资源文件的本地绝对路径
///
/// 调用方式：前端 `await invoke('get_resource_path', { name: 'resources/weixin.jpg' })`
///
/// 解析策略（按优先级）：
/// 1. Tauri 的 `app.path().resolve(name, BaseDirectory::Resource)`
///    - 生产模式：bundle 安装目录的资源（NSIS / WiX 默认在 `C:\Program Files\Apps\resources\`）
///    - 开发模式：Tauri 自动从 `src-tauri/<name>` 拿（也是我们 dev 时期望的路径）
/// 2. 兜底：从 `CARGO_MANIFEST_DIR`（编译时为 `src-tauri`）拼接 `../<name>` 找源文件
///    - 覆盖 dev 模式 Tauri 没复制资源到 target/ 的极端情况
/// 3. 再兜底：从 `CARGO_MANIFEST_DIR` 拼接 `<name>`（资源直接在 src-tauri 下）
///
/// 返回的路径是**本地绝对路径**，前端用 `@tauri-apps/api/core::convertFileSrc`
/// 转成 webview 可访问的 `asset://` 协议 URL 后即可在 <img src=...> 中显示。
#[tauri::command]
pub fn get_resource_path(app: tauri::AppHandle, name: String) -> AppResult<String> {
    use std::path::PathBuf;

    // 防止路径穿越：拒绝包含 ".." 的 name（避免 user 通过这个命令读任意文件）
    if name.contains("..") {
        return Err(AppError::InvalidArgument(
            "资源名不能包含 '..'".into(),
        ));
    }

    // 策略 1：Tauri 标准 resource 解析
    if let Ok(p) = app.path().resolve(&name, tauri::path::BaseDirectory::Resource) {
        if p.exists() {
            return Ok(p.to_string_lossy().to_string());
        }
    }

    // 策略 2：dev 模式兜底 —— 从 src-tauri 的父目录（即项目根）找
    if let Some(manifest) = option_env!("CARGO_MANIFEST_DIR") {
        let candidates: [PathBuf; 3] = [
            PathBuf::from(manifest).join("..").join(&name),
            PathBuf::from(manifest).join(&name),
            // resources 目录在 src-tauri 下
            PathBuf::from(manifest).join("resources").join(
                name.trim_start_matches("resources/"),
            ),
        ];
        for c in &candidates {
            if c.exists() {
                // canonicalize 让相对路径变绝对路径（convertFileSrc 需要绝对路径）
                if let Ok(canon) = c.canonicalize() {
                    return Ok(canon.to_string_lossy().to_string());
                }
                return Ok(c.to_string_lossy().to_string());
            }
        }
    }

    Err(AppError::Other(format!(
        "找不到资源文件: {}（请检查 tauri.conf.json bundle.resources）",
        name
    )))
}

/// 读取 bundle 资源文件并以 **data URL** 形式返回
///
/// 这是 `get_resource_path` 的"读取 + 嵌入"版本：直接把图片/小文件的字节
/// 读出来，base64 编码后塞进 `data:<mime>;base64,...` 字符串返回。
///
/// ## 为什么需要这个？
///
/// `get_resource_path` 返回本地绝对路径，前端要再用 `convertFileSrc` 转成
/// `asset://` 协议 URL 才能在 `<img>` 里显示。但 `asset://` 协议需要：
/// 1. `tauri.conf.json` 里 `app.security.assetProtocol.enable = true`
/// 2. CSP 里允许 `asset:` 和 `https://asset.localhost`
/// 3. bundle 时资源必须在 `bundle.resources` 里正确声明
///
/// 任一环节出错图片就加载不出来（典型的"明明文件在那但显示不出来"）。
/// 而 **data URL 是浏览器原生支持的**（不依赖任何 Tauri 配置），
/// 适合展示小体积资源（收款码、Logo、icon 等 < 1MB 的图）。
///
/// ## 性能权衡
///
/// 收款码是 ~150KB，base64 编码后 ~200KB，传给前端一次性塞进 <img src> 完全 OK。
/// 唯一代价是每次打开 dialog 都要重新读一次文件 —— 但用户不频繁触发，可接受。
/// 后续如果要展示超大图，可以加 LRU 缓存。
///
/// ## 路径解析策略
///
/// 复用 `get_resource_path` 的全部兜底逻辑（Tauri Resource API + manifest 相对路径）
#[tauri::command]
pub fn get_resource_data_url(app: tauri::AppHandle, name: String) -> AppResult<String> {
    use base64::Engine;
    use std::path::PathBuf;

    // 防止路径穿越
    if name.contains("..") {
        return Err(AppError::InvalidArgument(
            "资源名不能包含 '..'".into(),
        ));
    }

    // 复用 get_resource_path 的解析策略
    let resolved: PathBuf = {
        // 策略 1：Tauri 标准 resource 解析
        if let Ok(p) = app.path().resolve(&name, tauri::path::BaseDirectory::Resource) {
            if p.exists() {
                p
            } else if let Some(manifest) = option_env!("CARGO_MANIFEST_DIR") {
                // 策略 2/3：从 manifest dir 拼
                let candidates: [PathBuf; 3] = [
                    PathBuf::from(manifest).join("..").join(&name),
                    PathBuf::from(manifest).join(&name),
                    PathBuf::from(manifest).join("resources").join(
                        name.trim_start_matches("resources/"),
                    ),
                ];
                candidates
                    .into_iter()
                    .find(|c| c.exists())
                    .ok_or_else(|| {
                        AppError::Other(format!("找不到资源文件: {}", name))
                    })?
            } else {
                return Err(AppError::Other(format!("找不到资源文件: {}", name)));
            }
        } else if let Some(manifest) = option_env!("CARGO_MANIFEST_DIR") {
            let candidates: [PathBuf; 3] = [
                PathBuf::from(manifest).join("..").join(&name),
                PathBuf::from(manifest).join(&name),
                PathBuf::from(manifest).join("resources").join(
                    name.trim_start_matches("resources/"),
                ),
            ];
            candidates
                .into_iter()
                .find(|c| c.exists())
                .ok_or_else(|| {
                    AppError::Other(format!("找不到资源文件: {}", name))
                })?
        } else {
            return Err(AppError::Other(format!("找不到资源文件: {}", name)));
        }
    };

    // 读 bytes
    let bytes = std::fs::read(&resolved).map_err(|e| {
        AppError::Other(format!("读取资源失败 {}: {}", resolved.display(), e))
    })?;

    // 限制大小：超过 2MB 直接拒绝（避免一不小心塞个视频进来把内存爆了）
    if bytes.len() > 2 * 1024 * 1024 {
        return Err(AppError::Other(format!(
            "资源过大（{} bytes），不适合用 data URL 传输",
            bytes.len()
        )));
    }

    // 按扩展名推断 MIME
    let mime = guess_mime(&name);

    // base64 编码
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:{};base64,{}", mime, b64))
}

/// 按文件扩展名推断 MIME
fn guess_mime(name: &str) -> &'static str {
    let lower = name.to_lowercase();
    if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".ico") {
        "image/x-icon"
    } else if lower.ends_with(".bmp") {
        "image/bmp"
    } else {
        "application/octet-stream"
    }
}
