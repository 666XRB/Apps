//! 系统集成服务
//!
//! Windows 平台专用：
//! - 自启动（HKCU\\...\\Run）
//! - 桌面快捷方式（IShellLink COM，通过 PowerShell 包装）
//! - UWP 启动（shell:appsfolder）
//!
//! 统一通过 PowerShell 调用 COM 接口，避免直接依赖 `windows` crate 的 COM 绑定

use crate::error::{AppError, AppResult};
use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;

const APP_REGISTRY_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const APP_REGISTRY_VALUE: &str = "AppsLauncher";

/// 当前可执行文件路径
fn current_exe_path() -> AppResult<PathBuf> {
    std::env::current_exe().map_err(AppError::Io)
}

/// 从注册表命令字符串里提取 exe 路径
///
/// 命令格式：`"<exe 绝对路径>" --minimized`
/// 提取第 1 对引号内的内容
fn extract_exe_path_from_cmd(cmd: &str) -> Option<PathBuf> {
    let trimmed = cmd.trim();
    if !trimmed.starts_with('"') {
        return None;
    }
    // 跳过开头的 `"`，找下一个 `"`
    let rest = &trimmed[1..];
    let end = rest.find('"')?;
    let path_str = &rest[..end];
    if path_str.is_empty() {
        return None;
    }
    Some(PathBuf::from(path_str))
}

/// 自启动操作的返回结果（前端用来提示用户）
///
/// 包含：
/// - `enabled`    : 实际注册表状态（true=已启用，false=已禁用）
/// - `path`       : 注册表里的 exe 绝对路径（无则空字符串）
/// - `path_exists`: exe 文件是否实际存在（防止路径错时还"成功"）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoStartStatus {
    pub enabled: bool,
    pub path: String,
    pub path_exists: bool,
}

// ============================================================
// 自启动
// ============================================================

/// 读取注册表里的自启动命令
#[cfg(target_os = "windows")]
fn read_auto_start_cmd() -> Option<String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    hkcu.open_subkey(APP_REGISTRY_KEY)
        .ok()
        .and_then(|key| key.get_value::<String, _>(APP_REGISTRY_VALUE).ok())
}

/// 是否启用开机自启
///
/// **强化**：不仅检查值是否存在，还检查命令里的 exe 路径是否实际存在
/// - 如果路径失效（NSIS 卸载后旧路径残留、被用户移动等）→ 返回 false
/// - 这样启动自愈能正确识别"该重新写"的状态
#[cfg(target_os = "windows")]
pub fn is_auto_start_enabled() -> bool {
    let Some(cmd) = read_auto_start_cmd() else {
        return false;
    };
    match extract_exe_path_from_cmd(&cmd) {
        Some(path) => path.exists(),
        None => {
            // 命令格式异常（不应该发生），保守按"已启用"处理
            // 这样启动自愈不会错误地写一个新值覆盖用户可能手动改的命令
            log::warn!(
                "[sys_integration] 自启动注册表项存在但格式异常: {}",
                cmd
            );
            true
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn is_auto_start_enabled() -> bool {
    false
}

/// 读取自启动完整状态（供启动自愈 / 前端 UI 用）
#[cfg(target_os = "windows")]
pub fn get_auto_start_status() -> AutoStartStatus {
    let cmd = read_auto_start_cmd();
    let (enabled, path) = match cmd {
        Some(c) => match extract_exe_path_from_cmd(&c) {
            Some(p) => (p.exists(), Some(p)),
            None => (true, None), // 命令格式异常，保守按"已启用"
        },
        None => (false, None),
    };
    AutoStartStatus {
        enabled,
        path: path
            .as_ref()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_default(),
        path_exists: path.as_ref().map(|p| p.exists()).unwrap_or(false),
    }
}

#[cfg(not(target_os = "windows"))]
pub fn get_auto_start_status() -> AutoStartStatus {
    AutoStartStatus {
        enabled: false,
        path: String::new(),
        path_exists: false,
    }
}

/// 启用 / 禁用 开机自启
///
/// 返回 `AutoStartStatus` 让前端能展示真实情况（路径、路径是否还在）
/// 这样如果用户写完注册表后 exe 被删/移走，前端能立即发现，不会以为"开了"但重启电脑没启动
#[cfg(target_os = "windows")]
pub fn set_auto_start(enabled: bool) -> AppResult<AutoStartStatus> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu
        .create_subkey(APP_REGISTRY_KEY)
        .map_err(|e| AppError::Other(format!("打开注册表失败: {}", e)))?;

    let exe = current_exe_path()?;
    let path_exists = exe.exists();

    if enabled {
        // ===== 关键防御：写注册表前验证 exe 存在 =====
        // 不存在还写注册表 = "看起来成功但重启后找不到文件" → 用户以为是 bug
        if !path_exists {
            return Err(AppError::Other(format!(
                "当前 exe 路径不存在：{}\n可能是构建产物被清掉了，请重新 build 后再开自启动。",
                exe.display()
            )));
        }

        // 加上 --minimized 参数：开机时仅托盘
        let cmd = format!("\"{}\" --minimized", exe.display());
        key.set_value(APP_REGISTRY_VALUE, &cmd)
            .map_err(|e| AppError::Other(format!("写入注册表失败: {}", e)))?;
        log::info!("已启用自启动: {}", cmd);
    } else {
        // 删除值（如果存在）
        match key.delete_value(APP_REGISTRY_VALUE) {
            Ok(_) => log::info!("已禁用自启动"),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                log::debug!("禁用自启动：注册表项本来就不存在（无操作）");
            }
            Err(e) => {
                return Err(AppError::Other(format!("删除注册表项失败: {}", e)));
            }
        }
    }

    // 重新读一次，确认实际状态
    let status = get_auto_start_status();
    Ok(status)
}

#[cfg(not(target_os = "windows"))]
pub fn set_auto_start(_enabled: bool) -> AppResult<AutoStartStatus> {
    Err(AppError::Other("自启动仅支持 Windows".into()))
}

// ============================================================
// 桌面快捷方式
// ============================================================

/// 在桌面创建快捷方式
#[cfg(target_os = "windows")]
pub fn create_desktop_shortcut(
    target: &str,
    link_name: &str,
    icon_path: Option<&str>,
    description: Option<&str>,
) -> AppResult<PathBuf> {
    // 1. 获取桌面目录
    let desktop = directories_user_dir("Desktop")
        .ok_or_else(|| AppError::Other("无法获取桌面目录".into()))?;
    let link_path = desktop.join(format!("{}.lnk", link_name));

    // 2. 通过 PowerShell + WScript.Shell COM 创建快捷方式
    let script = build_create_shortcut_script(target, &link_path, icon_path, description);

    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            &script,
        ])
        .output()
        .map_err(|e| AppError::Other(format!("启动 PowerShell 失败: {}", e)))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::Other(format!(
            "创建快捷方式失败: {}",
            stderr.trim()
        )));
    }

    if !link_path.exists() {
        return Err(AppError::Other("快捷方式创建后未找到".into()));
    }

    log::info!("已创建桌面快捷方式: {}", link_path.display());
    Ok(link_path)
}

