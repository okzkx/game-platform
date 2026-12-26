//! 纯 Rust 核心业务门面 `GamePlatformService`（零 `tauri::*` 耦合，线程安全可跨端复用）。

mod reconcile;

use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use anyhow::{Context, Result, bail};
use chrono::Utc;

use crate::cli::CliOptions;
use crate::detector::{detect_web_game_path, detect_web_game_url, scan_parent_dir_for_games};
use crate::logging;
use crate::model::{
    AddGameResult, BatchAddGamesResult, BootstrapPayload, CustomPromptRuleInput,
    DetectedGameCandidate, GameCollection, GameDesignDoc, GameDesignPrompts, GameDesignSource,
    GameEntry, GameFilesListing, GamePreferences, GameReadmeAssetDto, GameReadmeDto,
    GameRegistryData, GameSaveEnvelope, GameSourceKind, PromptGuideDoc, ScreenshotEntry,
};
use crate::runtime::{
    build_prompt_guide_doc, load_builtin_game_file_in, read_builtin_design_seed_from,
    read_builtin_readme_asset_from, read_builtin_readme_from, render_prompt_guide_markdown,
    resolve_builtin_games_dir, scaffold_threejs_game_template,
    sync_builtin_games_into_registry_from,
};
use crate::storage::atomic::{
    make_stable_id, normalize_path_str, path_compare_key, resolve_app_data_dir,
};
use crate::storage::design::read_local_game_design_seed;
use crate::storage::files::list_game_project_files_with_games_dir;
use crate::storage::prompt_guide::{
    delete_custom_prompt_rule, load_custom_prompt_rules, upsert_custom_prompt_rule,
};
use crate::storage::readme::{read_game_image_asset, read_game_readme};
use crate::storage::registry::RegistryStore;
use crate::storage::screenshots::{
    delete_screenshot_to_trash, list_screenshots, read_screenshot_data_url, save_screenshot_png,
};

struct ServiceInner {
    store: RegistryStore,
    games_dir: Option<PathBuf>,
    registry: Mutex<GameRegistryData>,
    preferences: Mutex<GamePreferences>,
    design_lock: Mutex<()>,
    prompt_guide_lock: Mutex<()>,
    pending_launch: Mutex<Option<(Option<String>, Option<String>)>>,
    opts: CliOptions,
    recovered_from_backup: bool,
}

#[derive(Clone)]
pub struct GamePlatformService {
    inner: Arc<ServiceInner>,
}

impl GamePlatformService {
    pub fn new(opts: &CliOptions) -> Result<Self> {
        let data_dir = resolve_app_data_dir(opts.state_dir.as_deref())?;
        let games_dir =
            resolve_builtin_games_dir(opts.games_dir.as_deref(), opts.plugin_root.as_deref());
        let store = RegistryStore::new(data_dir);
        let mut reg_outcome = store.load_registry()?;
        let mut prefs = store.load_preferences()?;
        if reg_outcome.recovered_from_backup {
            logging::warn("service", "检测到 registry.json 损坏，已从 .bak 自动自愈恢复");
        }
        let mut reg_dirty =
            sync_builtin_games_into_registry_from(&mut reg_outcome.data, games_dir.as_deref());
        let (reconciled, prefs_dirty) = reconcile::reconcile_design_ideas_with_builtins(
            &mut reg_outcome.data,
            &mut prefs,
            &store,
            games_dir.as_deref(),
        )?;
        reg_dirty |= reconciled;
        if reg_dirty {
            let _ = store.save_registry(&reg_outcome.data);
        }
        if prefs_dirty {
            let _ = store.save_preferences(&prefs);
        }
        Ok(Self {
            inner: Arc::new(ServiceInner {
                store,
                games_dir,
                registry: Mutex::new(reg_outcome.data),
                preferences: Mutex::new(prefs),
                design_lock: Mutex::new(()),
                prompt_guide_lock: Mutex::new(()),
                pending_launch: Mutex::new(None),
                opts: opts.clone(),
                recovered_from_backup: reg_outcome.recovered_from_backup,
            }),
        })
    }

    pub fn store(&self) -> &RegistryStore {
        &self.inner.store
    }

    pub fn data_dir(&self) -> &Path {
        self.inner.store.data_dir()
    }

    /// 返回当前解析到的平台 `games/` 创意试玩资产根目录（若未显式覆写且首次未命中会按需重试探测）。
    pub fn games_dir(&self) -> Option<PathBuf> {
        if let Some(ref explicit) = self.inner.opts.games_dir {
            return Some(explicit.clone());
        }
        if let Some(ref cached) = self.inner.games_dir
            && cached.is_dir()
        {
            return Some(cached.clone());
        }
        resolve_builtin_games_dir(None, self.inner.opts.plugin_root.as_deref())
    }

    /// 直接从平台 `games/` 资产目录安全读取单款创意试玩的相对文件（全模式热读盘）。
    pub fn load_builtin_asset(&self, slug: &str, rel_path: &str) -> Option<Vec<u8>> {
        let dir = self.games_dir();
        load_builtin_game_file_in(dir.as_deref(), slug, rel_path)
    }

    /// 动态重扫平台 `games/` 资产目录，同步新增游戏、更新元数据/封面并自动合体对应构想（免重启保活进程）。
    pub fn sync_builtin_assets(&self) -> Result<bool> {
        let games_dir = self.games_dir();
        let mut reg_guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        let mut prefs_guard = self
            .inner
            .preferences
            .lock()
            .map_err(|_| anyhow::anyhow!("偏好状态锁异常"))?;
        let _design_guard = self
            .inner
            .design_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("设计档案状态锁异常"))?;

