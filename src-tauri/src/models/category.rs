//! 分类数据模型
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

/// 内置分类的特殊 ID
pub const CATEGORY_ALL_ID: &str = "__all__";
pub const CATEGORY_UNCATEGORIZED_ID: &str = "__uncategorized__";

#[derive(Debug, Clone, Serialize, FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: String,
    pub name: String,
    pub icon: String,
    pub color: String,
    pub sort_order: i32,
    pub is_built_in: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCategoryPayload {
    pub name: String,
    pub icon: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCategoryPayload {
    pub name: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
}

impl Category {
    pub fn now() -> String {
        Utc::now().to_rfc3339()
    }
}
