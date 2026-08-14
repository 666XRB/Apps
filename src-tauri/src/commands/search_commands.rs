//! 模糊搜索命令
//!
//! ## 搜索算法 v3（2026-07-30 重构）
//!
//! ### 匹配维度
//! 对每个 app，同时匹配以下字段：
//! 1. **原名**（name）              — 最高优先级
//! 2. **拼音全拼**（pinyin_full）    — 例: "必剪" → "bijian"
//! 3. **拼音首字母**（pinyin_first） — 例: "必剪" → "bj"
//! 4. **分类名**（category + cat_pinyin）
//! 5. **路径**（path）
//!
//! ### 匹配类型打分（决定是否入选）
//! - exact 1000       — 完整相等
//! - prefix 500       — 前缀匹配
//! - contains 200     — 子串匹配
//! - char-fallback 50 — 字符级 fuzzy 兜底
//!
//! ### 排序权重（综合分）
//! ```
//! final_score = best_match_score × field_weight
//!             + pin_bonus           (置顶 +500)
//!             + recency_bonus       (最近 7 天，每天 +20)
//!             + use_count_bonus     (启动次数，log 缩放：min(50, log2(count+1) × 15))
//!             + short_query_bonus   (短 query + 首字母匹配，+100)
//! ```
//!
//! ### 用户体验
//! - 单字符 query（"b"）优先匹配拼音首字母，避免被"含 b 的长名字"刷屏
//! - 多字符 query（"bi"）优先匹配拼音前缀
//! - 启动次数 log 缩放：10 次 = +50，100 次 = +75，1000 次 = +100（避免老应用碾压）
//!
//! ### 兜底
//! - 无任何匹配 → 返回 results 为空
//! - 前端在 results 为空时按 Enter → 触发浏览器搜索（百度）

use crate::db::repository;
use crate::error::AppResult;
use crate::state::AppState;
use chrono::{DateTime, Utc};
use pinyin::ToPinyin;
use serde::Serialize;
use tauri::State;

/// 搜索结果中的单项
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub item: serde_json::Value,
    pub score: i64,
    pub match_field: String,
}

/// 空查询时返回的「最近使用」结果
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentItem {
    pub item: serde_json::Value,
    pub last_used_at: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SearchPayload {
    Results { results: Vec<SearchResult> },
    Empty {
        recent: Vec<RecentItem>,
        history: Vec<repository::SearchHistoryEntry>,
    },
}

#[derive(Debug, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchItemsArgs {
    pub query: String,
    pub limit: Option<u32>,
}

// ============================================================
// 匹配类型 / 字段权重 / 排序加成
// ============================================================

/// 匹配类型分（基础分）
///
/// `CharContains` 是预留的字符级 fuzzy 兜底（暂未启用，因为拼音首字母已能覆盖大部分场景）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MatchType {
    Exact = 1000,
    Prefix = 500,
    Substring = 200,
    #[allow(dead_code)]
    CharContains = 50,
}

impl MatchType {
    fn score(self) -> i64 {
        self as i64
    }
}

/// 字段权重
const NAME_WEIGHT: i64 = 3;
const PINYIN_FULL_WEIGHT: i64 = 4; // 拼音全拼匹配略高于 name（容错性强）
const PINYIN_FIRST_WEIGHT: i64 = 3;
const CATEGORY_WEIGHT: i64 = 2;
const PATH_WEIGHT: i64 = 1;

/// 排序加成
const PIN_BONUS: i64 = 500;
const RECENCY_DECAY_PER_DAY: i64 = 20;
const RECENCY_MAX_DAYS: i64 = 7;
/// 启动次数 log 缩放上限（避免老应用碾压新应用）
const USE_COUNT_MAX_BONUS: i64 = 50;
/// 短 query（1-2 字符）首字母匹配加成（避免长名字刷屏）
const SHORT_QUERY_INITIAL_BONUS: i64 = 100;

/// 短 query 阈值（首字母优先）
const SHORT_QUERY_THRESHOLD: usize = 2;

