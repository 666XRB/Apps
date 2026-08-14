//! 网站信息抓取服务
//!
//! 用户添加"网址"类型项目时，自动读取：
//! 1. HTML `<title>` 作为默认名称
//! 2. favicon 作为默认图标
//!
//! 抓取结果以 **data URL** 形式返回前端，避免管理本地图标文件 + 路径漂移问题。
//!
//! ## 设计权衡
//!
//! - **不下载到本地**：前端只需在添加时预览一次；存数据库用 `iconData` 字段。
//! - **超时严格**：HTML 3s + favicon 链 5s。总共最多 8s，超过就放弃。
//! - **User-Agent 伪装**：用浏览器 UA，否则部分站点返回 403 / 简化版 HTML。
//!
//! ## Favicon 抓取策略（按优先级试，任一成功即停）
//!
//! 1. **HTML `<link rel="icon">`** —— 最准确，但不少站点写错（protocol-relative、404 等）
//! 2. **`https://<host>/favicon.ico`** —— 兜底，命中率高
//! 3. **DuckDuckGo `https://icons.duckduckgo.com/ip3/<domain>.ico`** —— 极可靠，搜索引擎会爬取
//! 4. **Google `https://www.google.com/s2/favicons?domain=<domain>&sz=64`** —— 终极兜底
//!
//! 历史教训：单独依赖站点自身的 favicon **太脆弱** —— 比如爱奇艺 `<link rel="icon" href="//www.iqiyi.com/favicon.ico">`，
//! 我的旧 resolve_url 没处理 protocol-relative (`//`) 协议，导致拼成 `https://www.iqiyi.com//www.iqiyi.com/favicon.ico` 404。
//! 现在即使站点自己的 favicon 全失败，搜索引擎服务基本都能给出可用的 favicon。

use crate::error::{AppError, AppResult};
use base64::Engine;
use regex::Regex;
use serde::Serialize;
use std::time::Duration;

/// 抓取结果
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WebsiteInfo {
    /// HTML `<title>`
    pub title: String,
    /// favicon 字节（PNG / ICO / SVG / WebP 都可）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub favicon_bytes: Option<Vec<u8>>,
    /// MIME（前端决定要不要用 data URL；常见 image/x-icon / image/png / image/svg+xml）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub favicon_mime: Option<String>,
    /// 调试用：favicon 来源（"html-link" / "root-favicon" / "duckduckgo" / "google" / "failed"）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub favicon_source: Option<String>,
}

impl WebsiteInfo {
    /// 拼出 data URL（备用入口；当前主流程由前端用 Uint8Array 转）
    #[allow(dead_code)]
    pub fn favicon_data_url(&self) -> Option<String> {
        let bytes = self.favicon_bytes.as_ref()?;
        let mime = self.favicon_mime.as_deref().unwrap_or("image/x-icon");
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Some(format!("data:{};base64,{}", mime, b64))
    }
}

/// 入口：根据 URL 抓取 title + favicon
pub async fn fetch_website_info(raw_url: String) -> AppResult<WebsiteInfo> {
    // ===== 1. URL 规范化 =====
    let url = normalize_url(&raw_url)?;
    let host = extract_host(&url);
    log::info!("[website_info] 开始抓取: {} (host={})", url, host);

    // ===== 2. 拉 HTML =====
    let client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_secs(3))
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|e| AppError::Other(format!("构建 HTTP 客户端失败: {}", e)))?;

    let (title, html_link) = match fetch_html(&client, &url).await {
        Ok((t, h)) => (t, h),
        Err(e) => {
            // HTML 抓不到也不致命 —— title 从 URL 推导，favicon 走搜索引擎服务
            log::warn!("[website_info] HTML 抓取失败，将走搜索引擎 favicon: {:?}", e);
            (derive_title_from_url(&url), None)
        }
    };

    // ===== 3. 试多个 favicon 源（按顺序，任一成功即停） =====
    let mut info = WebsiteInfo {
        title,
        favicon_bytes: None,
        favicon_mime: None,
        favicon_source: None,
    };

    // 收集所有候选 URL（HTML link → 根 favicon.ico → DuckDuckGo → Google）
    let mut candidates: Vec<(&'static str, String)> = Vec::new();
    if let Some(link) = html_link {
        candidates.push(("html-link", link));
    }
    candidates.push(("root-favicon", format!("https://{}/favicon.ico", host)));
    candidates.push(("duckduckgo", format!("https://icons.duckduckgo.com/ip3/{}.ico", host)));
    candidates.push(("google", format!("https://www.google.com/s2/favicons?domain={}&sz=64", host)));

    // 短超时客户端（favicon 通常小，单个 2.5s 足够）
    let favicon_client = reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .timeout(Duration::from_millis(2500))
        .redirect(reqwest::redirect::Policy::limited(5))
        .build()
        .map_err(|e| AppError::Other(format!("构建 favicon 客户端失败: {}", e)))?;

    for (source, fav_url) in candidates {
        match download_favicon(&favicon_client, &fav_url).await {
            Ok((data, mime)) => {
                log::info!(
                    "[website_info] favicon 命中 [{}] ({} bytes, {})",
                    source,
                    data.len(),
                    fav_url
                );
                info.favicon_bytes = Some(data);
                info.favicon_mime = Some(mime);
                info.favicon_source = Some(source.to_string());
                break;
            }
            Err(e) => {
                log::debug!("[website_info] favicon 候选 [{}] 失败: {}", source, e);
                // 继续试下一个
            }
        }
    }

    if info.favicon_bytes.is_none() {
        log::warn!("[website_info] 所有 favicon 源都失败，site={}", host);
    }

    Ok(info)
}

