//! AI 游戏提示词开发规范领域模型（内置 8 章 32 条实战规律 + 模板 + 发稿自检清单 + 私有目录自定义补充规则）。

use serde::{Deserialize, Serialize};

/// 合法规范章节 ID 常量列表（作为存储层与内置正本的唯一单一真源，避免跨层反向依赖）。
pub const DEFAULT_PROMPT_CHAPTER_ID: &str = "ch8-verification";
pub const PROMPT_CHAPTER_IDS: [&str; 8] = [
    "ch1-structure",
    "ch2-composition",
    "ch3-antipatterns",
    "ch4-color-light",
    "ch5-physics-pacing",
    "ch6-ux-assets",
    "ch7-engineering",
    "ch8-verification",
];

/// 将任意章节 ID 归一化到 8 个合法内置章节之一，无效值安全回退默认第 8 章。
pub fn normalize_prompt_chapter_id(raw: &str) -> &str {
    let trimmed = raw.trim();
    if PROMPT_CHAPTER_IDS.contains(&trimmed) {
        trimmed
    } else {
        DEFAULT_PROMPT_CHAPTER_ID
    }
}

/// 判断给定规则 ID 是否命中内置保留编号格式（`r<章>-<条>`），防止自定义规则与内置规则 ID 碰撞。
pub fn is_reserved_builtin_rule_id(id: &str) -> bool {
    let trimmed = id.trim();
    let Some(rest) = trimmed.strip_prefix('r') else {
        return false;
    };
    let Some((ch, idx)) = rest.split_once('-') else {
        return false;
    };
    !ch.is_empty()
        && !idx.is_empty()
        && ch.bytes().all(|b| b.is_ascii_digit())
        && idx.bytes().all(|b| b.is_ascii_digit())
}

/// 单条提示词规律的约束级别。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PromptRulePriority {
    /// 必须写入提示词的硬性底线（漏写必然翻车或返工）
    #[default]
    Must,
    /// 专门堵死 AI 偷懒与塑料感的视觉/物理反模式避坑规则
    Pitfall,
    /// 让作品从“能玩”跃升到“惊艳耐看”的高阶提质规律
    Quality,
}

impl PromptRulePriority {
    pub fn label(self) -> &'static str {
        match self {
            Self::Must => "硬红线",
            Self::Pitfall => "反模式避坑",
            Self::Quality => "核心提质",
        }
    }
}

/// 规则适用的 5 块提示词落点。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PromptTargetSection {
    #[default]
    All,
    Idea,
    Gameplay,
    Art,
    UiHud,
    Audio,
    Tech,
}

impl PromptTargetSection {
    pub fn label(self) -> &'static str {
        match self {
            Self::All => "全局通用",
            Self::Idea => "00 创意先行",
            Self::Gameplay => "01 玩法提示词",
            Self::Art => "02 美术资产",
            Self::UiHud => "03 UI / HUD",
            Self::Audio => "04 音频声景",
            Self::Tech => "05 技术工程",
        }
    }
}

/// 规范大章节元信息。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PromptGuideChapter {
    pub id: String,
    pub index_label: String,
    pub title: String,
    pub subtitle: String,
    pub principle: String,
}

/// 单条可检索、可对照、可一键复制的提示词编写规律（同时承载内置正本与用户自沉淀补充规则）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PromptGuideRule {
    pub id: String,
    pub chapter_id: String,
    pub code: String,
    pub title: String,
    pub priority: PromptRulePriority,
    pub target_section: PromptTargetSection,
    pub summary: String,
    pub bad_prompt: String,
    pub good_prompt: String,
    pub why_it_works: String,
    pub case_evidence: String,
    pub copy_snippet: String,
    pub tags: Vec<String>,
    pub builtin: bool,
    pub updated_at: i64,
}

/// 一键复制到提示词工坊的高价值标准模板块。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PromptGuideTemplate {
    pub id: String,
    pub title: String,
    pub badge: String,
    pub target_section: PromptTargetSection,
    pub description: String,
    pub content: String,
}

/// 提示词发稿前自检清单项。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PromptChecklistItem {
    pub id: String,
    pub index_label: String,
    pub title: String,
    pub detail: String,
    pub target_section: PromptTargetSection,
}

/// 新增或更新自定义经验规则的输入载荷（同时兼容 camelCase 与 snake_case 键名）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct CustomPromptRuleInput {
    pub id: Option<String>,
    #[serde(alias = "chapter_id")]
    pub chapter_id: String,
    pub title: String,
    pub priority: PromptRulePriority,
    #[serde(alias = "target_section")]
    pub target_section: PromptTargetSection,
    pub summary: String,
    #[serde(alias = "bad_prompt")]
    pub bad_prompt: String,
    #[serde(alias = "good_prompt")]
    pub good_prompt: String,
    #[serde(alias = "why_it_works")]
    pub why_it_works: String,
    #[serde(alias = "case_evidence")]
    pub case_evidence: String,
    #[serde(alias = "copy_snippet")]
    pub copy_snippet: String,
    pub tags: Vec<String>,
}

/// 平台私有目录 `prompt-guide-custom.json` 持久化封套。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CustomPromptRulesEnvelope {
    pub version: u32,
    pub updated_at: i64,
    pub rules: Vec<PromptGuideRule>,
}

impl Default for CustomPromptRulesEnvelope {
    fn default() -> Self {
        Self {
            version: 1,
            updated_at: 0,
            rules: Vec::new(),
        }
    }
}

/// 完整「提示词规范」前端与 MCP 响应文档。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct PromptGuideDoc {
    pub version: String,
    pub updated_at: String,
    pub source_summary: String,
    pub chapters: Vec<PromptGuideChapter>,
    pub builtin_rules: Vec<PromptGuideRule>,
    pub custom_rules: Vec<PromptGuideRule>,
    pub templates: Vec<PromptGuideTemplate>,
    pub checklist: Vec<PromptChecklistItem>,
}
