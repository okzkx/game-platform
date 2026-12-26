//! 纯 Web（Three.js）小游戏清册、合集、存档、排行榜、截图与探测候选模型。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum GameSourceKind {
    #[default]
    Builtin,
    LocalDir,
    LocalHtml,
    WebUrl,
    /// 纯提示词构想（仅记录游戏设计灵感，尚未关联可运行游戏本体，后续可原位关联）
    DesignOnly,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ControlHint {
    pub key: String,
    pub action: String,
}

/// 纯 Web 游戏目录可选 `game.json` 清单。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameManifest {
    pub id: Option<String>,
    pub name: Option<String>,
    pub subtitle: Option<String>,
    pub description: Option<String>,
    pub category: Option<String>,
    pub tags: Vec<String>,
    pub entry: Option<String>,
    pub cover: Option<String>,
    pub author: Option<String>,
    pub version: Option<String>,
    pub accent_color: Option<String>,
    pub engine: Option<String>,
    /// 可选：声明该游戏本体源自哪条历史纯提示词构想 ID，用于启动时自动无损合体防双卡分裂。
    pub design_origin_id: Option<String>,
    pub controls: Vec<ControlHint>,
}

/// 平台纳管的单款纯 Web 小游戏档案。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GameEntry {
    pub id: String,
    pub name: String,
    pub subtitle: String,
    pub description: String,
    pub source_kind: GameSourceKind,
    pub category: String,
    pub tags: Vec<String>,
    pub engine_tags: Vec<String>,
    /// 内置游戏为 slug（如 `neon-orbit-runner`）；本地目录/单文件为规范化路径；在线/开发服为 URL。
    pub root_path: String,
    /// 相对入口文件（如 `index.html`、`dist/index.html`）；URL 来源时为完整 URL。
    pub entry_file: String,
    /// 可选封面相对路径（相对 `root_path`）。
    pub cover_path: Option<String>,
    /// 可选封面内联 data URL（SVG/PNG 轻量封面展示）。
    pub cover_data_url: Option<String>,
    pub author: String,
    pub version: String,
    pub accent_color: String,
    pub controls: Vec<ControlHint>,
    pub pinned: bool,
    pub favorite: bool,
    pub added_at: i64,
    pub last_played_at: Option<i64>,
    pub play_count: u64,
    pub total_play_seconds: u64,
    pub best_score: Option<i64>,
    /// 可选：记录合并/承接的原设计构想 ID，便于追溯与幂等去重。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub design_origin_id: Option<String>,
}

impl Default for GameEntry {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            subtitle: String::new(),
            description: String::new(),
            source_kind: GameSourceKind::LocalDir,
            category: "3D 创意".to_string(),
            tags: Vec::new(),
            engine_tags: Vec::new(),
            root_path: String::new(),
            entry_file: "index.html".to_string(),
            cover_path: None,
            cover_data_url: None,
            author: String::new(),
            version: "1.0.0".to_string(),
            accent_color: "#1b568e".to_string(),
            controls: Vec::new(),
            pinned: false,
            favorite: false,
            added_at: 0,
            last_played_at: None,
            play_count: 0,
            total_play_seconds: 0,
            best_score: None,
            design_origin_id: None,
        }
    }
}

/// 自定义游戏合集 / 游单。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameCollection {
    pub id: String,
    pub name: String,
    pub description: String,
    pub game_ids: Vec<String>,
    pub created_at: i64,
}

/// 平台持久化清册总文件（`registry.json`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GameRegistryData {
    pub version: u32,
    pub categories: Vec<String>,
    pub games: Vec<GameEntry>,
    pub collections: Vec<GameCollection>,
}

impl Default for GameRegistryData {
    fn default() -> Self {
        Self {
            version: 1,
            categories: default_categories(),
            games: Vec::new(),
            collections: Vec::new(),
        }
    }
}

pub fn default_categories() -> Vec<String> {
    vec![
        "动作跑酷".to_string(),
        "节奏堆叠".to_string(),
        "弹球街机".to_string(),
        "物理益智".to_string(),
        "3D 创意".to_string(),
        "自研本地".to_string(),
    ]
}

/// 单条高分排行榜记录。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ScoreRecord {
    pub id: String,
    pub score: i64,
    pub label: String,
    pub meta: serde_json::Value,
    pub achieved_at: i64,
}

/// 单款游戏的独立存档与高分榜封套（`saves/<game_id>.json`）。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameSaveEnvelope {
    pub game_id: String,
    pub updated_at: i64,
    pub state: serde_json::Value,
    pub high_scores: Vec<ScoreRecord>,
}

/// 游戏设计档案数据来源。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum GameDesignSource {
    #[default]
    Empty,
    Saved,
    BuiltinSeed,
    LocalSeed,
}

/// 五块核心游戏设计提示词 + 创意先行简报与反推技巧备注（全部字段带 `default`，平滑兼容历史 JSON）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameDesignPrompts {
    /// 00 创意先行简报（一句话灵感、参考标杆、风格定位与待验证点）
    pub idea_brief: String,
    /// 可选：提示词反推与编排技巧备注
    pub prompt_technique_notes: String,
    pub gameplay_prompt: String,
    pub art_asset_prompt: String,
    pub ui_hud_prompt: String,
    pub audio_soundscape_prompt: String,
    pub tech_platform_prompt: String,
}