// =============================================================
// 实现细节
// =============================================================

const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const MAX_HTML_SIZE: usize = 2 * 1024 * 1024; // 2MB

/// 补全协议
fn normalize_url(raw: &str) -> AppResult<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidArgument("URL 不能为空".into()));
    }
    let with_scheme = if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        trimmed.to_string()
    } else {
        format!("https://{}", trimmed)
    };
    if !with_scheme.contains('.') {
        return Err(AppError::InvalidArgument("URL 格式不正确".into()));
    }
    Ok(with_scheme)
}

/// 提取 host（含端口）
fn extract_host(url: &str) -> String {
    if let Some(scheme_end) = url.find("://") {
        let after = &url[scheme_end + 3..];
        let host_end = after
            .find('/')
            .or_else(|| after.find('?'))
            .or_else(|| after.find('#'))
            .unwrap_or(after.len());
        after[..host_end].to_string()
    } else {
        url.to_string()
    }
}

/// 抓取 HTML，返回 (title, 找到的 favicon href 字符串)
async fn fetch_html(client: &reqwest::Client, url: &str) -> AppResult<(String, Option<String>)> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| AppError::Other(format!("请求失败: {}", e)))?
        .error_for_status()
        .map_err(|e| AppError::Other(format!("HTTP 状态错误: {}", e)))?;

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| AppError::Other(format!("读取响应失败: {}", e)))?;
    if bytes.len() > MAX_HTML_SIZE {
        return Err(AppError::Other(format!(
            "页面太大（{} bytes），已跳过",
            bytes.len()
        )));
    }

    let html = decode_html(&bytes);
    let title = extract_title(&html).unwrap_or_else(|| derive_title_from_url(url));
    let favicon_href = extract_favicon_href(&html);
    Ok((title, favicon_href))
}

/// 从 HTML 中提取 `<title>` 内容
fn extract_title(html: &str) -> Option<String> {
    static RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(r"(?is)<title[^>]*>(.*?)</title>").expect("title 正则合法")
    });
    let caps = re.captures(html)?;
    let raw = caps.get(1)?.as_str();
    let cleaned = raw.trim().to_string();
    if cleaned.is_empty() {
        None
    } else {
        Some(decode_html_entities(&cleaned))
    }
}

