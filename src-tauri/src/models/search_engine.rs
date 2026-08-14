//! 搜索引擎模型
//!
//! ## URL 模板
//! - 用 `{q}` 作为搜索词的占位符
//! - 例如：`https://www.google.com/search?q={q}`
//! - 支持任何带占位符的 URL

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchEngine {
    /// 触发关键字（用户输入 `<key> ` 触发）
    /// 例: "g" / "b" / "bing"
    pub key: String,
    /// 显示名
    pub name: String,
    /// 描述（可选）
    #[serde(default)]
    pub description: String,
    /// URL 模板，{q} 会被替换为搜索词（已 URL 编码）
    pub url_template: String,
    /// 是否内置（内置不能删除，但可修改）
    #[serde(default)]
    pub is_built_in: bool,
}

/// 内置搜索引擎（用户首次启动时初始化）
pub fn builtin_engines() -> Vec<SearchEngine> {
    vec![
        SearchEngine {
            key: "g".into(),
            name: "Google".into(),
            description: "Google 搜索".into(),
            url_template: "https://www.google.com/search?q={q}".into(),
            is_built_in: true,
        },
        SearchEngine {
            key: "b".into(),
            name: "Baidu".into(),
            description: "百度搜索".into(),
            url_template: "https://www.baidu.com/s?wd={q}".into(),
            is_built_in: true,
        },
        SearchEngine {
            key: "bing".into(),
            name: "Bing".into(),
            description: "微软 Bing 搜索".into(),
            url_template: "https://www.bing.com/search?q={q}".into(),
            is_built_in: true,
        },
        SearchEngine {
            key: "so".into(),
            name: "360".into(),
            description: "360 搜索".into(),
            url_template: "https://www.so.com/s?q={q}".into(),
            is_built_in: true,
        },
        SearchEngine {
            key: "sogou".into(),
            name: "Sogou".into(),
            description: "搜狗搜索".into(),
            url_template: "https://www.sogou.com/web?query={q}".into(),
            is_built_in: true,
        },
    ]
}
