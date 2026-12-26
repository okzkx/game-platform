//! 游戏清册、偏好设置与独立游戏存档原子仓库。

use std::path::{Path, PathBuf};

use anyhow::{Context, Result};
use chrono::Utc;

use crate::model::{
    GameDesignDoc, GameDesignPrompts, GameDesignSource, GamePreferences, GameRegistryData,
    GameSaveEnvelope, MainView, ProjectTab, ScoreRecord, clamp_ui_zoom, default_categories,
};
use crate::storage::atomic::{
    LoadOutcome, atomic_write_utf8, read_json_with_bak_recovery, sanitize_id_filename,
};

pub const MAX_HIGH_SCORES: usize = 20;

#[derive(Debug, Clone)]
pub struct RegistryStore {
    data_dir: PathBuf,
}

impl RegistryStore {
    pub fn new(data_dir: PathBuf) -> Self {
        Self { data_dir }
    }

    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    pub fn registry_path(&self) -> PathBuf {
        self.data_dir.join("registry.json")
    }

    pub fn preferences_path(&self) -> PathBuf {
        self.data_dir.join("preferences.json")
    }

    pub fn saves_dir(&self) -> PathBuf {
        self.data_dir.join("saves")
    }

    pub fn designs_dir(&self) -> PathBuf {
        self.data_dir.join("designs")
    }

    pub fn screenshots_dir(&self) -> PathBuf {
        self.data_dir.join("screenshots")
    }

    pub fn save_path_for(&self, game_id: &str) -> PathBuf {
        let safe = sanitize_id_filename(game_id);
        self.saves_dir().join(format!("{safe}.json"))
    }

    pub fn design_path_for(&self, game_id: &str) -> PathBuf {
        let safe = sanitize_id_filename(game_id);
        self.designs_dir().join(format!("{safe}.json"))
    }

    pub fn load_registry(&self) -> Result<LoadOutcome<GameRegistryData>> {
        let mut outcome: LoadOutcome<GameRegistryData> =
            read_json_with_bak_recovery(&self.registry_path())?;
        if outcome.data.categories.is_empty() {
            outcome.data.categories = default_categories();
        }
        Ok(outcome)
    }

    pub fn save_registry(&self, data: &GameRegistryData) -> Result<()> {
        let json = serde_json::to_string_pretty(data).context("序列化游戏清册失败")?;
        atomic_write_utf8(&self.registry_path(), &(json + "\n"))
    }

    pub fn load_preferences(&self) -> Result<GamePreferences> {
        let outcome: LoadOutcome<GamePreferences> =
            read_json_with_bak_recovery(&self.preferences_path())?;
        let mut prefs = outcome.data;
        if prefs.active_view == MainView::Design {
            prefs.active_view = MainView::Workbench;
            prefs.active_project_tab = ProjectTab::Prompts;
        }
        prefs.ui_zoom = clamp_ui_zoom(prefs.ui_zoom);
        prefs.webgl_keepalive_limit = prefs.webgl_keepalive_limit.clamp(1, 8);
        prefs.default_volume = prefs.default_volume.clamp(0.0, 1.0);
        prefs.sidebar_width = prefs.sidebar_width.clamp(220.0, 520.0);
        Ok(prefs)
    }

    pub fn save_preferences(&self, prefs: &GamePreferences) -> Result<GamePreferences> {
        let mut clean = prefs.clone();
        if clean.active_view == MainView::Design {
            clean.active_view = MainView::Workbench;
            clean.active_project_tab = ProjectTab::Prompts;
        }
        clean.ui_zoom = clamp_ui_zoom(clean.ui_zoom);
        clean.webgl_keepalive_limit = clean.webgl_keepalive_limit.clamp(1, 8);
        clean.default_volume = clean.default_volume.clamp(0.0, 1.0);
        clean.sidebar_width = clean.sidebar_width.clamp(220.0, 520.0);
        let json = serde_json::to_string_pretty(&clean).context("序列化偏好设置失败")?;
        atomic_write_utf8(&self.preferences_path(), &(json + "\n"))?;
        Ok(clean)
    }