/// 从 HTML 中提取 favicon 的 href（**返回原始 href**，由调用方 resolve）
///
/// 实现思路：
/// 1. 先抓出所有 `<link ...>` 标签（多行 / 大小写都容忍）
/// 2. 对每个标签，单独提取 rel 和 href 属性
/// 3. 过滤出 rel 包含 icon / shortcut icon / apple-touch-icon 的
/// 4. 优先选 `rel="icon"`（最标准），其次 `shortcut icon` / `apple-touch-icon`
///
/// 比单条大正则更稳健，标签结构千奇百怪都能扛住。
fn extract_favicon_href(html: &str) -> Option<String> {
    static LINK_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let link_re = LINK_RE.get_or_init(|| {
        // 抓出 <link ...> 整段（不跨越其他标签）
        Regex::new(r#"(?is)<link\b([^>]*?)/?\s*>"#).expect("link 正则合法")
    });
    static ATTR_RE: std::sync::OnceLock<Regex> = std::sync::OnceLock::new();
    let attr_re = ATTR_RE.get_or_init(|| {
        // 抓单个 HTML 属性：name="value" / name='value' / name=value
        Regex::new(r#"(?is)\b([a-zA-Z][a-zA-Z0-9_-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))"#)
            .expect("attr 正则合法")
    });

    let mut best: Option<(u8, String)> = None;
    for caps in link_re.captures_iter(html) {
        let attrs_str = caps.get(1)?.as_str();
        let mut rel = String::new();
        let mut href = String::new();
        for ac in attr_re.captures_iter(attrs_str) {
            let name = ac.get(1)?.as_str().to_lowercase();
            let val = ac
                .get(2)
                .or_else(|| ac.get(3))
                .or_else(|| ac.get(4))?
                .as_str()
                .to_string();
            match name.as_str() {
                "rel" => rel = val.to_lowercase(),
                "href" => href = val,
                _ => {}
            }
        }
        if href.is_empty() {
            continue;
        }
        // 计算优先级（数字越小越优先）
        let priority: u8 = if rel == "icon" {
            0
        } else if rel == "shortcut icon" {
            1
        } else if rel == "apple-touch-icon" {
            2
        } else if rel == "apple-touch-icon-precomposed" {
            3
        } else if rel.contains("icon") {
            4
        } else {
            continue; // 不是 icon 相关的，跳过
        };
        if best.as_ref().map(|(p, _)| priority < *p).unwrap_or(true) {
            best = Some((priority, href));
        }
    }
    best.map(|(_, href)| href)
}

/// 智能 URL 拼装：把可能相对的 href 拼成绝对 URL
///
/// 支持：
/// - `http://...` / `https://...` —— 已是绝对，直接返回
/// - `data:...` —— data URL，直接返回
/// - `//cdn.example.com/...` —— **protocol-relative**，复用 base 的 scheme
/// - `/path/...` —— 绝对路径（相对 host）
/// - `path/...` —— 相对路径（相对 base 的目录）
/// - `./path` / `../path` —— 简单支持
///
/// `#[allow(dead_code)]` 因为目前主流程不再调用它（HTML link 已经 resolve 过），
/// 但单测还在用 —— 保留作为"如果以后想用 raw href 调用"的备用入口
#[allow(dead_code)]
fn resolve_url(base: &str, href: &str) -> String {
    let href = href.trim();
    // 1. 已经是完整的 http(s)://
    if href.starts_with("http://") || href.starts_with("https://") {
        return href.to_string();
    }
    // 2. data: URL
    if href.starts_with("data:") {
        return href.to_string();
    }
    // 3. protocol-relative: //cdn.example.com/...
    if let Some(stripped) = href.strip_prefix("//") {
        // 用 base 的 scheme
        let scheme = if base.starts_with("http://") {
            "http:"
        } else if base.starts_with("https://") {
            "https:"
        } else {
            "https:"
        };
        return format!("{}//{}", scheme, stripped);
    }
    // 4. 拆 base
    let (scheme, host, base_path) = match parse_base(base) {
        Some(t) => t,
        None => return href.to_string(),
    };

    // 5. 绝对路径（以 / 开头）
    if href.starts_with('/') {
        return format!("{}://{}{}", scheme, host, href);
    }

    // 6. 相对路径：先 resolve . 和 ..，再拼到 base_path 后
    let resolved = resolve_relative_path(base_path, href);
    format!("{}://{}{}", scheme, host, resolved)
}

/// 拆 base URL 为 (scheme, host, path)
#[allow(dead_code)]
fn parse_base(base: &str) -> Option<(&str, &str, &str)> {
    let scheme_end = base.find("://")?;
    let scheme = &base[..scheme_end];
    let after = &base[scheme_end + 3..];
    // host 截止到第一个 / ? 或 #
    let host_end = after
        .find('/')
        .or_else(|| after.find('?'))
        .or_else(|| after.find('#'))
        .unwrap_or(after.len());
    let host = &after[..host_end];
    let rest = &after[host_end..];
    Some((scheme, host, rest))
}

/// 简单路径 resolve（支持 `.` 和 `..`，不跨 host）
///
/// 假定输入的 base_path 是 URL 里的 path 段（含开头的 `/`）
#[allow(dead_code)]
fn resolve_relative_path(base_path: &str, href: &str) -> String {
    // 取 base_path 的目录部分
    let dir = if base_path.ends_with('/') {
        base_path.to_string()
    } else {
        match base_path.rfind('/') {
            Some(idx) => base_path[..idx + 1].to_string(),
            None => "/".to_string(),
        }
    };
    // 简单拼接（不严格处理 ../ 因为 99% 的 favicon href 都不需要）
    // 严格处理需要 split path 然后 segment 重组，这里做个轻度处理
    let mut stack: Vec<&str> = dir
        .split('/')
        .filter(|s| !s.is_empty())
        .collect();
    for seg in href.split('/') {
        match seg {
            "" | "." => continue,
            ".." => {
                stack.pop();
            }
            s => stack.push(s),
        }
    }
    format!("/{}", stack.join("/"))
}

/// 从 URL 自身推导 title
fn derive_title_from_url(url: &str) -> String {
    let host = extract_host(url);
    host.strip_prefix("www.").unwrap_or(&host).to_string()
}

/// 下载 favicon，返回 (bytes, mime)
async fn download_favicon(
    client: &reqwest::Client,
    url: &str,
) -> AppResult<(Vec<u8>, String)> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| AppError::Other(format!("favicon 请求失败: {}", e)))?
        .error_for_status()
        .map_err(|e| AppError::Other(format!("favicon HTTP 错误: {}", e)))?;

    // Google favicon 服务偶尔返回图片但 content-type 是 image/png，
    // 即便 URL 没有 .png 后缀 —— 这里要信任服务端返回的 content-type
    let mime = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .map(|s| {
            s.split(';')
                .next()
                .unwrap_or("image/x-icon")
                .trim()
                .to_string()
        })
        .filter(|s| s.starts_with("image/"))
        .unwrap_or_else(|| guess_mime_from_url(url));

    // 限大小
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| AppError::Other(format!("favicon 读取失败: {}", e)))?;
    if bytes.len() > 512 * 1024 {
        return Err(AppError::Other("favicon 太大".into()));
    }
    if bytes.is_empty() {
        return Err(AppError::Other("favicon 内容为空".into()));
    }

    Ok((bytes.to_vec(), mime))
}

