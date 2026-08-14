//! 网站信息抓取命令（URL 类型项目自动填充 title + favicon）
use crate::error::AppResult;
use crate::services::website_info;

/// 抓取 URL 对应的 title 和 favicon
///
/// 调用方式：
/// ```ts
/// const info = await invoke<{
///   title: string;
///   faviconBytes?: number[];  // 注意：Rust Vec<u8> → 数组
///   faviconMime?: string;
/// }>('fetch_website_info', { url: 'https://example.com' });
/// ```
#[tauri::command]
pub async fn fetch_website_info(url: String) -> AppResult<website_info::WebsiteInfo> {
    website_info::fetch_website_info(url).await
}
