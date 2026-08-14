//! 服务模块
pub mod app_launcher;
pub mod file_watcher;
pub mod icon_extractor;
#[cfg(target_os = "windows")]
pub mod keyboard_hook;
pub mod sys_integration;
pub mod tray;
pub mod website_info;