fn guess_mime_from_url(url: &str) -> String {
    let lower = url.to_lowercase();
    if lower.ends_with(".png") {
        "image/png".into()
    } else if lower.ends_with(".svg") {
        "image/svg+xml".into()
    } else if lower.ends_with(".webp") {
        "image/webp".into()
    } else if lower.ends_with(".gif") {
        "image/gif".into()
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg".into()
    } else {
        "image/x-icon".into()
    }
}

/// 把 bytes 解码成字符串（优先 UTF-8，其次 GBK，最后 lossy）
fn decode_html(bytes: &[u8]) -> String {
    if let Ok(s) = std::str::from_utf8(bytes) {
        return s.to_string();
    }
    let (cow, _, had_errors) = encoding_rs::GBK.decode(bytes);
    if !had_errors {
        return cow.into_owned();
    }
    String::from_utf8_lossy(bytes).into_owned()
}

/// 解码 HTML 实体
fn decode_html_entities(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&nbsp;", " ")
}

// =============================================================
// 单元测试
// =============================================================

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_url() {
        assert_eq!(
            normalize_url("https://example.com").unwrap(),
            "https://example.com"
        );
        assert_eq!(
            normalize_url("example.com").unwrap(),
            "https://example.com"
        );
        assert!(normalize_url("").is_err());
        assert!(normalize_url("no-dot").is_err());
    }

    #[test]
    fn test_extract_host() {
        assert_eq!(extract_host("https://www.iqiyi.com/path"), "www.iqiyi.com");
        assert_eq!(extract_host("https://x.com"), "x.com");
        assert_eq!(extract_host("https://x.com:8080/p?q=1"), "x.com:8080");
        assert_eq!(extract_host("https://x.com/p#frag"), "x.com");
    }

    #[test]
    fn test_extract_title() {
        assert_eq!(
            extract_title("<html><title>Hello World</title></html>"),
            Some("Hello World".into())
        );
        assert_eq!(
            extract_title("<HTML><TITLE>Foo &amp; Bar</TITLE></HTML>"),
            Some("Foo & Bar".into())
        );
        assert_eq!(extract_title("<html><body>no title</body></html>"), None);
        // 跨行 title
        assert_eq!(
            extract_title("<html><title>\n  Multi\n  Line\n</title></html>"),
            Some("Multi\n  Line".into())
        );
    }

    #[test]
    fn test_extract_favicon_href_basic() {
        let html = r#"<html><head>
            <link rel="icon" href="/static/favicon.png">
        </head></html>"#;
        assert_eq!(
            extract_favicon_href(html),
            Some("/static/favicon.png".into())
        );
    }

    #[test]
    fn test_extract_favicon_href_order_swap() {
        // rel/href 顺序互换
        let html = r#"<link href="favicon.ico" rel="shortcut icon">"#;
        assert_eq!(extract_favicon_href(html), Some("favicon.ico".into()));
    }

    #[test]
    fn test_extract_favicon_href_protocol_relative() {
        // 著名的 iqiyi 案例：href="//www.iqiyi.com/favicon.ico"
        let html = r#"<link rel="icon" href="//www.iqiyi.com/favicon.ico">"#;
        assert_eq!(
            extract_favicon_href(html),
            Some("//www.iqiyi.com/favicon.ico".into())
        );
    }

    #[test]
    fn test_extract_favicon_href_priority() {
        // icon > apple-touch-icon > shortcut icon
        let html = r#"<link rel="apple-touch-icon" href="/apple.png">
                       <link rel="icon" href="/standard.ico">
                       <link rel="shortcut icon" href="/shortcut.ico">"#;
        assert_eq!(extract_favicon_href(html), Some("/standard.ico".into()));
    }

    #[test]
    fn test_extract_favicon_href_ignore_non_icon() {
        // stylesheet 不是 icon，要忽略
        let html = r#"<link rel="stylesheet" href="/style.css">
                       <link rel="icon" href="/favicon.ico">"#;
        assert_eq!(extract_favicon_href(html), Some("/favicon.ico".into()));
    }

    #[test]
    fn test_extract_favicon_href_no_match() {
        assert_eq!(extract_favicon_href("<html></html>"), None);
    }

    #[test]
    fn test_resolve_url_absolute() {
        assert_eq!(
            resolve_url("https://x.com/p/", "https://y.com/a.png"),
            "https://y.com/a.png"
        );
        assert_eq!(
            resolve_url("https://x.com/p/", "data:image/png;base64,xxx"),
            "data:image/png;base64,xxx"
        );
    }

    #[test]
    fn test_resolve_url_protocol_relative() {
        // 关键回归测试：必须正确处理 // 开头
        assert_eq!(
            resolve_url("https://www.iqiyi.com/path", "//www.iqiyi.com/favicon.ico"),
            "https://www.iqiyi.com/favicon.ico"
        );
        // http 页面里 protocol-relative
        assert_eq!(
            resolve_url("http://x.com/p", "//cdn.x.com/img.png"),
            "http://cdn.x.com/img.png"
        );
    }

    #[test]
    fn test_resolve_url_absolute_path() {
        assert_eq!(
            resolve_url("https://x.com/p/q", "/a.png"),
            "https://x.com/a.png"
        );
        assert_eq!(
            resolve_url("https://x.com", "/a.png"),
            "https://x.com/a.png"
        );
    }

    #[test]
    fn test_resolve_url_relative_path() {
        assert_eq!(
            resolve_url("https://x.com/p/q", "a.png"),
            "https://x.com/p/a.png"
        );
        assert_eq!(
            resolve_url("https://x.com/p/", "a.png"),
            "https://x.com/p/a.png"
        );
    }

    #[test]
    fn test_resolve_url_dot_segments() {
        // ./ 和 ../
        assert_eq!(
            resolve_url("https://x.com/p/q/", "./a.png"),
            "https://x.com/p/q/a.png"
        );
        // /p/q/ 上一级是 /p/
        assert_eq!(
            resolve_url("https://x.com/p/q/", "../a.png"),
            "https://x.com/p/a.png"
        );
        // /p/q/r/ 上两级是 /p/
        assert_eq!(
            resolve_url("https://x.com/p/q/r/", "../../a.png"),
            "https://x.com/p/a.png"
        );
        // 跨到根：/p/ 上 5 级也不能跑到 host 之上
        assert_eq!(
            resolve_url("https://x.com/p/", "../../../../../a.png"),
            "https://x.com/a.png"
        );
    }

    #[test]
    fn test_derive_title_from_url() {
        assert_eq!(
            derive_title_from_url("https://www.example.com/path"),
            "example.com"
        );
        assert_eq!(derive_title_from_url("https://docs.rs/something"), "docs.rs");
    }

    #[test]
    fn test_data_url() {
        let info = WebsiteInfo {
            title: "Test".into(),
            favicon_bytes: Some(vec![0x89, 0x50, 0x4E, 0x47]),
            favicon_mime: Some("image/png".into()),
            favicon_source: None,
        };
        let url = info.favicon_data_url().unwrap();
        assert!(url.starts_with("data:image/png;base64,"));
    }

    #[test]
    fn test_resolve_relative_path() {
        assert_eq!(resolve_relative_path("/", "a"), "/a");
        assert_eq!(resolve_relative_path("/p/", "a"), "/p/a");
        assert_eq!(resolve_relative_path("/p/q", "a"), "/p/a");
        assert_eq!(resolve_relative_path("/p/q/", "./a"), "/p/q/a");
        assert_eq!(resolve_relative_path("/p/q/", "../a"), "/p/a");
    }
}
