//! 应用启动服务
//!
//! 支持 application / file / folder / url / uwp 5 种类型
//!
//! - Windows: 用 ShellExecuteW（自动处理 .lnk / .url / 默认程序关联）
//! - 其他平台: 系统默认打开方式
//!
//! 支持以管理员身份运行：
//! - ShellExecuteExW + lpVerb = "runas"
//! - Windows 会自动弹出 UAC 对话框，用户确认后以管理员启动

use crate::error::{AppError, AppResult};
use crate::models::app_item::AppItem;
use std::path::Path;

pub struct AppLauncher;

impl AppLauncher {
    /// 启动一个项目
    pub async fn launch(item: &AppItem) -> AppResult<()> {
        Self::launch_with_admin(item, false).await
    }

    /// 以管理员身份启动
    pub async fn launch_as_admin(item: &AppItem) -> AppResult<()> {
        Self::launch_with_admin(item, true).await
    }

    async fn launch_with_admin(item: &AppItem, as_admin: bool) -> AppResult<()> {
        match item.item_type.as_str() {
            "application" => Self::launch_application(item, as_admin).await,
            // 文件夹 / URL / 文件 / UWP：用管理员身份的 explorer.exe 启动
            "folder" => Self::launch_folder(item, as_admin).await,
            "url" => Self::launch_url(item, as_admin).await,
            "file" => Self::launch_file(item, as_admin).await,
            "uwp" => Self::launch_uwp(item, as_admin).await,
            other => Err(AppError::InvalidArgument(format!("未知类型: {}", other))),
        }
    }

    /// 启动 .exe / .lnk / .msi 等
    ///
    /// 重要：使用 ShellExecuteW 而不是 std::process::Command，因为：
    /// 1. .lnk 文件无法用 CreateProcess 启动
    /// 2. .url 文件需要 ShellExecute 解析
    /// 3. UAC 提权、默认程序关联等都由 ShellExecute 处理
    async fn launch_application(item: &AppItem, as_admin: bool) -> AppResult<()> {
        let path = &item.path;
        if !Path::new(path).exists() {
            return Err(AppError::NotFound(format!("文件不存在: {}", path)));
        }

        #[cfg(target_os = "windows")]
        {
            shell_execute(path, &item.arguments, &item.working_dir, as_admin)?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            use std::process::Command;
            let mut cmd = Command::new(path);
            if !item.arguments.is_empty() {
                for arg in item.arguments.split_whitespace() {
                    cmd.arg(arg);
                }
            }
            if !item.working_dir.is_empty() {
                cmd.current_dir(&item.working_dir);
            }
            cmd.spawn()
                .map_err(|e| AppError::Other(format!("启动失败: {}", e)))?;
        }
        Ok(())
    }