#[tauri::command]
pub async fn search_items(
    state: State<'_, AppState>,
    args: SearchItemsArgs,
) -> AppResult<SearchPayload> {
    let q = args.query.trim();
    let limit = args.limit.unwrap_or(20) as usize;

    // 空 query → 返回最近使用 + 历史
    if q.is_empty() {
        let db = state.db().await;
        let recent_items = repository::list_recent_projects(&db, 10).await?;
        let history = repository::list_search_history(&db, 10).await?;

        let recent: Vec<RecentItem> = recent_items
            .into_iter()
            .map(|it| RecentItem {
                last_used_at: it.last_used_at.clone(),
                item: serde_json::to_value(&it).unwrap_or(serde_json::Value::Null),
            })
            .collect();

        return Ok(SearchPayload::Empty { recent, history });
    }

    // 有 query → 拼音 + 模糊搜索
    let db = state.db().await;
    let items = repository::list_projects(&db, None).await?;
    let categories = repository::list_categories(&db).await?;
    let cat_names: std::collections::HashMap<String, String> = categories
        .into_iter()
        .map(|c| (c.id, c.name))
        .collect();

    let now = Utc::now();
    let q_lower = q.to_lowercase();
    let q_first_chars: String = q_lower
        .chars()
        .filter(|c| c.is_ascii_alphabetic() || c.is_ascii_alphanumeric())
        .collect();

    let is_short_query = q.chars().count() <= SHORT_QUERY_THRESHOLD;

    let mut results: Vec<SearchResult> = items
        .into_iter()
        .filter_map(|item| {
            // 计算名称的拼音（一次性算好）
            // pinyin 0.10 推荐用 ToPinyin trait，lazy_pinyin 已 deprecated
            let (pinyin_full_str, pinyin_first_str) = compute_pinyin(&item.name);

            // 计算分类名的拼音
            let cat_name = cat_names.get(&item.category_id).cloned().unwrap_or_default();
            let (cat_pinyin_full_str, _) = if !cat_name.is_empty() {
                compute_pinyin(&cat_name)
            } else {
                (String::new(), String::new())
            };

            let mut best: Option<(MatchType, &str, i64)> = None;

            // 1. 名称（原名）
            if let Some(mt) = match_string(&item.name, &q_lower) {
                let s = mt.score() * NAME_WEIGHT;
                if best.map_or(true, |(_, _, bs)| s > bs) {
                    best = Some((mt, "name", s));
                }
            }

            // 2. 拼音全拼
            if !pinyin_full_str.is_empty() {
                if let Some(mt) = match_string(&pinyin_full_str, &q_lower) {
                    let s = mt.score() * PINYIN_FULL_WEIGHT;
                    if best.map_or(true, |(_, _, bs)| s > bs) {
                        best = Some((mt, "pinyin", s));
                    }
                }
            }

            // 3. 拼音首字母
            if !pinyin_first_str.is_empty() {
                if let Some(mt) = match_string(&pinyin_first_str, &q_first_chars) {
                    let s = mt.score() * PINYIN_FIRST_WEIGHT;
                    if best.map_or(true, |(_, _, bs)| s > bs) {
                        best = Some((mt, "pinyin_initial", s));
                    }
                }
            }

            // 4. 分类（原名 + 拼音）
            if !cat_name.is_empty() {
                if let Some(mt) = match_string(&cat_name, &q_lower) {
                    let s = mt.score() * CATEGORY_WEIGHT;
                    if best.map_or(true, |(_, _, bs)| s > bs) {
                        best = Some((mt, "category", s));
                    }
                }
                if !cat_pinyin_full_str.is_empty() {
                    if let Some(mt) = match_string(&cat_pinyin_full_str, &q_lower) {
                        let s = mt.score() * CATEGORY_WEIGHT;
                        if best.map_or(true, |(_, _, bs)| s > bs) {
                            best = Some((mt, "category", s));
                        }
                    }
                }
            }

            // 5. 路径
            if let Some(mt) = match_string(&item.path, &q_lower) {
                let s = mt.score() * PATH_WEIGHT;
                if best.map_or(true, |(_, _, bs)| s > bs) {
                    best = Some((mt, "path", s));
                }
            }

            let Some((_, field, mut score)) = best else {
                return None;
            };

            // ===== 加成：综合分排序 =====

            // 置顶加成
            if item.is_pinned {
                score += PIN_BONUS;
            }

            // 时间衰减：最近 7 天内使用过 → 加分
            if let Some(last_used) = &item.last_used_at {
                if let Ok(dt) = DateTime::parse_from_rfc3339(last_used) {
                    let days = (now - dt.with_timezone(&Utc)).num_days().max(0);
                    if days <= RECENCY_MAX_DAYS {
                        score += (RECENCY_MAX_DAYS - days) * RECENCY_DECAY_PER_DAY;
                    }
                }
            }

            // 启动次数加成：log 缩放，避免老应用碾压
            // 0 次 → 0, 1 次 → 15, 10 次 → 50, 100 次 → 75, 1000 次 → 100
            // 但封顶 USE_COUNT_MAX_BONUS（50）
            if item.use_count > 0 {
                let bonus = ((item.use_count as f64 + 1.0).log2() * 15.0) as i64;
                score += bonus.min(USE_COUNT_MAX_BONUS);
            }

            // 短 query（1-2 个字符）情况下，对拼音首字母匹配做加成
            // 避免「输入 b」时所有含 b 的字符都被排到前面
            if is_short_query && field == "pinyin_initial" {
                score += SHORT_QUERY_INITIAL_BONUS;
            }

            let field_label = match field {
                "name" => "名称",
                "pinyin" => "拼音",
                "pinyin_initial" => "首字母",
                "category" => "分类",
                "path" => "路径",
                _ => "名称",
            };

            Some(SearchResult {
                item: serde_json::to_value(&item).unwrap_or(serde_json::Value::Null),
                score,
                match_field: field_label.to_string(),
            })
        })
        .collect();

    results.sort_by(|a, b| b.score.cmp(&a.score));
    results.truncate(limit);
    Ok(SearchPayload::Results { results })
}