        let mut reg_dirty =
            sync_builtin_games_into_registry_from(&mut reg_guard, games_dir.as_deref());
        let (reconciled, prefs_dirty) = reconcile::reconcile_design_ideas_with_builtins(
            &mut reg_guard,
            &mut prefs_guard,
            &self.inner.store,
            games_dir.as_deref(),
        )?;
        reg_dirty |= reconciled;
        if reg_dirty {
            let _ = self.inner.store.save_registry(&reg_guard);
        }
        if prefs_dirty {
            let _ = self.inner.store.save_preferences(&prefs_guard);
        }
        Ok(reg_dirty || prefs_dirty)
    }

    /// 暂存一次性的 MCP 入口视图/直达游戏目标，供紧随其后的 `bootstrap()` 消费。
    pub fn set_pending_launch(&self, initial_view: Option<String>, game_id: Option<String>) {
        if let Ok(mut slot) = self.inner.pending_launch.lock() {
            *slot = Some((initial_view, game_id));
        }
    }

    pub fn bootstrap(&self) -> Result<BootstrapPayload> {
        let _ = self.sync_builtin_assets();
        let registry = self.list_registry()?;
        let preferences = self.get_preferences()?;
        let pending = self
            .inner
            .pending_launch
            .lock()
            .ok()
            .and_then(|mut slot| slot.take());
        let (pending_view, pending_game) = pending.unwrap_or((None, None));
        Ok(BootstrapPayload {
            version: env!("CARGO_PKG_VERSION").to_string(),
            data_dir: normalize_path_str(self.data_dir()),
            registry,
            preferences,
            recovered_from_backup: self.inner.recovered_from_backup,
            open_settings_on_boot: self.inner.opts.open_settings,
            auto_play_game_id: pending_game.or_else(|| self.inner.opts.auto_play_game_id.clone()),
            initial_view: pending_view.or_else(|| self.inner.opts.initial_view.clone()),
            asset_base_url: None,
        })
    }

    pub fn list_registry(&self) -> Result<GameRegistryData> {
        let guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        Ok(guard.clone())
    }

    pub fn get_game(&self, game_id: &str) -> Result<GameEntry> {
        let guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        guard
            .games
            .iter()
            .find(|g| g.id == game_id)
            .cloned()
            .with_context(|| format!("未找到游戏：{game_id}"))
    }

    pub fn detect_single_path(&self, raw_path: &str) -> Result<DetectedGameCandidate> {
        detect_web_game_path(Path::new(raw_path.trim()))
    }

    pub fn detect_url(
        &self,
        raw_url: &str,
        custom_name: Option<&str>,
    ) -> Result<DetectedGameCandidate> {
        detect_web_game_url(raw_url, custom_name)
    }

    pub fn scan_parent_dir(&self, parent_dir: &str) -> Result<Vec<DetectedGameCandidate>> {
        scan_parent_dir_for_games(Path::new(parent_dir.trim()))
    }

    pub fn add_game_from_path(
        &self,
        raw_path: &str,
        custom_name: Option<String>,
        category: Option<String>,
    ) -> Result<AddGameResult> {
        let cand = detect_web_game_path(Path::new(raw_path.trim()))?;
        self.add_candidate(cand, custom_name, category)
    }

    pub fn add_game_from_url(
        &self,
        raw_url: &str,
        custom_name: Option<String>,
        category: Option<String>,
    ) -> Result<AddGameResult> {
        let cand = detect_web_game_url(raw_url, custom_name.as_deref())?;
        self.add_candidate(cand, custom_name, category)
    }

    pub fn add_games_batch(
        &self,
        paths: Vec<String>,
        category: Option<String>,
    ) -> Result<BatchAddGamesResult> {
        let mut added_count = 0usize;
        let mut skipped_count = 0usize;
        let mut failed = Vec::new();

        for raw in paths {
            match self.add_game_from_path(&raw, None, category.clone()) {
                Ok(res) => {
                    if res.deduplicated {
                        skipped_count += 1;
                    } else {
                        added_count += 1;
                    }
                }
                Err(e) => failed.push(format!("{raw}: {e}")),
            }
        }

        let registry = self.list_registry()?;
        Ok(BatchAddGamesResult {
            added_count,
            skipped_count,
            failed,
            registry,
        })
    }

    pub fn update_game(&self, entry: GameEntry) -> Result<GameRegistryData> {
        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        let target = guard
            .games
            .iter_mut()
            .find(|g| g.id == entry.id)
            .with_context(|| format!("未找到要更新的游戏：{}", entry.id))?;
        *target = entry.clone();
        ensure_category_listed(&mut guard.categories, &entry.category);
        self.inner.store.save_registry(&guard)?;
        Ok(guard.clone())
    }

    /// 仅从平台清册移出，绝不删除磁盘上用户的游戏源码或文件夹。
    pub fn remove_game(&self, game_id: &str) -> Result<GameRegistryData> {
        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        let prev_len = guard.games.len();
        guard.games.retain(|g| g.id != game_id);
        if guard.games.len() == prev_len {
            bail!("未找到要移除的游戏：{game_id}");
        }
        for col in &mut guard.collections {
            col.game_ids.retain(|id| id != game_id);
        }
        self.inner.store.save_registry(&guard)?;
        Ok(guard.clone())
    }

    pub fn toggle_pin(&self, game_id: &str) -> Result<GameRegistryData> {
        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        let target = guard
            .games
            .iter_mut()
            .find(|g| g.id == game_id)
            .with_context(|| format!("未找到游戏：{game_id}"))?;
        target.pinned = !target.pinned;
        self.inner.store.save_registry(&guard)?;
        Ok(guard.clone())
    }

    pub fn toggle_favorite(&self, game_id: &str) -> Result<GameRegistryData> {
        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        let target = guard
            .games
            .iter_mut()
            .find(|g| g.id == game_id)
            .with_context(|| format!("未找到游戏：{game_id}"))?;
        target.favorite = !target.favorite;
        self.inner.store.save_registry(&guard)?;
        Ok(guard.clone())
    }

    pub fn add_category(&self, name: &str) -> Result<GameRegistryData> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            bail!("分类名称不能为空");
        }
        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        ensure_category_listed(&mut guard.categories, trimmed);
        self.inner.store.save_registry(&guard)?;
        Ok(guard.clone())
    }

    pub fn upsert_collection(&self, mut col: GameCollection) -> Result<GameRegistryData> {
        col.name = col.name.trim().to_string();
        if col.name.is_empty() {
            bail!("合集名称不能为空");
        }
        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        if col.id.trim().is_empty() {
            col.id = make_stable_id("col", &format!("{}_{}", col.name, Utc::now().timestamp_nanos_opt().unwrap_or(0)));
            col.created_at = Utc::now().timestamp();
        }
        if let Some(existing) = guard.collections.iter_mut().find(|c| c.id == col.id) {
            *existing = col;
        } else {
            if col.created_at == 0 {
                col.created_at = Utc::now().timestamp();
            }
            guard.collections.push(col);
        }
        self.inner.store.save_registry(&guard)?;
        Ok(guard.clone())
    }

    pub fn remove_collection(&self, col_id: &str) -> Result<GameRegistryData> {
        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        guard.collections.retain(|c| c.id != col_id);
        self.inner.store.save_registry(&guard)?;
        Ok(guard.clone())
    }

    pub fn get_game_readme(&self, game_id: &str) -> Result<GameReadmeDto> {
        let game = self.get_game(game_id)?;
        let games_dir = self.games_dir();
        match game.source_kind {
            GameSourceKind::Builtin => {
                Ok(read_builtin_readme_from(games_dir.as_deref(), &game.root_path))
            }
            GameSourceKind::LocalDir | GameSourceKind::LocalHtml => {
                Ok(read_game_readme(Path::new(&game.root_path)))
            }
            GameSourceKind::WebUrl | GameSourceKind::DesignOnly => Ok(GameReadmeDto::default()),
        }
    }

    pub fn read_game_readme_asset(
        &self,
        game_id: &str,
        relative_src: &str,
    ) -> Result<GameReadmeAssetDto> {
        let game = self.get_game(game_id)?;
        let games_dir = self.games_dir();
        match game.source_kind {
            GameSourceKind::Builtin => Ok(read_builtin_readme_asset_from(
                games_dir.as_deref(),
                &game.root_path,
                relative_src,
            )),
            GameSourceKind::LocalDir | GameSourceKind::LocalHtml => {
                read_game_image_asset(Path::new(&game.root_path), relative_src)
            }
            GameSourceKind::WebUrl | GameSourceKind::DesignOnly => Ok(GameReadmeAssetDto::default()),
        }
    }

    /// 严格只读且防越界地清点单款项目的代码、美术资产与文档文件清单（绝不写入用户游戏目录）。
    pub fn list_game_files(&self, game_id: &str) -> Result<GameFilesListing> {
        let game = self.get_game(game_id)?;
        let games_dir = self.games_dir();
        Ok(list_game_project_files_with_games_dir(
            &game,
            games_dir.as_deref(),
        ))
    }

    /// 读取单款游戏的设计提示词档案：优先返回私有目录 `designs/<id>.json` 已保存版本，
    /// 否则按来源只读回退内置/本地 `design.json` 种子，仍无则返回空白结构。
    pub fn get_game_design(&self, game_id: &str) -> Result<GameDesignDoc> {
        let game = self.get_game(game_id)?;
        let games_dir = self.games_dir();
        let _guard = self
            .inner
            .design_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("设计档案状态锁异常"))?;
        if let Some(saved) = self.inner.store.load_saved_game_design(&game.id)? {
            return Ok(saved);
        }
        let seed = match game.source_kind {
            GameSourceKind::Builtin => {
                read_builtin_design_seed_from(games_dir.as_deref(), &game.root_path, &game.id)
            }
            GameSourceKind::LocalDir => {
                read_local_game_design_seed(Path::new(&game.root_path), &game.id)
            }
            GameSourceKind::LocalHtml | GameSourceKind::WebUrl | GameSourceKind::DesignOnly => None,
        };
        Ok(seed.unwrap_or_else(|| GameDesignDoc {
            game_id: game.id,
            source: GameDesignSource::Empty,
            ..Default::default()
        }))
    }

    /// 原子保存单款游戏的 5 块核心设计提示词至私有目录（绝不写入用户游戏源码目录）。
    pub fn save_game_design(
        &self,
        game_id: &str,
        prompts: GameDesignPrompts,
    ) -> Result<GameDesignDoc> {
        let game = self.get_game(game_id)?;
        let _guard = self
            .inner
            .design_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("设计档案状态锁异常"))?;
        self.inner.store.save_game_design(&game.id, prompts)
    }

    /// 无需游戏本体直接新建一条「纯提示词灵感构想」条目，方便先记灵感后续再制作。
    pub fn create_design_idea(
        &self,
        name: String,
        subtitle: Option<String>,
        category: Option<String>,
        prompts: GameDesignPrompts,
    ) -> Result<AddGameResult> {
        let trimmed_name = name.trim().to_string();
        if trimmed_name.is_empty() {
            bail!("游戏设计名称不能为空");
        }
        let final_subtitle = subtitle.map(|s| s.trim().to_string()).unwrap_or_default();
        let final_category = category
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "3D 创意".to_string());

        let now = Utc::now().timestamp();
        let nanos = Utc::now().timestamp_nanos_opt().unwrap_or(0);

        let (entry, registry) = {
            let mut guard = self
                .inner
                .registry
                .lock()
                .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;

            let mut seq = 0u64;
            let id = loop {
                let cand_id = make_stable_id("design", &format!("{trimmed_name}_{nanos}_{seq}"));
                if !guard.games.iter().any(|g| g.id == cand_id) {
                    break cand_id;
                }
                seq += 1;
            };

            let entry = GameEntry {
                id,
                name: trimmed_name,
                subtitle: final_subtitle,
                description: "纯提示词灵感构想，后续制作完成后可直接原位关联游戏本体。".to_string(),
                source_kind: GameSourceKind::DesignOnly,
                category: final_category.clone(),
                tags: vec!["灵感构想".to_string()],
                engine_tags: vec!["纯提示词".to_string()],
                root_path: String::new(),
                entry_file: String::new(),
                cover_path: None,
                cover_data_url: None,
                author: "游戏创意中心".to_string(),
                version: "draft".to_string(),
                accent_color: "#9a6700".to_string(),
                controls: Vec::new(),
                pinned: false,
                favorite: false,
                added_at: now,
                last_played_at: None,
                play_count: 0,
                total_play_seconds: 0,
                best_score: None,
                design_origin_id: None,
            };

            ensure_category_listed(&mut guard.categories, &final_category);
            guard.games.push(entry.clone());
            self.inner.store.save_registry(&guard)?;
            (entry, guard.clone())
        };

        if !prompts.is_all_empty() {
            let _guard = self
                .inner
                .design_lock
                .lock()
                .map_err(|_| anyhow::anyhow!("设计档案状态锁异常"))?;
            self.inner.store.save_game_design(&entry.id, prompts)?;
        }

        Ok(AddGameResult {
            game: entry,
            registry,
            deduplicated: false,
        })
    }

    /// 将已制作完成的本地目录、单文件 HTML、Web URL 或内置项目（`builtin:<slug>`）原位关联到既有「纯提示词构想」条目，
    /// 保留原有提示词、收藏/置顶、合集归属与最高分。
    pub fn link_design_source(&self, game_id: &str, target: &str) -> Result<AddGameResult> {
        let trimmed = target.trim();
        if trimmed.is_empty() {
            bail!("请填写游戏本地目录、单文件 HTML 路径、开发服 URL 或 builtin:<slug>");
        }
        let existing = self.get_game(game_id)?;
        if existing.source_kind != GameSourceKind::DesignOnly {
            bail!("「{}」已关联可运行入口，无需重复关联", existing.name);
        }

        // 支持关联内置游戏本体（`builtin:<id>` 或直接匹配内置 ID/slug），触发无损合体
        if let Some(builtin_key) = trimmed
            .strip_prefix("builtin:")
            .or_else(|| trimmed.strip_prefix("BUILTIN:"))
            .map(str::trim)
        {
            let target_id = {
                let guard = self
                    .inner
                    .registry
                    .lock()
                    .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
                guard
                    .games
                    .iter()
                    .find(|g| {
                        g.source_kind == GameSourceKind::Builtin
                            && (g.id.eq_ignore_ascii_case(builtin_key)
                                || g.root_path.eq_ignore_ascii_case(builtin_key))
                    })
                    .map(|g| g.id.clone())
            }
            .with_context(|| format!("未找到内置游戏：{builtin_key}"))?;
            return self.merge_design_idea_into_game(game_id, &target_id);
        }

        let lower = trimmed.to_ascii_lowercase();
        let cand = if lower.starts_with("http://") || lower.starts_with("https://") {
            detect_web_game_url(trimmed, Some(&existing.name))?
        } else {
            detect_web_game_path(Path::new(trimmed))?
        };

        let cand_key = candidate_identity_key(cand.source_kind, &cand.root_path, &cand.entry_file);
        let cover_data_url = load_candidate_cover_data_url(&cand);

        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;

        if let Some(dup) = guard.games.iter().find(|g| {
            g.id != game_id
                && g.source_kind != GameSourceKind::DesignOnly
                && candidate_identity_key(g.source_kind, &g.root_path, &g.entry_file) == cand_key
        }) {
            bail!(
                "目标游戏已存在于清册中（{}），请改用「合体到已有项目」合并两者",
                dup.name
            );
        }

        let target_entry = guard
            .games
            .iter_mut()
            .find(|g| g.id == game_id)
            .with_context(|| format!("未找到游戏：{game_id}"))?;
        if target_entry.source_kind != GameSourceKind::DesignOnly {
            bail!("「{}」已关联可运行入口，无需重复关联", target_entry.name);
        }

        target_entry.source_kind = cand.source_kind;
        target_entry.root_path = cand.root_path;
        target_entry.entry_file = cand.entry_file;
        target_entry.cover_path = cand.cover_path;
        target_entry.cover_data_url = cover_data_url;
        target_entry.engine_tags = cand.engine_tags;
        target_entry.controls = cand.controls;
        if target_entry.subtitle.trim().is_empty() {
            target_entry.subtitle = cand.subtitle;
        }
        if target_entry.description.trim().is_empty()
            || target_entry.description.contains("纯提示词灵感构想")
        {
            target_entry.description = cand.description;
        }
        if target_entry.version == "draft" {
            target_entry.version = cand.version;
        }
        for tag in cand.tags {
            if !target_entry.tags.iter().any(|t| t == &tag) {
                target_entry.tags.push(tag);
            }
        }

        let updated = target_entry.clone();
        self.inner.store.save_registry(&guard)?;
        Ok(AddGameResult {
            game: updated,
            registry: guard.clone(),
            deduplicated: false,
        })
    }

    /// 将既有「纯提示词构想」无损合体进指定可运行游戏本体（保留最高分/存档/收藏/置顶/合集/截图与创意提示词）。
    pub fn merge_design_idea_into_game(
        &self,
        idea_game_id: &str,
        target_game_id: &str,
    ) -> Result<AddGameResult> {
        let mut reg_guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        let mut prefs_guard = self
            .inner
            .preferences
            .lock()
            .map_err(|_| anyhow::anyhow!("偏好状态锁异常"))?;
        let _design_guard = self
            .inner
            .design_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("设计档案状态锁异常"))?;

        let games_dir = self.games_dir();
        let outcome = reconcile::merge_idea_into_target_inner(
            &mut reg_guard,
            Some(&mut prefs_guard),
            &self.inner.store,
            games_dir.as_deref(),
            idea_game_id,
            target_game_id,
        )?;
        self.inner.store.save_registry(&reg_guard)?;
        if outcome.prefs_updated {
            let _ = self.inner.store.save_preferences(&prefs_guard);
        }
        Ok(AddGameResult {
            game: outcome.target,
            registry: reg_guard.clone(),
            deduplicated: true,
        })
    }

    pub fn get_preferences(&self) -> Result<GamePreferences> {
        let guard = self
            .inner
            .preferences
            .lock()
            .map_err(|_| anyhow::anyhow!("偏好状态锁异常"))?;
        Ok(guard.clone())
    }

    pub fn save_preferences(&self, prefs: GamePreferences) -> Result<GamePreferences> {
        let clean = self.inner.store.save_preferences(&prefs)?;
        let mut guard = self
            .inner
            .preferences
            .lock()
            .map_err(|_| anyhow::anyhow!("偏好状态锁异常"))?;
        *guard = clean.clone();
        Ok(clean)
    }

    pub fn get_game_save(&self, game_id: &str) -> Result<GameSaveEnvelope> {
        self.inner.store.load_game_save(game_id)
    }

    pub fn save_game_state(
        &self,
        game_id: &str,
        state: serde_json::Value,
    ) -> Result<GameSaveEnvelope> {
        self.inner.store.save_game_state(game_id, state)
    }

    pub fn clear_game_state(&self, game_id: &str) -> Result<GameSaveEnvelope> {
        self.inner.store.clear_game_state(game_id)
    }

    pub fn submit_score(
        &self,
        game_id: &str,
        score: i64,
        label: String,
        meta: serde_json::Value,
    ) -> Result<GameSaveEnvelope> {
        let env = self.inner.store.submit_score(game_id, score, label, meta)?;
        let top_score = env.high_scores.first().map(|r| r.score);
        if let Ok(mut guard) = self.inner.registry.lock()
            && let Some(game) = guard.games.iter_mut().find(|g| g.id == game_id)
            && game.best_score != top_score
        {
            game.best_score = top_score;
            let _ = self.inner.store.save_registry(&guard);
        }
        Ok(env)
    }

    pub fn record_play_session(
        &self,
        game_id: &str,
        added_seconds: u64,
        increment_count: bool,
    ) -> Result<GameRegistryData> {
        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;
        let target = guard
            .games
            .iter_mut()
            .find(|g| g.id == game_id)
            .with_context(|| format!("未找到游戏：{game_id}"))?;
        target.last_played_at = Some(Utc::now().timestamp());
        if increment_count {
            target.play_count = target.play_count.saturating_add(1);
        }
        target.total_play_seconds = target.total_play_seconds.saturating_add(added_seconds);
        self.inner.store.save_registry(&guard)?;
        Ok(guard.clone())
    }

    pub fn open_in_explorer(&self, raw_path: &str) -> Result<()> {
        let p = Path::new(raw_path.trim());
        if !p.exists() {
            bail!("目标路径不存在：{}", p.display());
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let mut cmd = Command::new("explorer.exe");
            if p.is_file() {
                cmd.arg(format!("/select,{}", normalize_path_str(p)));
            } else {
                cmd.arg(normalize_path_str(p));
            }
            cmd.creation_flags(CREATE_NO_WINDOW);
            cmd.spawn().context("打开资源管理器失败")?;
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = Command::new("xdg-open").arg(p).spawn();
        }
        Ok(())
    }

    pub fn save_screenshot(&self, game_id: &str, data_url: &str) -> Result<ScreenshotEntry> {
        let game_name = self
            .get_game(game_id)
            .map(|g| g.name)
            .unwrap_or_else(|_| game_id.to_string());
        save_screenshot_png(
            &self.inner.store.screenshots_dir(),
            game_id,
            &game_name,
            data_url,
        )
    }

    pub fn list_screenshots(&self) -> Result<Vec<ScreenshotEntry>> {
        list_screenshots(&self.inner.store.screenshots_dir())
    }

    pub fn read_screenshot_data_url(&self, file_name: &str) -> Result<String> {
        read_screenshot_data_url(&self.inner.store.screenshots_dir(), file_name)
    }

    pub fn delete_screenshot(&self, screenshot_id: &str) -> Result<Vec<ScreenshotEntry>> {
        delete_screenshot_to_trash(&self.inner.store.screenshots_dir(), screenshot_id)
    }

    /// 在指定父目录一键生成纯 Web Three.js 起点工程并自动导入清册。
    pub fn create_game_template(
        &self,
        parent_dir: &str,
        game_name: &str,
        slug: Option<String>,
    ) -> Result<AddGameResult> {
        let created = scaffold_threejs_game_template(
            Path::new(parent_dir.trim()),
            game_name,
            slug.as_deref(),
        )?;
        self.add_game_from_path(&created.to_string_lossy(), None, None)
    }

    /// 读取完整「AI 游戏提示词开发规范」（内置 8 章 32 条实战规律 + 模板 + 自检清单 + 用户私有自沉淀规则）。
    pub fn get_prompt_guide(&self) -> Result<PromptGuideDoc> {
        let _guard = self
            .inner
            .prompt_guide_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("提示词规范状态锁异常"))?;
        let custom = load_custom_prompt_rules(self.data_dir())?;
        Ok(build_prompt_guide_doc(custom))
    }

    /// 新增或更新一条自定义提示词开发经验规则（原子落盘至平台私有目录并支持 `.bak` 自愈）。
    pub fn upsert_custom_prompt_rule(
        &self,
        input: CustomPromptRuleInput,
    ) -> Result<PromptGuideDoc> {
        let _guard = self
            .inner
            .prompt_guide_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("提示词规范状态锁异常"))?;
        let custom = upsert_custom_prompt_rule(self.data_dir(), input)?;
        Ok(build_prompt_guide_doc(custom))
    }

    /// 删除指定 ID 的自定义提示词规则并返回最新完整规范文档。
    pub fn delete_custom_prompt_rule(&self, rule_id: &str) -> Result<PromptGuideDoc> {
        let _guard = self
            .inner
            .prompt_guide_lock
            .lock()
            .map_err(|_| anyhow::anyhow!("提示词规范状态锁异常"))?;
        let custom = delete_custom_prompt_rule(self.data_dir(), rule_id)?;
        Ok(build_prompt_guide_doc(custom))
    }

    /// 导出合并了内置正本与用户自沉淀规则的完整 Markdown 规范文本，供人工复制或 AI 直接消费。
    pub fn export_prompt_guide_markdown(&self) -> Result<String> {
        let doc = self.get_prompt_guide()?;
        Ok(render_prompt_guide_markdown(&doc))
    }

    fn add_candidate(
        &self,
        cand: DetectedGameCandidate,
        custom_name: Option<String>,
        category_override: Option<String>,
    ) -> Result<AddGameResult> {
        let key_seed = candidate_identity_key(cand.source_kind, &cand.root_path, &cand.entry_file);
        let stable_id = make_stable_id("game", &key_seed);
        let cover_data_url = load_candidate_cover_data_url(&cand);

        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;

        if let Some(existing) = guard
            .games
            .iter()
            .find(|g| {
                g.id == stable_id
                    || (g.source_kind != GameSourceKind::DesignOnly
                        && candidate_identity_key(g.source_kind, &g.root_path, &g.entry_file)
                            == key_seed)
            })
            .cloned()
        {
            return Ok(AddGameResult {
                game: existing,
                registry: guard.clone(),
                deduplicated: true,
            });
        }

        let final_name = custom_name
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or(cand.name);
        let final_category = category_override
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or(cand.category);

        let entry = GameEntry {
            id: stable_id,
            name: final_name,
            subtitle: cand.subtitle,
            description: cand.description,
            source_kind: cand.source_kind,
            category: final_category.clone(),
            tags: cand.tags,
            engine_tags: cand.engine_tags,
            root_path: cand.root_path,
            entry_file: cand.entry_file,
            cover_path: cand.cover_path,
            cover_data_url,
            author: cand.author,
            version: cand.version,
            accent_color: cand.accent_color,
            controls: cand.controls,
            pinned: false,
            favorite: false,
            added_at: Utc::now().timestamp(),
            last_played_at: None,
            play_count: 0,
            total_play_seconds: 0,
            best_score: None,
            design_origin_id: None,
        };

        ensure_category_listed(&mut guard.categories, &final_category);
        guard.games.push(entry.clone());
        self.inner.store.save_registry(&guard)?;

        Ok(AddGameResult {
            game: entry,
            registry: guard.clone(),
            deduplicated: false,
        })
    }
}