    /// 打开文件夹
    async fn launch_folder(item: &AppItem, as_admin: bool) -> AppResult<()> {
        let path = &item.path;
        if !Path::new(path).exists() {
            return Err(AppError::NotFound(format!("文件夹不存在: {}", path)));
        }
        #[cfg(target_os = "windows")]
        {
            // 文件夹：用管理员身份时通过 explorer.exe + runas 提权
            if as_admin {
                shell_execute_with_explorer(path, as_admin)?;
            } else {
                shell_explore(path)?;
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            use std::process::Command;
            #[cfg(target_os = "macos")]
            {
                Command::new("open").arg(path).spawn().map_err(|e| {
                    AppError::Other(format!("打开文件夹失败: {}", e))
                })?;
            }
            #[cfg(target_os = "linux")]
            {
                Command::new("xdg-open").arg(path).spawn().map_err(|e| {
                    AppError::Other(format!("打开文件夹失败: {}", e))
                })?;
            }
        }
        Ok(())
    }

    /// 打开 URL
    async fn launch_url(item: &AppItem, as_admin: bool) -> AppResult<()> {
        #[cfg(target_os = "windows")]
        {
            shell_execute(&item.path, "", "", as_admin)?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            use std::process::Command;
            #[cfg(target_os = "macos")]
            {
                Command::new("open").arg(&item.path).spawn().map_err(|e| {
                    AppError::Other(format!("打开 URL 失败: {}", e))
                })?;
            }
            #[cfg(target_os = "linux")]
            {
                Command::new("xdg-open")
                    .arg(&item.path)
                    .spawn()
                    .map_err(|e| AppError::Other(format!("打开 URL 失败: {}", e)))?;
            }
        }
        Ok(())
    }

    /// 用默认程序打开文件
    async fn launch_file(item: &AppItem, as_admin: bool) -> AppResult<()> {
        #[cfg(target_os = "windows")]
        {
            shell_execute(&item.path, "", "", as_admin)?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            use std::process::Command;
            #[cfg(target_os = "macos")]
            {
                Command::new("open").arg(&item.path).spawn().map_err(|e| {
                    AppError::Other(format!("打开文件失败: {}", e))
                })?;
            }
            #[cfg(target_os = "linux")]
            {
                Command::new("xdg-open")
                    .arg(&item.path)
                    .spawn()
                    .map_err(|e| AppError::Other(format!("打开文件失败: {}", e)))?;
            }
        }
        Ok(())
    }

    /// UWP 应用 - 通过 explorer 启动（已安装的 AUMID）
    async fn launch_uwp(item: &AppItem, _as_admin: bool) -> AppResult<()> {
        #[cfg(target_os = "windows")]
        {
            // 用 explorer.exe 启动 AUMID（"explorer.exe shell:appsfolder\AUMID!"）
            let arg = format!("shell:appsfolder\\{}", item.path);
            shell_explore(&arg)?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            return Err(AppError::Other("UWP 仅在 Windows 下受支持".into()));
        }
        Ok(())
    }

    /// 创建桌面快捷方式（占位，Phase 3 实现）
    #[allow(dead_code)]
    pub async fn create_shortcut(_target: &str, _link_path: &str) -> AppResult<()> {
        Err(AppError::Other("Phase 3 实现".into()))
    }
}

// ============================================================
// Windows 实现：ShellExecuteW
// ============================================================

#[cfg(target_os = "windows")]
fn shell_execute(path: &str, args: &str, working_dir: &str, as_admin: bool) -> AppResult<()> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{ShellExecuteExW, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let path_w: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let args_w: Vec<u16> = if args.is_empty() {
        vec![0]
    } else {
        args.encode_utf16().chain(std::iter::once(0)).collect()
    };
    let cwd_w: Vec<u16> = if working_dir.is_empty() {
        vec![0]
    } else {
        working_dir.encode_utf16().chain(std::iter::once(0)).collect()
    };

    // "runas" 动词会触发 UAC 提权；普通模式用 null（默认动词）
    let verb_w: Vec<u16> = if as_admin {
        "runas".encode_utf16().chain(std::iter::once(0)).collect()
    } else {
        vec![0]
    };

    const SEE_MASK_NOASYNC: u32 = 0x00000100;

    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOASYNC,
        lpVerb: if as_admin { PCWSTR(verb_w.as_ptr()) } else { PCWSTR::null() },
        lpFile: PCWSTR(path_w.as_ptr()),
        lpParameters: if args.is_empty() { PCWSTR::null() } else { PCWSTR(args_w.as_ptr()) },
        lpDirectory: if working_dir.is_empty() { PCWSTR::null() } else { PCWSTR(cwd_w.as_ptr()) },
        nShow: SW_SHOWNORMAL.0,
        ..unsafe { std::mem::zeroed() }
    };

    unsafe {
        let result = ShellExecuteExW(&mut info);
        if result.is_err() {
            let err = std::io::Error::last_os_error();
            // 用户在 UAC 对话框点取消会返回 ERROR_CANCELLED (1223)
            if err.raw_os_error() == Some(1223) {
                return Err(AppError::Other("已取消以管理员身份启动".into()));
            }
            return Err(AppError::Other(format!(
                "启动失败: {} ({})",
                path,
                err
            )));
        }
    }
    Ok(())
}

/// 用 explorer.exe 打开路径（带可选 runas）
#[cfg(target_os = "windows")]
fn shell_execute_with_explorer(path: &str, as_admin: bool) -> AppResult<()> {
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{ShellExecuteExW, SHELLEXECUTEINFOW};
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let exe_w: Vec<u16> = "explorer.exe".encode_utf16().chain(std::iter::once(0)).collect();
    let path_w: Vec<u16> = path.encode_utf16().chain(std::iter::once(0)).collect();
    let verb_w: Vec<u16> = if as_admin {
        "runas".encode_utf16().chain(std::iter::once(0)).collect()
    } else {
        vec![0]
    };

    const SEE_MASK_NOASYNC: u32 = 0x00000100;

    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOASYNC,
        lpVerb: if as_admin { PCWSTR(verb_w.as_ptr()) } else { PCWSTR::null() },
        lpFile: PCWSTR(exe_w.as_ptr()),
        lpParameters: PCWSTR(path_w.as_ptr()),
        lpDirectory: PCWSTR::null(),
        nShow: SW_SHOWNORMAL.0,
        ..unsafe { std::mem::zeroed() }
    };

    unsafe {
        let result = ShellExecuteExW(&mut info);
        if result.is_err() {
            let err = std::io::Error::last_os_error();
            if err.raw_os_error() == Some(1223) {
                return Err(AppError::Other("已取消以管理员身份启动".into()));
            }
            return Err(AppError::Other(format!(
                "explorer 启动失败: {} ({})",
                path,
                err
            )));
        }
    }
    Ok(())
}

#[cfg(target_os = "windows")]
fn shell_explore(path: &str) -> AppResult<()> {
    use std::process::Command;
    Command::new("explorer")
        .arg(path)
        .spawn()
        .map_err(|e| AppError::Other(format!("打开失败: {}", e)))?;
    Ok(())
}