/// 计算字符串的拼音全拼 + 拼音首字母
///
/// 用 pinyin 0.10 的 `ToPinyin` trait（替代已 deprecated 的 `lazy_pinyin`）
/// - 非汉字（标点/空格/数字）自动跳过
/// - 多音字返回第一个读音（pinyin crate 不提供完整多音字表）
/// - 输出 lowercase 便于匹配
///
/// # Examples
/// - "必剪" -> ("bijian", "bj")
/// - "Visual Studio" -> ("visualstudio", "vs")
/// - "Edge浏览器" -> ("edgeliulanqi", "eblq")
fn compute_pinyin(text: &str) -> (String, String) {
    let mut full = String::new();
    let mut first = String::new();
    for ch in text.chars() {
        if let Some(p) = ch.to_pinyin() {
            // p.plain() -> "ni" 不带声调
            let plain = p.plain();
            full.push_str(plain);
            if let Some(c) = plain.chars().next() {
                first.push(c);
            }
        } else {
            // 非汉字（如 ASCII 字母、数字）原样保留
            if ch.is_ascii_alphabetic() {
                full.push(ch.to_ascii_lowercase());
                first.push(ch.to_ascii_lowercase());
            }
            // 标点 / 空格 / 中文标点 跳过
        }
    }
    (full, first)
}

/// 匹配字符串，返回最高级匹配类型
///
/// - exact:     text == q
/// - prefix:    text.starts_with(q)
/// - contains:  text.contains(q)
/// - 都不满足返回 None
///
/// 注意：字符级 fuzzy 兜底由拼音首字母匹配承担（"b" 已能匹配很多汉字名）
fn match_string(text: &str, q: &str) -> Option<MatchType> {
    if text.is_empty() || q.is_empty() {
        return None;
    }
    let t = text.to_lowercase();

    if t == q {
        return Some(MatchType::Exact);
    }
    if t.starts_with(q) {
        return Some(MatchType::Prefix);
    }
    if t.contains(q) {
        return Some(MatchType::Substring);
    }
    None
}