fn candidate_identity_key(kind: GameSourceKind, root_path: &str, entry_file: &str) -> String {
    match kind {
        GameSourceKind::WebUrl => format!("url:{}", root_path.to_ascii_lowercase()),
        _ => format!(
            "{}:{}::{}",
            source_prefix(kind),
            path_compare_key(root_path),
            entry_file.to_ascii_lowercase()
        ),
    }
}

fn load_candidate_cover_data_url(cand: &DetectedGameCandidate) -> Option<String> {
    cand.cover_path.as_deref().and_then(|rel| {
        if matches!(
            cand.source_kind,
            GameSourceKind::LocalDir | GameSourceKind::LocalHtml
        ) {
            read_game_image_asset(Path::new(&cand.root_path), rel)
                .ok()
                .filter(|a| a.found)
                .map(|a| a.data_url)
        } else {
            None
        }
    })
}

fn source_prefix(kind: GameSourceKind) -> &'static str {
    match kind {
        GameSourceKind::Builtin => "builtin",
        GameSourceKind::LocalDir => "dir",
        GameSourceKind::LocalHtml => "html",
        GameSourceKind::WebUrl => "url",
        GameSourceKind::DesignOnly => "design",
    }
}

fn ensure_category_listed(categories: &mut Vec<String>, cat: &str) {
    let trimmed = cat.trim();
    if trimmed.is_empty() {
        return;
    }
    if !categories.iter().any(|c| c == trimmed) {
        categories.push(trimmed.to_string());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::TempDir;

    #[test]
    fn end_to_end_add_dedup_scores_sessions_and_collections() {
        let state_dir = TempDir::new().unwrap();
        let game_dir = TempDir::new().unwrap();
        let sample = game_dir.path().join("star-glider");
        fs::create_dir_all(&sample).unwrap();
        fs::write(
            sample.join("index.html"),
            r#"<title>星河滑翔</title><script type="module">import * as THREE from 'three';</script>"#,
        )
        .unwrap();
        fs::write(sample.join("README.md"), "# 星河滑翔\n\n方向键飞行").unwrap();

        let opts = CliOptions {
            state_dir: Some(state_dir.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();
        let builtin_count = svc.list_registry().unwrap().games.len();

        let added = svc
            .add_game_from_path(&sample.to_string_lossy(), None, None)
            .unwrap();
        assert!(!added.deduplicated);
        assert_eq!(added.game.name, "星河滑翔");
        assert!(added.game.engine_tags.iter().any(|t| t == "Three.js"));

        // 重复导入命中去重
        let dup = svc
            .add_game_from_path(&sample.to_string_lossy(), None, None)
            .unwrap();
        assert!(dup.deduplicated);
        assert_eq!(dup.registry.games.len(), builtin_count + 1);

        // README 读取
        let readme = svc.get_game_readme(&added.game.id).unwrap();
        assert!(readme.found);
        assert!(readme.content.contains("方向键飞行"));

        // 得分与游玩时长同步到清册
        svc.submit_score(
            &added.game.id,
            8800,
            "极限模式".to_string(),
            serde_json::json!({"combo": 12}),
        )
        .unwrap();
        let reg = svc.record_play_session(&added.game.id, 125, true).unwrap();
        let synced = reg.games.iter().find(|g| g.id == added.game.id).unwrap();
        assert_eq!(synced.best_score, Some(8800));
        assert_eq!(synced.play_count, 1);
        assert_eq!(synced.total_play_seconds, 125);

        // 移除清册绝不删除原目录
        let after_rm = svc.remove_game(&added.game.id).unwrap();
        assert_eq!(after_rm.games.len(), builtin_count);
        assert!(sample.join("index.html").is_file());
    }

    #[test]
    fn supports_builtin_local_design_seeds_private_save_and_design_only_lifecycle() {
        let state_dir = TempDir::new().unwrap();
        let game_dir = TempDir::new().unwrap();
        let local_game = game_dir.path().join("solar-drift");
        fs::create_dir_all(&local_game).unwrap();
        fs::write(local_game.join("index.html"), "<html><title>星潮漂移</title></html>").unwrap();
        let original_seed = r#"{"gameplayPrompt":"局部初始玩法","artAssetPrompt":"局部初始美术"}"#;
        fs::write(local_game.join("design.json"), original_seed).unwrap();

        let opts = CliOptions {
            state_dir: Some(state_dir.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();

        // 1. 内置 4 款游戏自带 BuiltinSeed 5 块核心设计提示词
        for slug in [
            "neon-orbit-runner",
            "sky-stacker-3d",
            "prism-breaker-3d",
            "tilt-labyrinth-3d",
        ] {
            let doc = svc.get_game_design(slug).unwrap();
            assert_eq!(doc.source, GameDesignSource::BuiltinSeed);
            assert!(!doc.gameplay_prompt.trim().is_empty());
            assert!(!doc.art_asset_prompt.trim().is_empty());
            assert!(!doc.ui_hud_prompt.trim().is_empty());
            assert!(!doc.audio_soundscape_prompt.trim().is_empty());
            assert!(!doc.tech_platform_prompt.trim().is_empty());
        }

        // 2. 用户编辑保存后落盘至私有目录并覆盖内置种子，重启后保持 Saved
        let saved_builtin = svc
            .save_game_design(
                "neon-orbit-runner",
                GameDesignPrompts {
                    idea_brief: "霓虹轨道灵感简报".to_string(),
                    prompt_technique_notes: "先定相机再定材质".to_string(),
                    gameplay_prompt: "自定义跑酷玩法".to_string(),
                    art_asset_prompt: "自定义赛博美术".to_string(),
                    ui_hud_prompt: "自定义霓虹 HUD".to_string(),
                    audio_soundscape_prompt: "自定义电子声景".to_string(),
                    tech_platform_prompt: "自定义离线工程规范".to_string(),
                },
            )
            .unwrap();
        assert_eq!(saved_builtin.source, GameDesignSource::Saved);
        let reloaded_svc = GamePlatformService::new(&opts).unwrap();
        let reloaded_doc = reloaded_svc.get_game_design("neon-orbit-runner").unwrap();
        assert_eq!(reloaded_doc.source, GameDesignSource::Saved);
        assert_eq!(reloaded_doc.gameplay_prompt, "自定义跑酷玩法");
        assert_eq!(reloaded_doc.ui_hud_prompt, "自定义霓虹 HUD");
        assert_eq!(reloaded_doc.audio_soundscape_prompt, "自定义电子声景");
        assert_eq!(reloaded_doc.tech_platform_prompt, "自定义离线工程规范");

        // 3. 本地目录游戏只读加载旧版 2 块 design.json，用户保存绝不修改原本地游戏目录
        let added_local = svc
            .add_game_from_path(&local_game.to_string_lossy(), None, None)
            .unwrap();
        let local_seed = svc.get_game_design(&added_local.game.id).unwrap();
        assert_eq!(local_seed.source, GameDesignSource::LocalSeed);
        assert_eq!(local_seed.gameplay_prompt, "局部初始玩法");
        assert!(local_seed.ui_hud_prompt.is_empty());

        svc.save_game_design(
            &added_local.game.id,
            GameDesignPrompts {
                gameplay_prompt: "覆盖后的玩法".to_string(),
                art_asset_prompt: "覆盖后的美术".to_string(),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(
            fs::read_to_string(local_game.join("design.json")).unwrap(),
            original_seed
        );

        // 4. 未知 game_id 被拒绝
        assert!(svc.get_game_design("nonexistent").is_err());
        assert!(
            svc.save_game_design("nonexistent", GameDesignPrompts::default())
                .is_err()
        );

        // 5. 纯提示词灵感构想（无游戏本体）→ 记录 5 块提示词 → 资源协议安全 404 → 后期原位关联游戏本体保留全部提示词
        let idea = svc
            .create_design_idea(
                "暗影星门".to_string(),
                Some("潜行解谜 3D 构想".to_string()),
                Some("3D 创意".to_string()),
                GameDesignPrompts {
                    idea_brief: "暗影潜行构想".to_string(),
                    prompt_technique_notes: String::new(),
                    gameplay_prompt: "潜行避开探照灯并触发星门机关".to_string(),
                    art_asset_prompt: "高对比剪影 + 暖金色星门光束".to_string(),
                    ui_hud_prompt: "极简潜行警戒弧 + 左上角星门进度".to_string(),
                    audio_soundscape_prompt: "低频脉冲心跳 + 探照灯电流嗡鸣".to_string(),
                    tech_platform_prompt: "Three.js 离线核心 + GP_GAME_SDK v1".to_string(),
                },
            )
            .unwrap();
        assert_eq!(idea.game.source_kind, GameSourceKind::DesignOnly);
        assert!(idea.game.root_path.is_empty());

        let asset_resp = crate::runtime::resolve_game_asset_request(
            &svc,
            &format!("/game/{}/index.html", idea.game.id),
        );
        assert_eq!(asset_resp.status, 404);

        let idea_design = svc.get_game_design(&idea.game.id).unwrap();
        assert_eq!(idea_design.source, GameDesignSource::Saved);
        assert!(idea_design.gameplay_prompt.contains("探照灯"));
        assert!(idea_design.ui_hud_prompt.contains("警戒弧"));
        assert!(idea_design.audio_soundscape_prompt.contains("心跳"));
        assert!(idea_design.tech_platform_prompt.contains("GP_GAME_SDK"));

        // 尝试关联已被占用的本地游戏应报错
        assert!(
            svc.link_design_source(&idea.game.id, &local_game.to_string_lossy())
                .is_err()
        );

        // 制作好新目录后原位关联，原 game_id 与全部 5 块提示词完好保留，再按同一目录导入自动去重
        let built_game = game_dir.path().join("shadow-gate");
        fs::create_dir_all(&built_game).unwrap();
        fs::write(built_game.join("index.html"), "<html><title>Shadow Gate</title></html>")
            .unwrap();
        let linked = svc
            .link_design_source(&idea.game.id, &built_game.to_string_lossy())
            .unwrap();
        assert_eq!(linked.game.id, idea.game.id);
        assert_eq!(linked.game.source_kind, GameSourceKind::LocalDir);
        assert_eq!(linked.game.name, "暗影星门");

        let preserved_design = svc.get_game_design(&linked.game.id).unwrap();
        assert!(preserved_design.gameplay_prompt.contains("探照灯"));
        assert!(preserved_design.art_asset_prompt.contains("剪影"));
        assert!(preserved_design.ui_hud_prompt.contains("警戒弧"));
        assert!(preserved_design.audio_soundscape_prompt.contains("心跳"));
        assert!(preserved_design.tech_platform_prompt.contains("GP_GAME_SDK"));

        let dedup_after_link = svc
            .add_game_from_path(&built_game.to_string_lossy(), None, None)
            .unwrap();
        assert!(dedup_after_link.deduplicated);
        assert_eq!(dedup_after_link.game.id, linked.game.id);
    }

    #[test]
    fn manages_prompt_guide_builtin_and_custom_rules_with_markdown_export() {
        let state_dir = TempDir::new().unwrap();
        let opts = CliOptions {
            state_dir: Some(state_dir.path().to_path_buf()),
            ..Default::default()
        };
        let svc = GamePlatformService::new(&opts).unwrap();

        let initial = svc.get_prompt_guide().unwrap();
        assert_eq!(initial.chapters.len(), 8);
        assert_eq!(initial.builtin_rules.len(), 32);
        assert!(initial.custom_rules.is_empty());

        let after_add = svc
            .upsert_custom_prompt_rule(CustomPromptRuleInput {
                chapter_id: "ch3-antipatterns".to_string(),
                title: "赛璐璐描边背面膨胀需平滑法线防断线".to_string(),
                priority: crate::model::PromptRulePriority::Pitfall,
                target_section: crate::model::PromptTargetSection::Art,
                summary: "硬边模型做背面膨胀墨线前应使用平均平滑法线，避免尖角炸裂断线。".to_string(),
                bad_prompt: "直接用 BackSide 沿顶点法线外扩做卡通描边".to_string(),
                good_prompt: "预计算位置聚合后的平滑法线存入自定义属性，背面膨胀仅沿平滑法线外扩并随距相机线性调宽".to_string(),
                why_it_works: "硬边拆点处相邻面法线分离，直接外扩会让棱线裂开白缝".to_string(),
                case_evidence: "空战与卡通载具前置规则沉淀".to_string(),
                copy_snippet: String::new(),
                tags: vec!["描边".to_string(), "Toon".to_string()],
                id: None,
            })
            .unwrap();
        assert_eq!(after_add.custom_rules.len(), 1);
        let added_id = after_add.custom_rules[0].id.clone();

        // 重启服务仍能无损读取并完整导出到 Markdown
        let reloaded = GamePlatformService::new(&opts).unwrap();
        let md = reloaded.export_prompt_guide_markdown().unwrap();
        assert!(md.contains("赛璐璐描边背面膨胀需平滑法线防断线"));
        assert!(md.contains("自沉淀"));

        let after_del = reloaded.delete_custom_prompt_rule(&added_id).unwrap();
        assert!(after_del.custom_rules.is_empty());
    }
}
