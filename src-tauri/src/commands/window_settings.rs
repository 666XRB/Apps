//! 窗口行为应用
//!
//! 把 settings.general 中的窗口相关字段实时应用到 Tauri 窗口：
//! - `alwaysOnTop`         → set_always_on_top
//! - `lockWindowSize`      → set_resizable(反)
//! - `windowAlwaysCenter`  → 计算 monitor 中心 + set_position
//! - `windowFixedPosition` → 同上 + 关掉位置记忆
//!
//! `windowEdgeSnap` / `windowHideAtEdge` 属于"运行时行为"，需要监听窗口移动事件，
//! 实现复杂度高，本期只暴露接口，未启用。

use crate::error::{AppError, AppResult};
use crate::state::AppState;
use tauri::{Manager, PhysicalPosition, State, WebviewWindow};

/// 把 settings.general 中的窗口行为实时应用到指定窗口
#[tauri::command]
pub async fn apply_window_settings(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    label: String,
) -> AppResult<()> {
    let s = state.settings().await;
    let g = &s.general;

    let win = app
        .get_webview_window(&label)
        .ok_or_else(|| AppError::NotFound(format!("窗口 {} 不存在", label)))?;

    // 1. 永远置顶
    if let Err(e) = win.set_always_on_top(g.always_on_top) {
        log::warn!("[window-settings] {} set_always_on_top 失败: {:?}", label, e);
    }

    // 2. 锁定尺寸（用 set_resizable 取反）
    if let Err(e) = win.set_resizable(!g.lock_window_size) {
        log::warn!("[window-settings] {} set_resizable 失败: {:?}", label, e);
    }

    // 3. 永远居中 / 固定位置 → 把窗口移到当前 monitor 中心
    if g.window_always_center || g.window_fixed_position {
        if let Err(e) = center_window(&win) {
            log::warn!("[window-settings] {} center 失败: {:?}", label, e);
        }
    }

    log::info!(
        "[window-settings] {} 已应用: alwaysOnTop={} lockSize={} alwaysCenter={} fixedPos={}",
        label,
        g.always_on_top,
        g.lock_window_size,
        g.window_always_center,
        g.window_fixed_position,
    );

    Ok(())
}

/// 把窗口移动到当前 monitor 的几何中心
fn center_window(win: &WebviewWindow) -> AppResult<()> {
    let monitor = win
        .current_monitor()
        .map_err(|e| AppError::Other(format!("无法获取 monitor: {}", e)))?
        .ok_or_else(|| AppError::Other("当前无 monitor".into()))?;

    let mon_size = monitor.size();
    let mon_pos = monitor.position();
    let win_size = win
        .outer_size()
        .map_err(|e| AppError::Other(format!("无法获取窗口尺寸: {}", e)))?;

    let x = mon_pos.x + (mon_size.width as i32 - win_size.width as i32) / 2;
    let y = mon_pos.y + (mon_size.height as i32 - win_size.height as i32) / 2;

    win.set_position(PhysicalPosition::new(x, y))
        .map_err(|e| AppError::Other(format!("set_position 失败: {}", e)))?;
    Ok(())
}
