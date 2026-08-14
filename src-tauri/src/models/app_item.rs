//! 项目数据模型
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ItemType {
    Application,
    File,
    Folder,
    Url,
    Uwp,
}

impl ItemType {
    pub fn as_str(self) -> &'static str {
        match self {
            ItemType::Application => "application",
            ItemType::File => "file",
            ItemType::Folder => "folder",
            ItemType::Url => "url",
            ItemType::Uwp => "uwp",
        }
    }
}

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct AppItem {
    pub id: String,
    pub category_id: String,
    pub name: String,
    #[sqlx(rename = "type")]
    #[serde(rename = "type")]
    pub item_type: String,
    pub path: String,
    pub icon_path: String,
    pub icon_data: Option<String>,
    pub arguments: String,
    pub working_dir: String,
    pub sort_order: i32,
    pub is_locked: bool,
    pub is_pinned: bool,
    /// 启动次数（用于搜索排序权重）
    #[serde(default)]
    pub use_count: i64,
    pub hotkey: Option<String>,
    /// JSON 序列化的路径数组
    pub batch_paths: String,
    pub created_at: String,
    pub updated_at: String,
    /// 最近一次启动时间（RFC3339），用于搜索排序
    pub last_used_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateProjectPayload {
    pub category_id: Option<String>,
    pub name: String,
    #[serde(rename = "type")]
    pub item_type: ItemType,
    pub path: String,
    #[serde(default)]
    pub arguments: String,
    #[serde(default)]
    pub working_dir: String,
    #[serde(default)]
    pub batch_paths: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProjectPayload {
    pub name: Option<String>,
    pub category_id: Option<String>,
    pub path: Option<String>,
    pub arguments: Option<String>,
    pub working_dir: Option<String>,
    pub is_locked: Option<bool>,
    pub is_pinned: Option<bool>,
    pub icon_path: Option<String>,
    pub icon_data: Option<Option<String>>,
    pub hotkey: Option<Option<String>>,
    pub batch_paths: Option<Vec<String>>,
}

impl AppItem {
    pub fn now() -> String {
        Utc::now().to_rfc3339()
    }

    #[allow(dead_code)]
    pub fn parsed_batch_paths(&self) -> Vec<String> {
        serde_json::from_str(&self.batch_paths).unwrap_or_default()
    }
}