impl GameDesignPrompts {
    pub fn is_all_prompts_empty(&self) -> bool {
        self.gameplay_prompt.trim().is_empty()
            && self.art_asset_prompt.trim().is_empty()
            && self.ui_hud_prompt.trim().is_empty()
            && self.audio_soundscape_prompt.trim().is_empty()
            && self.tech_platform_prompt.trim().is_empty()
    }

    pub fn is_all_empty(&self) -> bool {
        self.idea_brief.trim().is_empty()
            && self.prompt_technique_notes.trim().is_empty()
            && self.is_all_prompts_empty()
    }
}

/// 单款游戏的设计提示词档案（`designs/<game_id>.json`）。
/// 包含创意先行简报（`ideaBrief`）、提示词编排备注（`promptTechniqueNotes`）与 5 块核心提示词；
/// 所有正文段均带 `default`，100% 向后兼容旧版持久化 JSON 与 `design.json` 种子。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameDesignDoc {
    pub game_id: String,
    pub idea_brief: String,
    pub prompt_technique_notes: String,
    pub gameplay_prompt: String,
    pub art_asset_prompt: String,
    pub ui_hud_prompt: String,
    pub audio_soundscape_prompt: String,
    pub tech_platform_prompt: String,
    pub updated_at: i64,
    pub source: GameDesignSource,
}

impl GameDesignDoc {
    pub fn is_all_prompts_empty(&self) -> bool {
        self.gameplay_prompt.trim().is_empty()
            && self.art_asset_prompt.trim().is_empty()
            && self.ui_hud_prompt.trim().is_empty()
            && self.audio_soundscape_prompt.trim().is_empty()
            && self.tech_platform_prompt.trim().is_empty()
    }

    pub fn is_all_empty(&self) -> bool {
        self.idea_brief.trim().is_empty()
            && self.prompt_technique_notes.trim().is_empty()
            && self.is_all_prompts_empty()
    }
}

/// 单项目「03 AI 开发」文件分类（严格只读清点，绝不写入用户游戏目录）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum GameFileCategory {
    #[default]
    Code,
    Art,
    Doc,
    Other,
}

/// 单款游戏目录内的只读文件条目。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameFileEntry {
    /// 相对游戏根目录的 POSIX 路径（如 `src/water.js`、`cover.svg`、`README.md`）
    pub rel_path: String,
    pub name: String,
    pub category: GameFileCategory,
    pub size_bytes: u64,
    pub is_entry: bool,
    pub is_image: bool,
}

/// 单款游戏只读文件清单 DTO（供「03 AI 开发」代码/美术/文档三栏一体展示）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameFilesListing {
    pub game_id: String,
    pub source_kind: GameSourceKind,
    pub root_path: String,
    pub entry_file: String,
    pub readable: bool,
    pub total_files: usize,
    pub total_bytes: u64,
    pub truncated: bool,
    pub files: Vec<GameFileEntry>,
}

/// 游戏截图画廊条目。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ScreenshotEntry {
    pub id: String,
    pub game_id: String,
    pub game_name: String,
    pub file_name: String,
    pub file_path: String,
    pub created_at: i64,
    pub size_bytes: u64,
}

/// 游戏 README 介绍文档 DTO。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameReadmeDto {
    pub found: bool,
    pub file_name: Option<String>,
    pub file_path: Option<String>,
    pub content: String,
    pub truncated: bool,
    pub modified_at: Option<i64>,
    pub is_plain_text: bool,
}

/// README 相对图片安全加载 DTO。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct GameReadmeAssetDto {
    pub found: bool,
    pub mime: String,
    pub data_url: String,
}

/// 本地目录 / 单文件 / URL 探测候选结果。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DetectedGameCandidate {
    pub name: String,
    pub subtitle: String,
    pub description: String,
    pub source_kind: GameSourceKind,
    pub category: String,
    pub tags: Vec<String>,
    pub engine_tags: Vec<String>,
    pub root_path: String,
    pub entry_file: String,
    pub cover_path: Option<String>,
    pub has_manifest: bool,
    pub has_readme: bool,
    pub author: String,
    pub version: String,
    pub accent_color: String,
    pub controls: Vec<ControlHint>,
    pub warnings: Vec<String>,
}

/// 添加游戏返回结构。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AddGameResult {
    pub game: GameEntry,
    pub registry: GameRegistryData,
    pub deduplicated: bool,
}

/// 批量导入返回结构。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchAddGamesResult {
    pub added_count: usize,
    pub skipped_count: usize,
    pub failed: Vec<String>,
    pub registry: GameRegistryData,
}

/// 前端启动一次性初始化载荷。
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapPayload {
    pub version: String,
    pub data_dir: String,
    pub registry: GameRegistryData,
    pub preferences: crate::model::GamePreferences,
    pub recovered_from_backup: bool,
    pub open_settings_on_boot: bool,
    pub auto_play_game_id: Option<String>,
    pub initial_view: Option<String>,
    /// MCP 内嵌模式伴生的本机回环资源服地址（如 `http://127.0.0.1:51234`），独立 Tauri 桌面版为 `None`。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub asset_base_url: Option<String>,
}