    pub fn load_game_save(&self, game_id: &str) -> Result<GameSaveEnvelope> {
        let path = self.save_path_for(game_id);
        let outcome: LoadOutcome<GameSaveEnvelope> = read_json_with_bak_recovery(&path)?;
        let mut env = outcome.data;
        if env.game_id.is_empty() {
            env.game_id = game_id.to_string();
        }
        Ok(env)
    }

    pub fn save_game_state(
        &self,
        game_id: &str,
        state: serde_json::Value,
    ) -> Result<GameSaveEnvelope> {
        let mut env = self.load_game_save(game_id)?;
        env.game_id = game_id.to_string();
        env.updated_at = Utc::now().timestamp();
        env.state = state;
        self.write_save_envelope(&env)?;
        Ok(env)
    }

    pub fn clear_game_state(&self, game_id: &str) -> Result<GameSaveEnvelope> {
        let mut env = self.load_game_save(game_id)?;
        env.game_id = game_id.to_string();
        env.updated_at = Utc::now().timestamp();
        env.state = serde_json::Value::Null;
        self.write_save_envelope(&env)?;
        Ok(env)
    }

    pub fn submit_score(
        &self,
        game_id: &str,
        score: i64,
        label: String,
        meta: serde_json::Value,
    ) -> Result<GameSaveEnvelope> {
        let mut env = self.load_game_save(game_id)?;
        let now = Utc::now().timestamp();
        env.game_id = game_id.to_string();
        env.updated_at = now;
        let rec_id = format!("sc_{now}_{}", env.high_scores.len());
        env.high_scores.push(ScoreRecord {
            id: rec_id,
            score,
            label,
            meta,
            achieved_at: now,
        });
        env.high_scores
            .sort_by(|a, b| b.score.cmp(&a.score).then_with(|| b.achieved_at.cmp(&a.achieved_at)));
        env.high_scores.truncate(MAX_HIGH_SCORES);
        self.write_save_envelope(&env)?;
        Ok(env)
    }

    fn write_save_envelope(&self, env: &GameSaveEnvelope) -> Result<()> {
        let path = self.save_path_for(&env.game_id);
        let json = serde_json::to_string_pretty(env).context("序列化游戏存档失败")?;
        atomic_write_utf8(&path, &(json + "\n"))
    }

    /// 若源游戏存在私有存档或高分记录，则无损合入目标游戏的存档封套，返回合并后的最高分（不硬删源文件）。
    pub fn merge_game_saves(&self, from_game_id: &str, to_game_id: &str) -> Result<Option<i64>> {
        let from_path = self.save_path_for(from_game_id);
        if !from_path.is_file() && !crate::storage::atomic::backup_path_for(&from_path).is_file() {
            return Ok(None);
        }
        let from_env = self.load_game_save(from_game_id)?;
        if from_env.state.is_null() && from_env.high_scores.is_empty() {
            return Ok(None);
        }

        let mut to_env = self.load_game_save(to_game_id)?;
        to_env.game_id = to_game_id.to_string();
        if to_env.state.is_null() && !from_env.state.is_null() {
            to_env.state = from_env.state;
        }
        for rec in from_env.high_scores {
            let exists = to_env.high_scores.iter().any(|r| {
                r.score == rec.score && r.achieved_at == rec.achieved_at && r.label == rec.label
            });
            if !exists {
                to_env.high_scores.push(rec);
            }
        }
        to_env
            .high_scores
            .sort_by(|a, b| b.score.cmp(&a.score).then_with(|| b.achieved_at.cmp(&a.achieved_at)));
        to_env.high_scores.truncate(MAX_HIGH_SCORES);
        to_env.updated_at = Utc::now().timestamp();
        self.write_save_envelope(&to_env)?;
        Ok(to_env.high_scores.first().map(|r| r.score))
    }