#[cfg(not(target_os = "windows"))]
pub fn create_desktop_shortcut(
    _target: &str,
    _link_name: &str,
    _icon_path: Option<&str>,
    _description: Option<&str>,
) -> AppResult<PathBuf> {
    Err(AppError::Other("桌面快捷方式仅支持 Windows".into()))
}

#[cfg(target_os = "windows")]
fn build_create_shortcut_script(
    target: &str,
    link_path: &std::path::Path,
    icon_path: Option<&str>,
    description: Option<&str>,
) -> String {
    let target_esc = target.replace('\'', "''");
    let link_esc = link_path.to_string_lossy().replace('\'', "''");
    let icon_esc = icon_path
        .unwrap_or("")
        .replace('\'', "''");
    let desc_esc = description.unwrap_or("").replace('\'', "''");

    format!(
        r#"
$ws = New-Object -ComObject WScript.Shell
$lnk = $ws.CreateShortcut('{link}')
$lnk.TargetPath = '{target}'
$lnk.WorkingDirectory = [System.IO.Path]::GetDirectoryName('{target}')
$lnk.IconLocation = '{icon}'
$lnk.Description = '{desc}'
$lnk.Save()
"#,
        target = target_esc,
        link = link_esc,
        icon = icon_esc,
        desc = desc_esc,
    )
}

/// 获取用户目录下的 Desktop 等特殊目录
#[cfg(target_os = "windows")]
fn directories_user_dir(name: &str) -> Option<PathBuf> {
    // 优先用 SHGetFolderPath：通过 PowerShell 读取
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!(
                "[Environment]::GetFolderPath('{}')",
                name
            ),
        ])
        .output()
        .ok()?;

    if !output.status.success() {
        return None;
    }

    let s = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(PathBuf::from(s))
    }
}

// ============================================================
// 打开 Shell URI（开始菜单 / 我的电脑 / 回收站 等）
// ============================================================

/// 通过 `shell:` 协议打开 Windows 特殊文件夹
///
/// ## 常用 URI
/// - `shell:common start menu`  公共开始菜单（所有用户的程序）
/// - `shell:start menu`         当前用户的开始菜单
/// - `shell:desktop`            桌面
/// - `shell:mycomputer`         此电脑
/// - `shell:recyclebinfolder`   回收站
/// - `shell:downloads`          下载
/// - `shell:documents`          文档
///
/// ## 为什么用 explorer 而不是 cmd？
/// - `cmd /c start shell:xxx` 会闪黑窗口（即使加了 /min）
/// - `explorer.exe` 是 GUI 进程，常驻，不会闪
/// - 通过 `Command::spawn` 启动 explorer，资源管理器是单实例的，
///   不会启动多个进程，而是在已有 explorer 里打开新窗口
#[cfg(target_os = "windows")]
pub fn open_shell_uri(uri: &str) -> AppResult<()> {
    use std::process::Command;
    Command::new("explorer")
        .arg(uri)
        .spawn()
        .map_err(|e| AppError::Other(format!("打开 shell URI 失败: {}", e)))?;
    log::info!("已打开 shell URI: {}", uri);
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn open_shell_uri(_uri: &str) -> AppResult<()> {
    Err(AppError::Other("open_shell_uri 仅支持 Windows".into()))
}

// ============================================================
// UWP 启动
// ============================================================

/// 通过 explorer 启动 UWP 应用（AUMID）
#[cfg(target_os = "windows")]
pub fn launch_uwp(aumid: &str) -> AppResult<()> {
    // shell:appsfolder\<AUMID>
    let uri = format!("shell:appsfolder\\{}", aumid);
    Command::new("explorer")
        .arg(&uri)
        .spawn()
        .map_err(|e| AppError::Other(format!("启动 UWP 失败: {}", e)))?;
    log::info!("已启动 UWP: {}", aumid);
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn launch_uwp(_aumid: &str) -> AppResult<()> {
    Err(AppError::Other("UWP 启动仅支持 Windows".into()))
}
