//! 纯 Rust 核心业务门面 `GamePlatformService`（零 `tauri::*` 耦合，线程安全可跨端复用）。

use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};

use anyhow::{Context, Result, bail};
use chrono::Utc;

use crate::cli::CliOptions;
use crate::detector::{detect_web_game_path, detect_web_game_url, scan_parent_dir_for_games};
use crate::logging;
use crate::model::{
    AddGameResult, BatchAddGamesResult, BootstrapPayload, DetectedGameCandidate, GameCollection,
    GameEntry, GamePreferences, GameReadmeAssetDto, GameReadmeDto, GameRegistryData,
    GameSaveEnvelope, GameSourceKind, ScreenshotEntry,
};
use crate::runtime::{
    read_builtin_readme, read_builtin_readme_asset, scaffold_threejs_game_template,
    sync_builtin_games_into_registry,
};
use crate::storage::atomic::{
    make_stable_id, normalize_path_str, path_compare_key, resolve_app_data_dir,
};
use crate::storage::readme::{read_game_image_asset, read_game_readme};
use crate::storage::registry::RegistryStore;
use crate::storage::screenshots::{
    delete_screenshot_to_trash, list_screenshots, read_screenshot_data_url, save_screenshot_png,
};

struct ServiceInner {
    store: RegistryStore,
    registry: Mutex<GameRegistryData>,
    preferences: Mutex<GamePreferences>,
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
        let store = RegistryStore::new(data_dir);
        let mut reg_outcome = store.load_registry()?;
        let prefs = store.load_preferences()?;
        if reg_outcome.recovered_from_backup {
            logging::warn("service", "检测到 registry.json 损坏，已从 .bak 自动自愈恢复");
        }
        if sync_builtin_games_into_registry(&mut reg_outcome.data) {
            let _ = store.save_registry(&reg_outcome.data);
        }
        Ok(Self {
            inner: Arc::new(ServiceInner {
                store,
                registry: Mutex::new(reg_outcome.data),
                preferences: Mutex::new(prefs),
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

    pub fn bootstrap(&self) -> Result<BootstrapPayload> {
        let registry = self.list_registry()?;
        let preferences = self.get_preferences()?;
        Ok(BootstrapPayload {
            version: env!("CARGO_PKG_VERSION").to_string(),
            data_dir: normalize_path_str(self.data_dir()),
            registry,
            preferences,
            recovered_from_backup: self.inner.recovered_from_backup,
            open_settings_on_boot: self.inner.opts.open_settings,
            auto_play_game_id: self.inner.opts.auto_play_game_id.clone(),
            initial_view: self.inner.opts.initial_view.clone(),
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
        match game.source_kind {
            GameSourceKind::Builtin => Ok(read_builtin_readme(&game.root_path)),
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
        match game.source_kind {
            GameSourceKind::Builtin => Ok(read_builtin_readme_asset(&game.root_path, relative_src)),
            GameSourceKind::LocalDir | GameSourceKind::LocalHtml => {
                read_game_image_asset(Path::new(&game.root_path), relative_src)
            }
            GameSourceKind::WebUrl | GameSourceKind::DesignOnly => Ok(GameReadmeAssetDto::default()),
        }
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

    fn add_candidate(
        &self,
        cand: DetectedGameCandidate,
        custom_name: Option<String>,
        category_override: Option<String>,
    ) -> Result<AddGameResult> {
        let key_seed = match cand.source_kind {
            GameSourceKind::WebUrl => format!("url:{}", cand.root_path.to_ascii_lowercase()),
            _ => format!(
                "{}:{}::{}",
                source_prefix(cand.source_kind),
                path_compare_key(&cand.root_path),
                cand.entry_file.to_ascii_lowercase()
            ),
        };
        let stable_id = make_stable_id("game", &key_seed);

        let cover_data_url = cand.cover_path.as_deref().and_then(|rel| {
            if matches!(cand.source_kind, GameSourceKind::LocalDir | GameSourceKind::LocalHtml) {
                read_game_image_asset(Path::new(&cand.root_path), rel)
                    .ok()
                    .filter(|a| a.found)
                    .map(|a| a.data_url)
            } else {
                None
            }
        });

        let mut guard = self
            .inner
            .registry
            .lock()
            .map_err(|_| anyhow::anyhow!("清册状态锁异常"))?;

        if let Some(existing) = guard.games.iter().find(|g| g.id == stable_id).cloned() {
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
}