    /// 读取平台私有目录中已保存的游戏设计档案（含 `.bak` 自动自愈）；若用户尚未保存则返回 `Ok(None)`。
    pub fn load_saved_game_design(&self, game_id: &str) -> Result<Option<GameDesignDoc>> {
        let path = self.design_path_for(game_id);
        let outcome: LoadOutcome<GameDesignDoc> = read_json_with_bak_recovery(&path)?;
        if outcome.used_default {
            return Ok(None);
        }
        let mut doc = outcome.data;
        doc.game_id = game_id.to_string();
        doc.source = GameDesignSource::Saved;
        Ok(Some(doc))
    }

    /// 将单款游戏的创意简报、反推技巧备注与 5 块核心设计提示词原子持久化到私有目录 `designs/<game_id>.json`。
    pub fn save_game_design(
        &self,
        game_id: &str,
        prompts: GameDesignPrompts,
    ) -> Result<GameDesignDoc> {
        let doc = GameDesignDoc {
            game_id: game_id.to_string(),
            idea_brief: prompts.idea_brief,
            prompt_technique_notes: prompts.prompt_technique_notes,
            gameplay_prompt: prompts.gameplay_prompt,
            art_asset_prompt: prompts.art_asset_prompt,
            ui_hud_prompt: prompts.ui_hud_prompt,
            audio_soundscape_prompt: prompts.audio_soundscape_prompt,
            tech_platform_prompt: prompts.tech_platform_prompt,
            updated_at: Utc::now().timestamp(),
            source: GameDesignSource::Saved,
        };
        let path = self.design_path_for(game_id);
        let json = serde_json::to_string_pretty(&doc).context("序列化游戏设计档案失败")?;
        atomic_write_utf8(&path, &(json + "\n"))?;
        Ok(doc)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{GameEntry, GameSourceKind};
    use tempfile::TempDir;

    #[test]
    fn persists_registry_preferences_and_high_scores() {
        let tmp = TempDir::new().unwrap();
        let store = RegistryStore::new(tmp.path().to_path_buf());

        let mut reg = store.load_registry().unwrap().data;
        assert!(!reg.categories.is_empty());
        reg.games.push(GameEntry {
            id: "demo-1".to_string(),
            name: "霓虹测试".to_string(),
            source_kind: GameSourceKind::Builtin,
            ..Default::default()
        });
        store.save_registry(&reg).unwrap();

        let reloaded = store.load_registry().unwrap().data;
        assert_eq!(reloaded.games.len(), 1);
        assert_eq!(reloaded.games[0].name, "霓虹测试");

        let saved_prefs = store
            .save_preferences(&GamePreferences {
                ui_zoom: 1.9,
                webgl_keepalive_limit: 99,
                default_volume: 1.5,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(saved_prefs.ui_zoom, 1.5);
        assert_eq!(saved_prefs.webgl_keepalive_limit, 8);
        assert_eq!(saved_prefs.default_volume, 1.0);

        store
            .submit_score("demo-1", 1200, "普通".to_string(), serde_json::json!({"wave": 3}))
            .unwrap();
        let env = store
            .submit_score("demo-1", 4500, "困难".to_string(), serde_json::json!({"wave": 9}))
            .unwrap();
        assert_eq!(env.high_scores.len(), 2);
        assert_eq!(env.high_scores[0].score, 4500);

        let with_state = store
            .save_game_state("demo-1", serde_json::json!({"level": 4}))
            .unwrap();
        assert_eq!(with_state.state["level"], 4);

        // 游戏设计 5 块提示词原子持久化、旧 2 块兼容与 .bak 自愈恢复
        assert!(store.load_saved_game_design("demo-1").unwrap().is_none());
        let d1 = store
            .save_game_design(
                "demo-1",
                GameDesignPrompts {
                    idea_brief: "初版创意简报".to_string(),
                    prompt_technique_notes: "先锁相机再写反模式".to_string(),
                    gameplay_prompt: "初版玩法提示词".to_string(),
                    art_asset_prompt: "初版美术提示词".to_string(),
                    ui_hud_prompt: "初版 HUD 提示词".to_string(),
                    audio_soundscape_prompt: "初版声景提示词".to_string(),
                    tech_platform_prompt: "初版工程提示词".to_string(),
                },
            )
            .unwrap();
        assert_eq!(d1.source, GameDesignSource::Saved);
        assert!(d1.updated_at > 0);
        assert_eq!(d1.idea_brief, "初版创意简报");
        assert_eq!(d1.prompt_technique_notes, "先锁相机再写反模式");
        assert_eq!(d1.ui_hud_prompt, "初版 HUD 提示词");
        assert_eq!(d1.audio_soundscape_prompt, "初版声景提示词");
        assert_eq!(d1.tech_platform_prompt, "初版工程提示词");

        let d2 = store
            .save_game_design(
                "demo-1",
                GameDesignPrompts {
                    idea_brief: "二版创意简报".to_string(),
                    prompt_technique_notes: "二版技巧".to_string(),
                    gameplay_prompt: "二版玩法提示词".to_string(),
                    art_asset_prompt: "二版美术提示词".to_string(),
                    ui_hud_prompt: "二版 HUD".to_string(),
                    audio_soundscape_prompt: "二版声景".to_string(),
                    tech_platform_prompt: "二版工程".to_string(),
                },
            )
            .unwrap();
        assert_eq!(d2.gameplay_prompt, "二版玩法提示词");

        // 模拟主文件损坏，自动从 .bak 自愈恢复到上一版有效设计稿
        let design_file = store.design_path_for("demo-1");
        std::fs::write(&design_file, "{corrupted-json").unwrap();
        let recovered = store.load_saved_game_design("demo-1").unwrap().unwrap();
        assert_eq!(recovered.idea_brief, "初版创意简报");
        assert_eq!(recovered.prompt_technique_notes, "先锁相机再写反模式");
        assert_eq!(recovered.gameplay_prompt, "初版玩法提示词");
        assert_eq!(recovered.art_asset_prompt, "初版美术提示词");
        assert_eq!(recovered.ui_hud_prompt, "初版 HUD 提示词");
        assert_eq!(recovered.audio_soundscape_prompt, "初版声景提示词");
        assert_eq!(recovered.tech_platform_prompt, "初版工程提示词");
        assert_eq!(recovered.source, GameDesignSource::Saved);

        // 旧版 2 块 JSON 平滑兼容加载（新增字段默认空串）
        let legacy_file = store.design_path_for("legacy-2block");
        std::fs::create_dir_all(legacy_file.parent().unwrap()).unwrap();
        std::fs::write(
            &legacy_file,
            r#"{"gameId":"legacy-2block","gameplayPrompt":"老玩法","artAssetPrompt":"老美术","updatedAt":123,"source":"saved"}"#,
        )
        .unwrap();
        let legacy = store
            .load_saved_game_design("legacy-2block")
            .unwrap()
            .unwrap();
        assert!(legacy.idea_brief.is_empty());
        assert!(legacy.prompt_technique_notes.is_empty());
        assert_eq!(legacy.gameplay_prompt, "老玩法");
        assert_eq!(legacy.art_asset_prompt, "老美术");
        assert!(legacy.ui_hud_prompt.is_empty());
        assert!(legacy.audio_soundscape_prompt.is_empty());
        assert!(legacy.tech_platform_prompt.is_empty());

        // 历史 MainView::Design 偏好自动平滑升级为 Workbench + Prompts 页签
        std::fs::write(
            store.preferences_path(),
            r#"{"theme":"light","activeView":"design","selectedGameId":"demo-1"}"#,
        )
        .unwrap();
        let migrated_prefs = store.load_preferences().unwrap();
        assert_eq!(migrated_prefs.active_view, MainView::Workbench);
        assert_eq!(migrated_prefs.active_project_tab, ProjectTab::Prompts);
        assert_eq!(migrated_prefs.selected_game_id.as_deref(), Some("demo-1"));
    }
}
